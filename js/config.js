// ============================================================================
// Simulador da reforma tributária: ÚNICO arquivo de configuração.
// Alíquotas, premissas, valores típicos, prazos e dados do escritório.
// Percentuais em decimal: 0.105 = 10,5%.
// O navegador e o servidor leem este mesmo arquivo.
// ============================================================================

// ---------------------------------------------------------------------------
// Dados do escritório. Troque tudo que está entre colchetes.
// ---------------------------------------------------------------------------
export const ESCRITORIO = {
  nome: 'Pretorian',                         // [NOME] como deve aparecer no site
  cidade: 'Maceió',
  crc: 'CRC-AL 001257/O',                  // ex.: CRC-SP 000000/O-0
  whatsapp: '558299488840',                    // só dígitos, com 55 e DDD: 5511999999999
  politicaPrivacidadeUrl: '[POLÍTICA DE PRIVACIDADE]', // URL completa da política
  diferenciais: [
    'Mais de 21 anos de empresa sólida',
    'A maior empresa de contabilidade de Maceió',
  ],
};

// ---------------------------------------------------------------------------
// Premissas do cálculo
// ---------------------------------------------------------------------------
export const PREMISSAS = {
  versao: '2026-12',
  anoTeste: 2026,               // ano de teste: sem efeito no caixa
  // A simulação vai até 2029: as alíquotas de 2030 em diante ainda não foram definidas.
  anos: [2027, 2028, 2029],

  // Parte da transição já cumprida. ISS/ICMS do ano = alíquota atual x (1 - rampa).
  rampa: { 2027: 0, 2028: 0, 2029: 0.1, 2030: 0.2, 2031: 0.3, 2032: 0.4, 2033: 1 },

  // Alíquotas fixas dos primeiros anos.
  transicao: {
    2027: { cbs: 0.104, ibs: 0.001 },
    2028: { cbs: 0.104, ibs: 0.001 },
  },

  // 2029: ESTIMATIVAS. CBS cheia; IBS cheio x rampa (em 2029 entra 10% do IBS cheio).
  cbsCheia: 0.105,
  ibsCheio: 0.187,

  // Quanto da alíquota a venda paga em cada regime de IBS/CBS.
  redutores: { regular: 1, reducao60: 0.4, reducao30: 0.7 },

  // Variação de preço até este tamanho (para mais ou para menos) conta como "estável".
  limiarEstavel: 0.01,
};

// ---------------------------------------------------------------------------
// Valores típicos usados quando a pessoa responde "não sei".
// Eles aparecem sinalizados no resultado.
// ---------------------------------------------------------------------------
export const TIPICOS = {
  das: { servico: 0.08, produto: 0.06 },
  fracPisCofins: { servico: 0.166, produto: 0.155 },   // parte do DAS que é PIS/Cofins
  fracIcmsIss: { servico: 0.335, produto: 0.34 },      // parte do DAS que é ISS/ICMS
  issIcms: { servico: 0.05, produto: 0.18 },
  pisCofins: { presumido: 0.0365, real: 0.0925 },
  creditoIcms: { produto: 0.12 },                      // % do custo recuperado de ICMS
  creditoPisCofins: { servico: 0.03, produto: 0.0925 },// só Lucro Real
  // Partes do custo SEM crédito de IBS/CBS. O resto (40% num serviço, 90% numa loja) gera crédito.
  semCreditoSalarios: { servico: 0.5, produto: 0.06 },  // salários, encargos e pró-labore
  semCreditoSemNota: { servico: 0.08, produto: 0.03 },  // despesas sem nota fiscal
  semCreditoMei: { servico: 0.02, produto: 0.01 },      // compras de MEI
  margem: 0.15,
};

// Limites aceitos em cada campo (em decimal, exceto R$).
export const LIMITES = {
  custo: [0.01, 1e9],
  preco: [0.01, 1e9],
  margem: [-0.5, 0.9],
  das: [0, 0.33],
  fracPisCofins: [0, 1],
  fracIcmsIss: [0, 1],
  issIcms: [0, 0.35],
  pisCofins: [0, 0.15],
  creditoIcms: [0, 0.35],
  creditoPisCofins: [0, 0.15],
  semCreditoSalarios: [0, 1],
  semCreditoSemNota: [0, 1],
  semCreditoMei: [0, 1],
};

// Regime de IBS/CBS sugerido pelo setor (a pessoa confirma).
export const SUGESTAO_REGIME_SETOR = {
  saude: 'reducao60',
  educacao: 'reducao60',
  regulamentada: 'reducao30',
  bares: 'especifico',
};

// ---------------------------------------------------------------------------
// Prazos
// ---------------------------------------------------------------------------
export const PRAZOS = {
  // Nova opção pelo Simples híbrido. O aviso some depois do fim.
  opcaoHibrido: {
    inicio: '2027-03-01T00:00:00-03:00',
    fim: '2027-03-31T23:59:59-03:00',
    efeito: 'julho de 2027',
  },
};

// ---------------------------------------------------------------------------
// Medição. O Google Tag Manager só carrega depois do consentimento.
// ---------------------------------------------------------------------------
export const RASTREAMENTO = {
  gtmId: '',           // ex.: 'GTM-XXXXXXX'. Vazio = não carrega nada de terceiros.
};
