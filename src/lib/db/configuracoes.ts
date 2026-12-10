import 'server-only';
import { lacunaDeEsquema, query } from '@/lib/db/pool';

/**
 * Configurações do app editáveis pelo administrador, guardadas em
 * `trakeamento_controle.app_configuracoes` (chave/valor).
 *
 * Nada aqui é segredo: tokens continuam nas variáveis de ambiente.
 */

/**
 * Lê as chaves pedidas. Sem a tabela (migração ainda não rodada), devolve
 * mapa vazio e `tabelaExiste: false`, para quem chama cair no padrão.
 */
export async function leConfiguracoes(
  chaves: readonly string[],
): Promise<{ valores: Map<string, string>; tabelaExiste: boolean }> {
  const valores = new Map<string, string>();
  if (!chaves.length) return { valores, tabelaExiste: true };
  try {
    const linhas = await query<{ chave: string; valor: string | null }>(
      `SELECT chave, valor FROM trakeamento_controle.app_configuracoes WHERE chave IN (?)`,
      [chaves],
    );
    for (const l of linhas) if (l.valor) valores.set(l.chave, l.valor);
    return { valores, tabelaExiste: true };
  } catch (erro) {
    if (lacunaDeEsquema(erro)) return { valores, tabelaExiste: false };
    throw erro;
  }
}

/** Grava (ou apaga, com `null`) uma configuração. */
export async function salvaConfiguracao(chave: string, valor: string | null, por: string): Promise<void> {
  if (valor === null) {
    await query(`DELETE FROM trakeamento_controle.app_configuracoes WHERE chave = ?`, [chave]);
    return;
  }
  await query(
    `INSERT INTO trakeamento_controle.app_configuracoes (chave, valor, atualizado_por)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE valor = VALUES(valor), atualizado_por = VALUES(atualizado_por)`,
    [chave, valor, por],
  );
}
