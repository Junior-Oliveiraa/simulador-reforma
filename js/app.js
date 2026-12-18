import { ESCRITORIO, PREMISSAS, TIPICOS, FATURAMENTO, SUGESTAO_REGIME_SETOR, PRAZOS, RASTREAMENTO } from './config.js';
import { simular, usaIva, validarResposta, validarCenario } from './calc.js';

// Último ano simulado (hoje, 2029). Os textos acompanham config.js.
const ANO_FIM = PREMISSAS.anos[PREMISSAS.anos.length - 1];

// =========================================================================
// Utilidades
// =========================================================================
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => fmtBRL.format(v);
const pct = (v, casas = 1) => `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
const pctSinal = (v) => `${v >= 0.0005 ? '+' : v <= -0.0005 ? '−' : ''}${pct(Math.abs(v))}`; // sem sinal quando arredonda para 0,0%
const numInput = (v, casas = 2) => (v === undefined || v === null || v === '' ? '' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: casas }));
const semMovimento = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function lerNumero(texto) {
  if (typeof texto !== 'string') return NaN;
  let s = texto.replace(/[R$\s%]/g, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // 2.000 = dois mil
  return /^-?\d*\.?\d+$/.test(s) ? Number(s) : NaN;
}

// =========================================================================
// Medição: sem nome, e-mail, telefone ou CNPJ nos eventos.
// =========================================================================
const EVENTO_OK = new Set(['etapa', 'indice', 'regime', 'direcao', 'local', 'tipo']);
function medir(evento, dados = {}) {
  const limpo = {};
  for (const [k, v] of Object.entries(dados)) if (EVENTO_OK.has(k)) limpo[k] = v;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event: evento, ...limpo });
}

// =========================================================================
// UTMs (primeira origem da sessão)
// =========================================================================
const UTM_CAMPOS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];
function guardarUtm() {
  const q = new URLSearchParams(location.search);
  const achou = Object.fromEntries(UTM_CAMPOS.filter((c) => q.get(c)).map((c) => [c, q.get(c).slice(0, 200)]));
  if (Object.keys(achou).length && !sessionStorage.getItem('pretorian_utm')) {
    sessionStorage.setItem('pretorian_utm', JSON.stringify(achou));
  }
}
const lerUtm = () => { try { return JSON.parse(sessionStorage.getItem('pretorian_utm')) || {}; } catch { return {}; } };

// =========================================================================
// Estado
// =========================================================================
const CHAVE = 'pretorian_sim_v1';
let estado = carregar();
function novoEstado() { return { respostas: {}, tipicos: [], indice: 0, fase: 'perguntas', iniciado: false, premissas: null }; }
function carregar() {
  try { return { ...novoEstado(), ...JSON.parse(sessionStorage.getItem(CHAVE)) }; } catch { return novoEstado(); }
}
function salvar() { try { sessionStorage.setItem(CHAVE, JSON.stringify(estado)); } catch { /* modo privado */ } }
const R = () => estado.respostas;
const marcarTipico = (campo, sim) => {
  const s = new Set(estado.tipicos);
  if (sim) s.add(campo); else s.delete(campo);
  estado.tipicos = [...s];
};
const premissasAtuais = () => ({ ...PREMISSAS, ...(estado.premissas || {}) });

// =========================================================================
// Perguntas
// =========================================================================
const op = (valor, rotulo, desc = '') => ({ valor, rotulo, desc });
const ehSimples = (r) => r.regime === 'simples';
const ehLucro = (r) => r.regime === 'presumido' || r.regime === 'real';
const ehEspecifico = (r) => usaIva(r) && r.regimeIbsCbs === 'especifico';
const NOME_REGIME = { simples: 'Simples Nacional', presumido: 'Lucro Presumido', real: 'Lucro Real' };
const NOME_IBS = { regular: 'alíquota cheia', reducao60: 'redução de 60%', reducao30: 'redução de 30%', especifico: 'regime específico' };

const SETORES = {
  servico: [
    op('saude', 'Saúde', 'Clínica, consultório, laboratório'),
    op('educacao', 'Educação', 'Escola, curso, treinamento'),
    op('regulamentada', 'Profissão regulamentada', 'Advocacia, engenharia, contabilidade, arquitetura'),
    op('tecnologia', 'Tecnologia, marketing ou agência'),
    op('bares', 'Bares, restaurantes ou hotelaria'),
    op('outroServico', 'Outro serviço', 'Manutenção, limpeza, transporte, beleza…'),
  ],
  produto: [
    op('varejo', 'Varejo', 'Loja física ou e-commerce'),
    op('atacado', 'Atacado ou distribuição'),
    op('alimentos', 'Alimentos e bebidas'),
    op('industria', 'Indústria'),
    op('construcao', 'Materiais de construção'),
    op('outroComercio', 'Outro comércio'),
  ],
};
const ROTULO = {
  faturamento: Object.fromEntries(Object.entries(FATURAMENTO).map(([k, f]) => [k, f.rotulo])),
};
// Em qual pergunta cada campo é respondido: para levar a pessoa de volta ao que precisa mudar.
const PASSO_DO_CAMPO = {
  regime: 'regime', custo: 'custo', preco: 'precoMargem', margem: 'precoMargem', das: 'das', fracPisCofins: 'fracoes', fracIcmsIss: 'fracoes',
  issIcms: 'issIcms', pisCofins: 'pisCofins', creditoIcms: 'creditos', creditoPisCofins: 'creditos',
  semCreditoSalarios: 'semCredito', semCreditoSemNota: 'semCredito', semCreditoMei: 'semCredito',
};

const PASSOS = [
  {
    id: 'tipo', tipo: 'opcoes', titulo: 'O que sua empresa mais vende?',
    ajuda: 'Se vende os dois, escolha o que traz mais faturamento.',
    opcoes: () => [op('servico', 'Serviço', 'Consultoria, saúde, manutenção, agência, escola…'), op('produto', 'Produto', 'Loja, distribuidora, e-commerce, indústria…')],
  },
  {
    id: 'setor', tipo: 'opcoes', titulo: 'Qual é o seu setor?',
    ajuda: 'Alguns setores pagam menos na regra nova. Isso ajuda a acertar a conta.',
    opcoes: (r) => SETORES[r.tipo] || SETORES.servico,
  },
  {
    id: 'faturamento', tipo: 'opcoes', titulo: 'Quanto sua empresa fatura por mês, em média?',
    ajuda: 'Uma faixa aproximada basta.',
    opcoes: () => Object.entries(ROTULO.faturamento).map(([v, t]) => op(v, t.charAt(0).toUpperCase() + t.slice(1))),
  },
  {
    id: 'clientes', tipo: 'opcoes', titulo: 'Para quem você vende mais?',
    ajuda: 'Na regra nova, uma empresa que compra de você pode abater o imposto que paga. O consumidor final não abate.',
    opcoes: () => [op('empresas', 'Para outras empresas'), op('consumidor', 'Para o consumidor final'), op('meio', 'Meio a meio')],
  },
  {
    id: 'regime', tipo: 'opcoes', titulo: 'Em qual regime de impostos sua empresa está hoje?',
    ajuda: 'Seu contador sabe. Também aparece no portal do Simples Nacional, para quem está nele.',
    opcoes: () => [
      op('simples', 'Simples Nacional', 'Paga uma guia única, o DAS'),
      op('presumido', 'Lucro Presumido', 'Imposto de renda sobre um lucro estimado'),
      op('real', 'Lucro Real', 'Imposto de renda sobre o lucro apurado'),
      op('naoSei', 'Não sei'),
    ],
    validar: (v, r) => (v === 'simples' ? validarCenario({ ...r, regime: 'simples' })?.mensagem || '' : ''),
    aoEscolher(v, r) {
      if (v === 'naoSei') {
        r.regime = ['400a1500', 'acima1500'].includes(r.faturamento) ? 'presumido' : 'simples';
        r.regimeAssumido = true;
        return true;
      }
      r.regimeAssumido = false;
      return false;
    },
    valorAtual: (r) => (r.regimeAssumido ? 'naoSei' : r.regime),
  },
  {
    id: 'opcaoSimples', tipo: 'opcoes', mostrar: ehSimples,
    titulo: 'No Simples, como você quer pagar a CBS e o IBS?',
    ajuda: 'A partir de 2027 o Simples tem duas formas. Se ainda não decidiu, escolha "Não sei" e simulamos o padrão.',
    opcoes: () => [
      op('padrao', 'Dentro do DAS, como hoje', 'O jeito mais simples. Seu cliente empresa abate pouco imposto.'),
      op('hibrido', 'Por fora do DAS (híbrido)', 'Seu cliente empresa abate o imposto. Sua carga pode subir.'),
      op('naoSei', 'Não sei'),
    ],
    aoEscolher(v, r) { if (v === 'naoSei') { r.opcaoSimples = 'padrao'; return true; } return false; },
    valorAtual: (r) => (estado.tipicos.includes('opcaoSimples') ? 'naoSei' : r.opcaoSimples),
  },
  {
    id: 'regimeIbsCbs', tipo: 'opcoes', mostrar: (r) => usaIva(r),
    titulo: 'Sua atividade tem desconto na alíquota nova?',
    ajuda: (r) => {
      const s = SUGESTAO_REGIME_SETOR[r.setor];
      const base = 'A lei dá redução para alguns setores e regras próprias para outros.';
      return s ? `${base} Pelo seu setor, o mais provável é: ${NOME_IBS[s]}.` : base;
    },
    opcoes: () => [
      op('regular', 'Não, alíquota cheia', 'A maioria das empresas'),
      op('reducao60', 'Redução de 60%', 'Saúde, educação, alguns alimentos e insumos agropecuários'),
      op('reducao30', 'Redução de 30%', 'Profissões regulamentadas: advocacia, engenharia, contabilidade…'),
      op('especifico', 'Regime específico', 'Bares e restaurantes, hotelaria, combustíveis, imóveis, planos de saúde…'),
      op('naoSei', 'Não sei'),
    ],
    aoEscolher(v, r) {
      if (v === 'naoSei') { r.regimeIbsCbs = SUGESTAO_REGIME_SETOR[r.setor] || 'regular'; return true; }
      return false;
    },
    valorAtual: (r) => (estado.tipicos.includes('regimeIbsCbs') ? 'naoSei' : r.regimeIbsCbs),
  },
  {
    id: 'custo', tipo: 'numero', campo: 'custo', unidade: 'R$', mostrar: (r) => !ehEspecifico(r),
    titulo: 'Pense numa venda típica. Quanto ela custa para você?',
    ajuda: 'Some o que você gasta para entregar essa venda: mercadoria ou material, mão de obra e frete. Sem os impostos da venda. Não precisa ser exato.',
    exemplo: 'Ex.: 1.200,00',
  },
  {
    id: 'precoMargem', tipo: 'precoMargem', mostrar: (r) => !ehEspecifico(r),
    titulo: 'E quanto você cobra por essa venda?',
    ajuda: 'Informe o preço de hoje ou a margem que você quer ganhar, o que for mais fácil.',
  },
  {
    id: 'das', tipo: 'numero', campo: 'das', unidade: '%', mostrar: ehSimples,
    titulo: 'Qual a alíquota do seu DAS?',
    ajuda: 'É quanto a guia do Simples representa do faturamento. Ex.: R$ 6.000 de DAS sobre R$ 100.000 faturados = 6%. Está no extrato do Simples ou com seu contador.',
    tipico: (r) => TIPICOS.das[r.tipo],
  },
  {
    id: 'fracoes', tipo: 'varios', mostrar: (r) => ehSimples(r) && r.opcaoSimples === 'hibrido',
    titulo: 'Do seu DAS, quanto vai para cada imposto?',
    ajuda: 'O extrato do Simples (PGDAS) mostra essa divisão. Informe em porcentagem do DAS.',
    campos: (r) => [
      { campo: 'fracPisCofins', rotulo: 'PIS e Cofins', tipico: TIPICOS.fracPisCofins[r.tipo] },
      { campo: 'fracIcmsIss', rotulo: r.tipo === 'produto' ? 'ICMS' : 'ISS', tipico: TIPICOS.fracIcmsIss[r.tipo] },
    ],
  },
  {
    id: 'issIcms', tipo: 'numero', campo: 'issIcms', unidade: '%', mostrar: (r) => ehLucro(r) && !ehEspecifico(r),
    titulo: (r) => (r.tipo === 'produto' ? 'Qual a alíquota de ICMS na sua venda?' : 'Qual a alíquota de ISS do seu serviço?'),
    ajuda: (r) => (r.tipo === 'produto'
      ? 'É o ICMS destacado na nota de venda. Dentro do estado costuma ficar entre 17% e 22%.'
      : 'Fica entre 2% e 5%, conforme a cidade e o serviço. Aparece na sua nota fiscal de serviço.'),
    tipico: (r) => TIPICOS.issIcms[r.tipo],
  },
  {
    id: 'pisCofins', tipo: 'numero', campo: 'pisCofins', unidade: '%', mostrar: (r) => ehLucro(r) && !ehEspecifico(r),
    titulo: 'Quanto você paga de PIS e Cofins sobre a venda?',
    ajuda: 'No Lucro Presumido costuma ser 3,65%. No Lucro Real, 9,25%.',
    tipico: (r) => TIPICOS.pisCofins[r.regime],
  },
  {
    id: 'creditos', tipo: 'varios', mostrar: (r) => ehLucro(r) && !ehEspecifico(r) && (r.tipo === 'produto' || r.regime === 'real'),
    titulo: 'Hoje, quanto você recupera de imposto nas compras?',
    ajuda: 'É o imposto da compra que você já abate do imposto da venda. Informe como parte do custo. Ex.: R$ 12 de ICMS recuperado num custo de R$ 100 = 12%.',
    campos: (r) => [
      ...(r.tipo === 'produto' ? [{ campo: 'creditoIcms', rotulo: 'Crédito de ICMS', tipico: TIPICOS.creditoIcms.produto }] : []),
      ...(r.regime === 'real' ? [{ campo: 'creditoPisCofins', rotulo: 'Crédito de PIS e Cofins', tipico: TIPICOS.creditoPisCofins[r.tipo] }] : []),
    ],
    validarJunto: (r) => ((r.creditoIcms || 0) + (r.creditoPisCofins || 0) >= 1 ? 'Os créditos não podem somar 100% do custo.' : ''),
  },
  {
    id: 'semCredito', tipo: 'varios', mostrar: (r) => usaIva(r) && !ehEspecifico(r),
    titulo: 'Quanto do seu custo não gera crédito?',
    ajuda: 'Na regra nova, o imposto pago nas compras vira desconto no seu imposto. Estas despesas não geram esse desconto. Informe cada uma como parte do custo da venda.',
    campos: (r) => [
      { campo: 'semCreditoSalarios', rotulo: 'Salários, encargos e pró-labore', tipico: TIPICOS.semCreditoSalarios[r.tipo] },
      { campo: 'semCreditoSemNota', rotulo: 'Despesas sem nota fiscal', tipico: TIPICOS.semCreditoSemNota[r.tipo] },
      { campo: 'semCreditoMei', rotulo: 'Compras de MEI', tipico: TIPICOS.semCreditoMei[r.tipo] },
    ],
    validarJunto: (r) => (r.semCreditoSalarios + r.semCreditoSemNota + r.semCreditoMei > 1 ? 'Juntas, as três partes não podem passar de 100% do custo.' : ''),
  },
  {
    id: 'funcionarios', tipo: 'opcoes', titulo: 'Quantas pessoas trabalham na empresa?',
    opcoes: () => [op('0', 'Só eu'), op('1a5', '1 a 5'), op('6a20', '6 a 20'), op('21a50', '21 a 50'), op('mais50', 'Mais de 50')],
  },
  {
    id: 'contador', tipo: 'opcoes', titulo: 'Você já tem contador?',
    opcoes: () => [
      op('satisfeito', 'Sim, e estou satisfeito'),
      op('segundaOpiniao', 'Sim, mas quero uma segunda opinião'),
      op('interno', 'Tenho contabilidade interna'),
      op('nao', 'Não tenho'),
    ],
  },
  {
    id: 'preocupacao', tipo: 'opcoes', titulo: 'O que mais te preocupa na reforma?',
    ajuda: 'Última pergunta.',
    opcoes: () => [
      op('preco', 'Ter de subir o preço e perder cliente'),
      op('lucro', 'Lucrar menos'),
      op('regime', 'Escolher o melhor regime'),
      op('caixa', 'Organizar o caixa e as notas'),
      op('entender', 'Entender as regras'),
    ],
  },
];

const valor = (f, r) => (typeof f === 'function' ? f(r) : f);
const visiveis = () => PASSOS.filter((p) => !p.mostrar || p.mostrar(R()));
// Para a contagem: antes de saber o regime, supõe o caminho mais longo comum (o total só diminui).
const visiveisEstimados = () => {
  const r = { tipo: 'servico', regime: 'presumido', opcaoSimples: 'hibrido', regimeIbsCbs: 'regular', ...R() };
  return PASSOS.filter((p) => !p.mostrar || p.mostrar(r));
};

// =========================================================================
// Renderização das perguntas
// =========================================================================
const raiz = () => $('[data-sim]');
let interagiu = false;

function render() {
  salvar();
  if (estado.fase === 'perguntas') renderPergunta();
  else renderResultado();
}

function cabecalho(passo) {
  const lista = visiveisEstimados();
  const pos = Math.max(0, lista.indexOf(passo));
  const total = lista.length;
  const feito = Math.round((pos / total) * 100);
  return `
    <div class="sim-topo">
      ${pos > 0 ? '<button type="button" class="sim-voltar" data-voltar>Voltar</button>' : '<span class="sim-titulo-curto">Simulador da reforma</span>'}
      <span class="sim-contagem">Pergunta ${pos + 1} de ${total}</span>
    </div>
    <div class="sim-barra" role="progressbar" aria-label="Andamento da simulação" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${feito}">
      <span style="width:${Math.max(feito, 3)}%"></span>
    </div>`;
}

let avisoPasso = '';

function renderPergunta() {
  let passo = PASSOS[estado.indice];
  if (!passo || (passo.mostrar && !passo.mostrar(R()))) {
    const prox = proximoIndice(estado.indice - 1);
    if (prox === -1) return concluir();
    estado.indice = prox;
    passo = PASSOS[prox];
  }
  const r = R();
  const titulo = valor(passo.titulo, r);
  const ajuda = valor(passo.ajuda, r);
  let corpo = '';

  if (passo.tipo === 'opcoes') {
    const atual = passo.valorAtual ? passo.valorAtual(r) : r[passo.id];
    const ops = passo.opcoes(r);
    corpo = `<div class="opcoes${ops.length > 4 ? ' opcoes-compactas' : ''}" role="group" aria-labelledby="sim-q">
      ${ops.map((o) => `<button type="button" class="opcao" data-valor="${esc(o.valor)}" aria-pressed="${atual === o.valor}">
        <span class="opcao-rotulo">${esc(o.rotulo)}</span>${o.desc ? `<span class="opcao-desc">${esc(o.desc)}</span>` : ''}
      </button>`).join('')}
    </div>
    <p class="campo-erro" data-erro-opcoes role="alert"></p>`;
  } else if (passo.tipo === 'numero') {
    const tip = passo.tipico ? passo.tipico(r) : null;
    const v = r[passo.campo];
    const mostra = passo.unidade === '%' ? (v === undefined ? '' : numInput(v * 100)) : numInput(v);
    corpo = `<form class="sim-form" data-form novalidate>
      ${campoNumero({ id: passo.campo, unidade: passo.unidade, valor: mostra, rotulo: titulo, exemplo: passo.exemplo, oculto: true })}
      <p class="campo-erro" data-erro-junto aria-live="polite"></p>
      ${acoes(tip !== null && tip !== undefined ? `Não sei (usar ${pct(tip)})` : '')}
    </form>`;
  } else if (passo.tipo === 'varios') {
    const campos = passo.campos(r);
    corpo = `<form class="sim-form" data-form novalidate>
      <div class="campos-lado">
      ${campos.map((c) => campoNumero({ id: c.campo, unidade: '%', valor: r[c.campo] === undefined ? '' : numInput(r[c.campo] * 100), rotulo: c.rotulo })).join('')}
      </div>
      <p class="campo-erro" data-erro-junto aria-live="polite"></p>
      ${acoes(campos.length > 2 ? `Não sei (usar ${campos.map((c) => pct(c.tipico, 0)).join(' + ')}, comuns para o seu tipo de empresa)` : `Não sei (usar ${campos.map((c) => `${c.rotulo} ${pct(c.tipico)}`).join(', ')})`)}
    </form>`;
  } else if (passo.tipo === 'precoMargem') {
    const modo = r.modo || 'preco';
    const v = modo === 'preco' ? numInput(r.preco) : (r.margem === undefined ? '' : numInput(r.margem * 100));
    corpo = `<form class="sim-form" data-form novalidate>
      <fieldset class="alternar">
        <legend class="visualmente-oculto">O que você vai informar</legend>
        <label><input type="radio" name="modo" value="preco" ${modo === 'preco' ? 'checked' : ''}><span>Sei o preço</span></label>
        <label><input type="radio" name="modo" value="margem" ${modo === 'margem' ? 'checked' : ''}><span>Sei a margem</span></label>
      </fieldset>
      <div data-campo-modo>
        ${modo === 'preco'
          ? campoNumero({ id: 'preco', unidade: 'R$', valor: v, rotulo: 'Preço de venda hoje', exemplo: 'Ex.: 1.800,00' })
          : campoNumero({ id: 'margem', unidade: '%', valor: v, rotulo: 'Margem que você quer ganhar, em % do preço' })}
      </div>
      <p class="campo-erro" data-erro-junto aria-live="polite"></p>
      ${acoes(`Não sei (usar margem de ${pct(TIPICOS.margem, 0)})`)}
    </form>`;
  }

  raiz().innerHTML = `${cabecalho(passo)}
    <div class="sim-passo${interagiu && !semMovimento() ? ' entra' : ''}">
      ${avisoPasso ? `<p class="sim-alerta" role="alert">${esc(avisoPasso)}</p>` : ''}
      <h2 class="sim-pergunta" id="sim-q" tabindex="-1">${esc(titulo)}</h2>
      ${ajuda ? `<p class="sim-ajuda">${esc(ajuda)}</p>` : ''}
      ${corpo}
    </div>`;

  avisoPasso = '';
  ligarPergunta(passo);
  if (interagiu) {
    $('#sim-q').focus({ preventScroll: true });
    manterNaTela();
  }
}

function campoNumero({ id, unidade, valor: v, rotulo, exemplo, oculto }) {
  return `<div class="campo campo-num">
    <label for="c-${id}" class="${oculto ? 'visualmente-oculto' : ''}">${esc(rotulo)}</label>
    <div class="entrada entrada-${unidade === '%' ? 'pct' : 'brl'}">
      ${unidade === 'R$' ? '<span class="entrada-un" aria-hidden="true">R$</span>' : ''}
      <input id="c-${id}" name="${id}" inputmode="decimal" autocomplete="off" value="${esc(v)}" ${exemplo ? `placeholder="${esc(exemplo)}"` : ''} aria-describedby="e-${id}">
      ${unidade === '%' ? '<span class="entrada-un" aria-hidden="true">%</span>' : ''}
    </div>
    <p class="campo-erro" id="e-${id}" aria-live="polite"></p>
  </div>`;
}

function acoes(textoNaoSei) {
  return `<div class="sim-acoes">
    <button type="submit" class="botao botao-preto">Continuar</button>
    ${textoNaoSei ? `<button type="button" class="botao-texto" data-nao-sei>${esc(textoNaoSei)}</button>` : ''}
  </div>`;
}

function manterNaTela() {
  const sim = $('#simulador');
  const topo = sim.getBoundingClientRect().top;
  if (topo < 0 || topo > window.innerHeight * 0.5) sim.scrollIntoView({ block: 'start', behavior: semMovimento() ? 'auto' : 'smooth' });
}

function proximoIndice(de) {
  for (let i = de + 1; i < PASSOS.length; i++) if (!PASSOS[i].mostrar || PASSOS[i].mostrar(R())) return i;
  return -1;
}
function anteriorIndice(de) {
  for (let i = de - 1; i >= 0; i--) if (!PASSOS[i].mostrar || PASSOS[i].mostrar(R())) return i;
  return -1;
}

function avancar() {
  interagiu = true;
  const passo = PASSOS[estado.indice];
  medir('sim_etapa', { etapa: passo.id, indice: visiveis().indexOf(passo) + 1 });
  const prox = proximoIndice(estado.indice);
  if (prox === -1) return concluir();
  estado.indice = prox;
  render();
}

function iniciarSeNecessario() {
  if (!estado.iniciado) { estado.iniciado = true; medir('sim_inicio'); }
}

function validarCampo(id, unidade, texto) {
  const n = lerNumero(texto);
  if (!texto.trim()) return { erro: 'Preencha este campo ou use "Não sei".' };
  if (Number.isNaN(n)) return { erro: 'Digite só números, como 12,5.' };
  const v = unidade === '%' ? n / 100 : n;
  const erro = validarResposta(id, v, R());
  return erro ? { erro } : { valor: v };
}

function ligarPergunta(passo) {
  const el = raiz();
  const voltar = $('[data-voltar]', el);
  if (voltar) voltar.addEventListener('click', () => {
    interagiu = true;
    const ant = anteriorIndice(estado.indice);
    if (ant >= 0) { estado.indice = ant; render(); }
  });

  if (passo.tipo === 'opcoes') {
    $$('.opcao', el).forEach((b) => b.addEventListener('click', () => {
      iniciarSeNecessario();
      const v = b.dataset.valor;
      const r = R();
      const avisoOpcao = passo.validar ? passo.validar(v, r) : '';
      const areaAviso = $('[data-erro-opcoes]', el);
      if (areaAviso) areaAviso.textContent = avisoOpcao;
      if (avisoOpcao) return;
      $$('.opcao', el).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      let tipico = false;
      if (passo.aoEscolher) tipico = passo.aoEscolher(v, r);
      if (!passo.aoEscolher || !tipico) {
        if (passo.id !== 'regime') r[passo.id] = v;
        else r.regime = v;
      }
      marcarTipico(passo.id, tipico);
      if (passo.id === 'tipo') { r.creditoIcms = v === 'servico' ? 0 : r.creditoIcms; }
      setTimeout(avancar, semMovimento() ? 0 : 180);
    }));
    return;
  }

  const form = $('[data-form]', el);
  const naoSei = $('[data-nao-sei]', el);

  if (passo.tipo === 'precoMargem') {
    $$('input[name="modo"]', form).forEach((rd) => rd.addEventListener('change', () => {
      R().modo = rd.value;
      $('[data-campo-modo]', form).innerHTML = rd.value === 'preco'
        ? campoNumero({ id: 'preco', unidade: 'R$', valor: numInput(R().preco), rotulo: 'Preço de venda hoje', exemplo: 'Ex.: 1.800,00' })
        : campoNumero({ id: 'margem', unidade: '%', valor: R().margem === undefined ? '' : numInput(R().margem * 100), rotulo: 'Margem que você quer ganhar, em % do preço' });
      $('[data-campo-modo] input', form).focus();
    }));
  }

  if (naoSei) naoSei.addEventListener('click', () => {
    iniciarSeNecessario();
    const r = R();
    // Os valores típicos também passam pela conferência: o que não bate com as respostas não entra.
    const proposta = {};
    if (passo.tipo === 'numero') proposta[passo.campo] = passo.tipico(r);
    if (passo.tipo === 'varios') passo.campos(r).forEach((c) => { proposta[c.campo] = c.tipico; });
    if (passo.tipo === 'precoMargem') { proposta.modo = 'margem'; proposta.margem = TIPICOS.margem; }
    const prob = validarCenario({ ...r, ...proposta });
    if (prob) { $('[data-erro-junto]', form).textContent = prob.mensagem; return; }
    Object.assign(r, proposta);
    Object.keys(proposta).filter((k) => k !== 'modo').forEach((k) => marcarTipico(k, true));
    avancar();
  });

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    iniciarSeNecessario();
    const r = R();
    const novos = {};
    let ok = true;
    const campos = passo.tipo === 'numero' ? [{ campo: passo.campo, unidade: passo.unidade }]
      : passo.tipo === 'varios' ? passo.campos(r).map((c) => ({ campo: c.campo, unidade: '%' }))
        : [{ campo: (r.modo || 'preco') === 'preco' ? 'preco' : 'margem', unidade: (r.modo || 'preco') === 'preco' ? 'R$' : '%' }];
    for (const c of campos) {
      const input = $(`#c-${c.campo}`, form);
      const res = validarCampo(c.campo, c.unidade, input.value);
      const erroEl = $(`#e-${c.campo}`, form);
      erroEl.textContent = res.erro || '';
      input.setAttribute('aria-invalid', res.erro ? 'true' : 'false');
      if (res.erro) { if (ok) input.focus(); ok = false; } else novos[c.campo] = res.valor;
    }
    if (!ok) return;
    const juntoEl = $('[data-erro-junto]', form);
    if (passo.validarJunto) {
      const msg = passo.validarJunto({ ...r, ...novos });
      juntoEl.textContent = msg;
      if (msg) return;
    }
    // As respostas também precisam fazer sentido juntas (preço acima do custo, margem possível, Simples até R$ 4,8 mi).
    const prob = validarCenario({ ...r, ...(passo.tipo === 'precoMargem' ? { modo: r.modo || 'preco' } : {}), ...novos });
    juntoEl.textContent = prob ? prob.mensagem : '';
    if (prob) return;
    if (passo.tipo === 'precoMargem') {
      r.modo = r.modo || 'preco';
      if (r.modo === 'preco' && novos.preco !== undefined && r.custo && novos.preco <= 0) return;
      marcarTipico('margem', false);
    }
    for (const [k, v] of Object.entries(novos)) { r[k] = v; marcarTipico(k, false); }
    avancar();
  });
}

// =========================================================================
// Resultado: fica guardado até a pessoa enviar o cadastro
// =========================================================================
function concluir() {
  const prob = validarCenario(R());
  if (prob) {
    // Resposta salva que não existe na vida real (ou ficou incoerente depois de voltar): leva a pessoa até ela.
    const i = PASSOS.findIndex((p) => p.id === (PASSO_DO_CAMPO[prob.campo] || prob.campo));
    if (i >= 0) {
      estado.fase = 'perguntas';
      estado.indice = i;
      avisoPasso = prob.mensagem;
      return render();
    }
  }
  estado.fase = 'resultado';
  const res = simular(R(), premissasAtuais());
  medir('sim_conclusao', { regime: R().regime, direcao: res.ok ? res.conclusao.direcao : (res.especifico ? 'especifico' : 'erro') });
  render();
  if (interagiu) { $('#sim-r')?.focus({ preventScroll: true }); manterNaTela(); }
}

const NOME_CAMPO = {
  regime: 'regime de impostos', opcaoSimples: 'forma de pagar no Simples', regimeIbsCbs: 'desconto na alíquota nova',
  margem: 'margem', das: 'alíquota do DAS', fracPisCofins: 'parte do DAS de PIS e Cofins', fracIcmsIss: 'parte do DAS de ICMS ou ISS',
  issIcms: 'ISS ou ICMS', pisCofins: 'PIS e Cofins', creditoIcms: 'crédito de ICMS', creditoPisCofins: 'crédito de PIS e Cofins', comCredito: 'custo com crédito', semCreditoSalarios: 'salários no custo', semCreditoSemNota: 'despesas sem nota', semCreditoMei: 'compras de MEI',
};
function tipicosVisiveis() {
  const r = R();
  const campos = new Set(visiveis().flatMap((p) => (p.campo ? [p.campo] : p.campos ? p.campos(r).map((c) => c.campo) : [p.id])));
  campos.add('margem');
  return estado.tipicos.filter((t) => campos.has(t) && NOME_CAMPO[t] && !(t === 'margem' && r.modo === 'preco'));
}

function avisoTipicos() {
  const t = tipicosVisiveis();
  if (!t.length) return '';
  const imp = R().tipo === 'produto' ? 'ICMS' : 'ISS';
  const nome = (x) => (x === 'fracIcmsIss' ? `parte do DAS de ${imp}` : x === 'issIcms' ? imp : NOME_CAMPO[x]);
  return `<p class="res-tipicos">Usamos valores comuns em: ${t.map(nome).join(', ')}. Com os seus números reais, o resultado pode mudar.</p>`;
}

function renderResultado() {
  const res = simular(R(), premissasAtuais());
  const el = raiz();
  const r = R();

  if (estado.fase === 'relatorio' && res.ok) {
    el.innerHTML = `${blocoConclusao(res)}
      <div class="sim-acoes sim-acoes-resultado">
        <a class="botao botao-preto" href="#relatorio">Ver relatório completo</a>
        <button type="button" class="botao-texto" data-refazer>Fazer outra simulação</button>
      </div>`;
    $('[data-refazer]', el).addEventListener('click', refazer);
    renderRelatorio(res);
    animarConclusao(res);
    return;
  }

  if (estado.fase === 'relatorio') {
    el.innerHTML = `<div class="sim-concluido">
      <h2 class="sim-pergunta" id="sim-r" tabindex="-1">Seu relatório está liberado.</h2>
      <p class="sim-ajuda">${res.especifico ? 'Recebemos seus dados. Um contador vai analisar o seu caso.' : 'Ele está logo abaixo, com o ano a ano e os próximos passos.'}</p>
      <div class="sim-acoes">
        ${res.especifico ? '' : '<a class="botao botao-preto" href="#relatorio">Ver relatório</a>'}
        <button type="button" class="botao-texto" data-refazer>Fazer outra simulação</button>
      </div>
    </div>`;
    $('[data-refazer]', el).addEventListener('click', refazer);
    renderRelatorio(res);
    return;
  }

  let topo;
  if (res.especifico) {
    topo = `<div class="resultado resultado-neutro">
      <h2 class="res-rotulo" id="sim-r" tabindex="-1">Seu setor segue regras próprias</h2>
      <p class="res-frase">O simulador não calcula regimes específicos, porque as regras mudam muito de um setor para outro. Deixe seu contato e um contador da ${esc(ESCRITORIO.nome)} faz essa conta com você.</p>
    </div>`;
  } else if (!res.ok) {
    el.innerHTML = `<div class="resultado resultado-neutro">
      <h2 class="res-rotulo" id="sim-r" tabindex="-1">A conta não fecha com esses números</h2>
      <p class="res-frase">${esc(res.erro.mensagem)}</p>
      <div class="sim-acoes"><button type="button" class="botao botao-preto" data-revisar>Revisar preço e margem</button></div>
    </div>`;
    $('[data-revisar]', el).addEventListener('click', () => irPara('precoMargem'));
    return;
  } else {
    // Nenhum número antes do cadastro: só avisa que a conta está pronta.
    topo = `<div class="resultado resultado-neutro">
      <h2 class="res-rotulo" id="sim-r" tabindex="-1">Sua simulação está pronta</h2>
      <p class="res-frase">Preencha seus dados abaixo para ver o resultado: se o seu preço sobe, cai ou fica estável até ${ANO_FIM}, e quanto.</p>
      <p class="res-ressalva">Estimativa com as regras aprovadas. Não substitui análise profissional.</p>
    </div>`;
  }

  el.innerHTML = `${topo}
    <div class="desbloquear">
      <h3>${res.especifico ? 'Peça a análise do seu caso' : 'Veja o seu resultado'}</h3>
      ${res.especifico ? '' : `<ul class="lista-relatorio">
        <li>Quanto o seu preço muda até ${ANO_FIM}</li>
        <li>O preço ano a ano, de 2027 a ${ANO_FIM}</li>
        <li>Quanto vai para cada imposto, hoje e em ${ANO_FIM}</li>
        <li>O que fazer agora na sua empresa</li>
      </ul>`}
      ${formLead(res.especifico ? 'Pedir análise do meu caso' : 'Ver meu resultado')}
    </div>
    <button type="button" class="botao-texto botao-ajustar" data-ajustar>Voltar e ajustar respostas</button>`;

  $('[data-ajustar]', el).addEventListener('click', () => irPara(res.especifico ? 'regimeIbsCbs' : 'custo'));
  ligarForm(res);
}

function irPara(id) {
  interagiu = true;
  estado.fase = 'perguntas';
  estado.indice = PASSOS.findIndex((p) => p.id === id);
  render();
}

function refazer() {
  const iniciado = estado.iniciado;
  estado = novoEstado();
  estado.iniciado = iniciado;
  interagiu = true;
  $('#relatorio')?.remove();
  render();
  $('#simulador').scrollIntoView({ block: 'start' });
}

function fraseConclusao(res) {
  const c = res.conclusao;
  const r = R();
  const m = r.modo === 'preco' ? `sua margem atual de ${pct(c.margem)}` : `sua margem de ${pct(c.margem)}`;
  if (c.direcao === 'subir') return { frase: `Para manter ${m}, seu preço precisa subir cerca de`, chip: 'Preço sobe' };
  if (c.direcao === 'cair') return { frase: `Mantendo ${m}, seu preço pode cair cerca de`, chip: 'Preço pode cair' };
  return { frase: `Seu preço fica praticamente estável até ${ANO_FIM}. A variação estimada é de`, chip: 'Preço estável' };
}

function blocoConclusao(res) {
  const c = res.conclusao;
  const r = R();
  const { frase, chip } = fraseConclusao(res);
  const a27 = res.anos[0];
  const vals = [0, ...res.anos.map((a) => a.variacao)];
  const maxAbs = Math.max(...vals.map(Math.abs), 0.08);
  const extra = [];
  if (Math.abs(a27.variacao) >= 0.001 && c.direcao !== 'estavel') extra.push(`Em 2027 a diferença já é de ${pctSinal(a27.variacao)}.`);
  if (res.hoje.margem < 0) extra.push('Pelos números informados, essa venda hoje não cobre o custo e os impostos.');
  if (r.regime === 'simples' && ['400a1500', 'acima1500'].includes(r.faturamento)) extra.push('Pelo faturamento informado, a empresa passaria do limite do Simples, que é de R$ 4,8 milhões por ano (cerca de R$ 400 mil por mês). Confirme o seu regime com um contador: o resultado pode mudar.');
  else if (r.regime === 'simples' && r.faturamento === '100a400') extra.push('Se a receita passar de R$ 3,6 milhões por ano (cerca de R$ 300 mil por mês), o IBS deixa de ir no DAS e passa a ser pago por fora. Isso muda o resultado.');
  if (res.cenario.simplesPadrao && r.clientes !== 'consumidor') extra.push('Você vende para empresas: no Simples padrão, seu cliente abate pouco imposto. O relatório mostra o que avaliar.');

  return `<div class="resultado" data-direcao="${c.direcao}">
    <div class="res-cabeca">
      <h2 class="res-rotulo" id="sim-r" tabindex="-1">Resultado principal</h2>
      <span class="res-chip">${chip}</span>
    </div>
    <p class="res-frase">${esc(frase)}</p>
    <p class="res-numero" data-numero="${c.variacao}">${pctSinal(c.variacao)}</p>
    <p class="res-precos">De <strong>${brl(c.precoHoje)}</strong> hoje para <strong>${brl(c.precoFinal)}</strong> em ${ANO_FIM}, numa venda típica.</p>
    <div class="regua" aria-hidden="true">
      ${vals.map((v, i) => `<span class="regua-ano"><span class="regua-barra" style="--h:${(Math.abs(v) / maxAbs) * 100}%" data-neg="${v < 0}"></span><span class="regua-rotulo">${i === 0 ? 'hoje' : String(res.anos[i - 1].ano).slice(2)}</span></span>`).join('')}
    </div>
    ${extra.map((t) => `<p class="res-extra">${esc(t)}</p>`).join('')}
    ${avisoTipicos()}
    <p class="res-ressalva">Estimativa com as regras aprovadas. Não substitui análise profissional.</p>
  </div>`;
}

function animarConclusao(res) {
  const n = $('.res-numero');
  const regua = $('.regua');
  if (!n || semMovimento() || !interagiu) { regua?.classList.add('pronta'); return; }
  const alvo = res.conclusao.variacao;
  const t0 = performance.now();
  const dur = 900;
  const passo = (t) => {
    const k = Math.min(1, (t - t0) / dur);
    const e = 1 - (1 - k) ** 3;
    n.textContent = pctSinal(alvo * e);
    if (k < 1) requestAnimationFrame(passo); else n.textContent = pctSinal(alvo);
  };
  requestAnimationFrame(passo);
  requestAnimationFrame(() => regua.classList.add('pronta'));
  setTimeout(() => { n.textContent = pctSinal(alvo); regua.classList.add('pronta'); }, dur + 150);
}

// =========================================================================
// Cadastro
// =========================================================================
const linkPolitica = () => (/^https?:\/\//.test(ESCRITORIO.politicaPrivacidadeUrl) ? ESCRITORIO.politicaPrivacidadeUrl : '#');
let inicioForm = 0;

function formLead(rotuloBotao) {
  return `<form class="lead" data-lead novalidate>
    <div class="campo"><label for="l-nome">Nome</label><input id="l-nome" name="nome" autocomplete="name" maxlength="80" aria-describedby="le-nome"><p class="campo-erro" id="le-nome" aria-live="polite"></p></div>
    <div class="campo"><label for="l-whatsapp">WhatsApp com DDD</label><div class="entrada entrada-ddi"><span class="entrada-un" aria-hidden="true">+55</span><input id="l-whatsapp" name="whatsapp" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="(00) 00000-0000" aria-describedby="le-whatsapp"></div><p class="campo-erro" id="le-whatsapp" aria-live="polite"></p></div>
    <div class="campo"><label for="l-email">E-mail</label><input id="l-email" name="email" type="email" autocomplete="email" maxlength="120" aria-describedby="le-email"><p class="campo-erro" id="le-email" aria-live="polite"></p></div>
    <div class="campo"><label for="l-cnpj">CNPJ <span class="opcional">(opcional)</span></label><input id="l-cnpj" name="cnpj" inputmode="numeric" autocomplete="off" placeholder="00.000.000/0000-00" aria-describedby="le-cnpj"><p class="campo-erro" id="le-cnpj" aria-live="polite"></p></div>
    <div class="campo-isca" aria-hidden="true"><label for="l-x9">Deixe em branco</label><input id="l-x9" name="x9" tabindex="-1" autocomplete="off" data-1p-ignore data-lpignore="true" data-bwignore></div>
    <p class="aviso-dados">Ao enviar, você autoriza a ${esc(ESCRITORIO.nome)} a entrar em contato por WhatsApp, e-mail ou telefone e a enviar comunicações comerciais sobre os seus serviços. Recebemos seu nome, WhatsApp, e-mail, CNPJ (se informado), suas respostas e o resultado, e usamos esses dados para mostrar o resultado e o relatório, registrar sua simulação e fazer esse contato. Você pode pedir para não receber mais a qualquer momento. <a href="${esc(linkPolitica())}" target="_blank" rel="noopener">Política de Privacidade</a></p>
    <button class="botao botao-preto botao-largo" type="submit">${esc(rotuloBotao)}</button>
    <p class="envio-erro" data-envio-erro role="alert"></p>
  </form>`;
}

// O +55 fica fixo ao lado do campo. Aceita o número com ou sem o código do país:
// "+55 82 99999-0000", "5582999990000" e "82 99999-0000" viram "(82) 99999-0000".
const mascaraFone = (v) => {
  let d = v.replace(/\D/g, '');
  // Quem digita "+55" tecla a tecla: espera o código completo e então o descarta.
  if (/^\s*\+/.test(v) && d.length < 2 && '55'.startsWith(d)) return v.trim();
  if (/^\s*\+\s*5\s*5/.test(v) || (d.length > 11 && d.startsWith('55'))) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};
const mascaraCnpj = (v) => {
  const d = v.replace(/\D/g, '').slice(0, 14);
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
};

function ligarForm(res) {
  const form = $('[data-lead]');
  inicioForm = Date.now();
  const fone = $('#l-whatsapp', form);
  const cnpj = $('#l-cnpj', form);
  fone.addEventListener('input', () => { fone.value = mascaraFone(fone.value); });
  cnpj.addEventListener('input', () => { cnpj.value = mascaraCnpj(cnpj.value); });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const dados = Object.fromEntries(new FormData(form));
    const erros = {};
    let fd = (dados.whatsapp || '').replace(/\D/g, '');
    if (fd.length >= 12 && fd.startsWith('55')) fd = fd.slice(2);
    if ((dados.nome || '').trim().length < 2) erros.nome = 'Informe seu nome.';
    if (fd.length < 10 || fd.length > 11) erros.whatsapp = 'Informe o WhatsApp com DDD.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((dados.email || '').trim())) erros.email = 'Informe um e-mail válido.';
    const cd = (dados.cnpj || '').replace(/\D/g, '');
    if (cd && cd.length !== 14) erros.cnpj = 'O CNPJ tem 14 números. Confira ou deixe vazio.';
    mostrarErros(form, erros);
    if (Object.keys(erros).length) return;

    const botao = $('button[type="submit"]', form);
    const msgErro = $('[data-envio-erro]', form);
    const rotulo = botao.textContent;
    botao.disabled = true;
    botao.textContent = 'Enviando…';
    msgErro.textContent = '';

    const respostas = { ...R(), tipicos: tipicosVisiveis() };
    try {
      const resp = await fetch('/api/lead', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          lead: { nome: dados.nome, whatsapp: dados.whatsapp, email: dados.email, cnpj: dados.cnpj, autorizaContatoComercial: true },
          respostas,
          utm: lerUtm(),
          pagina: location.origin + location.pathname,
          site: dados.x9,
          tempoMs: Date.now() - inicioForm,
        }),
      });
      const corpo = await resp.json().catch(() => ({}));
      if (!resp.ok || !corpo.ok) {
        if (corpo.erros) mostrarErros(form, corpo.erros);
        throw new Error(corpo.mensagem || `Erro ${resp.status}`);
      }
      medir('lead_cadastro', { regime: R().regime, tipo: res.especifico ? 'especifico' : 'calculado' });
      estado.fase = 'relatorio';
      render();
      $('#simulador')?.scrollIntoView({ block: 'start', behavior: semMovimento() ? 'auto' : 'smooth' });
      $('#sim-r')?.focus({ preventScroll: true });
    } catch (err) {
      botao.disabled = false;
      botao.textContent = rotulo;
      const base = err instanceof TypeError ? 'Não conseguimos enviar. Confira sua conexão com a internet e tente de novo.' : `${err.message} Tente de novo em instantes.`;
      msgErro.innerHTML = `${esc(base)} Se continuar, <a href="${esc(linkWhats(mensagemWhats(res)))}" target="_blank" rel="noopener" data-whats-local="erro-envio">fale direto pelo WhatsApp</a>.`;
    }
  });
}

function mostrarErros(form, erros) {
  for (const id of ['nome', 'whatsapp', 'email', 'cnpj']) {
    const input = $(`#l-${id}`, form);
    const p = $(`#le-${id}`, form);
    p.textContent = erros[id] || '';
    input.setAttribute('aria-invalid', erros[id] ? 'true' : 'false');
  }
  const primeiro = Object.keys(erros)[0];
  if (primeiro) $(`#l-${primeiro}`, form)?.focus();
}

// =========================================================================
// WhatsApp
// =========================================================================
const linkWhats = (msg) => `https://wa.me/${String(ESCRITORIO.whatsapp).replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`;

function mensagemWhats(res) {
  const r = R();
  const setor = [...SETORES.servico, ...SETORES.produto].find((s) => s.valor === r.setor)?.rotulo;
  const linhas = ['Olá! Fiz a simulação da reforma tributária no site e quero o diagnóstico gratuito.'];
  const perfil = [
    setor && `Setor: ${setor}`,
    r.regime && `Regime: ${NOME_REGIME[r.regime]}${r.regime === 'simples' && r.opcaoSimples ? ` (${r.opcaoSimples === 'hibrido' ? 'híbrido' : 'padrão'})` : ''}`,
    r.faturamento && `Faturamento mensal: ${ROTULO.faturamento[r.faturamento]}`,
  ].filter(Boolean);
  if (perfil.length) linhas.push(perfil.join('. ') + '.');
  if (res?.especifico) linhas.push('Meu setor tem regime específico e preciso de análise.');
  else if (res?.ok) {
    const c = res.conclusao;
    const dir = c.direcao === 'subir' ? `meu preço precisa subir cerca de ${pct(c.variacao)}`
      : c.direcao === 'cair' ? `meu preço pode cair cerca de ${pct(Math.abs(c.variacao))}`
        : 'meu preço fica praticamente estável';
    linhas.push(`Resultado estimado: ${dir} até ${ANO_FIM} (de ${brl(c.precoHoje)} para ${brl(c.precoFinal)} por venda).`);
  }
  return linhas.join('\n');
}

function ligarWhats() {
  // Link real desde o carregamento; o clique troca pela mensagem com o resumo.
  $$('[data-whats]').forEach((a) => { a.href = linkWhats('Olá! Vim pelo site e quero o diagnóstico gratuito sobre a reforma tributária.'); a.target = '_blank'; a.rel = 'noopener'; });
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest('[data-whats], [data-whats-local]');
    if (!a) return;
    if (a.hasAttribute('data-whats')) {
      const res = estado.fase !== 'perguntas' ? simular(R(), premissasAtuais()) : null;
      a.href = linkWhats(res ? mensagemWhats(res) : 'Olá! Vim pelo site e quero o diagnóstico gratuito sobre a reforma tributária.');
      a.target = '_blank';
      a.rel = 'noopener';
    }
    medir('whatsapp_clique', { local: a.dataset.whatsLocal || 'pagina' });
  });
}

// =========================================================================
// Relatório completo
// =========================================================================
function renderRelatorio(res) {
  let sec = $('#relatorio');
  if (!sec) {
    sec = document.createElement('section');
    sec.id = 'relatorio';
    sec.className = 'secao relatorio';
    sec.setAttribute('aria-labelledby', 't-relatorio');
    $('.sim-secao').after(sec);
  }
  if (res.especifico) { sec.innerHTML = relatorioEspecifico(); return; }
  if (!res.ok) { sec.innerHTML = `<div class="moldura"><h2 id="t-relatorio" tabindex="-1">Relatório</h2><p>${esc(res.erro.mensagem)}</p></div>`; return; }

  const r = R();
  const c = res.conclusao;
  const p = premissasAtuais();
  const { frase } = fraseConclusao(res);
  const data = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });

  sec.innerHTML = `<div class="moldura">
    <header class="rel-cabeca">
      <div>
        <h2 id="t-relatorio" tabindex="-1">Relatório da sua simulação</h2>
        <p class="rel-meta">${esc(NOME_REGIME[r.regime])}${r.regime === 'simples' ? `, ${r.opcaoSimples === 'hibrido' ? 'híbrido' : 'padrão'}` : ''}${usaIva(r) ? `, ${NOME_IBS[r.regimeIbsCbs]}` : ''}. Gerado em ${data}.</p>
      </div>
      <div class="rel-botoes">
        <button type="button" class="botao botao-claro botao-pequeno" data-imprimir>Salvar em PDF</button>
      </div>
    </header>

    <div class="rel-resumo">
      <p>${esc(frase)} <strong>${pctSinal(c.variacao)}</strong>: de ${brl(c.precoHoje)} hoje para ${brl(c.precoFinal)} em ${ANO_FIM}.</p>
      ${avisoTipicos()}
    </div>

    <div class="rel-bloco">
      <h3>O preço ano a ano</h3>
      <p class="rel-texto">Quanto o preço de uma venda típica precisa mudar, em relação a hoje, para manter a margem de ${pct(c.margem)}.</p>
      ${graficoAnos(res)}
      ${tabelaAnos(res)}
    </div>

    <div class="rel-bloco">
      <h3>Para onde vai o dinheiro de cada venda</h3>
      <p class="rel-texto">O preço dividido entre custo, impostos e a sua margem, hoje e em ${ANO_FIM}.</p>
      ${composicao(res)}
    </div>

    <div class="rel-bloco rel-duas">
      ${blocosLucro(res)}
    </div>

    <div class="rel-bloco">
      <h3>Próximos passos</h3>
      <ol class="passos">${proximosPassos(res).map((t) => `<li>${t}</li>`).join('')}</ol>
    </div>

    <div class="rel-whats">
      <div>
        <h3>Quer o número exato da sua empresa?</h3>
        <p>O diagnóstico é gratuito e feito pelo WhatsApp. A mensagem já vai preenchida com o resumo da sua simulação.</p>
      </div>
      <a class="botao botao-ouro" data-whats data-whats-local="relatorio" href="#">Pedir diagnóstico gratuito</a>
    </div>

    <details class="rel-premissas">
      <summary>Premissas do cálculo</summary>
      <p>De 2029 em diante as alíquotas cheias de CBS e IBS ainda são estimativas. Mude os valores para ver outro cenário.</p>
      <form class="premissas-form" data-premissas novalidate>
        ${campoNumero({ id: 'cbsCheia', unidade: '%', valor: numInput(p.cbsCheia * 100), rotulo: 'CBS a partir de 2029 (estimativa)' })}
        ${campoNumero({ id: 'ibsCheio', unidade: '%', valor: numInput(p.ibsCheio * 100), rotulo: 'IBS cheio (estimativa; em 2029 entram 10% dele)' })}
        <button type="submit" class="botao botao-claro botao-pequeno">Recalcular</button>
      </form>
      <ul class="premissas-lista">
        <li>2026 é ano de teste, sem efeito no caixa. Ele serve de referência como "hoje".</li>
        <li>2027 e 2028: CBS de ${pct(p.transicao[2027].cbs)} e IBS de ${pct(p.transicao[2027].ibs)}. PIS e Cofins deixam de existir.</li>
        <li>Em 2029, ICMS e ISS caem 10% e o IBS entra com 10% da alíquota cheia.</li>
        <li>A simulação vai até 2029 porque as alíquotas dos anos seguintes ainda não foram definidas. A transição segue até 2033.</li>
        <li>O preço considera a mesma margem de hoje sobre o preço sem CBS e IBS.</li>
      </ul>
    </details>
  </div>`;

  $('[data-imprimir]', sec).addEventListener('click', () => window.print());
  ligarGrafico(sec);
  $('[data-premissas]', sec).addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.currentTarget;
    const novos = {};
    for (const id of ['cbsCheia', 'ibsCheio']) {
      const input = $(`#c-${id}`, f);
      const n = lerNumero(input.value);
      const erro = Number.isNaN(n) ? 'Digite só números, como 10,5.' : validarResposta(id, n / 100);
      $(`#e-${id}`, f).textContent = erro;
      if (erro) return;
      novos[id] = n / 100;
    }
    estado.premissas = novos;
    salvar();
    const novo = simular(R(), premissasAtuais());
    renderRelatorio(novo);
    $('#relatorio .rel-premissas').open = true;
  });
}

function relatorioEspecifico() {
  return `<div class="moldura">
    <h2 id="t-relatorio" tabindex="-1">Recebemos seus dados</h2>
    <p class="rel-texto">Setores com regime específico precisam de uma conta feita à mão. Para adiantar, chame o escritório no WhatsApp: a mensagem já vai com o resumo das suas respostas.</p>
    <a class="botao botao-ouro" data-whats data-whats-local="relatorio-especifico" href="#">Pedir diagnóstico gratuito</a>
  </div>`;
}

function graficoAnos(res) {
  const vals = res.anos.map((a) => a.variacao);
  const max = Math.max(0, ...vals);
  const min = Math.min(0, ...vals);
  // Escala mínima de 8 pontos: diferenças pequenas aparecem pequenas.
  const folga = Math.max(0, 0.08 - (max - min));
  const maxE = max + (max > 0 || min === 0 ? folga : 0);
  const minE = min - (max > 0 || min === 0 ? 0 : folga);
  const span = maxE - minE;
  // Largura real da tela: o texto do gráfico fica sempre legível.
  const disp = (document.getElementById('relatorio')?.clientWidth || 680) - 2 * 28 - 20;
  const W = Math.round(Math.min(700, Math.max(300, disp))); const H = W < 480 ? 200 : 230; const topo = 26; const base = 30 + (min < 0 ? 22 : 0); const esq = 8;
  const alt = H - topo - base;
  const y = (v) => topo + ((maxE - v) / span) * alt;
  const n = vals.length + 1;
  const passo = (W - esq * 2) / n;
  const larg = Math.min(44, passo * 0.56);
  // Rótulos só no último ano e no pico (se o pico não estiver colado no último ano).
  const pico = vals.indexOf(vals.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0));
  const destaque = new Set([vals.length - 1, ...(pico >= 0 && pico < vals.length - 2 ? [pico] : [])]);
  const todos = [{ ano: 'hoje', v: 0 }, ...res.anos.map((a) => ({ ano: a.ano, v: a.variacao, preco: a.precoFinal }))];
  const barras = todos.map((d, i) => {
    const x = esq + passo * i + (passo - larg) / 2;
    const y0 = y(0); const y1 = y(d.v);
    const h = Math.max(Math.abs(y1 - y0), d.v === 0 ? 0 : 2);
    const yr = d.v >= 0 ? y0 - h : y0;
    const rot = i > 0 && destaque.has(i - 1) && Math.abs(d.v) >= 0.0005
      ? `<text x="${x + larg / 2}" y="${d.v >= 0 ? yr - 7 : yr + h + 15}" class="g-valor">${pctSinal(d.v)}</text>` : '';
    const dica = i === 0 ? `Hoje: ${brl(res.hoje.preco)}` : `${d.ano}: ${brl(d.preco)} (${pctSinal(d.v)} sobre hoje)`;
    const raio = Math.min(4, h / 2);
    const path = d.v >= 0
      ? `M${x},${yr + h} V${yr + raio} Q${x},${yr} ${x + raio},${yr} H${x + larg - raio} Q${x + larg},${yr} ${x + larg},${yr + raio} V${yr + h} Z`
      : `M${x},${yr} V${yr + h - raio} Q${x},${yr + h} ${x + raio},${yr + h} H${x + larg - raio} Q${x + larg},${yr + h} ${x + larg},${yr + h - raio} V${yr} Z`;
    return `<g class="g-item" tabindex="0" role="img" aria-label="${esc(dica)}" data-dica="${esc(dica)}">
      <rect x="${esc0(x - (passo - larg) / 2)}" y="${topo - 10}" width="${esc0(passo)}" height="${alt + 20}" class="g-alvo"/>
      ${i === 0 ? `<circle cx="${x + larg / 2}" cy="${y0}" r="4" class="g-hoje"/>` : h > 0 ? `<path d="${path}" class="g-barra"/>` : ''}
      ${rot}
      <text x="${x + larg / 2}" y="${H - 8}" class="g-ano">${d.ano}</text>
    </g>`;
  }).join('');
  return `<div class="grafico" data-grafico>
    <svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Variação do preço em relação a hoje, de 2027 a ${ANO_FIM}">
      <line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="g-zero"/>
      ${barras}
    </svg>
    <div class="g-dica" data-dica-box hidden></div>
  </div>`;
}
const esc0 = (n) => Number(n.toFixed(2));

function ligarGrafico(sec) {
  const box = $('[data-dica-box]', sec);
  const g = $('[data-grafico]', sec);
  if (!box || !g) return;
  const mostrar = (item) => {
    box.textContent = item.dataset.dica;
    box.hidden = false;
    const rg = g.getBoundingClientRect();
    const ri = item.getBoundingClientRect();
    const x = Math.min(Math.max(ri.left - rg.left + ri.width / 2, 70), rg.width - 70);
    box.style.left = `${x}px`;
  };
  $$('.g-item', g).forEach((it) => {
    it.addEventListener('mouseenter', () => mostrar(it));
    it.addEventListener('focus', () => mostrar(it));
    it.addEventListener('mouseleave', () => { box.hidden = true; });
    it.addEventListener('blur', () => { box.hidden = true; });
  });
}

function tabelaAnos(res) {
  const iva = res.cenario.iva;
  const linhas = res.anos.map((a) => `<tr>
    <th scope="row">${a.ano}</th>
    <td>${brl(a.precoFinal)}</td>
    <td>${pctSinal(a.variacao)}</td>
    <td>${brl(a.impostosDentro + a.cbsValor + a.ibsValor)}</td>
  </tr>`).join('');
  return `<details class="tabela-abre">
    <summary>Ver tabela ano a ano</summary>
    <div class="tabela-rolagem"><table class="tabela">
      <caption class="visualmente-oculto">Preço e impostos por ano</caption>
      <thead><tr><th scope="col">Ano</th><th scope="col">Preço final</th><th scope="col">Sobre hoje</th><th scope="col">Impostos na venda${iva ? '*' : ''}</th></tr></thead>
      <tbody>
        <tr class="tabela-hoje"><th scope="row">Hoje</th><td>${brl(res.hoje.preco)}</td><td>—</td><td>${brl(res.hoje.impostos)}</td></tr>
        ${linhas}
      </tbody>
    </table></div>
    ${iva ? '<p class="nota">* Inclui CBS e IBS cobrados por fora do preço.</p>' : ''}
  </details>`;
}

function composicao(res) {
  const h = res.hoje;
  const a = res.anos[res.anos.length - 1];
  const r = R();
  const nomeDentroHoje = r.regime === 'simples' ? 'DAS' : `${r.tipo === 'produto' ? 'ICMS' : 'ISS'}, PIS e Cofins`;
  const nomeDentro33 = r.regime === 'simples' ? 'DAS' : r.tipo === 'produto' ? 'ICMS' : 'ISS';
  const partes = (custo, imp, margem) => [
    { nome: 'Custo', v: custo, cls: 'p-custo' },
    { nome: 'Impostos', v: imp, cls: 'p-imposto' },
    { nome: 'Sua margem', v: margem, cls: 'p-margem' },
  ];
  const hojeP = partes(h.custo, h.impostos, h.lucro);
  const fimP = partes(a.custo, a.impostosDentro + a.cbsValor + a.ibsValor, a.precoBase * h.margem);
  const maior = Math.max(h.preco, a.precoFinal);
  const podeBarra = [...hojeP, ...fimP].every((x) => x.v >= 0);

  const barra = (rot, ps, total) => `<div class="seg-linha">
    <span class="seg-rot">${rot}<span class="seg-total">${brl(total)}</span></span>
    <div class="seg" style="--w:${(total / maior) * 100}%" role="img" aria-label="${esc(`${rot}: ${ps.map((x) => `${x.nome} ${brl(x.v)} (${pct(x.v / total, 0)})`).join(', ')}`)}">
      ${ps.map((x) => (x.v > 0 ? `<span class="seg-parte ${x.cls}" style="flex-grow:${x.v}" title="${esc(`${x.nome}: ${brl(x.v)}`)}"><span class="seg-pct">${x.v / total >= 0.12 ? pct(x.v / total, 0) : ''}</span></span>` : '')).join('')}
    </div>
  </div>`;

  const notaCusto = a.custo < h.custo - 0.005 ? `<p class="nota">O custo cai em ${ANO_FIM} porque o imposto pago nas compras passa a ser descontado do seu imposto.</p>` : '';
  return `${podeBarra ? `<div class="segmentos">
      ${barra('Hoje', hojeP, h.preco)}
      ${barra(String(ANO_FIM), fimP, a.precoFinal)}
      <ul class="legenda"><li><span class="lg p-custo"></span>Custo</li><li><span class="lg p-imposto"></span>Impostos</li><li><span class="lg p-margem"></span>Sua margem</li></ul>
    </div>` : ''}
    <div class="tabela-rolagem"><table class="tabela tabela-comp">
      <caption class="visualmente-oculto">Composição do preço hoje e em ${ANO_FIM}</caption>
      <thead><tr><th scope="col">Uma venda típica</th><th scope="col">Hoje</th><th scope="col">${ANO_FIM}</th></tr></thead>
      <tbody>
        <tr><th scope="row">Custo</th><td>${brl(h.custo)}</td><td>${brl(a.custo)}</td></tr>
        <tr><th scope="row">Imposto embutido no preço<span class="sub">Hoje: ${nomeDentroHoje}. Em ${ANO_FIM}: ${a.impostosDentro > 0.005 ? nomeDentro33 : 'nenhum'}</span></th><td>${brl(h.impostos)}</td><td>${brl(a.impostosDentro)}</td></tr>
        <tr><th scope="row">CBS (por fora)</th><td>${brl(0)}</td><td>${brl(a.cbsValor)}</td></tr>
        <tr><th scope="row">IBS (por fora)</th><td>${brl(0)}</td><td>${brl(a.ibsValor)}</td></tr>
        <tr><th scope="row">Sua margem</th><td>${brl(h.lucro)}</td><td>${brl(a.precoBase * h.margem)}</td></tr>
        <tr class="tabela-total"><th scope="row">Preço final</th><td>${brl(h.preco)}</td><td>${brl(a.precoFinal)}</td></tr>
      </tbody>
    </table></div>
    ${notaCusto}`;
}

function blocosLucro(res) {
  const c = res.conclusao;
  const r = R();
  const blocos = [];
  if (res.cenario.simplesPadrao) {
    blocos.push(`<div><h3>E se você não mexer no preço?</h3><p class="rel-texto">No Simples padrão, a conta da sua venda não muda: sua margem continua em ${pct(c.margem)}.</p></div>`);
  } else {
    blocos.push(`<div><h3>E se você não mexer no preço?</h3>
      <p class="rel-texto">Mantendo o preço de ${brl(c.precoHoje)}, sua margem passa de <strong>${pct(c.margem)}</strong> hoje para <strong>${pct(c.margemMantendoPreco)}</strong> em ${ANO_FIM}.</p></div>`);
  }
  if (r.clientes !== 'consumidor') {
    if (res.cenario.iva) {
      blocos.push(`<div><h3>O que muda para o seu cliente empresa</h3>
        <p class="rel-texto">Em ${ANO_FIM}, cada venda de ${brl(c.precoFinal)} leva ${brl(c.creditoCliente)} de CBS e IBS que ele pode abater. Para ele, o custo real fica em ${brl(c.precoFinal - c.creditoCliente)}.</p></div>`);
    } else {
      blocos.push(`<div><h3>O que muda para o seu cliente empresa</h3>
        <p class="rel-texto">No Simples padrão, seu cliente só abate a parte pequena de CBS e IBS que está dentro do DAS. Fornecedores que geram crédito cheio podem ficar mais baratos para ele.</p></div>`);
    }
  }
  return blocos.join('');
}

function proximosPassos(res) {
  const r = R();
  const c = res.conclusao;
  const passos = [];
  const agora = new Date();
  const fimHibrido = new Date(PRAZOS.opcaoHibrido.fim);

  if (r.regimeAssumido) passos.push('Confirme seu regime de impostos com o contador. Simulamos pelo seu faturamento, e o resultado muda bastante de um regime para outro.');
  if (r.regime === 'simples' && r.clientes !== 'consumidor' && agora <= fimHibrido) {
    passos.push(`Compare o Simples padrão com o híbrido antes de 31 de março de 2027. A escolha feita nesse prazo vale a partir de ${esc(PRAZOS.opcaoHibrido.efeito)}.`);
  }
  if (c.direcao === 'subir') passos.push(`Planeje o reajuste com antecedência. ${Math.abs(res.anos[0].variacao) >= 0.001 ? `Em 2027 o efeito já é de ${pctSinal(res.anos[0].variacao)}, ` : 'O efeito começa pequeno, '}e a transição continua até 2033.`);
  if (c.direcao === 'cair') passos.push('Avalie se vale repassar a queda ao cliente ou manter o preço e ganhar margem. A decisão muda conforme a concorrência.');
  if (res.cenario.iva) passos.push('Concentre as compras em fornecedores que emitem nota com CBS e IBS. Cada compra com nota passa a reduzir o seu imposto.');
  if (usaIva(r) && (estado.tipicos.includes('regimeIbsCbs') || r.regimeIbsCbs !== 'regular')) passos.push('Confirme se a sua atividade tem direito à redução de alíquota. Essa confirmação muda o preço final.');
  if (res.hoje.margem < 0) passos.push('Revise o preço de hoje: pelos números informados, essa venda não cobre o custo e os impostos.');
  passos.push('Revise contratos com preço fixo que passem de 2027 e inclua uma cláusula de reajuste por mudança de tributos.');
  passos.push('Verifique se o seu sistema de notas fiscais já está preparado para destacar CBS e IBS.');
  if (tipicosVisiveis().length) passos.push('Refaça a simulação com os seus números reais no lugar dos valores comuns.');
  return passos.slice(0, 6).map(esc);
}

// =========================================================================
// Página: escritório, prazos, consentimento
// =========================================================================
function preencherEscritorio() {
  $$('[data-esc]').forEach((el) => { el.textContent = ESCRITORIO[el.dataset.esc] ?? el.textContent; });
  const ul = $('[data-esc-diferenciais]');
  if (ul) ul.innerHTML = ESCRITORIO.diferenciais.map((d) => `<li>${esc(d)}</li>`).join('');
  $$('[data-esc-politica]').forEach((a) => { a.href = linkPolitica(); if (a.href !== '#') { a.target = '_blank'; a.rel = 'noopener'; } });
}

function mostrarPrazos() {
  const fim = new Date(PRAZOS.opcaoHibrido.fim);
  const ativo = new Date() <= fim;
  $$('[data-prazo-hibrido]').forEach((el) => { el.hidden = !ativo; });
  $$('[data-prazo-efeito]').forEach((el) => { el.textContent = PRAZOS.opcaoHibrido.efeito; });
}

const CHAVE_CONSENT = 'pretorian_consentimento';
function aplicarConsentimento(v) {
  if (v !== 'sim') return;
  window.gtag?.('consent', 'update', { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted', analytics_storage: 'granted' });
  if (RASTREAMENTO.gtmId && !window.__gtmCarregado) {
    window.__gtmCarregado = true;
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(RASTREAMENTO.gtmId)}`;
    document.head.appendChild(s);
  }
}
function consentimento() {
  const barra = $('[data-consentimento]');
  let v = null;
  try { v = localStorage.getItem(CHAVE_CONSENT); } catch { /* sem armazenamento */ }
  const reservar = () => {
    document.body.classList.toggle('com-consentimento', !barra.hidden);
    document.body.style.setProperty('--consent-h', barra.hidden ? '0px' : `${barra.offsetHeight + 24}px`);
  };
  if (v) aplicarConsentimento(v); else barra.hidden = false;
  reservar();
  window.addEventListener('resize', reservar);
  $$('[data-consentir]').forEach((b) => b.addEventListener('click', () => {
    const escolha = b.dataset.consentir;
    try { localStorage.setItem(CHAVE_CONSENT, escolha); } catch { /* ignora */ }
    barra.hidden = true;
    reservar();
    if (escolha === 'sim') aplicarConsentimento('sim');
    else if (window.__gtmCarregado) location.reload();
  }));
  $('[data-abrir-consentimento]')?.addEventListener('click', () => { barra.hidden = false; reservar(); $('[data-consentir]', barra).focus(); });
}

// =========================================================================
// Início
// =========================================================================
window.addEventListener('beforeprint', () => { $$('#relatorio details').forEach((d) => { d.open = true; }); });
guardarUtm();
preencherEscritorio();
mostrarPrazos();
consentimento();
ligarWhats();
$$('[data-ir-simulador]').forEach((a) => a.addEventListener('click', (ev) => {
  ev.preventDefault();
  const sim = $('#simulador');
  sim.scrollIntoView({ block: 'start', behavior: semMovimento() ? 'auto' : 'smooth' });
  sim.focus({ preventScroll: true });
}));
render();
