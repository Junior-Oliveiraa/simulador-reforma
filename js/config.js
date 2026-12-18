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

// Limites do que pode ser digitado. Só passa o que existe na vida real: o resultado
// é tão fiel quanto as respostas. Percentuais em decimal. Quem passar do limite recebe
// um aviso claro e o caminho para falar com o escritório (casos fora do comum).

// Faixas de faturamento mensal. "teto" é o maior valor da faixa: uma venda típica não passa
// do faturamento de um mês. O Simples Nacional vai até R$ 4,8 milhões por ano (R$ 400 mil por mês).
export const FATURAMENTO = {
  ate30: { rotulo: 'até R$ 30 mil', teto: 30_000, simples: true },
  '30a100': { rotulo: 'R$ 30 mil a 100 mil', teto: 100_000, simples: true },
  '100a400': { rotulo: 'R$ 100 mil a 400 mil', teto: 400_000, simples: true },
  '400a1500': { rotulo: 'R$ 400 mil a 1,5 milhão', teto: 1_500_000, simples: false },
  acima1500: { rotulo: 'mais de R$ 1,5 milhão', teto: 50_000_000, simples: false },
};

// Alíquota efetiva do DAS por tipo de empresa e faixa de faturamento (LC 123/2006, Anexos I a V).
// Produto = Anexos I e II. Serviço = Anexos III, IV e V (e I para bares e restaurantes).
// Mínimo: a menor alíquota efetiva da faixa, reduzida pela metade, porque produto monofásico,
// substituição tributária, ISS retido e exportação tiram PIS, Cofins, ICMS ou ISS do DAS.
// Máximo: a maior alíquota efetiva da faixa, com pequena folga (o faturamento é uma média).
// Ex.: produto até R$ 360 mil por ano vai de 4% (Anexo I) a 6,15% (Anexo II).
export const DAS_FAIXA = {
  produto: { ate30: [0.02, 0.07], '30a100': [0.03, 0.10], '100a400': [0.04, 0.16] },
  servico: { ate30: [0.02, 0.175], '30a100': [0.03, 0.20], '100a400': [0.04, 0.20] },
};

export const LIMITES = {
  custo: [1, 50_000_000],                 // R$ por venda típica
  preco: [1, 50_000_000],
  margem: [0.01, 0.70],                   // lucro depois do custo e dos impostos, % do preço
  das: [0.02, 0.20],                      // sem faixa de faturamento conhecida
  fracPisCofins: [0, 0.35],               // parte do DAS que é PIS e Cofins (chega a 34% nas faixas altas)
  fracIcmsIss: [0, 0.45],                 // parte do DAS que é ICMS ou ISS (ISS chega a 44,5% no Anexo IV)
  somaFracoes: 0.70,                      // juntas, no máximo (o resto é IRPJ, CSLL e INSS)
  issIcms: [0.02, 0.25],                  // ISS: 2% a 5% por lei. ICMS: até 25% nos estados.
  pisCofins: [0.0365, 0.0925],            // Presumido: 3,65%. Real: de 3,65% a 9,25%.
  creditoIcms: [0, 0.23],                 // não dá para recuperar mais que a maior alíquota de ICMS
  creditoPisCofins: [0, 0.0925],          // Lucro Real: no máximo 9,25% do custo
  semCreditoSalarios: [0, 1],
  semCreditoSemNota: [0, 0.5],            // empresa formal não tem metade do custo sem nota
  semCreditoMei: [0, 1],
  cbsCheia: [0.05, 0.12],                 // premissas de 2029 em diante (estimativas)
  ibsCheio: [0.10, 0.22],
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
