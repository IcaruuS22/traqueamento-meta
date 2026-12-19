/**
 * Frescor dos dados vindos da Meta.
 *
 * O n8n só sincroniza sozinho a cada 6 horas; entre uma rodada e outra o
 * gasto, as impressões e o status das campanhas ficam parados enquanto a
 * Meta continua mudando. O painel pede uma sincronização ao abrir a tela
 * quando o último pedido ficou velho, e mostra há quanto tempo foi.
 */

/** Idade a partir da qual abrir a tela dispara uma nova sincronização. */
export const LIMITE_DADOS_VELHOS_MS = 10 * 60 * 1000;

/** Interpreta o instante da última sincronização (Date, ISO ou texto do MySQL). */
export function instanteDaSync(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === '') return null;
  const data = valor instanceof Date ? valor : new Date(String(valor));
  const ms = data.getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** Os dados estão velhos o bastante para pedir outra sincronização? */
export function precisaAtualizar(
  ultimaSyncMs: number | null,
  agoraMs: number,
  limiteMs: number = LIMITE_DADOS_VELHOS_MS,
): boolean {
  if (ultimaSyncMs === null) return true;
  return agoraMs - ultimaSyncMs >= limiteMs;
}

/** "agora há pouco", "há 12 min", "há 3 h", "há 2 dias". */
export function textoIdade(ultimaSyncMs: number | null, agoraMs: number): string {
  if (ultimaSyncMs === null) return 'Nunca atualizado por aqui';
  const min = Math.max(0, Math.floor((agoraMs - ultimaSyncMs) / 60_000));
  if (min < 1) return 'Atualizado agora há pouco';
  if (min < 60) return `Atualizado há ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `Atualizado há ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `Atualizado há ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
}

/** Instante da última sincronização em ISO, para atravessar a fronteira servidor→navegador. */
export function ultimaSyncIso(valor: unknown): string | null {
  const ms = instanteDaSync(valor);
  return ms === null ? null : new Date(ms).toISOString();
}
