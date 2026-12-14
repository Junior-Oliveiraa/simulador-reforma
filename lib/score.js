// Classificação do lead. Roda só no servidor: o visitante nunca vê a nota.

const PONTOS_FATURAMENTO = { ate30: 0, '30a100': 1, '100a400': 2, '400a1500': 3, acima1500: 3 };
const PONTOS_CONTADOR = { nao: 2, segundaOpiniao: 2, interno: 1, satisfeito: 0 };

/**
 * @param {object} r respostas do simulador
 * @param {object} resultado saída de simular()
 * @returns {{nota: 'quente'|'morno'|'frio', pontos: number, motivos: string[]}}
 */
export function classificar(r, resultado) {
  const motivos = [];
  let pontos = 0;

  const pf = PONTOS_FATURAMENTO[r.faturamento] ?? 0;
  pontos += pf;
  motivos.push(`faturamento ${r.faturamento ?? '?'}: +${pf}`);

  let pi = 0;
  if (resultado?.especifico) pi = 2;
  else if (resultado?.ok) {
    const v = Math.abs(resultado.conclusao.variacao);
    pi = v >= 0.1 ? 2 : v >= 0.03 ? 1 : 0;
    // Simples padrão vendendo para empresas: há decisão a tomar (padrão x híbrido).
    if (resultado.cenario.simplesPadrao && r.clientes !== 'consumidor') pi = Math.max(pi, 1);
  }
  pontos += pi;
  motivos.push(`impacto: +${pi}`);

  const pc = PONTOS_CONTADOR[r.contador] ?? 0;
  pontos += pc;
  motivos.push(`contador ${r.contador ?? '?'}: +${pc}`);

  const nota = pontos >= 5 ? 'quente' : pontos >= 3 ? 'morno' : 'frio';
  return { nota, pontos, motivos };
}
