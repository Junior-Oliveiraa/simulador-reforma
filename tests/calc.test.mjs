// Testes do motor de cálculo. Rode com: node --test tests/calc.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simular, faltando, fracaoComCredito } from '../js/calc.js';
import { PREMISSAS } from '../js/config.js';

const perto = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} deveria ser ${b}`);
const ano = (r, a) => r.anos.find((x) => x.ano === a);
// 2029: CBS cheia + 10% do IBS cheio (10,5% + 1,87% = 12,37%)
const T2029 = PREMISSAS.cbsCheia + PREMISSAS.ibsCheio * 0.1;

// ---------------------------------------------------------------- Simples
test('Simples padrão: mantém o DAS e o preço fica estável', () => {
  const r = simular({ tipo: 'servico', regime: 'simples', opcaoSimples: 'padrao', custo: 50, modo: 'margem', margem: 0.2, das: 0.06 });
  assert.equal(r.ok, true);
  perto(r.hoje.preco, 50 / (1 - 0.06 - 0.2));
  for (const a of r.anos) {
    perto(a.precoFinal, r.hoje.preco);
    assert.equal(a.cbsValor + a.ibsValor, 0);
  }
  assert.equal(r.conclusao.direcao, 'estavel');
});

test('Simples padrão com preço informado: margem derivada reproduz o preço', () => {
  const r = simular({ tipo: 'produto', regime: 'simples', opcaoSimples: 'padrao', custo: 60, modo: 'preco', preco: 100, das: 0.08 });
  perto(r.hoje.margem, (100 - 60 - 8) / 100);
  perto(ano(r, 2029).precoFinal, 100);
});

test('Simples híbrido: DAS sem PIS/Cofins e IBS/CBS por fora sobre o preço base', () => {
  const e = {
    tipo: 'servico', regime: 'simples', opcaoSimples: 'hibrido', regimeIbsCbs: 'regular',
    custo: 50, modo: 'margem', margem: 0.2, das: 0.1, fracPisCofins: 0.16, fracIcmsIss: 0.33, comCredito: 0.5,
  };
  const r = simular(e);
  assert.equal(r.ok, true);
  perto(r.hoje.preco, 50 / (1 - 0.1 - 0.2));

  // 2027: rampa 0, t = 10,5%
  const t27 = 0.104 + 0.001;
  const c27 = 50 - 50 * 0.5 * t27 / (1 + t27);
  const pd27 = 0.1 * (1 - 0.16);
  const pb27 = c27 / (1 - pd27 - 0.2);
  perto(ano(r, 2027).precoFinal, pb27 + pb27 * t27);

  // 2029: rampa 10%, sai 10% da parte de ISS do DAS
  const c29 = 50 - 50 * 0.5 * T2029 / (1 + T2029);
  const pd29 = 0.1 * (1 - 0.16 - 0.33 * 0.1);
  const pb29 = c29 / (1 - pd29 - 0.2);
  perto(ano(r, 2029).precoFinal, pb29 * (1 + T2029));
});

// ---------------------------------------------------------------- Presumido
test('Lucro Presumido, serviço: ISS cai pela rampa e PIS/Cofins somem', () => {
  const e = {
    tipo: 'servico', regime: 'presumido', regimeIbsCbs: 'regular',
    custo: 40, modo: 'margem', margem: 0.2, issIcms: 0.05, pisCofins: 0.0365, comCredito: 0.4,
  };
  const r = simular(e);
  assert.equal(r.ok, true);
  perto(r.hoje.preco, 40 / (1 - 0.0865 - 0.2));

  // 2029: rampa 10%, IBS = 18,7% x 0,1, ISS a 90%
  const iss29 = 0.05 * 0.9;
  const c29 = 40 - 40 * 0.4 * T2029 / (1 + T2029);
  const pb29 = c29 / (1 - iss29 - 0.2);
  const final29 = pb29 + pb29 * (1 - iss29) * T2029;
  perto(ano(r, 2029).precoFinal, final29);
  perto(ano(r, 2029).issIcms, iss29);
  perto(r.conclusao.variacao, final29 / r.hoje.preco - 1);
});

test('Lucro Presumido com redução de 60%: a venda paga 40% da alíquota', () => {
  const base = { tipo: 'servico', regime: 'presumido', custo: 40, modo: 'margem', margem: 0.2, issIcms: 0.05, pisCofins: 0.0365, comCredito: 0.4 };
  const r = simular({ ...base, regimeIbsCbs: 'reducao60' });
  const iss29 = 0.05 * 0.9;
  const c29 = 40 - 40 * 0.4 * T2029 / (1 + T2029); // crédito com alíquota cheia
  const pb29 = c29 / (1 - iss29 - 0.2);
  perto(ano(r, 2029).precoFinal, pb29 + pb29 * (1 - iss29) * T2029 * 0.4);
});

// ---------------------------------------------------------------- Real
test('Lucro Real, produto: créditos de ICMS e PIS/Cofins hoje e crédito amplo depois', () => {
  const e = {
    tipo: 'produto', regime: 'real', regimeIbsCbs: 'regular',
    custo: 100, modo: 'preco', preco: 150, issIcms: 0.18, pisCofins: 0.0925,
    creditoIcms: 0.12, creditoPisCofins: 0.0925, comCredito: 0.9,
  };
  const r = simular(e);
  assert.equal(r.ok, true);
  const custoHoje = 100 * (1 - 0.12 - 0.0925);
  const margem = (150 - custoHoje - 150 * 0.2725) / 150;
  perto(r.hoje.custo, custoHoje);
  perto(r.hoje.margem, margem);

  // 2029: rampa 10%, crédito de ICMS proporcional
  const icms29 = 0.18 * 0.9;
  const c29 = 100 * (1 - 0.12 * 0.9) - 100 * 0.9 * T2029 / (1 + T2029);
  const pb29 = c29 / (1 - icms29 - margem);
  perto(ano(r, 2029).precoFinal, pb29 + pb29 * (1 - icms29) * T2029);
  assert.equal(r.conclusao.direcao, 'cair');
});

test('Lucro Real: manter o preço muda a margem de forma coerente', () => {
  const e = {
    tipo: 'servico', regime: 'real', regimeIbsCbs: 'regular',
    custo: 40, modo: 'margem', margem: 0.2, issIcms: 0.05, pisCofins: 0.0925, creditoPisCofins: 0.03, comCredito: 0.4,
  };
  const r = simular(e);
  const a = ano(r, 2029);
  // Com a margem nova, o preço base volta ao preço de hoje sem IVA.
  const pb = r.hoje.preco / (1 + (1 - a.issIcms) * T2029);
  perto(pb - a.custo - pb * a.porDentro, pb * a.margemMantendoPreco);
});

// ---------------------------------------------------------------- Bordas
test('Regime específico não calcula e convida para análise', () => {
  const r = simular({ tipo: 'servico', regime: 'presumido', regimeIbsCbs: 'especifico' });
  assert.equal(r.ok, false);
  assert.equal(r.especifico, true);
});

test('Denominador zero ou negativo vira aviso, não resultado', () => {
  const r = simular({ tipo: 'servico', regime: 'simples', opcaoSimples: 'padrao', custo: 50, modo: 'margem', margem: 0.95, das: 0.06 });
  assert.equal(r.ok, false);
  assert.equal(r.erro.codigo, 'denominador');
});

test('Preço abaixo do custo: margem negativa ainda calcula', () => {
  const r = simular({ tipo: 'servico', regime: 'presumido', regimeIbsCbs: 'regular', custo: 100, modo: 'preco', preco: 90, issIcms: 0.05, pisCofins: 0.0365, comCredito: 0.4 });
  assert.equal(r.ok, true);
  assert.ok(r.hoje.margem < 0);
});

test('Campo obrigatório vazio impede o cálculo', () => {
  const e = { tipo: 'produto', regime: 'presumido', regimeIbsCbs: 'regular', custo: 10, modo: 'margem', margem: 0.2, issIcms: 0.18, pisCofins: '' , comCredito: 0.9 };
  const r = simular(e);
  assert.equal(r.ok, false);
  assert.deepEqual(faltando(e).sort(), ['creditoIcms', 'pisCofins']);
});

test('2026 é o ano de referência e 2027 começa sem rampa', () => {
  const r = simular({ tipo: 'servico', regime: 'presumido', regimeIbsCbs: 'regular', custo: 40, modo: 'margem', margem: 0.2, issIcms: 0.05, pisCofins: 0.0365, comCredito: 0.4 });
  assert.equal(r.hoje.ano, 2026);
  assert.equal(r.anos[0].ano, 2027);
  perto(r.anos[0].issIcms, 0.05);
  perto(ano(r, 2028).ibs, 0.001);
});

test('A simulação termina em 2029', () => {
  const r = simular({ tipo: 'servico', regime: 'presumido', regimeIbsCbs: 'regular', custo: 40, modo: 'margem', margem: 0.2, issIcms: 0.05, pisCofins: 0.0365, comCredito: 0.4 });
  assert.deepEqual(r.anos.map((a) => a.ano), [2027, 2028, 2029]);
  assert.equal(r.conclusao.precoFinal, ano(r, 2029).precoFinal);
});

test('Custo sem crédito: salários, despesas sem nota e compras de MEI', () => {
  const sem = { semCreditoSalarios: 0.5, semCreditoSemNota: 0.08, semCreditoMei: 0.02 };
  perto(fracaoComCredito(sem), 0.4);
  perto(fracaoComCredito({ semCreditoSalarios: 0.9, semCreditoSemNota: 0.3, semCreditoMei: 0 }), 0); // nunca negativo
  const base = { tipo: 'servico', regime: 'presumido', regimeIbsCbs: 'regular', custo: 40, modo: 'margem', margem: 0.2, issIcms: 0.05, pisCofins: 0.0365 };
  const novo = simular({ ...base, ...sem });
  const antigo = simular({ ...base, comCredito: 0.4 });
  perto(novo.conclusao.precoFinal, antigo.conclusao.precoFinal);
  assert.ok(faltando(base).includes('semCredito'));
});

test('Lead no formato do CRM: campos reconhecidos e respostas legíveis', async () => {
  const { leadParaCrm } = await import('../lib/crm.js');
  const { classificar } = await import('../lib/score.js');
  const r = { tipo: 'servico', setor: 'outroServico', faturamento: '100a400', clientes: 'empresas', regime: 'presumido', regimeIbsCbs: 'regular',
    custo: 1200, modo: 'preco', preco: 2000, issIcms: 0.05, pisCofins: 0.0365, semCreditoSalarios: 0.5, semCreditoSemNota: 0.08, semCreditoMei: 0.02,
    funcionarios: '6a20', contador: 'nao', preocupacao: 'preco', tipicos: [] };
  const res = simular(r);
  const c = leadParaCrm({ lead: { nome: 'Ana', email: 'ana@exemplo.test', whatsapp: '5582999990000', cnpj: null, autorizaContatoComercial: true },
    respostas: r, resultado: res, classificacao: classificar(r, res), utm: { utm_source: 'google', gclid: null }, pagina: 'https://exemplo.test/' });
  assert.equal(c.nome, 'Ana');
  assert.equal(c.whatsapp, '5582999990000');
  assert.equal(c.page_url, 'https://exemplo.test/');
  assert.equal(c.utm_source, 'google');
  assert.equal('gclid' in c, false);
  assert.equal('cnpj' in c, false);
  assert.equal(c.respostas['Regime de impostos'], 'Lucro Presumido');
  assert.equal(c.respostas['Salários e pró-labore no custo'], '50%');
  assert.equal(c.respostas['PIS e Cofins'], '3,65%');
  assert.match(c.respostas['Contato comercial'], /aviso/);
  assert.equal('Margem desejada' in c.respostas, false);
  assert.match(c.respostas.Resultado, /até 2029/);
});
