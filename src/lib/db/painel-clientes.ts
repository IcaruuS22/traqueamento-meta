import 'server-only';
import { LacunasDeEsquema } from '@/lib/db/pool';
import { BancoCliente, type AdAccount } from '@/lib/db/cliente';
import { gastoDoMes, leInvestimentosMensais, leMesesConfirmados } from '@/lib/db/orcamento';
import { avaliaOrcamento, type Orcamento } from '@/lib/orcamento';
import { condicaoTimestamp, dataParaEpochSec, epochSecParaData } from '@/lib/periodo';
import type { Sinais } from '@/lib/situacao-cliente';

/**
 * Dados da lista "Todos os clientes" e do "Precisa de atenção".
 *
 * Tudo se refere ao mês corrente: a verba é aprovada por mês, e a pergunta
 * da tela é "o que preciso ajustar hoje".
 */

export function hojeEmSaoPaulo(): string {
  return epochSecParaData(Math.floor(Date.now() / 1000));
}

export async function leSinais(db: BancoCliente, hoje: string): Promise<Sinais> {
  const lacunas = new LacunasDeEsquema();
  const falhas = await lacunas.ou(
    db.queryOne<{ total: number }>(
      `SELECT COUNT(*) AS total FROM ${db.tabela('meta_capi_events')}
        WHERE status IN ('ERROR', 'FAILED') AND created_at >= NOW() - INTERVAL 7 DAY`,
    ),
    null,
  );
  const gasto = await lacunas.ou(
    db.queryOne<{ ultimo: string | null }>(
      `SELECT DATE_FORMAT(MAX(\`date\`), '%Y-%m-%d') AS ultimo
         FROM ${db.tabela('meta_insights_daily')}
        WHERE entity_level = 'campaign' AND spend > 0`,
    ),
    null,
  );

  return {
    falhasCapi: Number(falhas?.total) || 0,
    ultimoGasto: gasto?.ultimo ?? null,
    hoje,
    lacunas: lacunas.lista(),
  };
}

/**
 * Leads e vendas do mês.
 *
 * Venda é o lead em etapa marcada como conversão (CRM ou WhatsApp), a
 * mesma definição das métricas, mais as compras da página de vendas. O
 * lead não soma uma conversão comercial extra se já possui pedidos.
 */
async function leadsEVendas(db: BancoCliente, mes: string) {
  const lacunas = new LacunasDeEsquema();
  const inicio = dataParaEpochSec(`${mes}-01`);
  const lead = condicaoTimestamp('c.created_at', inicio, null);
  const compra = condicaoTimestamp('p.created_at', inicio, null);

  const leads = await lacunas.ou(
    db.queryOne<{ total: number }>(
      `SELECT COUNT(*) AS total FROM ${db.tabela('customers')} c WHERE ${lead.sql}`,
      lead.params,
    ),
    null,
  );
  const porCrm = await lacunas.ou(
    db.query<{ id: number }>(
      `SELECT DISTINCT c.id FROM ${db.tabela('customers')} c
         JOIN ${db.tabela('crm_meta_event_map')} em
           ON em.status_id = c.current_stage AND em.is_conversion = 1
        WHERE ${lead.sql}`,
      lead.params,
    ),
    [],
  );
  const porWhatsapp = await lacunas.ou(
    db.query<{ id: number }>(
      `SELECT DISTINCT c.id FROM ${db.tabela('customers')} c
         JOIN ${db.tabela('whatsapp_conversations')} wc ON wc.customer_id = c.id
         JOIN ${db.tabela('whatsapp_event_map')} em
           ON em.estagio = wc.status AND em.is_conversion = 1
        WHERE ${lead.sql}`,
      lead.params,
    ),
    [],
  );
  const porPagina = await lacunas.ou(
    db.query<{ id: number | null }>(
      `SELECT p.customer_id AS id FROM ${db.tabela('paginas_eventos')} p
        WHERE p.event_name = 'Purchase' AND ${compra.sql}`,
      compra.params,
    ),
    [],
  );

  const compradores = new Set([...porCrm, ...porWhatsapp].map((l) => String(l.id)));
  // Um cliente pode pagar vários pedidos no mesmo mês.
  for (const { id } of porPagina) {
    if (id !== null) compradores.delete(String(id));
  }

  return { leads: Number(leads?.total) || 0, vendas: compradores.size + porPagina.length };
}

export type LinhaPainel = {
  conta: AdAccount;
  orcamento: Orcamento;
  /** `true` quando o valor do mês ainda é o repetido do mês anterior. */
  aConfirmar: boolean;
  leads: number;
  vendas: number;
  sinais: Sinais;
  /** A leitura do banco deste cliente falhou. */
  indisponivel: boolean;
};

/** Quantos clientes são lidos ao mesmo tempo, para não esgotar o pool. */
const EM_PARALELO = 3;

export async function buscaPainelDeClientes(contas: AdAccount[]): Promise<LinhaPainel[]> {
  const hoje = hojeEmSaoPaulo();
  const mes = hoje.slice(0, 7);
  const [verbas, confirmados] = await Promise.all([
    leInvestimentosMensais(),
    leMesesConfirmados(mes),
  ]);

  async function monta(conta: AdAccount): Promise<LinhaPainel> {
    const investimento = verbas.get(conta.client_db_name) ?? null;
    const aConfirmar =
      investimento !== null && confirmados !== null && !confirmados.has(conta.client_db_name);

    try {
      const db = new BancoCliente(conta.client_db_name);
      const gasto = await gastoDoMes(db, mes, hoje, hoje);
      const totais = await leadsEVendas(db, mes);
      const sinais = await leSinais(db, hoje);
      return {
        conta,
        orcamento: avaliaOrcamento({
          investimento,
          gasto: gasto.total,
          gastoAteOntem: gasto.ateOntem,
          mes,
          hoje,
        }),
        aConfirmar,
        ...totais,
        sinais,
        indisponivel: false,
      };
    } catch (erro) {
      // Um banco com problema não pode derrubar a lista dos outros.
      console.error('[painel] falha ao ler o cliente', conta.client_db_name, erro);
      return {
        conta,
        orcamento: avaliaOrcamento({ investimento, gasto: 0, mes, hoje }),
        aConfirmar,
        leads: 0,
        vendas: 0,
        sinais: { falhasCapi: 0, ultimoGasto: null, hoje, lacunas: [] },
        indisponivel: true,
      };
    }
  }

  const linhas: LinhaPainel[] = [];
  for (let i = 0; i < contas.length; i += EM_PARALELO) {
    linhas.push(...(await Promise.all(contas.slice(i, i + EM_PARALELO).map(monta))));
  }
  return linhas;
}
