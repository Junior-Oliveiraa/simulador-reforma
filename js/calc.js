// Motor de cálculo do simulador. Sem dependência de tela: roda no navegador,
// no servidor e nos testes. Todas as alíquotas vêm de config.js.
import { PREMISSAS, LIMITES, FATURAMENTO, DAS_FAIXA } from './config.js';

const vazio = (v) => v === undefined || v === null || v === '' || Number.isNaN(Number(v));

/** O cenário usa IBS/CBS cobrados por fora (Presumido, Real ou Simples híbrido)? */
export function usaIva(e) {
  return e.regime === 'presumido' || e.regime === 'real' ||
    (e.regime === 'simples' && e.opcaoSimples === 'hibrido');
}

// Partes do custo que não geram crédito de CBS/IBS (fração do custo).
export const SEM_CREDITO = ['semCreditoSalarios', 'semCreditoSemNota', 'semCreditoMei'];

/**
 * Fração do custo que gera crédito de CBS/IBS.
 * Vem de 1 - (salários + despesas sem nota + compras de MEI); aceita o campo
 * antigo comCredito para simulações salvas antes dessa pergunta.
 */
export function fracaoComCredito(e) {
  if (SEM_CREDITO.some((c) => !vazio(e[c]))) {
    const sem = SEM_CREDITO.reduce((s, c) => s + (Number(e[c]) || 0), 0);
    return Math.min(1, Math.max(0, 1 - sem));
  }
  return vazio(e.comCredito) ? null : Number(e.comCredito);
}

/** Lista os campos obrigatórios que faltam para calcular. */
export function faltando(e) {
  const f = [];
  if (!['servico', 'produto'].includes(e.tipo)) f.push('tipo');
  if (!['simples', 'presumido', 'real'].includes(e.regime)) f.push('regime');
  if (e.regime === 'simples' && !['padrao', 'hibrido'].includes(e.opcaoSimples)) f.push('opcaoSimples');
  const iva = usaIva(e);
  if (iva && !['regular', 'reducao60', 'reducao30', 'especifico'].includes(e.regimeIbsCbs)) f.push('regimeIbsCbs');
  if (f.length || (iva && e.regimeIbsCbs === 'especifico')) return f;

  if (vazio(e.custo) || Number(e.custo) <= 0) f.push('custo');
  if (e.modo === 'preco') {
    if (vazio(e.preco) || Number(e.preco) <= 0) f.push('preco');
  } else if (e.modo === 'margem') {
    if (vazio(e.margem)) f.push('margem');
  } else {
    f.push('modo');
  }

  if (e.regime === 'simples') {
    if (vazio(e.das)) f.push('das');
    if (e.opcaoSimples === 'hibrido') {
      if (vazio(e.fracPisCofins)) f.push('fracPisCofins');
      if (vazio(e.fracIcmsIss)) f.push('fracIcmsIss');
    }
  } else {
    if (vazio(e.issIcms)) f.push('issIcms');
    if (vazio(e.pisCofins)) f.push('pisCofins');
    if (e.tipo === 'produto' && vazio(e.creditoIcms)) f.push('creditoIcms');
    if (e.regime === 'real' && vazio(e.creditoPisCofins)) f.push('creditoPisCofins');
  }
  if (iva && fracaoComCredito(e) === null) f.push('semCredito');
  return f;
}

function erroDenominador(ano) {
  return {
    ok: false,
    erro: {
      codigo: 'denominador',
      ano,
      mensagem: `Com essa margem e esses impostos a conta não fecha${ano ? ` em ${ano}` : ''}: ` +
        'impostos mais margem passam de 100% do preço. Revise a margem ou as alíquotas.',
    },
  };
}

/**
 * Simula o preço ano a ano, nos anos de PREMISSAS.anos (hoje: 2027 a 2029).
 * @param {object} e entrada (percentuais em decimal)
 * @param {object} p premissas (padrão: config.js)
 */
export function simular(e, p = PREMISSAS) {
  const falta = faltando(e);
  if (falta.length) {
    return {
      ok: false,
      erro: { codigo: 'campo_obrigatorio', campos: falta, mensagem: 'Faltam respostas para calcular.' },
    };
  }

  const iva = usaIva(e);
  const hibrido = e.regime === 'simples' && e.opcaoSimples === 'hibrido';
  const simplesPadrao = e.regime === 'simples' && !hibrido;

  if (iva && e.regimeIbsCbs === 'especifico') {
    return {
      ok: false,
      especifico: true,
      erro: {
        codigo: 'regime_especifico',
        mensagem: 'Regimes específicos têm regras próprias e precisam de análise profissional.',
      },
    };
  }

  const n = (v) => Number(v) || 0;
  const custo = n(e.custo);
  const redutor = iva ? p.redutores[e.regimeIbsCbs] : 0;
  const credIcms = e.regime !== 'simples' && e.tipo === 'produto' ? n(e.creditoIcms) : 0;
  const credPisCofins = e.regime === 'real' ? n(e.creditoPisCofins) : 0;
  const das = n(e.das);
  const issIcms = n(e.issIcms);
  const comCredito = iva ? fracaoComCredito(e) : 0;

  // ---- Hoje
  const custoHoje = custo * (1 - credIcms - credPisCofins);
  const aliqHoje = e.regime === 'simples' ? das : issIcms + n(e.pisCofins);
  let precoHoje;
  let margem;
  if (e.modo === 'preco') {
    precoHoje = n(e.preco);
    margem = (precoHoje - custoHoje - precoHoje * aliqHoje) / precoHoje;
  } else {
    margem = n(e.margem);
    const d = 1 - aliqHoje - margem;
    if (d <= 0) return erroDenominador(null);
    precoHoje = custoHoje / d;
  }

  const hoje = {
    ano: p.anoTeste,
    custo: custoHoje,
    aliquota: aliqHoje,
    preco: precoHoje,
    margem,
    impostos: precoHoje * aliqHoje,
    lucro: precoHoje * margem,
  };

  // ---- Ano a ano
  const anos = [];
  for (const ano of p.anos) {
    const rampa = p.rampa[ano];
    const tr = p.transicao[ano];
    const cbs = tr ? tr.cbs : p.cbsCheia;
    const ibs = tr ? tr.ibs : p.ibsCheio * rampa;
    const t = cbs + ibs;

    if (simplesPadrao) {
      // Mantém o DAS, sem CBS/IBS por fora.
      const d = 1 - das - margem;
      if (d <= 0) return erroDenominador(ano);
      const preco = custo / d;
      anos.push({
        ano, rampa, cbs: 0, ibs: 0, t: 0, redutor: 0,
        issIcms: 0, porDentro: das, custo,
        precoBase: preco, baseIva: 0, cbsValor: 0, ibsValor: 0,
        impostosDentro: preco * das, precoFinal: preco,
        variacao: preco / precoHoje - 1,
        margemMantendoPreco: 1 - das - custo / precoHoje,
      });
      continue;
    }

    const issIcmsAno = hibrido ? 0 : issIcms * (1 - rampa);
    const creditoIva = custo * comCredito * t / (1 + t);
    const custoAno = custo * (1 - credIcms * (1 - rampa)) - creditoIva;
    const porDentro = hibrido
      ? das * (1 - n(e.fracPisCofins) - n(e.fracIcmsIss) * rampa)
      : issIcmsAno;
    const d = 1 - porDentro - margem;
    if (d <= 0) return erroDenominador(ano);

    const precoBase = custoAno / d;
    const baseIva = hibrido ? precoBase : precoBase * (1 - issIcmsAno);
    const cbsValor = baseIva * cbs * redutor;
    const ibsValor = baseIva * ibs * redutor;
    const precoFinal = precoBase + cbsValor + ibsValor;

    // Se o preço final ficar igual ao de hoje, qual seria a margem?
    const fator = 1 + (hibrido ? 1 : 1 - issIcmsAno) * t * redutor;
    const pbMantido = precoHoje / fator;
    const margemMantendoPreco = 1 - porDentro - custoAno / pbMantido;

    anos.push({
      ano, rampa, cbs, ibs, t, redutor,
      issIcms: issIcmsAno, porDentro, custo: custoAno, creditoIva,
      precoBase, baseIva, cbsValor, ibsValor,
      impostosDentro: precoBase * porDentro, precoFinal,
      variacao: precoFinal / precoHoje - 1,
      margemMantendoPreco,
    });
  }

  const ultimo = anos[anos.length - 1];
  const v = ultimo.variacao;
  const direcao = v > p.limiarEstavel ? 'subir' : v < -p.limiarEstavel ? 'cair' : 'estavel';

  return {
    ok: true,
    cenario: { iva, hibrido, simplesPadrao, redutor },
    hoje,
    anos,
    conclusao: {
      direcao,
      variacao: v,
      precoHoje,
      precoFinal: ultimo.precoFinal,
      diferenca: ultimo.precoFinal - precoHoje,
      margem,
      margemMantendoPreco: ultimo.margemMantendoPreco,
      // Crédito que um cliente empresa recupera no último ano simulado.
      creditoCliente: ultimo.cbsValor + ultimo.ibsValor,
    },
  };
}

// ===========================================================================
// Respostas que existem na vida real
// ===========================================================================
// Nada daqui muda o cálculo: só decide se uma resposta pode entrar nele.
const fmt = (x, d = 2) => x.toLocaleString('pt-BR', { maximumFractionDigits: d });
const pc = (x) => `${fmt(x * 100)}%`;
const rs = (x) => x.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const FALE = ' Casos fora do comum, como produto monofásico, substituição tributária ou exportação, precisam de análise: fale com a Pretorian.';
const EPS = 1e-9;

/** Menor e maior valor possíveis de um campo, dado o que já foi respondido. */
export function limitesDoCampo(campo, e = {}) {
  const base = LIMITES[campo] ? [...LIMITES[campo]] : [-Infinity, Infinity];
  const fat = FATURAMENTO[e.faturamento];
  if ((campo === 'custo' || campo === 'preco') && fat) base[1] = Math.min(base[1], fat.teto);
  if (campo === 'das') {
    const faixa = DAS_FAIXA[e.tipo]?.[e.faturamento];
    if (faixa) return [...faixa];
  }
  if (campo === 'fracIcmsIss' && e.tipo === 'produto') base[1] = 0.35;
  if (campo === 'issIcms') {
    if (e.tipo === 'servico') return e.setor === 'outroServico' ? [0.02, 0.25] : [0.02, 0.05];
    if (e.tipo === 'produto') return [e.setor === 'alimentos' ? 0 : 0.04, 0.25];
  }
  if (campo === 'pisCofins' && e.regime === 'presumido') return [0.0365, 0.0365];
  return base;
}

const AVISOS = {
  custo: (v, [min, max], e) => (v < min
    ? `O custo de uma venda precisa ser de pelo menos ${rs(min)}.`
    : `Uma venda típica não passa do faturamento de um mês. Você informou faturamento mensal (${FATURAMENTO[e.faturamento]?.rotulo || 'menor'}) e um custo de ${rs(v)}. Confira o valor ou volte e ajuste o faturamento.`),
  preco: (v, [min, max], e) => (v < min
    ? `O preço de uma venda precisa ser de pelo menos ${rs(min)}.`
    : `Uma venda típica não passa do faturamento de um mês. Você informou faturamento mensal (${FATURAMENTO[e.faturamento]?.rotulo || 'menor'}) e um preço de ${rs(v)}. Confira o valor ou volte e ajuste o faturamento.`),
  margem: (v, [min, max]) => `Depois do custo e dos impostos, sobra na prática entre ${pc(min)} e ${pc(max)} do preço. Informe uma margem nessa faixa.`,
  das: (v, [min, max], e) => `Uma empresa de ${e.tipo === 'produto' ? 'produto' : 'serviço'} no Simples${FATURAMENTO[e.faturamento] ? ` com faturamento mensal (${FATURAMENTO[e.faturamento].rotulo})` : ''} paga de ${pc(min)} a ${pc(max)} de DAS. Confira o percentual no extrato do Simples (PGDAS): é o valor do DAS dividido pelo faturamento do mês.${v < min ? FALE : ''}`,
  fracPisCofins: (v, [min, max]) => `PIS e Cofins chegam a, no máximo, ${pc(max)} do DAS. Confira a divisão no extrato do Simples (PGDAS).`,
  fracIcmsIss: (v, [min, max], e) => `${e.tipo === 'produto' ? 'O ICMS' : 'O ISS'} chega a, no máximo, ${pc(max)} do DAS. Confira a divisão no extrato do Simples (PGDAS).`,
  issIcms: (v, [min, max], e) => (e.tipo === 'servico'
    ? (e.setor === 'outroServico'
      ? `O ISS fica entre 2% e 5%. Só o transporte e a comunicação pagam ICMS, de até ${pc(max)}.`
      : 'O ISS fica entre 2% e 5%, por lei. Está na sua nota fiscal de serviço.')
    : `O ICMS de uma venda fica entre ${pc(min)} e ${pc(max)}.${v < min ? FALE : ''}`),
  pisCofins: (v, [min, max], e) => (e.regime === 'presumido'
    ? `No Lucro Presumido, PIS e Cofins são 3,65% da venda.${FALE}`
    : `No Lucro Real, PIS e Cofins ficam entre ${pc(min)} e ${pc(max)} da venda.${v < min ? FALE : ''}`),
  creditoIcms: (v, [min, max]) => `Você não recupera mais de ${pc(max)} do custo em ICMS: é a maior alíquota do imposto.`,
  creditoPisCofins: (v, [min, max]) => `No Lucro Real, o crédito de PIS e Cofins não passa de ${pc(max)} do custo.`,
  semCreditoSalarios: (v, [min, max]) => `Informe uma parte de ${pc(min)} a ${pc(max)} do custo.`,
  semCreditoSemNota: (v, [min, max]) => `Despesas sem nota fiscal não passam de ${pc(max)} do custo de uma empresa formal. Informe de ${pc(min)} a ${pc(max)}.`,
  semCreditoMei: (v, [min, max]) => `Informe uma parte de ${pc(min)} a ${pc(max)} do custo.`,
  cbsCheia: (v, [min, max]) => `A CBS cheia fica entre ${pc(min)} e ${pc(max)}.`,
  ibsCheio: (v, [min, max]) => `O IBS cheio fica entre ${pc(min)} e ${pc(max)}.`,
};

/** Devolve o aviso se o valor não existe na vida real, ou '' se pode entrar. Percentuais em decimal. */
export function validarResposta(campo, v, e = {}) {
  const lim = limitesDoCampo(campo, e);
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lim[0] - EPS || v > lim[1] + EPS) {
    return (AVISOS[campo] || (() => 'Informe um valor possível.'))(v, lim, e);
  }
  return '';
}

/** Alíquota que a empresa paga hoje sobre o preço, ou null se faltar resposta. */
export function aliquotaHoje(e) {
  if (e.regime === 'simples') return vazio(e.das) ? null : Number(e.das);
  if (vazio(e.issIcms) || vazio(e.pisCofins)) return null;
  return Number(e.issIcms) + Number(e.pisCofins);
}

/** Margem de hoje quando a pessoa informa o preço, ou null se ainda faltar resposta. */
export function margemHoje(e) {
  if (e.modo !== 'preco' || vazio(e.custo) || vazio(e.preco)) return null;
  const aliq = aliquotaHoje(e);
  if (aliq === null) return null;
  let cred = 0;
  if (e.regime !== 'simples' && e.tipo === 'produto') {
    if (vazio(e.creditoIcms)) return null;
    cred += Number(e.creditoIcms);
  }
  if (e.regime === 'real') {
    if (vazio(e.creditoPisCofins)) return null;
    cred += Number(e.creditoPisCofins);
  }
  const preco = Number(e.preco);
  return (preco - Number(e.custo) * (1 - cred) - preco * aliq) / preco;
}

const CAMPOS_NUMERICOS = [
  'custo', 'preco', 'margem', 'das', 'fracPisCofins', 'fracIcmsIss', 'issIcms', 'pisCofins',
  'creditoIcms', 'creditoPisCofins', 'semCreditoSalarios', 'semCreditoSemNota', 'semCreditoMei',
];

/**
 * Confere as respostas entre si e uma a uma. Roda a cada passo, no resultado e no servidor.
 * Só olha o que já foi respondido. Devolve o primeiro problema, { campo, mensagem }, ou null.
 */
export function validarCenario(e) {
  if (e.regime === 'simples' && FATURAMENTO[e.faturamento] && !FATURAMENTO[e.faturamento].simples) {
    return {
      campo: 'regime',
      mensagem: `O Simples Nacional vai até R$ 4,8 milhões por ano (R$ 400 mil por mês). Com faturamento mensal (${FATURAMENTO[e.faturamento].rotulo}), a empresa não cabe no Simples. Escolha Lucro Presumido ou Lucro Real, ou volte e corrija o faturamento.`,
    };
  }
  for (const campo of CAMPOS_NUMERICOS) {
    if (vazio(e[campo])) continue;
    if (campo === 'preco' && e.modo !== 'preco') continue;
    if (campo === 'margem' && e.modo !== 'margem') continue;
    const mensagem = validarResposta(campo, Number(e[campo]), e);
    if (mensagem) return { campo, mensagem };
  }
  if (!vazio(e.fracPisCofins) && !vazio(e.fracIcmsIss) && Number(e.fracPisCofins) + Number(e.fracIcmsIss) > LIMITES.somaFracoes + EPS) {
    return { campo: 'fracIcmsIss', mensagem: `Juntas, as duas partes chegam a, no máximo, ${pc(LIMITES.somaFracoes)} do DAS: o resto é imposto de renda, CSLL e INSS. Confira no extrato do Simples (PGDAS).` };
  }
  if (e.modo === 'preco' && !vazio(e.custo) && !vazio(e.preco) && Number(e.preco) < Number(e.custo)) {
    return { campo: 'preco', mensagem: `O preço (${rs(Number(e.preco))}) está abaixo do custo (${rs(Number(e.custo))}): a venda daria prejuízo. Confira os dois valores.` };
  }
  const m = margemHoje(e);
  if (m !== null) {
    const [, max] = LIMITES.margem;
    if (m < -EPS) return { campo: 'preco', mensagem: `Com esse custo, esse preço e esses impostos, a venda daria prejuízo (margem de ${pc(m)}). Revise o custo, o preço ou as alíquotas.` };
    if (m > max + EPS) return { campo: 'preco', mensagem: `Com esse custo, esse preço e esses impostos, a margem seria de ${pc(m)}, acima do que uma venda costuma ter (até ${pc(max)}). Revise o custo e o preço.` };
  }
  if (e.modo === 'margem' && !vazio(e.margem)) {
    const aliq = aliquotaHoje(e);
    if (aliq !== null && 1 - aliq - Number(e.margem) <= 0) {
      return { campo: 'margem', mensagem: `A margem de ${pc(Number(e.margem))} mais os impostos de ${pc(aliq)} passam de 100% do preço. Reduza a margem.` };
    }
  }
  return null;
}
