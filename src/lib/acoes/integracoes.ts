'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/guard';
import { ACOES, registraAuditoria } from '@/lib/audit';
import { salvaConfiguracao } from '@/lib/db/configuracoes';
import { lacunaDeEsquema } from '@/lib/db/pool';
import { LISTA_WEBHOOKS_N8N, WEBHOOKS_N8N, validaUrlN8n } from '@/lib/n8n-urls';
import type { EstadoFormulario } from '@/lib/auth/actions';

/**
 * Grava as URLs dos webhooks do n8n. Campo vazio apaga a gravada e o app
 * volta a usar N8N_WEBHOOK_BASE_URL. Só administrador.
 */
export async function acaoSalvarUrlsN8n(
  _estado: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const admin = await requireAdmin();

  const novas: { chave: string; url: string | null }[] = [];
  for (const w of LISTA_WEBHOOKS_N8N) {
    const { chave, rotulo } = WEBHOOKS_N8N[w];
    const bruto = form.get(chave);
    const r = validaUrlN8n(typeof bruto === 'string' ? bruto : '');
    if ('erro' in r) return { erro: `${rotulo}: ${r.erro}` };
    novas.push({ chave, url: r.url });
  }

  try {
    for (const n of novas) await salvaConfiguracao(n.chave, n.url, admin.email);
  } catch (erro) {
    if (lacunaDeEsquema(erro)) {
      return {
        erro:
          'O banco central ainda não tem a tabela de configurações. ' +
          'Rode "Banco de Dados/migracao_configuracoes_app.sql" e tente de novo.',
      };
    }
    console.error('[integracoes] falha ao salvar URLs do n8n', erro);
    return { erro: 'Não foi possível salvar as URLs.' };
  }

  await registraAuditoria({
    userId: admin.id,
    userEmail: admin.email,
    acao: ACOES.CONFIG_N8N_ALTERADA,
    clientDb: null,
    detalhe: Object.fromEntries(novas.map((n) => [n.chave, n.url])),
  });

  revalidatePath('/admin/integracoes');
  return { sucesso: 'URLs salvas. As próximas sincronizações já usam os novos endereços.' };
}
