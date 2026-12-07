import Link from 'next/link';
import type { Metadata } from 'next';
import { clientesDoUsuario, requireAuthPagina } from '@/lib/auth/guard';
import {
  buscaPainelDeClientes,
  hojeEmSaoPaulo,
  type LinhaPainel,
} from '@/lib/db/painel-clientes';
import { produtosParaMenu } from '@/lib/db/cliente';
import { ROTULO_PRODUTO, type Produto } from '@/lib/produtos';
import { EditorVerba } from '@/components/editor-verba';
import { TONS } from '@/components/orcamento-mensal';
import { PageHero } from '@/components/hero';
import { BuscaClientes } from '@/components/busca-clientes';
import { KpiCard } from '@/components/dados';
import { fmtBRL, fmtInt } from '@/lib/format';
import { diasDoMes } from '@/lib/orcamento';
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

  const parametros = await searchParams;
  const um = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : (v ?? ''));
  const busca = um(parametros.q).trim();
  const termo = busca.toLowerCase();
  const soAtencao = um(parametros.filtro) === 'atencao';

  const [painel, produtos] = await Promise.all([buscaPainelDeClientes(todos), produtosParaMenu()]);
  const linhas = painel.sort(
    (a, b) =>
      prioridadeDaVerba(a.orcamento) - prioridadeDaVerba(b.orcamento) ||
      a.conta.account_name.localeCompare(b.conta.account_name, 'pt-BR'),
  );

  // Os números do topo valem para a carteira inteira; busca e aba só
  // recortam a tabela.
  const aprovada = linhas.reduce((s, l) => s + l.orcamento.investimento, 0);
  const comVerba = linhas.filter((l) => l.orcamento.investimento > 0).length;
  const gasto = linhas.reduce((s, l) => s + l.orcamento.gasto, 0);
  const leads = linhas.reduce((s, l) => s + l.leads, 0);
  const vendas = linhas.reduce((s, l) => s + l.vendas, 0);
  const hoje = hojeEmSaoPaulo();

  const atencao = linhas.filter(
    (l) => l.indisponivel || precisaDeAjuste(l.orcamento) || alertasDoCliente(l.sinais).length > 0,
  );
  const visiveis = (soAtencao ? atencao : linhas).filter(
    (l) =>
      !termo ||
      [l.conta.account_name, l.conta.ad_account_id, l.conta.crm_account_id].some((v) =>
        String(v ?? '')
          .toLowerCase()
          .includes(termo),
      ),
  );

  const aba = (filtro: boolean) => {
    const q = new URLSearchParams();
    if (busca) q.set('q', busca);
    if (filtro) q.set('filtro', 'atencao');
    const texto = q.toString();
    return texto ? `/app?${texto}` : '/app';
  };

  return (
    <>
      <PageHero
        titulo="Todos os clientes"
        acoes={
          admin ? (
            <Link href="/admin/clientes/novo" className="btn btn-primary">
              Novo cliente
            </Link>
          ) : undefined
        }
      />

      {linhas.length === 0 ? (
        <p className="empty-msg">
          {admin
            ? 'Nenhum cliente cadastrado ainda.'
            : 'Sua conta ainda não está vinculada a nenhum cliente. Peça a liberação a um administrador.'}
        </p>
      ) : (
        <>
          <div className="kpi-grid">
            <KpiCard
              rotulo="Verba aprovada"
              valor={fmtBRL(aprovada)}
              chip={{ texto: `${comVerba} de ${linhas.length} clientes` }}
            />
            <KpiCard
              rotulo="Gasto no mês"
              valor={fmtBRL(gasto)}
              chip={{
                texto: `dia ${Number(hoje.slice(8, 10))} de ${diasDoMes(hoje.slice(0, 7))}`,
              }}
            />
            <KpiCard rotulo="Leads" valor={fmtInt(leads)} chip={{ texto: 'no mês' }} />
            <KpiCard rotulo="Vendas" valor={fmtInt(vendas)} chip={{ texto: 'no mês' }} />
          </div>

          <nav className="abas" aria-label="Filtro de clientes">
            <Link href={aba(false)} className={`aba${soAtencao ? '' : ' ativa'}`}>
              Todos <em className="nav-chip">{linhas.length}</em>
            </Link>
            <Link href={aba(true)} className={`aba${soAtencao ? ' ativa' : ''}`}>
              Precisam de atenção <em className="nav-chip">{atencao.length}</em>
            </Link>
          </nav>

          <div className="barra-ferramentas">
            <BuscaClientes inicial={busca} />
          </div>

          {visiveis.length === 0 ? (
            <p className="empty-msg">
              {termo
                ? 'Nenhum cliente encontrado para esta busca.'
                : 'Nenhum cliente precisa de atenção agora.'}
            </p>
          ) : (
            <div className="table-wrap tabela-sangrada">
              <table className="tabela-painel tabela-clientes">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Verba aprovada</th>
                    <th>Gasto</th>
                    <th>Ritmo</th>
                    <th>Recomendação</th>
                    <th>Leads</th>
                    <th>Vendas</th>
                    <th>Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((l) => (
                    <LinhaCliente
                      key={l.conta.client_db_name}
                      linha={l}
                      admin={admin}
                      produtos={produtos?.get(l.conta.client_db_name)?.produtos ?? []}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}

function LinhaCliente({
  linha,
  admin,
  produtos,
}: {
  linha: LinhaPainel;
  admin: boolean;
  produtos: Produto[];
}) {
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
        {produtos.length ? (
          <span className="sub-celula">{produtos.map((p) => ROTULO_PRODUTO[p]).join(', ')}</span>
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
      <td className="tabular-nums">{linha.indisponivel ? '-' : fmtBRL(o.gasto)}</td>
      <td>
        {o.investimento > 0 && !linha.indisponivel ? (
          <div className="ritmo">
            <div className="ritmo-linha tabular-nums">
              <span>{pct}%</span>
              <span>usado</span>
            </div>
            <div className="verba-barra">
              <div className={`h-full ${tom.barra}`} style={{ width: `${Math.min(pct, 100)}%` }} />
              <i style={{ left: `${Math.round(marcaDoMes(o) * 100)}%` }} aria-hidden="true" />
            </div>
          </div>
        ) : (
          '-'
        )}
      </td>
      <td className="whitespace-nowrap">
        <span className={`selo ${tom.selo}`}>{ritmo.texto}</span>
        {linha.indisponivel || o.investimento <= 0 ? null : (
          <span className="sub-celula tabular-nums">{textoDiaria(o)}</span>
        )}
      </td>
      <td className="tabular-nums">{linha.indisponivel ? '-' : fmtInt(linha.leads)}</td>
      <td className="tabular-nums">{linha.indisponivel ? '-' : fmtInt(linha.vendas)}</td>
      <td>
        {linha.indisponivel ? (
          <span className="selo selo-vermelho">Banco indisponível</span>
        ) : alertas.length === 0 ? (
          <span className="selo selo-verde">Tudo certo</span>
        ) : (
          <Link
            href={`${base}/${alertas[0].destino}`}
            className={`selo ${alertas[0].tom === 'erro' ? 'selo-vermelho' : 'selo-ambar'}`}
            title={alertas.map((a) => a.texto).join(' · ')}
          >
            {alertas[0].texto}
            {alertas.length > 1 ? ` (+${alertas.length - 1})` : ''}
          </Link>
        )}
      </td>
    </tr>
  );
}
