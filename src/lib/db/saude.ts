import 'server-only';
import { LacunasDeEsquema, query } from '@/lib/db/pool';
import {
  BancoCliente,
  buscaCredenciaisCliente,
  leProdutosDosClientes,
  type AdAccount,
} from '@/lib/db/cliente';
import { env } from '@/lib/env';
import { limpaTextoDeErro, type DadosSaude, type ErroDeEnvio, type EstadoToken } from '@/lib/saude';

/**
 * Leitura da tela "Saúde". Só consulta: nada é gravado, no banco ou na Meta.
 */

const TIMEOUT_MS = 8_000;

/** Quantos clientes são lidos ao mesmo tempo, para não esgotar o pool. */
const EM_PARALELO = 3;

/**
 * Pergunta à Meta se o token do cliente lê a conta de anúncios dele.
 *
 * O token vai no cabeçalho, nunca na URL (URL aparece em log), e não sai
 * daqui: o retorno é só o estado.
 */
export async function verificaTokenMeta(conta: AdAccount): Promise<EstadoToken> {
  try {
    const credenciais = await buscaCredenciaisCliente(conta.client_db_name);
    const token = credenciais?.meta_access_token;
    if (!token) return { estado: 'sem_token' };

    const id = String(conta.ad_account_id ?? '').replace(/^act_/i, '');
    if (!/^\d+$/.test(id)) return { estado: 'sem_conta' };

    const r = await fetch(
      `https://graph.facebook.com/${env.meta.graphVersion}/act_${id}?fields=account_status`,
      {
        headers: { authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    const resposta = (await r.json().catch(() => ({}))) as {
      error?: { message?: string; code?: number; is_transient?: boolean };
    };
    if (r.ok && !resposta.error) return { estado: 'ok' };

    const detalhe = limpaTextoDeErro(resposta.error?.message ?? `HTTP ${r.status}`);
    const codigo = resposta.error?.code;
    if (codigo === 190) return { estado: 'invalido', detalhe };
    // Limite de chamadas e instabilidade da Meta não dizem nada sobre o token.
    const passageiro =
      resposta.error?.is_transient ||
      r.status >= 500 ||
      codigo === undefined ||
      [1, 2, 4, 17, 32, 613, 80004].includes(codigo);
    return { estado: passageiro ? 'nao_verificado' : 'sem_permissao', detalhe };
  } catch (erro) {
    console.error('[saude] falha ao verificar o token', conta.client_db_name, erro);
    return { estado: 'nao_verificado', detalhe: 'Falha de rede ao falar com a Meta.' };
  }
}

type DadosDoBanco = Omit<DadosSaude, 'produtos' | 'token' | 'sincronizacaoPedida'>;

async function leBanco(clientDb: string): Promise<DadosDoBanco> {
  const db = new BancoCliente(clientDb);
  const lacunas = new LacunasDeEsquema();

  /** `UNIX_TIMESTAMP` devolve o instante certo, qualquer que seja o fuso da sessão. */
  const ultimo = async (tabela: string, coluna: string) => {
    const linha = await lacunas.ou(
      db.queryOne<{ quando: number | null }>(
        `SELECT UNIX_TIMESTAMP(MAX(${coluna})) AS quando FROM ${db.tabela(tabela)}`,
      ),
      null,
    );
    return linha?.quando ? Number(linha.quando) : null;
  };

  type LinhaErro = { quando: number; evento: string; mensagem: string | null; total: number };

  const [
    ultimoLead,
    ultimoEventoPagina,
    ultimaMensagemWhatsapp,
    dadosMetaAtualizados,
    gasto,
    falhasCapi,
    falhasPagina,
  ] = await Promise.all([
    ultimo('customers', 'created_at'),
    ultimo('paginas_eventos', 'created_at'),
    ultimo('whatsapp_messages', 'created_at'),
    ultimo('meta_insights_daily', 'updated_at'),
    lacunas.ou(
      db.queryOne<{ ultimo: string | null }>(
        `SELECT DATE_FORMAT(MAX(\`date\`), '%Y-%m-%d') AS ultimo
           FROM ${db.tabela('meta_insights_daily')}
          WHERE entity_level = 'campaign' AND spend > 0`,
      ),
      null,
    ),
    lacunas.ou(
      db.queryOne<LinhaErro>(
        `SELECT UNIX_TIMESTAMP(created_at) AS quando, event_name AS evento,
                error_message AS mensagem, (SELECT COUNT(*) FROM ${db.tabela('meta_capi_events')}
                  WHERE status IN ('ERROR', 'FAILED') AND created_at >= NOW() - INTERVAL 7 DAY) AS total
           FROM ${db.tabela('meta_capi_events')}
          WHERE status IN ('ERROR', 'FAILED') AND created_at >= NOW() - INTERVAL 7 DAY
          ORDER BY created_at DESC LIMIT 1`,
      ),
      null,
    ),
    lacunas.ou(
      db.queryOne<LinhaErro>(
        `SELECT UNIX_TIMESTAMP(created_at) AS quando, event_name AS evento,
                capi_error AS mensagem, (SELECT COUNT(*) FROM ${db.tabela('paginas_eventos')}
                  WHERE capi_status = 'ERROR' AND created_at >= NOW() - INTERVAL 7 DAY) AS total
           FROM ${db.tabela('paginas_eventos')}
          WHERE capi_status = 'ERROR' AND created_at >= NOW() - INTERVAL 7 DAY
          ORDER BY created_at DESC LIMIT 1`,
      ),
      null,
    ),
  ]);

  const erro = (linha: LinhaErro | null, origem: ErroDeEnvio['origem']): ErroDeEnvio | null =>
    linha
      ? {
          quando: Number(linha.quando),
          evento: linha.evento,
          mensagem: limpaTextoDeErro(linha.mensagem) || 'Sem mensagem registrada.',
          origem,
        }
      : null;

  const erros = [erro(falhasCapi, 'formularios_whatsapp'), erro(falhasPagina, 'pagina')]
    .filter((e): e is ErroDeEnvio => e !== null)
    .sort((a, b) => b.quando - a.quando);

  return {
    ultimoLead,
    ultimoEventoPagina,
    ultimaMensagemWhatsapp,
    dadosMetaAtualizados,
    ultimoGasto: gasto?.ultimo ?? null,
    falhas: (Number(falhasCapi?.total) || 0) + (Number(falhasPagina?.total) || 0),
    ultimoErro: erros[0] ?? null,
    lacunas: lacunas.lista(),
  };
}

export type LinhaSaude = {
  conta: AdAccount;
  /** `null` quando a leitura do banco deste cliente falhou. */
  dados: DadosSaude | null;
  token: EstadoToken;
};

export async function buscaSaudeDosClientes(contas: AdAccount[]): Promise<LinhaSaude[]> {
  // As perguntas à Meta não usam o pool: vão todas juntas, antes.
  const tokens = Promise.all(contas.map(verificaTokenMeta));
  const [produtos, sincronizacoes] = await Promise.all([
    leProdutosDosClientes(),
    leSincronizacoes(),
  ]);
  const estados = await tokens;

  async function monta(conta: AdAccount, indice: number): Promise<LinhaSaude> {
    const token = estados[indice]!;
    try {
      const banco = await leBanco(conta.client_db_name);
      return {
        conta,
        token,
        dados: {
          ...banco,
          token,
          produtos: produtos.get(conta.client_db_name)?.produtos ?? [],
          sincronizacaoPedida: sincronizacoes.get(conta.client_db_name) ?? null,
        },
      };
    } catch (erro) {
      // Um banco com problema não pode derrubar a tela dos outros.
      console.error('[saude] falha ao ler o cliente', conta.client_db_name, erro);
      return { conta, token, dados: null };
    }
  }

  const linhas: LinhaSaude[] = [];
  for (let i = 0; i < contas.length; i += EM_PARALELO) {
    linhas.push(
      ...(await Promise.all(contas.slice(i, i + EM_PARALELO).map((c, j) => monta(c, i + j)))),
    );
  }
  return linhas;
}

/** Último pedido de sincronização de cada cliente, em epoch. */
async function leSincronizacoes(): Promise<Map<string, number>> {
  const linhas = await new LacunasDeEsquema().ou(
    query<{ client_db_name: string; quando: number | null }>(
      `SELECT client_db_name, UNIX_TIMESTAMP(last_sync_started_at) AS quando
         FROM trakeamento_controle.ad_accounts`,
    ),
    [],
  );
  return new Map(
    linhas.filter((l) => l.quando).map((l) => [l.client_db_name, Number(l.quando)]),
  );
}
