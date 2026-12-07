import type { Recomendacao } from '@/lib/orcamento';
import { fmtBRL } from '@/lib/format';

/**
 * Em quais campanhas mexer para a diária total chegar ao valor que fecha
 * o mês na verba aprovada.
 *
 * É só sugestão: o app não altera orçamento na Meta. Aumento vai para quem
 * está dentro do custo médio por lead; corte começa pela mais cara.
 */

export type CampanhaVerba = {
  id: string;
  nome: string;
  /** Orçamento diário em reais. */
  diaria: number;
  /** A diária vem da soma dos conjuntos (campanha sem orçamento próprio). */
  nosConjuntos: boolean;
  gasto: number;
  leads: number;
};

export type LinhaPlano = CampanhaVerba & {
  cpl: number | null;
  /** Custo por lead igual ou abaixo da média da conta. */
  dentroDaMedia: boolean;
  sugerida: number;
};

export type PlanoVerba = {
  linhas: LinhaPlano[];
  totalAtual: number;
  totalSugerido: number;
  cplMedio: number | null;
  aviso: string | null;
};

/** Menor diária que o plano sugere; abaixo disso é melhor pausar. */
export const DIARIA_MINIMA = 6;
/** Corte máximo por campanha na primeira passada. */
const CORTE_MAXIMO = 0.5;

export function montaPlano(
  campanhas: CampanhaVerba[],
  alvoDiario: number,
  recomendacao: Recomendacao,
): PlanoVerba {
  const gastoTotal = campanhas.reduce((s, c) => s + c.gasto, 0);
  const leadsTotal = campanhas.reduce((s, c) => s + c.leads, 0);
  const cplMedio = leadsTotal > 0 ? gastoTotal / leadsTotal : null;

  const linhas: LinhaPlano[] = campanhas.map((c) => {
    const cpl = c.leads > 0 ? c.gasto / c.leads : null;
    return {
      ...c,
      cpl,
      dentroDaMedia: cpl !== null && cplMedio !== null && cpl <= cplMedio + 0.005,
      sugerida: c.diaria,
    };
  });
  const totalAtual = linhas.reduce((s, l) => s + l.diaria, 0);
  let aviso: string | null = null;

  if (recomendacao === 'estourado') {
    for (const l of linhas) l.sugerida = 0;
    aviso = 'A verba do mês já foi gasta. Pause as campanhas ou aprove um valor maior.';
  } else if (recomendacao === 'aumentar' && linhas.length > 0) {
    const falta = alvoDiario - totalAtual;
    if (falta <= 0) {
      aviso =
        `As diárias configuradas já somam ${fmtBRL(totalAtual)}, acima do necessário. ` +
        'A Meta está entregando menos que o configurado: revise público, lance ou criativos.';
    } else {
      let destino = linhas.filter((l) => l.dentroDaMedia);
      if (destino.length === 0) {
        destino = linhas;
        aviso = 'Sem leads no período para comparar custo: aumento dividido entre todas.';
      }
      const base = destino.reduce((s, l) => s + l.diaria, 0);
      for (const l of destino) {
        l.sugerida = Math.round(l.diaria + falta * (base > 0 ? l.diaria / base : 1 / destino.length));
      }
    }
  } else if (recomendacao === 'reduzir' && linhas.length > 0) {
    let sobra = totalAtual - alvoDiario;
    if (sobra <= 0) {
      aviso =
        `As diárias configuradas já somam ${fmtBRL(totalAtual)}, dentro do necessário. ` +
        'Nada a cortar: acompanhe o gasto nos próximos dias.';
    } else {
      // Gasto sem lead é o pior caso; campanha sem gasto fica por último,
      // porque cortar a diária dela não reduz o que está saindo.
      const custo = (l: LinhaPlano) => l.cpl ?? (l.gasto > 0 ? Number.MAX_VALUE : -1);
      const piores = [...linhas].sort((a, b) => custo(b) - custo(a));
      for (const proporcao of [CORTE_MAXIMO, 1]) {
        for (const l of piores) {
          if (sobra <= 0) break;
          const piso = Math.min(l.diaria, Math.max(l.diaria * (1 - proporcao), DIARIA_MINIMA));
          const corte = Math.min(l.sugerida - piso, sobra);
          if (corte <= 0) continue;
          l.sugerida = Math.round(l.sugerida - corte);
          sobra -= corte;
        }
      }
      if (sobra >= 1) {
        aviso = 'Mesmo no mínimo a soma fica acima do necessário: pause alguma campanha.';
      }
    }
  }

  linhas.sort((a, b) => Math.abs(b.sugerida - b.diaria) - Math.abs(a.sugerida - a.diaria));

  return {
    linhas,
    totalAtual,
    totalSugerido: linhas.reduce((s, l) => s + l.sugerida, 0),
    cplMedio,
    aviso,
  };
}

/** O plano em texto, para colar numa conversa ou numa anotação. */
export function textoDoPlano(cliente: string, plano: PlanoVerba): string {
  const mudancas = plano.linhas.filter((l) => l.sugerida !== l.diaria);
  const corpo = mudancas.length
    ? mudancas.map(
        (l) => `- ${l.nome}: ${fmtBRL(l.diaria)} para ${l.sugerida > 0 ? fmtBRL(l.sugerida) : 'pausar'}`,
      )
    : ['- Nenhuma mudança sugerida.'];
  return [
    `Plano de verba: ${cliente}`,
    ...corpo,
    `Diária total: ${fmtBRL(plano.totalAtual)} para ${fmtBRL(plano.totalSugerido)}`,
  ].join('\n');
}
