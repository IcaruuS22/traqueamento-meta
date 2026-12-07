import type { Orcamento, Recomendacao } from '@/lib/orcamento';
import { diasDoMes } from '@/lib/orcamento';
import { fmtBRL } from '@/lib/format';

/**
 * Sinais de saúde de um cliente e a forma de dizer o ritmo da verba.
 *
 * Puro de propósito: a lista "Todos os clientes" e o "Precisa de atenção"
 * do Início usam as mesmas funções, então um cliente nunca aparece "Tudo
 * certo" numa tela e com problema na outra.
 */

export type Sinais = {
  /** Eventos CAPI com falha nos últimos 7 dias. */
  falhasCapi: number;
  /** Último dia com gasto registrado, "YYYY-MM-DD", ou `null` se nunca houve. */
  ultimoGasto: string | null;
  /** Hoje em São Paulo, "YYYY-MM-DD". */
  hoje: string;
  /** Tabelas ou colunas que o banco do cliente ainda não tem. */
  lacunas: string[];
};

export type AlertaCliente = {
  tom: 'erro' | 'aviso';
  texto: string;
  /** Tela do cliente que resolve o alerta, relativa a `/app/<cliente>/`. */
  destino: string;
};

/** A partir de quantos dias sem gasto vale avisar. */
export const DIAS_SEM_GASTO = 3;

function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);
}

export function alertasDoCliente(s: Sinais): AlertaCliente[] {
  const alertas: AlertaCliente[] = [];

  if (s.falhasCapi > 0) {
    alertas.push({
      tom: 'erro',
      texto:
        s.falhasCapi === 1
          ? '1 evento para a Meta falhou nos últimos 7 dias'
          : `${s.falhasCapi} eventos para a Meta falharam nos últimos 7 dias`,
      destino: 'rastreamento',
    });
  }

  if (s.ultimoGasto) {
    const dias = diasEntre(s.ultimoGasto, s.hoje);
    if (dias >= DIAS_SEM_GASTO) {
      alertas.push({
        tom: 'aviso',
        texto: `Sem gasto da Meta registrado há ${dias} dias`,
        destino: 'campanhas',
      });
    }
  }

  if (s.lacunas.length > 0) {
    alertas.push({
      tom: 'aviso',
      texto: `Banco desatualizado: falta ${s.lacunas.join(', ')}`,
      destino: 'visao-geral',
    });
  }

  return alertas;
}

export type Ritmo = {
  texto: string;
  tom: 'azul' | 'ambar' | 'verde' | 'vermelho' | 'neutro';
};

const RITMOS: Record<Recomendacao, Ritmo> = {
  aumentar: { texto: '↑ Aumentar', tom: 'azul' },
  reduzir: { texto: '↓ Reduzir', tom: 'ambar' },
  manter: { texto: '✓ No alvo', tom: 'verde' },
  estourado: { texto: '! Estourado', tom: 'vermelho' },
  fechado: { texto: 'Mês fechado', tom: 'neutro' },
  indefinido: { texto: 'Sem histórico', tom: 'neutro' },
};

export function ritmoDaVerba(o: Orcamento): Ritmo {
  if (o.investimento <= 0) return { texto: '! Sem verba', tom: 'ambar' };
  return RITMOS[o.recomendacao];
}

/** A ação na diária, curta o bastante para uma célula de tabela. */
export function textoDiaria(o: Orcamento): string {
  if (o.investimento <= 0) return 'Cadastrar verba';
  switch (o.recomendacao) {
    case 'aumentar':
    case 'reduzir':
      return `${fmtBRL(o.diarioAtual)} para ${fmtBRL(o.diarioIdeal)}/dia`;
    case 'manter':
      return `Manter ${fmtBRL(o.diarioAtual)}/dia`;
    case 'estourado':
      return 'Pausar ou aprovar mais';
    default:
      return o.diarioIdeal > 0 ? `${fmtBRL(o.diarioIdeal)}/dia até o fim do mês` : '-';
  }
}

/** Ordem na lista: quanto menor, mais cedo a linha aparece. */
export function prioridadeDaVerba(o: Orcamento): number {
  if (o.recomendacao === 'estourado') return 0;
  if (o.recomendacao === 'reduzir') return 1;
  if (o.recomendacao === 'aumentar') return 2;
  if (o.investimento <= 0) return 3;
  return 4;
}

export function precisaDeAjuste(o: Orcamento): boolean {
  return prioridadeDaVerba(o) <= 2;
}

/** Fração dos dias já terminados: onde o gasto "deveria" estar na barra. */
export function marcaDoMes(o: Pick<Orcamento, 'diasCompletos' | 'mes'>): number {
  return o.diasCompletos / diasDoMes(o.mes);
}
