import Link from 'next/link';
import type { Metadata } from 'next';
import { clientesDoUsuario, requireAuthPagina } from '@/lib/auth/guard';
import { buscaPainelDeClientes, type LinhaPainel } from '@/lib/db/painel-clientes';
import { EditorVerba } from '@/components/editor-verba';
import { TONS } from '@/components/orcamento-mensal';
import { PageHero } from '@/components/hero';
import { KpiCard } from '@/components/dados';
import { fmtBRL, fmtInt } from '@/lib/format';
import { rotuloDoMes } from '@/lib/orcamento';
import {
  alertasDoCliente,
  marcaDoMes,
  precisaDeAjuste,
  prioridadeDaVerba,
  ritmoDaVerba,
  textoDiaria,
} from '@/lib/situacao-cliente';

export const metadata: Metadata = { title: 'Todos os clientes | Trakeamento' };

// Lista sempre viva: o catálogo muda quando um cliente é criado.
export const dynamic = 'force-dynamic';

export default async function PaginaClientes({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const usuario = await requireAuthPagina();
  const todos = await clientesDoUsuario(usuario);
  const admin = usuario.papel === 'admin';

  // `q` vem da busca da barra superior — mesma filtragem do painel: nome,
  // Ad Account ou CRM Account.
  const bruto = (await searchParams).q;
  const termo = (Array.isArray(bruto) ? bruto[0] : (bruto ?? '')).trim().toLowerCase();
  const clientes = termo
    ? todos.filter((c) =>
        [c.account_name, c.ad_account_id, c.crm_account_id].some((v) =>
          String(v ?? '')
            .toLowerCase()
            .includes(termo),
        ),
      )
    : todos;

  const linhas = (await buscaPainelDeClientes(clientes)).sort(
    (a, b) =>
      prioridadeDaVerba(a.orcamento) - prioridadeDaVerba(b.orcamento) ||
      a.conta.account_name.localeCompare(b.conta.account_name, 'pt-BR'),
  );

  const aprovada = linhas.reduce((s, l) => s + l.orcamento.investimento, 0);
  const gasto = linhas.reduce((s, l) => s + l.orcamento.gasto, 0);
  const aAjustar = linhas.filter((l) => precisaDeAjuste(l.orcamento)).length;
  const mes = linhas[0] ? rotuloDoMes(linhas[0].orcamento.mes) : '';

  return (
    <>
      <PageHero
        titulo="Todos os clientes"
        descricao={
          mes
            ? `Verba de ${mes}: quem precisa de ajuste aparece primeiro.`
            : 'Cada cliente tem seus dados totalmente isolados.'
        }
        acoes={
          admin ? (
            <Link href="/admin/clientes/novo" className="btn btn-primary">
              + Novo Cliente
            </Link>
          ) : undefined
        }
      />

      {linhas.length === 0 ? (
        <p className="empty-msg">
          {termo
            ? 'Nenhum cliente encontrado para esta busca.'
            : admin
              ? 'Nenhum cliente cadastrado ainda.'
              : 'Sua conta ainda não está vinculada a nenhum cliente. Peça a liberação a um administrador.'}
        </p>
      ) : (
        <>
          <div className="kpi-grid">
            <KpiCard rotulo="Verba aprovada no mês" valor={fmtBRL(aprovada)} />
            <KpiCard rotulo="Gasto no mês" valor={fmtBRL(gasto)} />
            <KpiCard rotulo="Precisam de ajuste" valor={`${aAjustar} de ${linhas.length}`} />
          </div>

          <div className="card mt-4 !p-0">
            <div className="table-wrap">
              <table className="tabela-painel tabela-clientes">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Verba aprovada</th>
                    <th>Gasto no mês</th>
                    <th>Ritmo</th>
                    <th>Diária</th>
                    <th>Leads</th>
                    <th>Vendas</th>
                    <th>Situação</th>
                    <th>
                      <span className="sr-only">Abrir</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l) => (
                    <LinhaCliente key={l.conta.client_db_name} linha={l} admin={admin} />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function LinhaCliente({ linha, admin }: { linha: LinhaPainel; admin: boolean }) {
  const { conta, orcamento: o } = linha;
  const base = `/app/${encodeURIComponent(conta.client_db_name)}`;
  const tom = TONS[o.recomendacao];
  const ritmo = ritmoDaVerba(o);
  const pct = Math.round(o.consumo * 100);
  const alertas = alertasDoCliente(linha.sinais);

  return (
    <tr>
      <td>
        <Link href={`${base}/visao-geral`} className="font-medium">
          {conta.account_name}
        </Link>
        {conta.status !== 'ACTIVE' ? (
          <span className="status-badge inactive ml-2">{conta.status}</span>
        ) : null}
      </td>
      <td>
        {admin ? (
          <EditorVerba
            banco={conta.client_db_name}
            nome={conta.account_name}
            valor={o.investimento > 0 ? o.investimento : null}
            aConfirmar={linha.aConfirmar}
          />
        ) : o.investimento > 0 ? (
          fmtBRL(o.investimento)
        ) : (
          '-'
        )}
      </td>
      <td className="tabular-nums">
        {linha.indisponivel ? '-' : fmtBRL(o.gasto)}
        {o.investimento > 0 && !linha.indisponivel ? (
          <div className="flex items-center gap-2">
            <div className="verba-barra verba-barra-curta">
              <div className={`h-full ${tom.barra}`} style={{ width: `${Math.min(pct, 100)}%` }} />
              <i style={{ left: `${Math.round(marcaDoMes(o) * 100)}%` }} aria-hidden="true" />
            </div>
            <span className="verba-rotulo">{pct}%</span>
          </div>
        ) : null}
      </td>
      <td className={`whitespace-nowrap font-medium ${tom.texto}`} data-tom={ritmo.tom}>
        {ritmo.texto}
      </td>
      <td className="whitespace-nowrap tabular-nums">
        {linha.indisponivel ? '-' : textoDiaria(o)}
      </td>
      <td className="tabular-nums">{linha.indisponivel ? '-' : fmtInt(linha.leads)}</td>
      <td className="tabular-nums">{linha.indisponivel ? '-' : fmtInt(linha.vendas)}</td>
      <td>
        {linha.indisponivel ? (
          <span className="text-xs text-red-500">Banco indisponível</span>
        ) : alertas.length === 0 ? (
          <span className="text-xs text-emerald-500">Tudo certo</span>
        ) : (
          <Link
            href={`${base}/${alertas[0].destino}`}
            className={`text-xs ${alertas[0].tom === 'erro' ? 'text-red-500' : 'text-amber-500'}`}
            title={alertas.map((a) => a.texto).join(' · ')}
          >
            {alertas[0].texto}
            {alertas.length > 1 ? ` (+${alertas.length - 1})` : ''}
          </Link>
        )}
      </td>
      <td>
        <Link href={`${base}/visao-geral`} className="btn btn-secondary btn-sm">
          Abrir
        </Link>
      </td>
    </tr>
  );
}
