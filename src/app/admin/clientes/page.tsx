import type { Metadata } from 'next';
import Link from 'next/link';
import { requireAdminPagina } from '@/lib/auth/guard';
import {
  contaVinculosPorCliente,
  leCamposValorCrm,
  leProdutosDosClientes,
  leSubdominiosKommo,
  listaAdAccounts,
} from '@/lib/db/cliente';
import { leInvestimentosMensais } from '@/lib/db/orcamento';
import { PageHero } from '@/components/hero';
import { ExcluirCliente } from './excluir-cliente';
import { InvestimentoMensal } from './investimento-mensal';
import { CampoValorCrm } from './campo-valor-crm';
import { SubdominioKommo } from './subdominio-kommo';
import { PixelCliente } from './pixel-cliente';
import { ProdutosCliente } from './produtos-cliente';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Clientes | Trakeamento' };

/**
 * Lista de clientes do administrador.
 *
 * Diferente de `/app`, que é o seletor de quem vai olhar métricas: aqui
 * o assunto é o cadastro em si — o que existe no catálogo, para qual
 * banco aponta, quantos usuários enxergam, e a exclusão.
 */
export default async function PaginaClientesAdmin() {
  await requireAdminPagina();

  const [clientes, vinculos, investimentos, camposValor, subdominios, produtos] = await Promise.all([
    listaAdAccounts(),
    contaVinculosPorCliente(),
    leInvestimentosMensais(),
    leCamposValorCrm(),
    leSubdominiosKommo(),
    leProdutosDosClientes(),
  ]);

  return (
    <>
      <PageHero
        titulo="Clientes"
        descricao="Todo cliente cadastrado no catálogo central, com o banco isolado para onde aponta."
        acoes={
          <Link href="/admin/clientes/novo" className="btn btn-primary">
            + Novo Cliente
          </Link>
        }
      />

      <div className="mx-auto w-full max-w-3xl space-y-5 pt-5">
        {clientes.length === 0 ? (
          <p className="empty-msg">Nenhum cliente cadastrado ainda.</p>
        ) : (
          clientes.map((cliente) => {
            const usuarios = vinculos[cliente.client_db_name] ?? 0;
            // Cada cliente mostra só o que os produtos dele usam: subdomínio e
            // campo de valor são do Kommo, que só existe em Formulários.
            const doCliente = produtos.get(cliente.client_db_name)?.produtos ?? [];
            const temPagina = doCliente.includes('landing_page');
            const temFormularios = doCliente.includes('formularios');
            return (
              <div key={cliente.client_db_name} className="card space-y-3 p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-base font-medium">{cliente.account_name}</h2>
                  <span
                    className={`status-badge ${cliente.status === 'ACTIVE' ? 'active' : 'inactive'}`}
                  >
                    {cliente.status}
                  </span>
                </div>

                <dl className="grid gap-x-6 gap-y-1 text-xs text-[var(--text-tertiary)] sm:grid-cols-2">
                  <div>
                    Ad Account: <span className="text-[var(--text-secondary)]">{cliente.ad_account_id}</span>
                  </div>
                  {temFormularios ? (
                    <div>
                      CRM Account:{' '}
                      <span className="text-[var(--text-secondary)]">{cliente.crm_account_id ?? '-'}</span>
                    </div>
                  ) : null}
                  <div>
                    Banco: <code>{cliente.client_db_name}</code>
                  </div>
                  <div>
                    Usuários vinculados:{' '}
                    <span className="text-[var(--text-secondary)]">{usuarios}</span>
                  </div>
                </dl>

                <ProdutosCliente
                  banco={cliente.client_db_name}
                  produtos={doCliente}
                  definidos={produtos.get(cliente.client_db_name)?.definidos ?? false}
                />

                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    href={`/app/${encodeURIComponent(cliente.client_db_name)}/visao-geral`}
                    className="btn-ghost px-2 py-1 text-xs"
                  >
                    Abrir painel
                  </Link>
                  {temPagina ? (
                    <Link
                      href={`/app/${encodeURIComponent(cliente.client_db_name)}/paginas/config`}
                      className="btn-ghost px-2 py-1 text-xs"
                    >
                      Configurar Página de vendas
                    </Link>
                  ) : null}
                </div>

                <PixelCliente banco={cliente.client_db_name} pixel={cliente.meta_pixel_dataset_id} />

                <InvestimentoMensal
                  banco={cliente.client_db_name}
                  investimento={investimentos.get(cliente.client_db_name) ?? null}
                />

                {temFormularios ? (
                  <>
                    <CampoValorCrm
                      banco={cliente.client_db_name}
                      campo={camposValor.get(cliente.client_db_name) ?? null}
                    />
                    <SubdominioKommo
                      banco={cliente.client_db_name}
                      subdominio={subdominios.get(cliente.client_db_name) ?? null}
                    />
                  </>
                ) : null}

                <ExcluirCliente nome={cliente.account_name} banco={cliente.client_db_name} />
              </div>
            );
          })
        )}
      </div>
    </>
  );
}
