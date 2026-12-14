// Recebe o lead, valida, refaz o cálculo, classifica e envia ao webhook/CRM.
// Usa Request/Response padrão: serve para Vercel, Netlify, Cloudflare e o servidor local.
import { simular } from '../js/calc.js';
import { classificar } from './score.js';

const CAMPOS_RESPOSTA = [
  'tipo', 'setor', 'faturamento', 'clientes', 'regime', 'regimeAssumido', 'opcaoSimples', 'regimeIbsCbs',
  'custo', 'modo', 'preco', 'margem', 'das', 'fracPisCofins', 'fracIcmsIss', 'issIcms', 'pisCofins',
  'creditoIcms', 'creditoPisCofins', 'comCredito', 'semCreditoSalarios', 'semCreditoSemNota', 'semCreditoMei', 'funcionarios', 'contador', 'preocupacao', 'tipicos',
];
const CAMPOS_UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];

const tentativas = new Map(); // limite simples por IP (melhor esforço em ambiente serverless)
const JANELA_MS = 10 * 60 * 1000;
const MAX_POR_JANELA = 5;

const json = (status, corpo) => new Response(JSON.stringify(corpo), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

const texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const digitos = (v) => (typeof v === 'string' ? v.replace(/\D/g, '') : '');

export function cnpjValido(c) {
  if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dv = (base) => {
    let soma = 0;
    let peso = base.length - 7;
    for (const d of base) {
      soma += Number(d) * peso--;
      if (peso < 2) peso = 9;
    }
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const d1 = dv(c.slice(0, 12));
  const d2 = dv(c.slice(0, 12) + d1);
  return c.endsWith(`${d1}${d2}`);
}

export function validarLead(l) {
  const erros = {};
  const nome = texto(l?.nome, 80);
  let whatsapp = digitos(l?.whatsapp);
  if (whatsapp.length >= 12 && whatsapp.startsWith('55')) whatsapp = whatsapp.slice(2);
  const email = texto(l?.email, 120).toLowerCase();
  const cnpj = digitos(l?.cnpj);
  if (nome.length < 2) erros.nome = 'Informe seu nome.';
  if (whatsapp.length < 10 || whatsapp.length > 11) erros.whatsapp = 'Informe o WhatsApp com DDD.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) erros.email = 'Informe um e-mail válido.';
  if (cnpj && !cnpjValido(cnpj)) erros.cnpj = 'Confira o CNPJ ou deixe o campo vazio.';
  return {
    erros,
    lead: { nome, whatsapp: `55${whatsapp}`, email, cnpj: cnpj || null, autorizaContatoComercial: l?.autorizaContatoComercial === true },
  };
}

function limpar(obj, campos) {
  const out = {};
  for (const c of campos) if (obj && obj[c] !== undefined) out[c] = obj[c];
  return out;
}

function resumo(res) {
  if (res.especifico) return { tipo: 'regime_especifico' };
  if (!res.ok) return { tipo: 'erro', codigo: res.erro?.codigo };
  return {
    tipo: 'calculado',
    direcao: res.conclusao.direcao,
    anoFinal: res.anos[res.anos.length - 1].ano,
    variacaoFinal: Number(res.conclusao.variacao.toFixed(4)),
    precoHoje: Number(res.conclusao.precoHoje.toFixed(2)),
    precoFinal: Number(res.conclusao.precoFinal.toFixed(2)),
    margemHoje: Number(res.conclusao.margem.toFixed(4)),
    margemFinalMantendoPreco: Number(res.conclusao.margemMantendoPreco.toFixed(4)),
    anoAAno: res.anos.map((a) => ({ ano: a.ano, preco: Number(a.precoFinal.toFixed(2)), variacao: Number(a.variacao.toFixed(4)) })),
  };
}

/**
 * @param {Request} request
 * @param {Record<string,string|undefined>} env variáveis de ambiente
 */
export async function handleLead(request, env = {}) {
  if (request.method !== 'POST') return json(405, { ok: false, mensagem: 'Use POST.' });

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  const agora = Date.now();
  const lista = (tentativas.get(ip) || []).filter((t) => agora - t < JANELA_MS);
  if (lista.length >= MAX_POR_JANELA) {
    return json(429, { ok: false, mensagem: 'Muitos envios seguidos. Espere alguns minutos e tente de novo.' });
  }
  lista.push(agora);
  tentativas.set(ip, lista);

  let corpo;
  try {
    const bruto = await request.text();
    if (bruto.length > 20000) return json(413, { ok: false, mensagem: 'Envio grande demais.' });
    corpo = JSON.parse(bruto);
  } catch {
    return json(400, { ok: false, mensagem: 'Não conseguimos ler os dados enviados.' });
  }

  // Antispam: campo invisível preenchido ou envio rápido demais. Responde "ok" sem enviar.
  // 1,5 s: quem usa o preenchimento automático do navegador envia rápido, e não pode ser barrado.
  if (texto(corpo.site, 200) || Number(corpo.tempoMs) < 1500) return json(200, { ok: true });

  const { erros, lead } = validarLead(corpo.lead);
  if (Object.keys(erros).length) return json(422, { ok: false, erros, mensagem: 'Confira os campos marcados.' });

  const respostas = limpar(corpo.respostas, CAMPOS_RESPOSTA);
  const resultado = simular(respostas);
  const classificacao = classificar(respostas, resultado);

  const payload = {
    origem: 'simulador-reforma-tributaria',
    recebidoEm: new Date(agora).toISOString(),
    pagina: texto(corpo.pagina, 300),
    lead,
    respostas,
    resultado: resumo(resultado),
    classificacao,
    utm: Object.fromEntries(CAMPOS_UTM.map((c) => [c, texto(corpo.utm?.[c], 200) || null])),
  };

  if (!env.LEAD_WEBHOOK_URL) {
    if (env.MODO_DEV === '1') {
      console.log('[dev] lead recebido (não enviado, falta LEAD_WEBHOOK_URL):', JSON.stringify(payload, null, 2));
      return json(200, { ok: true });
    }
    console.error('LEAD_WEBHOOK_URL não configurado');
    return json(500, { ok: false, mensagem: 'O envio está fora do ar no momento.' });
  }

  try {
    const headers = { 'content-type': 'application/json' };
    if (env.LEAD_WEBHOOK_TOKEN) headers.authorization = `Bearer ${env.LEAD_WEBHOOK_TOKEN}`;
    const r = await fetch(env.LEAD_WEBHOOK_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`webhook respondeu ${r.status}`);
  } catch (err) {
    console.error('Falha ao enviar lead:', err.message);
    return json(502, { ok: false, mensagem: 'Não conseguimos registrar seus dados agora.' });
  }
  return json(200, { ok: true });
}
