// Monta o lead no formato do webhook do CRM da Pretorian (api/leads/webhook).
// O CRM reconhece nome, email, whatsapp, cnpj, formulario, page_url, mensagem e utm_*;
// o objeto "respostas" vira a lista de perguntas e respostas do lead, já legível.

const ROTULOS = {
  tipo: { servico: 'Serviço', produto: 'Produto' },
  setor: {
    saude: 'Saúde', educacao: 'Educação', regulamentada: 'Profissão regulamentada', tecnologia: 'Tecnologia, marketing ou agência',
    bares: 'Bares, restaurantes ou hotelaria', outroServico: 'Outro serviço', varejo: 'Varejo', atacado: 'Atacado ou distribuição',
    alimentos: 'Alimentos e bebidas', industria: 'Indústria', construcao: 'Materiais de construção', outroComercio: 'Outro comércio',
  },
  faturamento: { ate30: 'Até R$ 30 mil', '30a100': 'R$ 30 mil a 100 mil', '100a400': 'R$ 100 mil a 400 mil', '400a1500': 'R$ 400 mil a 1,5 milhão', acima1500: 'Mais de R$ 1,5 milhão' },
  clientes: { empresas: 'Outras empresas', consumidor: 'Consumidor final', meio: 'Meio a meio' },
  regime: { simples: 'Simples Nacional', presumido: 'Lucro Presumido', real: 'Lucro Real' },
  opcaoSimples: { padrao: 'Dentro do DAS (padrão)', hibrido: 'Por fora do DAS (híbrido)' },
  regimeIbsCbs: { regular: 'Alíquota cheia', reducao60: 'Redução de 60%', reducao30: 'Redução de 30%', especifico: 'Regime específico' },
  funcionarios: { 0: 'Só o dono', '1a5': '1 a 5', '6a20': '6 a 20', '21a50': '21 a 50', mais50: 'Mais de 50' },
  contador: { satisfeito: 'Tem e está satisfeito', segundaOpiniao: 'Tem, mas quer uma segunda opinião', interno: 'Contabilidade interna', nao: 'Não tem' },
  preocupacao: { preco: 'Subir o preço e perder cliente', lucro: 'Lucrar menos', regime: 'Escolher o melhor regime', caixa: 'Organizar o caixa e as notas', entender: 'Entender as regras' },
};

// Pergunta → [campo, formato]. A ordem é a do simulador.
const PERGUNTAS = [
  ['O que mais vende', 'tipo'],
  ['Setor', 'setor'],
  ['Faturamento mensal', 'faturamento'],
  ['Vende mais para', 'clientes'],
  ['Regime de impostos', 'regime'],
  ['CBS e IBS no Simples', 'opcaoSimples'],
  ['Alíquota nova', 'regimeIbsCbs'],
  ['Custo de uma venda típica', 'custo', 'brl'],
  ['Preço de uma venda típica', 'preco', 'brl'],
  ['Margem desejada', 'margem', 'pct'],
  ['Alíquota do DAS', 'das', 'pct'],
  ['Parte do DAS de PIS e Cofins', 'fracPisCofins', 'pct'],
  ['Parte do DAS de ICMS ou ISS', 'fracIcmsIss', 'pct'],
  ['ISS ou ICMS', 'issIcms', 'pct'],
  ['PIS e Cofins', 'pisCofins', 'pct'],
  ['Crédito de ICMS', 'creditoIcms', 'pct'],
  ['Crédito de PIS e Cofins', 'creditoPisCofins', 'pct'],
  ['Salários e pró-labore no custo', 'semCreditoSalarios', 'pct'],
  ['Despesas sem nota no custo', 'semCreditoSemNota', 'pct'],
  ['Compras de MEI no custo', 'semCreditoMei', 'pct'],
  ['Custo com crédito', 'comCredito', 'pct'],
  ['Pessoas na empresa', 'funcionarios'],
  ['Tem contador', 'contador'],
  ['Maior preocupação', 'preocupacao'],
];

const pct = (v, casas = 1) => `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
const pctSinal = (v) => `${v >= 0.0005 ? '+' : v <= -0.0005 ? '−' : ''}${pct(Math.abs(v))}`;
// Respostas em %: até duas casas, sem zeros sobrando (5%, 3,65%, 50%).
const pctResposta = (v) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function valor(r, campo, formato) {
  const v = r[campo];
  if (v === undefined || v === null || v === '') return null;
  if (formato === 'brl') return brl(Number(v));
  if (formato === 'pct') return pctResposta(Number(v));
  return ROTULOS[campo]?.[v] ?? String(v);
}

function frase(res) {
  if (res.especifico) return 'Setor com regime específico: o simulador não calcula, precisa de análise.';
  if (!res.ok) return 'A conta não fechou com os números informados.';
  const c = res.conclusao;
  const ano = res.anos[res.anos.length - 1].ano;
  const mov = c.direcao === 'subir' ? 'precisa subir' : c.direcao === 'cair' ? 'pode cair' : 'fica estável';
  return `Preço ${mov} (${pctSinal(c.variacao)} até ${ano}): de ${brl(c.precoHoje)} hoje para ${brl(c.precoFinal)}.`;
}

/**
 * @param {{lead: object, respostas: object, resultado: object, classificacao: object, utm: object, pagina: string}} d
 *   resultado é a saída completa de simular()
 */
export function leadParaCrm({ lead, respostas: r, resultado: res, classificacao: cl, utm, pagina }) {
  const respostas = {};
  for (const [pergunta, campo, formato] of PERGUNTAS) {
    if (campo === 'margem' && r.modo === 'preco') continue; // a margem foi calculada, não informada
    const v = valor(r, campo, formato);
    if (v !== null) respostas[pergunta] = v;
  }
  if (r.regimeAssumido) respostas['Regime de impostos'] += ' (assumido: respondeu "Não sei")';
  if (r.tipicos?.length) {
    const nomes = { semCredito: 'Custo sem crédito', opcaoSimples: 'CBS e IBS no Simples', regimeIbsCbs: 'Alíquota nova' };
    for (const [pergunta, campo] of PERGUNTAS) nomes[campo] ??= pergunta;
    respostas['Respondeu "Não sei" em'] = r.tipicos.map((t) => nomes[t] || t).join(', ');
  }

  respostas.Resultado = frase(res);
  if (res.ok) {
    respostas['Margem de hoje'] = pct(res.conclusao.margem);
    respostas['Margem se mantiver o preço'] = pct(res.conclusao.margemMantendoPreco);
    respostas['Preço ano a ano'] = res.anos.map((a) => `${a.ano}: ${brl(a.precoFinal)} (${pctSinal(a.variacao)})`).join('; ');
  }
  const nota = cl.nota.charAt(0).toUpperCase() + cl.nota.slice(1);
  respostas['Classificação do lead'] = `${nota} (${cl.pontos} pontos)`;
  respostas['Motivos da classificação'] = cl.motivos.join('; ');
  respostas['Contato comercial'] = 'Autorizado pelo aviso exibido no envio do formulário';

  const corpo = {
    nome: lead.nome,
    email: lead.email,
    whatsapp: lead.whatsapp,
    formulario: 'Simulador da reforma tributária',
    mensagem: `${frase(res)} Lead ${cl.nota}.`,
    respostas,
  };
  if (lead.cnpj) corpo.cnpj = lead.cnpj;
  if (pagina) corpo.page_url = pagina;
  for (const [k, v] of Object.entries(utm || {})) if (v) corpo[k] = v;
  return corpo;
}
