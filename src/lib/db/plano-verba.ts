import 'server-only';
import { LacunasDeEsquema } from '@/lib/db/pool';
import type { BancoCliente } from '@/lib/db/cliente';
import { buscaHierarquia } from '@/lib/db/campanhas';
import { resolvePeriodo } from '@/lib/periodo';
import type { CampanhaVerba } from '@/lib/plano-verba';

/**
 * Campanhas ativas com orçamento diário e o resultado dos últimos 30 dias.
 *
 * Campanha sem diária própria usa a soma dos conjuntos ativos. Orçamento
 * vitalício fica de fora: não existe diária para ajustar.
 */
export async function leCampanhasParaPlano(
  db: BancoCliente,
): Promise<{ campanhas: CampanhaVerba[]; semDiaria: number }> {
  const lacunas = new LacunasDeEsquema();
  const [orcamentos, desempenho] = await Promise.all([
    lacunas.ou(
      db.query<{
        campaign_id: string;
        campaign_name: string | null;
        daily_budget: string | number | null;
        conjuntos: string | number | null;
      }>(
        `SELECT c.campaign_id, c.campaign_name, c.daily_budget,
                (SELECT SUM(a.daily_budget) FROM ${db.tabela('meta_adsets')} a
                  WHERE a.campaign_id = c.campaign_id AND a.status = 'ACTIVE') AS conjuntos
           FROM ${db.tabela('meta_campaigns')} c
          WHERE c.status = 'ACTIVE'`,
      ),
      [],
    ),
    buscaHierarquia(db, 'campaign', resolvePeriodo({ range: '30d' })),
  ]);

  const porId = new Map(desempenho.linhas.map((l) => [String(l.id), l]));
  const campanhas: CampanhaVerba[] = [];
  let semDiaria = 0;

  for (const c of orcamentos) {
    const propria = Number(c.daily_budget) || 0;
    const diaria = propria || Number(c.conjuntos) || 0;
    if (diaria <= 0) {
      semDiaria++;
      continue;
    }
    const resultado = porId.get(String(c.campaign_id));
    campanhas.push({
      id: String(c.campaign_id),
      nome: c.campaign_name || String(c.campaign_id),
      diaria,
      nosConjuntos: propria <= 0,
      gasto: Number(resultado?.spend) || 0,
      leads: Number(resultado?.total_leads) || 0,
    });
  }

  return { campanhas, semDiaria };
}
