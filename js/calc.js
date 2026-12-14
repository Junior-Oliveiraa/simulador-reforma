// Motor de cálculo do simulador. Sem dependência de tela: roda no navegador,
// no servidor e nos testes. Todas as alíquotas vêm de config.js.
import { PREMISSAS } from './config.js';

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
