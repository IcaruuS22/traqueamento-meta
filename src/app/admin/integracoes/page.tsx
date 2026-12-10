import type { Metadata } from 'next';
import { requireAdminPagina } from '@/lib/auth/guard';
import { PageHero } from '@/components/hero';
import { Alerta } from '@/components/form';
import { leConfiguracoes } from '@/lib/db/configuracoes';
import { LISTA_WEBHOOKS_N8N, WEBHOOKS_N8N, urlPadraoN8n } from '@/lib/n8n-urls';
import { FormUrlsN8n } from './form-urls-n8n';

export const metadata: Metadata = { title: 'Integrações | Trakeamento' };
export const dynamic = 'force-dynamic';

export default async function PaginaIntegracoes() {
  await requireAdminPagina();

  const chaves = LISTA_WEBHOOKS_N8N.map((w) => WEBHOOKS_N8N[w].chave);
  const { valores, tabelaExiste } = await leConfiguracoes(chaves);
  const base = process.env.N8N_WEBHOOK_BASE_URL?.trim() || null;

  const campos = LISTA_WEBHOOKS_N8N.map((w) => ({
    chave: WEBHOOKS_N8N[w].chave,
    rotulo: WEBHOOKS_N8N[w].rotulo,
    descricao: WEBHOOKS_N8N[w].descricao,
    valor: valores.get(WEBHOOKS_N8N[w].chave) ?? '',
    padrao: base ? urlPadraoN8n(base, w) : null,
  }));

  return (
    <>
      <PageHero
        titulo="Integrações"
        descricao="Endereços dos webhooks do n8n que o painel chama. Trocar aqui vale na hora, sem novo deploy."
      />

      <div className="card max-w-3xl space-y-4 p-5">
        {tabelaExiste ? null : (
          <Alerta tipo="erro">
            O banco central ainda não tem a tabela de configurações. Rode
            &quot;Banco de Dados/migracao_configuracoes_app.sql&quot; para poder salvar.
          </Alerta>
        )}
        {process.env.N8N_WEBHOOK_TOKEN ? null : (
          <Alerta tipo="erro">
            N8N_WEBHOOK_TOKEN não está definido neste ambiente: o n8n vai recusar as chamadas.
          </Alerta>
        )}

        <FormUrlsN8n campos={campos} tabelaExiste={tabelaExiste} />

        <p className="text-xs text-[var(--text-tertiary)]">
          O token enviado ao n8n continua na variável N8N_WEBHOOK_TOKEN e não aparece aqui. O
          cadastro de clientes não usa o webhook &quot;novo-cliente-salvar&quot;: o próprio painel
          cria o banco do cliente.
        </p>
      </div>
    </>
  );
}
