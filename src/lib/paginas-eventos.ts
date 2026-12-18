import { EVENTOS_META } from '@/lib/meta-eventos';

/**
 * Eventos personalizados de uma página de vendas.
 *
 * Cada regra diz: "quando isto acontecer na página, dispare este evento".
 * O dono do site monta a lista na tela de configuração; a lista viaja
 * dentro da tag `/t.js` e a coleta só aceita, além dos eventos automáticos,
 * os nomes que estiverem nela — sem isso, qualquer visitante poderia
 * inventar eventos no pixel do cliente.
 *
 * O valor da compra NÃO entra aqui: ele chega pelo webhook do checkout
 * (Purchase), que é a fonte confiável.
 *
 * Módulo puro (sem `server-only`): a tela de configuração e o script
 * usam as mesmas regras de validação.
 */

export const GATILHOS = ['clique', 'rolagem', 'tempo', 'url'] as const;
export type Gatilho = (typeof GATILHOS)[number];

export const ROTULO_GATILHO: Record<Gatilho, string> = {
  clique: 'Clique em um elemento',
  rolagem: 'Rolagem da página',
  tempo: 'Tempo na página',
  url: 'Visita a uma página',
};

export const AJUDA_GATILHO: Record<Gatilho, string> = {
  clique: 'Seletor CSS do botão ou link. Ex.: #botao-whatsapp ou a[href*="wa.me"]',
  rolagem: 'Porcentagem da página vista, de 10 a 100. Ex.: 75',
  tempo: 'Segundos com a página aberta, de 1 a 600. Ex.: 30',
  url: 'Trecho do caminho da página. Ex.: /obrigado',
};

export type RegraEvento = {
  /** Nome do evento na Meta. Padrão (ex.: Contact) ou personalizado. */
  nome: string;
  gatilho: Gatilho;
  /** Seletor, porcentagem, segundos ou trecho de caminho, conforme o gatilho. */
  alvo: string;
};

export const MAX_REGRAS = 20;

/** Já disparados sozinhos pela tag ou com tratamento próprio. */
export const EVENTOS_RESERVADOS = ['PageView', 'Lead', 'Purchase'] as const;

/** Sugestões do `<datalist>`: os padrões da Meta, menos os reservados. */
export const SUGESTOES_EVENTO: readonly string[] = EVENTOS_META.filter(
  (e) => !(EVENTOS_RESERVADOS as readonly string[]).includes(e),
);

/** Nome aceito pela Meta e pela coluna `event_name` (40). Sem espaço. */
export function ehNomeEvento(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_]{1,39}$/.test(v);
}

export function ehEventoReservado(nome: string): boolean {
  return (EVENTOS_RESERVADOS as readonly string[]).includes(nome);
}

/** Evento do catálogo da Meta (o pixel usa `track`); o resto é `trackCustom`. */
export function ehEventoPadraoMeta(nome: string): boolean {
  return (EVENTOS_META as readonly string[]).includes(nome);
}

export function ehGatilho(v: unknown): v is Gatilho {
  return typeof v === 'string' && (GATILHOS as readonly string[]).includes(v);
}

/**
 * Confere o alvo conforme o gatilho. Devolve o alvo limpo ou `null`.
 * Rolagem e tempo viram inteiros em texto, para a regra caber sempre
 * no mesmo formato.
 */
export function normalizaAlvo(gatilho: Gatilho, bruto: unknown): string | null {
  const s = String(bruto ?? '').trim();
  switch (gatilho) {
    case 'rolagem': {
      if (!/^\d{1,3}$/.test(s)) return null;
      const n = Number(s);
      return n >= 10 && n <= 100 ? String(n) : null;
    }
    case 'tempo': {
      if (!/^\d{1,3}$/.test(s)) return null;
      const n = Number(s);
      return n >= 1 && n <= 600 ? String(n) : null;
    }
    case 'url': {
      // Só caminho: sem domínio, sem espaço, sem caractere de controle.
      if (!s || s.length > 150 || /[\s\u0000-\u001f]/.test(s)) return null;
      return s.startsWith('/') ? s : `/${s}`;
    }
    case 'clique': {
      if (!s || s.length > 150 || /[\u0000-\u001f]/.test(s)) return null;
      return s;
    }
  }
}

export type ResultadoRegras = { regras: RegraEvento[]; erro?: string };

/**
 * Valida a lista inteira. Para no primeiro erro, com a mensagem pronta
 * para a tela. Regra repetida (mesmo nome, gatilho e alvo) é descartada.
 */
export function validaRegras(bruto: unknown): ResultadoRegras {
  if (!Array.isArray(bruto)) return { regras: [], erro: 'Lista de eventos inválida.' };
  if (bruto.length > MAX_REGRAS) return { regras: [], erro: `No máximo ${MAX_REGRAS} eventos por site.` };

  const vistas = new Set<string>();
  const regras: RegraEvento[] = [];
  for (let i = 0; i < bruto.length; i++) {
    const r = bruto[i] as Partial<Record<keyof RegraEvento, unknown>> | null;
    const n = i + 1;
    const nome = typeof r?.nome === 'string' ? r.nome.trim() : '';
    if (!ehNomeEvento(nome)) {
      return {
        regras: [],
        erro: `Evento ${n}: o nome precisa começar com letra e ter só letras, números e _ (até 40 caracteres).`,
      };
    }
    if (ehEventoReservado(nome)) {
      return { regras: [], erro: `Evento ${n}: ${nome} já é disparado automaticamente (ou pelo webhook de compra).` };
    }
    if (!ehGatilho(r?.gatilho)) return { regras: [], erro: `Evento ${n}: escolha o gatilho.` };
    const alvo = normalizaAlvo(r.gatilho, r?.alvo);
    if (alvo === null) return { regras: [], erro: `Evento ${n}: ${AJUDA_GATILHO[r.gatilho]}` };

    const chave = `${nome}|${r.gatilho}|${alvo}`;
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    regras.push({ nome, gatilho: r.gatilho, alvo });
  }
  return { regras };
}

/** Lê o JSON gravado no banco. Lixo ou coluna vazia viram lista vazia. */
export function leRegras(json: string | null | undefined): RegraEvento[] {
  if (!json) return [];
  try {
    const { regras, erro } = validaRegras(JSON.parse(json));
    return erro ? [] : regras;
  } catch {
    return [];
  }
}

/** O nome está liberado para a coleta deste site? */
export function nomeLiberado(regras: readonly RegraEvento[], nome: string): boolean {
  return regras.some((r) => r.nome === nome);
}
