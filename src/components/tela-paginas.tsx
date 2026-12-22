import Link from 'next/link';
import { requireClientAccess } from '@/lib/auth/guard';
import {
  buscaCampanhasMeta,
  buscaPainelPaginas,
  type CampanhaMeta,
  type LinhaAgrupada,
  type PainelPaginas,
} from '@/lib/db/paginas';
import { listaSites, type SitePagina } from '@/lib/db/paginas-sites';
import { primeiroLeadEm } from '@/lib/db/metricas';
import { lacunaDeEsquema } from '@/lib/db/pool';
import { resolvePeriodo, rotuloPeriodo } from '@/lib/periodo';
import { fmtBRL, fmtDataHora, fmtDec, fmtInt, ouTraco } from '@/lib/format';
import { Card, Funil, KpiCard, Tabela, Vazio } from '@/components/dados';
import { PageHero } from '@/components/hero';
import { SeletorPeriodo } from '@/components/seletores';

/**
 * Telas da Página de vendas — o funil do site: quem visitou, quem deixou
 * contato, quem foi para o checkout e quem comprou.
 *
 * Duas abas usam este componente: Métricas (KPIs, funil e agrupamentos) e
 * Últimos Eventos (a lista com o status da Conversions API). Carregam o
 * mesmo painel, então dividem a consulta e o filtro de site.
 *
 * Visitante, lead e checkout contam pessoas (um visitante que recarrega a
 * página dez vezes é um visitante); compra conta pedidos. A receita é a
 * soma do valor informado pela plataforma de checkout ou pela página de
 * obrigado, sem descontar taxa.
 */

const ROTULO_EVENTO: Record<string, string> = {
  PageView: 'Visita',
  ViewContent: 'Visualização de conteúdo',
  Lead: "Lead capturado",
  InitiateCheckout: "Checkout iniciado",
  Purchase: 'Compra',
  PaymentExpired: 'Pagamento expirado',
  PaymentPending: 'Pagamento pendente',
  PaymentRefunded: 'Reembolso',
  PaymentChargeback: 'Contestação',
};

const ROTULO_CAPI: Record<string, { texto: string; classe: string }> = {
  SENT: { texto: 'Enviado', classe: 'text-emerald-700' },
  SKIPPED: { texto: 'Não enviado', classe: 'text-[var(--text-tertiary)]' },
  ERROR: { texto: 'Erro', classe: 'text-red-700' },
  PENDING: { texto: 'Pendente', classe: 'text-amber-700' },
};

function taxa(parte: number, todo: number): string {
  return todo ? `${fmtDec((parte / todo) * 100, 1)}%` : '-';
}

function TabelaAgrupada({ linhas, rotulo }: { linhas: LinhaAgrupada[]; rotulo: string }) {
  if (!linhas.length) return <Vazio>Nenhum evento no período.</Vazio>;
  return (
    <Tabela colunas={[rotulo, 'Visitantes', 'Leads', 'Checkouts', 'Compras', 'Receita', 'Conversão']}>
      {linhas.map((l) => (
        <tr key={l.chave}>
          <td className="max-w-[320px] truncate" title={l.chave}>
            {l.chave}
          </td>
          <td>{fmtInt(l.visitantes)}</td>
          <td>{fmtInt(l.leads)}</td>
          <td>{fmtInt(l.checkouts)}</td>
          <td>{fmtInt(l.compras)}</td>
          <td className="whitespace-nowrap">{fmtBRL(l.receita)}</td>
          <td>{taxa(l.compras, l.visitantes)}</td>
        </tr>
      ))}
    </Tabela>
  );
}

function TabelaCampanhasMeta({ linhas }: { linhas: CampanhaMeta[] }) {
  const custo = (gasto: number, qtd: number) => (qtd ? fmtBRL(gasto / qtd) : '-');
  return (
    <Tabela
      colunas={['Campanha', 'Gasto', 'Cliques', 'CPC', 'Visitantes', 'Custo/visitante', 'Leads', 'Compras', 'Custo/compra', 'Receita', 'ROAS']}
    >
      {linhas.map((l) => (
        <tr key={l.id}>
          <td className="max-w-[280px] truncate" title={l.nome ?? l.id}>
            {l.nome ?? `Campanha ${l.id}`}
          </td>
          <td className="whitespace-nowrap">{fmtBRL(l.gasto)}</td>
          <td>{fmtInt(l.cliques)}</td>
          <td className="whitespace-nowrap">{custo(l.gasto, l.cliques)}</td>
          <td>{fmtInt(l.visitantes)}</td>
          <td className="whitespace-nowrap">{custo(l.gasto, l.visitantes)}</td>
          <td>{fmtInt(l.leads)}</td>
          <td>{fmtInt(l.compras)}</td>
          <td className="whitespace-nowrap">{custo(l.gasto, l.compras)}</td>
          <td className="whitespace-nowrap">{fmtBRL(l.receita)}</td>
          <td>{l.gasto ? `${fmtDec(l.receita / l.gasto, 2)}x` : '-'}</td>
        </tr>
      ))}
    </Tabela>
  );
}

export async function TelaPaginas({
  cliente,
  busca,
  secao,
}: {
  cliente: string;
  busca: Record<string, string | string[] | undefined>;
  secao: 'metricas' | 'eventos';
}) {
  // A checagem se repete aqui mesmo já existindo no layout: no Next,
  // layout e página são renderizados de forma independente.
  const { usuario, conta, db } = await requireClientAccess(decodeURIComponent(cliente));

  const um = (chave: string) => {
    const v = busca[chave];
    return Array.isArray(v) ? v[0] : v;
  };
  const periodo = resolvePeriodo({
    range: um('range'),
    date_from: um('date_from'),
    date_to: um('date_to'),
    channel: 'geral',
  });

  const filtro = secao === 'eventos' ? um('filtro') : '';
  const antes = Number(um('antes'));
  let sites: SitePagina[] = [];
  let painel: PainelPaginas | null = null;
  let campanhasMeta: CampanhaMeta[] | null = null;
  let semTabela = false;
  try {
    sites = await listaSites(conta.client_db_name);
    // Site de outro cliente ou inexistente cai para "todos", em vez de
    // virar filtro que nunca casa.
    const pedido = Number(um('site'));
    const siteId = sites.some((s) => s.id === pedido) ? pedido : null;
    painel = await buscaPainelPaginas(db, periodo, siteId, filtro, Number.isSafeInteger(antes) && antes > 0 ? antes : 0);
    if (secao === 'metricas') campanhasMeta = await buscaCampanhasMeta(db, periodo, siteId);
  } catch (erro) {
    if (!lacunaDeEsquema(erro)) throw erro;
    semTabela = true;
  }
  const minimo = await primeiroLeadEm(db);
  const siteAtual = Number(um('site')) || null;

  const basePaginas = `/app/${encodeURIComponent(conta.client_db_name)}/paginas`;
  // Período e site acompanham a troca de aba e de site.
  const hrefSite = (id: number | null, aba: 'metricas' | 'eventos' = secao) => {
    const qs = new URLSearchParams();
    for (const chave of ['range', 'date_from', 'date_to'] as const) {
      const v = um(chave);
      if (v) qs.set(chave, v);
    }
    if (id) qs.set('site', String(id));
    const s = qs.toString();
    return `${basePaginas}${aba === 'eventos' ? '/eventos' : ''}${s ? `?${s}` : ''}`;
  };

  const cabecalho = (
    <PageHero
      titulo={secao === 'eventos' ? 'Últimos Eventos' : 'Métricas'}
      acoes={<SeletorPeriodo minimo={minimo} />}
    />
  );

  if (semTabela || !painel) {
    return (
      <>
        {cabecalho}
        <p className="rounded-[var(--radius-control)] bg-amber-50 px-3 py-2 text-sm text-amber-700">
          O rastreio de páginas ainda não foi ativado para este cliente. Falta rodar a migração do
          banco; fale com o administrador.
        </p>
      </>
    );
  }

  if (!sites.length) {
    return (
      <>
        {cabecalho}
        <Vazio>
          {usuario.papel === 'admin' ? (
            <>
              Nenhum site cadastrado ainda.{' '}
              <Link href={`${basePaginas}/config`} className="underline">
                Cadastre o site em Configuração
              </Link>{' '}
              e cole a tag na página.
            </>
          ) : (
            'Nenhum site cadastrado ainda. O administrador cadastra o site e passa a tag para colar na página.'
          )}
        </Vazio>
      </>
    );
  }

  const t = painel.totais;
  function linkEventos(tipo = '', cursor = 0) {
    const url = new URL(hrefSite(siteAtual, 'eventos'), 'https://local');
    if (tipo) url.searchParams.set('filtro', tipo);
    if (cursor) url.searchParams.set('antes', String(cursor));
    return url.pathname + url.search;
  }

  return (
    <>
      {cabecalho}

      <p className="mb-4 text-body-small text-tertiary">{rotuloPeriodo(periodo)}</p>

      {sites.length > 1 ? (
        <div className="mb-4 flex flex-wrap gap-2 text-xs">
          <Link
            href={hrefSite(null)}
            className={`btn-ghost px-2 py-1 ${siteAtual ? '' : 'font-semibold underline'}`}
          >
            Todos os sites
          </Link>
          {sites.map((s) => (
            <Link
              key={s.id}
              href={hrefSite(s.id)}
              className={`btn-ghost px-2 py-1 ${siteAtual === s.id ? 'font-semibold underline' : ''}`}
            >
              {s.nome}
              {s.ativo ? '' : ' (pausado)'}
            </Link>
          ))}
        </div>
      ) : null}

      {painel.errosCapi > 0 ? (
        <details className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm">
          <summary className="cursor-pointer">{fmtInt(painel.errosCapi)} eventos sem confirmação da Meta · Ver motivos</summary>
          {painel.falhas.map((f,i) => <p className="my-2 break-words" key={i}>{f.n} × {f.event_name} — {f.motivo}</p>)}
          <Link className="underline" href={linkEventos('erros')}>Abrir eventos com falha</Link>
        </details>
      ) : null}

      {secao === 'metricas' ? (
      <>
      <div className="kpi-grid" style={{gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 175px),1fr))"}}>
        <KpiCard
          rotulo="Visitantes"
          valor={fmtInt(t.visitantes)}
          dica={`Pessoas distintas que abriram alguma página (${fmtInt(t.visualizacoes)} visualizações no total).`}
        />
        <KpiCard
          rotulo="Leads"
          valor={fmtInt(t.leads)}
          dica="Pessoas que enviaram um formulário da página com e-mail ou telefone."
        />
        <KpiCard
          rotulo="Foram ao checkout"
          valor={fmtInt(t.checkouts)}
          dica="Pessoas que clicaram no botão de compra e foram para a plataforma de checkout."
        />
        <KpiCard
          rotulo="Compras"
          valor={fmtInt(t.compras)}
          dica="Vendas aprovadas no período, vindas do webhook da plataforma ou da página de obrigado."
        />
        <KpiCard
          rotulo="Receita"
          valor={fmtBRL(t.receita)}
          dica="Soma do valor das compras aprovadas, como a plataforma informou (sem descontar taxa)."
        />
        <KpiCard
          rotulo="Ticket médio" valor={t.compras ? fmtBRL(t.receita / t.compras) : '—'} dica="Receita por compra." />
        <KpiCard
          rotulo="Compras / checkout" valor={taxa(t.compras, t.checkouts)} dica="Pedidos por visitante que iniciou checkout." />
        <KpiCard
          rotulo="Conversão do site"
          valor={taxa(t.compras, t.visitantes)}
          dica="Compras divididas por visitantes."
        />
      </div>

      <Card titulo="Funil" className="mt-4">
        <Funil
          id="funil-paginas"
          itens={[
            { label: 'Visitantes', count: t.visitantes },
            ...(t.leads ? [{ label: 'Leads', count: t.leads }] : []),
            { label: 'Checkout', count: t.checkouts },
            { label: 'Compras', count: t.compras },
          ]}
        />
      </Card>

      <Card
        titulo="Por campanha"
        descricao="Agrupado pelo utm_campaign da primeira visita da pessoa."
        className="mt-4"
      >
        <TabelaAgrupada linhas={painel.porCampanha} rotulo="Campanha" />
      </Card>

      {campanhasMeta && campanhasMeta.length > 0 && (
        <Card
          titulo="Gasto da Meta por campanha"
          descricao="Gasto e cliques vêm do Gerenciador de Anúncios (sincronizado). Visitantes e vendas são os da página, ligados pelo ID da campanha ou pelo nome igual ao utm_campaign."
          className="mt-4"
        >
          <TabelaCampanhasMeta linhas={campanhasMeta} />
        </Card>
      )}

      <Card titulo="Por página" className="mt-4">
        <TabelaAgrupada linhas={painel.porPagina} rotulo="Página" />
      </Card>
      </>
      ) : (
      <Card
        titulo="Últimos eventos"
        descricao="Abra o evento para conferir o pedido, o identificador e o motivo do status."
      >
        <nav className="flex flex-wrap gap-4 py-3 text-sm">
          {(['','compras','transacoes','erros']).map((tipo,i) => <Link key={tipo} className={(filtro ?? '') === tipo ? 'font-semibold underline underline-offset-4' : ''} href={linkEventos(tipo)}>{['Atividade','Compras','Transações','Falhas da API'][i]}</Link>)}
          {painel.recentes.length > 50 && <Link href={linkEventos(filtro,painel.recentes[49].id)}>Próximos 50 →</Link>}
        </nav>
        {painel.recentes.length ? (
          <Tabela colunas={['Quando', 'Evento', 'Pessoa', 'Página', 'Valor', 'Origem', 'Meta']}>
            {painel.recentes.slice(0,50).map((e, i) => {
              const capi = ROTULO_CAPI[e.capi_status] ?? { texto: e.capi_status, classe: '' };
              return (
                <tr key={`${e.created_at}-${i}`}>
                  <td className="whitespace-nowrap">{fmtDataHora(e.created_at)}</td>
                  <td><details><summary className="cursor-pointer">{ROTULO_EVENTO[e.event_name] ?? e.event_name}</summary>
                    <div className="text-xs break-all">{e.event_name} · {e.event_id}<br/>{e.order_id} {e.plataforma}<br/>{e.capi_error}</div>
                  </details></td>
                  <td>{ouTraco(e.nome)}</td>
                  <td className="max-w-[220px] truncate" title={e.page_path ?? undefined}>
                    {e.page_path ?? (e.plataforma ? `webhook ${e.plataforma}` : '-')}
                  </td>
                  <td className="whitespace-nowrap">{e.value === null ? '-' : fmtBRL(e.value)}</td>
                  <td className="max-w-[200px] truncate">
                    {ouTraco([e.utm_source, e.utm_campaign].filter(Boolean).join(' / '))}
                  </td>
                  <td className={capi.classe} title={e.capi_error ?? undefined}>
                    {e.capi_error === "Envio delegado ao ggCheckout" ? "Via ggCheckout" : e.capi_error === "Registro financeiro interno" ? "Interno" : capi.texto}
                  </td>
                </tr>
              );
            })}
          </Tabela>
        ) : (
          <Vazio>Nenhum evento para este filtro.</Vazio>
        )}
      </Card>
      )}
    </>
  );
}
