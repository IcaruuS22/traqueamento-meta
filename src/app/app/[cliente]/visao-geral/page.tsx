import { vendasDoSite } from "@/lib/db/paginas";
import { lacunaDeEsquema } from "@/lib/db/pool";
import { fmtInt, fmtBRL } from "@/lib/format";
import type { Metadata } from "next";
import Link from "next/link";
import { requireClientAccessPagina } from "@/lib/auth/guard";
import {
  buscaMetricas,
  primeiroLeadEm,
  type Metricas,
} from "@/lib/db/metricas";
import { visibilidadeMetricas } from "@/lib/db/prefs";
import type { BancoCliente } from "@/lib/db/cliente";
import { buscaOrcamentoDoMes, leMesesConfirmados } from "@/lib/db/orcamento";
import { hojeEmSaoPaulo, leSinais } from "@/lib/db/painel-clientes";
import type { Orcamento } from "@/lib/orcamento";
import {
  alertasDoCliente,
  textoDiaria,
  type AlertaCliente,
} from "@/lib/situacao-cliente";
import {
  resolvePeriodo,
  preencheDias,
  agrupaSerie,
  rotuloPeriodo,
  CANAIS,
  type Canal,
} from "@/lib/periodo";
import { kpisDoEscopo } from "@/lib/kpis";
import { montaRankingPerdas } from "@/lib/perdas";
import {
  Card,
  KpiCard,
  Funil,
  GraficoDiario,
  MotivosDePerda,
  TempoEntreEtapas,
  Vazio,
} from "@/components/dados";
import { PageHero } from "@/components/hero";
import { SeletorPeriodo } from "@/components/seletores";
import { ListaLeads } from "@/components/lista-leads";
import { SeletorMetricas } from "@/components/seletor-metricas";
import { BotoesMeta } from "@/components/botoes-meta";
import { ultimaSyncIso } from "@/lib/atualizacao";
import { ResumoVerba } from "@/components/cartao-verba";
import { ExportarPdf } from "@/components/exportar-pdf";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Início | Trakeamento" };

/**
 * Início do cliente (todos os canais) e "Resultados" de Formulários e
 * WhatsApp (`?channel=`).
 *
 * Server Component que consulta o MySQL direto, sem passar por uma rota
 * `/api` intermediária: o painel antigo precisava do fetch porque o HTML
 * era estático, mas aqui isso só acrescentaria um round-trip e uma
 * segunda conexão ao banco por render. As rotas `/api` ficam para o que
 * o navegador realmente precisa chamar sozinho (paginação, lazy-load).
 */

/**
 * Monta os cards a partir do catálogo compartilhado com o PDF.
 *
 * O que é só da tela — minigráfico e o destaque da taxa alta —
 * entra aqui; rótulo, formatação e regra de canal vêm de `lib/kpis` para
 * que a exportação nunca mostre um número diferente do da tela.
 */
function montaKpis(
  m: Metricas,
  serie: number[],
  canal: Canal,
  visiveis: Map<string, boolean>,
) {
  const cmp = m.comparativo_anterior;
  return kpisDoEscopo(canal, visiveis).map((k) => ({
    id: k.id,
    rotulo: k.rotulo,
    valor: k.valor(m),
    dica: k.dica(m),
    atual: k.atual?.(m),
    anterior: cmp && k.anterior ? k.anterior(cmp) : undefined,
    melhorQuandoCai: k.melhorQuandoCai,
    destaque:
      k.id === "taxa_conversao" &&
      m.taxa_conversao !== null &&
      m.taxa_conversao >= 20,
    spark: k.id === "total_leads" ? serie : undefined,
  }));
}

/** Rótulo do período no título do gráfico, como no painel. */
function rotuloGrafico(
  range: string,
  periodo: Parameters<typeof rotuloPeriodo>[0],
): string {
  if (range === "custom") return "período personalizado";
  return rotuloPeriodo(periodo).toLowerCase();
}

const TITULOS: Record<Canal, { titulo: string; descricao: string }> = {
  geral: {
    titulo: "Início",
    descricao: "O que precisa de ação e os resultados.",
  },
  form: {
    titulo: "Resultados dos Formulários",
    descricao:
      "Leads de formulário instantâneo e eventos enviados para a Meta.",
  },
  whatsapp: {
    titulo: "Resultados do WhatsApp",
    descricao: "Leads de WhatsApp e eventos enviados para a Meta.",
  },
};

/** Verba do mês corrente e os sinais de problema do cliente. */
async function buscaVerbaDoInicio(clientDb: string, db: BancoCliente) {
  const hoje = hojeEmSaoPaulo();
  const [{ orcamento }, confirmados, sinais] = await Promise.all([
    buscaOrcamentoDoMes(clientDb, db, null),
    leMesesConfirmados(hoje.slice(0, 7)),
    leSinais(db, hoje),
  ]);
  return {
    orcamento,
    aConfirmar:
      orcamento.investimento > 0 &&
      confirmados !== null &&
      !confirmados.has(clientDb),
    // A falta de tabela já tem aviso próprio no corpo da tela.
    alertas: alertasDoCliente({ ...sinais, lacunas: [] }),
  };
}

function PrecisaDeAtencao({
  cliente,
  orcamento,
  aConfirmar,
  alertas,
}: {
  cliente: string;
  orcamento: Orcamento;
  /** A verba do mês é a repetida do mês anterior e ninguém confirmou. */
  aConfirmar: boolean;
  alertas: AlertaCliente[];
}) {
  const base = `/app/${encodeURIComponent(cliente)}`;
  const itens = alertas.map((a) => ({ ...a }));
  const { recomendacao, investimento } = orcamento;
  if (investimento <= 0) {
    itens.push({
      tom: "aviso",
      texto: "Verba do mês sem valor aprovado",
      destino: "campanhas/verba",
    });
  } else if (["aumentar", "reduzir", "estourado"].includes(recomendacao)) {
    itens.push({
      tom: recomendacao === "estourado" ? "erro" : "aviso",
      texto: `Ajustar diária: ${textoDiaria(orcamento)}`,
      destino: "campanhas/verba",
    });
  }
  if (aConfirmar) {
    itens.push({
      tom: "aviso",
      texto: "Confirmar a verba do mês (repetida do mês anterior)",
      destino: "campanhas/verba",
    });
  }

  return (
    <Card titulo="Precisa de atenção" className="mb-4">
      {itens.length === 0 ? (
        <p className="text-sm text-green-700">
          Tudo certo: verba no ritmo e nenhuma falha.
        </p>
      ) : (
        <ul className="lista-atencao">
          {itens.map((i) => (
            <li key={i.texto}>
              <span
                className={i.tom === "erro" ? "text-red-700" : "text-amber-700"}
              >
                {i.texto}
              </span>
              <Link
                href={`${base}/${i.destino}`}
                className="btn btn-secondary btn-sm"
              >
                Resolver
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default async function PaginaVisaoGeral({
  params,
  searchParams,
}: {
  params: Promise<{ cliente: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { cliente } = await params;
  const busca = await searchParams;

  // A checagem se repete aqui mesmo já existindo no layout: no Next,
  // layout e página são renderizados de forma independente.
  const { conta, db } = await requireClientAccessPagina(
    decodeURIComponent(cliente),
  );

  const um = (chave: string) => {
    const v = busca[chave];
    return Array.isArray(v) ? v[0] : v;
  };

  // O canal vem da URL: Início, Resultados dos Formulários e Resultados
  // do WhatsApp caem nesta mesma rota.
  const canalBruto = String(um("channel") ?? "geral").toLowerCase();
  const canal: Canal = (CANAIS as readonly string[]).includes(canalBruto)
    ? (canalBruto as Canal)
    : "geral";

  const periodo = resolvePeriodo({
    range: um("range"),
    date_from: um("date_from"),
    date_to: um("date_to"),
    channel: canal,
  });

  // As três consultas disparam em paralelo e são aguardadas aqui, no mesmo
  // molde de Campanhas: cada uma é uma ida ao banco remoto e não dependem
  // entre si, então vão juntas em vez de em série. As métricas ficam
  // resolvidas antes do JSX — o corpo é um Server Component síncrono que só
  // recebe os dados prontos, sem promise cruzando fronteira de componente.
  const [metricas, visiveis, minimo, verba, vendas] = await Promise.all([
    buscaMetricas(db, periodo),
    visibilidadeMetricas(conta.client_db_name),
    primeiroLeadEm(db),
    canal === "geral" ? buscaVerbaDoInicio(conta.client_db_name, db) : null,
    canal === "geral" ? vendasDoSite(db, periodo).catch((erro) => {
      if (lacunaDeEsquema(erro)) return null;
      throw erro;
    }) : null,
  ]);

  // Período e canal acompanham a paginação de "Últimos leads"; o resto da
  // query string da tela não é filtro de dados.
  const qsLeads = new URLSearchParams({ channel: periodo.canal });
  for (const chave of ["range", "date_from", "date_to"] as const) {
    const v = um(chave);
    if (v) qsLeads.set(chave, v);
  }

  return (
    <>
      <PageHero
        titulo={TITULOS[canal].titulo}
        acoes={
          <>
            <SeletorPeriodo minimo={minimo} />
            <SeletorMetricas
              cliente={conta.client_db_name}
              grupo="kpi"
              visiveis={Object.fromEntries(visiveis)}
            />
            <BotoesMeta
              cliente={conta.client_db_name}
              ultimaSync={ultimaSyncIso(conta.last_sync_started_at)}
            />
            <ExportarPdf cliente={conta.client_db_name} />
          </>
        }
      />

      {verba && mostra(visiveis, "secao_verba") ? (
        <>
          <ResumoVerba
            orcamento={verba.orcamento}
            link={`/app/${encodeURIComponent(conta.client_db_name)}/campanhas/verba`}
            className="mb-4"
          />
          <PrecisaDeAtencao
            cliente={conta.client_db_name}
            orcamento={verba.orcamento}
            aConfirmar={verba.aConfirmar}
            alertas={verba.alertas}
          />
        </>
      ) : null}

      {vendas && vendas.compras > 0 && (
        <Card titulo="Vendas do site" descricao="Pedidos registrados no período, separados das conversões comerciais." className="mb-4">
          <div className="kpi-grid">
            <KpiCard rotulo="Compras" valor={fmtInt(vendas.compras)} dica="Um registro por identificador de compra." />
            <KpiCard rotulo="Receita bruta" valor={fmtBRL(vendas.receita)} dica="Antes de taxas e estornos." />
            <KpiCard rotulo="Ticket médio" valor={fmtBRL(vendas.receita / vendas.compras)} dica="Receita por pedido." />
          </div>
        </Card>
      )}
      <CorpoMetricas
        metricas={metricas}
        periodo={periodo}
        visiveis={visiveis}
        cliente={conta.client_db_name}
        qsLeads={qsLeads.toString()}
      />
    </>
  );
}

/** Seção ligada? Sem preferência salva, aparece. */
function mostra(visiveis: Map<string, boolean>, chave: string): boolean {
  return visiveis.get(chave) !== false;
}

/**
 * Corpo da visão geral: KPIs, funil, gráfico diário e últimos leads.
 *
 * Recebe as métricas já resolvidas pela página. Separá-lo em um componente
 * mantém a função principal legível; a busca de dados fica toda no
 * `Promise.all` da página, e o corpo só formata o que já chegou pronto.
 */
function CorpoMetricas({
  metricas,
  periodo,
  visiveis,
  cliente,
  qsLeads,
}: {
  metricas: Metricas;
  periodo: ReturnType<typeof resolvePeriodo>;
  visiveis: Map<string, boolean>;
  cliente: string;
  qsLeads: string;
}) {
  const serie = preencheDias(
    metricas.leads_por_dia,
    periodo.inicioSec,
    periodo.fimSec,
  );
  const kpis = montaKpis(
    metricas,
    serie.map((p) => p.total),
    periodo.canal,
    visiveis,
  );

  const mostraFunil = mostra(visiveis, "secao_funil");
  const mostraLeadsDia = mostra(visiveis, "secao_leads_dia");

  return (
    <>
      {metricas.lacunas_de_esquema.length ? (
        <p className="mb-4 rounded-[var(--radius-control)] bg-amber-50 px-3 py-2 text-sm text-amber-700">
          O banco deste cliente está atrás do template. Falta:{" "}
          <strong>{metricas.lacunas_de_esquema.join(", ")}</strong>. As métricas
          que dependem disso aparecem como zero, e zero aqui é falta de
          migração, não falta de resultado.
        </p>
      ) : null}

      {mostra(visiveis, "secao_kpis") ? (
        kpis.length ? (
          <div className="kpi-grid">
            {kpis.map((k) => (
              <KpiCard key={k.id} {...k} />
            ))}
          </div>
        ) : (
          <Vazio>
            Nenhuma métrica está visível. Marque alguma em
            &quot;Personalizar&quot;.
          </Vazio>
        )
      ) : null}

      {mostraFunil || mostraLeadsDia ? (
        <div className="panel-grid">
          {mostraFunil ? (
            <Card
              titulo="Funil de vendas"
              descricao="Eventos enviados à Meta dentro do período, mesmo de leads que chegaram antes."
            >
              <Funil
                id="eventosPorNome"
                itens={metricas.eventos_por_nome.map((e) => ({
                  label: e.event_name,
                  count: Number(e.total),
                }))}
              />
            </Card>
          ) : null}

          {mostraLeadsDia ? (
            <Card
              titulo={`Leads capturados: ${rotuloGrafico(periodo.range, periodo)}`}
            >
              <GraficoDiario serie={agrupaSerie(serie)} />
            </Card>
          ) : null}
        </div>
      ) : null}

      {mostra(visiveis, "secao_tempo_etapas") ? (
        <Card
          titulo="Tempo médio entre etapas"
          descricao="Leads com algum evento no período, contando a jornada inteira de cada um."
          className="mt-4"
        >
          <TempoEntreEtapas itens={metricas.tempo_medio_entre_etapas} />
        </Card>
      ) : null}

      {mostra(visiveis, "secao_perdas") ? (
        <Card
          titulo="Motivos de perda"
          descricao="Por que os leads do período não fecharam, do motivo mais frequente para o menos."
          className="mt-4"
        >
          <MotivosDePerda
            ranking={montaRankingPerdas(metricas.motivos_de_perda)}
          />
        </Card>
      ) : null}

      {mostra(visiveis, "secao_ultimos_leads") ? (
        <Card titulo="Últimos leads" className="mt-4">
          {metricas.ultimos_leads.length ? (
            <ListaLeads
              cliente={cliente}
              iniciais={metricas.ultimos_leads}
              busca={qsLeads}
              etapas={metricas.etapas_de_leads}
            />
          ) : (
            <Vazio>Nenhum lead no período.</Vazio>
          )}
        </Card>
      ) : null}
    </>
  );
}
