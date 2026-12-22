/**
 * Eventos automáticos do script da página (`/t.js`) que o administrador
 * pode desligar por site.
 *
 * Guardamos só o que está DESLIGADO: um site sem a configuração (ou um
 * banco sem a migração) segue mandando tudo, como sempre mandou. Purchase
 * bloqueia a compra pelo navegador e PurchaseGG delega a CAPI ao ggCheckout.
 */
export const EVENTOS_AUTOMATICOS = [
  {
    nome: "PageView",
    rotulo: "PageView",
    ajuda: "Cada página vista, inclusive troca de rota em SPA.",
  },
  {
    nome: "ViewContent",
    rotulo: "ViewContent",
    ajuda: "Rolagem até a porcentagem escolhida (ou trk('view_content')).",
  },
  {
    nome: "Lead",
    rotulo: "Lead",
    ajuda: "Qualquer formulário enviado com e-mail ou telefone.",
  },
  {
    nome: "InitiateCheckout",
    rotulo: "InitiateCheckout",
    ajuda: "Clique em link de checkout conhecido.",
  },
] as const;

const NOMES: readonly string[] = EVENTOS_AUTOMATICOS.map((e) => e.nome);

/** Lê o texto do banco (`PageView,Lead`) numa lista só com nomes conhecidos. */
export function leDesligados(texto: string | null | undefined): string[] {
  if (!texto) return [];
  return [
    ...new Set(
      texto
        .split(",")
        .map((t) => t.trim())
        .filter((t) => NOMES.includes(t) || t === "Purchase" || t === "PurchaseGG"),
    ),
  ];
}

/** Texto para o banco; `null` quando nada está desligado. */
export function serializaDesligados(nomes: readonly string[]): string | null {
  const lista = leDesligados(nomes.join(","));
  return lista.length ? lista.join(",") : null;
}

export function estaDesligado(
  desligados: readonly string[] | undefined,
  nome: string,
): boolean {
  return Boolean(desligados?.includes(nome));
}
