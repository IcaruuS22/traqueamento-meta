import type { Metadata } from 'next';
import Link from 'next/link';
import { requireAdminPagina } from '@/lib/auth/guard';
import { PageHero } from '@/components/hero';
import { listaAdAccounts } from '@/lib/db/cliente';
import { buscaSaudeDosClientes, type LinhaSaude } from '@/lib/db/saude';
import { nivelDeSaude, problemasDeSaude, type NivelSaude } from '@/lib/saude';
import { fmtDataHora, fmtHoraRelativa } from '@/lib/format';

export const metadata: Metadata = { title: 'Saúde | Trakeamento' };
export const dynamic = 'force-dynamic';

const SELO: Record<NivelSaude, { texto: string; classe: string }> = {
  erro: { texto: 'Com erro', classe: 'bg-red-50 text-red-700' },
  aviso: { texto: 'Atenção', classe: 'bg-amber-50 text-amber-700' },
  ok: { texto: 'Tudo certo', classe: 'bg-green-50 text-green-700' },
};

const ORDEM: Record<NivelSaude, number> = { erro: 0, aviso: 1, ok: 2 };

const TOKEN: Record<LinhaSaude['token']['estado'], string> = {
  ok: 'Válido',
  sem_token: 'Não cadastrado',
  sem_conta: 'Conta de anúncios inválida',
  invalido: 'Expirado ou revogado',
  sem_permissao: 'Sem acesso à conta',
  nao_verificado: 'Não verificado',
};

function Momento({ rotulo, epoch, agora }: { rotulo: string; epoch: number | null; agora: number }) {
  return (
    <div>
      <dt className="text-xs text-[var(--text-tertiary)]">{rotulo}</dt>
      <dd className="text-sm" title={epoch ? fmtDataHora(epoch) : undefined}>
        {epoch ? fmtHoraRelativa(epoch, agora) : 'Nunca'}
      </dd>
    </div>
  );
}

export default async function PaginaSaude() {
  await requireAdminPagina();

  const contas = await listaAdAccounts();
  const linhas = await buscaSaudeDosClientes(contas);
  const agora = Date.now();

  const clientes = linhas
    .map((linha) => {
      const problemas = linha.dados
        ? problemasDeSaude(linha.dados, Math.floor(agora / 1000))
        : [{ tom: 'erro' as const, texto: 'Não foi possível ler o banco deste cliente' }];
      return { ...linha, problemas, nivel: nivelDeSaude(problemas) };
    })
    .sort(
      (a, b) =>
        ORDEM[a.nivel] - ORDEM[b.nivel] ||
        a.conta.account_name.localeCompare(b.conta.account_name, 'pt-BR'),
    );

  const contagem = (n: NivelSaude) => clientes.filter((c) => c.nivel === n).length;

  return (
    <>
      <PageHero
        titulo="Saúde"
        descricao="Se o dado de cada cliente está entrando e saindo. Consultado agora, inclusive o token na Meta; nada é alterado."
      />

      {clientes.length === 0 ? (
        <div className="card p-5 text-sm text-[var(--text-secondary)]">
          Nenhum cliente cadastrado.
        </div>
      ) : (
        <>
          <p className="mb-4 text-sm text-[var(--text-secondary)]">
            {contagem('erro')} com erro, {contagem('aviso')} em atenção, {contagem('ok')} sem
            pendência.
          </p>

          {clientes.map(({ conta, dados, token, problemas, nivel }) => (
            <section key={conta.client_db_name} className="card mb-4 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold">
                  <Link href={`/app/${conta.client_db_name}/visao-geral`} className="hover:underline">
                    {conta.account_name}
                  </Link>
                </h2>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${SELO[nivel].classe}`}
                >
                  {SELO[nivel].texto}
                </span>
              </div>

              {problemas.length > 0 ? (
                <ul className="mt-2 space-y-1">
                  {problemas.map((p) => (
                    <li
                      key={p.texto}
                      className={`text-sm ${p.tom === 'erro' ? 'text-red-700' : 'text-amber-700'}`}
                    >
                      {p.texto}
                    </li>
                  ))}
                </ul>
              ) : null}

              <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <div>
                  <dt className="text-xs text-[var(--text-tertiary)]">Token da Meta</dt>
                  <dd
                    className="text-sm"
                    title={'detalhe' in token ? token.detalhe : undefined}
                  >
                    {TOKEN[token.estado]}
                  </dd>
                </div>
                {dados ? (
                  <>
                    <Momento rotulo="Último lead" epoch={dados.ultimoLead} agora={agora} />
                    <Momento
                      rotulo="Dados da Meta atualizados"
                      epoch={dados.dadosMetaAtualizados}
                      agora={agora}
                    />
                    <Momento
                      rotulo="Sincronização pedida"
                      epoch={dados.sincronizacaoPedida}
                      agora={agora}
                    />
                    {dados.produtos.includes('landing_page') ? (
                      <Momento
                        rotulo="Último evento da página"
                        epoch={dados.ultimoEventoPagina}
                        agora={agora}
                      />
                    ) : null}
                    {dados.produtos.includes('whatsapp') ? (
                      <Momento
                        rotulo="Última mensagem de WhatsApp"
                        epoch={dados.ultimaMensagemWhatsapp}
                        agora={agora}
                      />
                    ) : null}
                  </>
                ) : null}
              </dl>

              {dados?.ultimoErro ? (
                <p className="mt-3 break-words text-xs text-[var(--text-secondary)]">
                  Último erro ({fmtDataHora(dados.ultimoErro.quando)},{' '}
                  {dados.ultimoErro.origem === 'pagina' ? 'página' : 'formulários/WhatsApp'},{' '}
                  {dados.ultimoErro.evento}): {dados.ultimoErro.mensagem}
                </p>
              ) : null}
            </section>
          ))}
        </>
      )}
    </>
  );
}
