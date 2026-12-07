import { rotuloDoMes } from '@/lib/orcamento';

/** Histórico de verba aprovada e gasto, mês a mês. Puro. */

export type MesDoHistorico = {
  mes: string;
  rotulo: string;
  /** `null` quando não há verba registrada para o mês nem antes dele. */
  aprovada: number | null;
  gasto: number;
  /** Gasto menos aprovada; `null` sem verba. */
  diferenca: number | null;
};

export function mesAnterior(mes: string, quantos = 1): string {
  const [ano, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(ano, m - 1 - quantos, 1)).toISOString().slice(0, 7);
}

/**
 * Meses anteriores ao corrente, do mais recente para o mais antigo.
 *
 * Mês sem registro próprio repete o último registrado antes dele. Um
 * registro com valor nulo significa que a verba foi removida naquele mês.
 * Meses sem verba e sem gasto não entram.
 */
export function montaHistorico(entrada: {
  verbas: Map<string, number | null>;
  gastos: Map<string, number>;
  mesAtual: string;
  quantidade?: number;
}): MesDoHistorico[] {
  const registrados = [...entrada.verbas.keys()].sort();
  const linhas: MesDoHistorico[] = [];

  for (let i = 1; i <= (entrada.quantidade ?? 6); i++) {
    const mes = mesAnterior(entrada.mesAtual, i);
    const origem = registrados.filter((r) => r <= mes).pop();
    const aprovada = origem ? (entrada.verbas.get(origem) ?? null) : null;
    const gasto = entrada.gastos.get(mes) ?? 0;
    if (aprovada === null && gasto <= 0) continue;
    linhas.push({
      mes,
      rotulo: rotuloDoMes(mes),
      aprovada,
      gasto,
      diferenca: aprovada === null ? null : gasto - aprovada,
    });
  }
  return linhas;
}
