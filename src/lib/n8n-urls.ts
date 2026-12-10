/**
 * Webhooks do n8n que o app chama e como cada URL é montada.
 *
 * Fica fora de `n8n.ts` (que é server-only) para que a regra de validação
 * seja testável e possa ser reaproveitada pela tela de administração.
 */

export const WEBHOOKS_N8N = {
  'sync-meta-agora': {
    chave: 'n8n_url_sync_meta',
    rotulo: 'Sincronizar Meta agora',
    descricao: 'Chamado pelo botão de sincronizar dados da Meta na tela do cliente.',
  },
  'campanhas-importar-historico': {
    chave: 'n8n_url_importar_historico',
    rotulo: 'Importar histórico de campanhas',
    descricao: 'Chamado pelo botão de importar o histórico de campanhas de um cliente.',
  },
} as const;

export type WebhookN8n = keyof typeof WEBHOOKS_N8N;
export const LISTA_WEBHOOKS_N8N = Object.keys(WEBHOOKS_N8N) as WebhookN8n[];

/** URL padrão a partir de N8N_WEBHOOK_BASE_URL, como sempre foi. */
export function urlPadraoN8n(base: string, webhook: WebhookN8n): string {
  return `${base.replace(/\/+$/, '')}/painel-api/${webhook}`;
}

/**
 * Normaliza a URL digitada pelo administrador, ou devolve uma mensagem de
 * erro. Vazio vale como "usar o padrão" (`null`).
 *
 * Só https: o app manda o token do n8n no header, e em http ele iria em
 * texto aberto. Query string e fragmento são recusados porque o app
 * acrescenta o próprio `client_db`.
 */
export function validaUrlN8n(bruto: string): { url: string | null } | { erro: string } {
  const texto = bruto.trim();
  if (texto === '') return { url: null };
  let u: URL;
  try {
    u = new URL(texto);
  } catch {
    return { erro: 'URL inválida. Cole o endereço completo, começando com https://.' };
  }
  if (u.protocol !== 'https:') return { erro: 'A URL precisa começar com https://.' };
  if (u.username || u.password) return { erro: 'Não coloque usuário ou senha na URL.' };
  if (u.search || u.hash) return { erro: 'Remova o trecho depois de "?" ou "#" da URL.' };
  if (texto.length > 500) return { erro: 'URL longa demais.' };
  return { url: `${u.origin}${u.pathname.replace(/\/+$/, '')}` };
}
