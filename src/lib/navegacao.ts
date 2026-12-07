/**
 * Mapa de navegação do cliente: áreas do menu lateral e abas de cada área.
 *
 * O menu lateral lista só as áreas (Início, Anúncios, Leads e um item por
 * produto contratado). O que antes era uma pilha de quinze itens vira aba
 * dentro da área.
 *
 * Arquivo sem dependência de React nem de servidor: a casca desenha e os
 * testes conferem.
 */
import type { Produto } from '@/lib/produtos';

export type CanalNav = 'form' | 'whatsapp';

export type Destino = {
  /** Resto da rota depois de `/app/<cliente>/`. */
  resto: string;
  /** Recorte de canal das telas de métricas (`?channel=`). */
  canal?: CanalNav;
};

export type Aba = Destino & {
  rotulo: string;
  /** Segunda linha de abas, para telas de configuração. */
  sub?: (Destino & { rotulo: string })[];
};

export type IdArea = 'inicio' | 'anuncios' | 'leads' | Produto;

export type Area = {
  id: IdArea;
  rotulo: string;
  /** Presente só nas áreas de produto. */
  produto?: Produto;
  entrada: Destino;
  abas: Aba[];
};

export function areasDoCliente(produtos: readonly Produto[], admin: boolean): Area[] {
  const areas: Area[] = [
    {
      id: 'inicio',
      rotulo: 'Início',
      entrada: { resto: 'visao-geral' },
      abas: [{ resto: 'visao-geral', rotulo: 'Início' }],
    },
    {
      id: 'anuncios',
      rotulo: 'Anúncios',
      entrada: { resto: 'campanhas' },
      abas: [
        { resto: 'campanhas', rotulo: 'Campanhas' },
        { resto: 'campanhas/verba', rotulo: 'Verba' },
      ],
    },
    {
      id: 'leads',
      rotulo: 'Leads',
      entrada: { resto: 'rastreamento' },
      abas: [{ resto: 'rastreamento', rotulo: 'Leads' }],
    },
    {
      id: 'formularios',
      rotulo: 'Formulários',
      produto: 'formularios',
      entrada: { resto: 'visao-geral', canal: 'form' },
      abas: [
        { resto: 'visao-geral', canal: 'form', rotulo: 'Resultados' },
        { resto: 'formularios/crm', rotulo: 'CRM' },
        { resto: 'formularios/eventos', rotulo: 'Eventos' },
        {
          resto: 'formularios/config',
          rotulo: 'Ajustes',
          sub: [
            { resto: 'formularios/config', rotulo: 'Eventos enviados' },
            { resto: 'formularios/ia', rotulo: 'Análise por IA' },
          ],
        },
      ],
    },
    {
      id: 'landing_page',
      rotulo: 'Página de vendas',
      produto: 'landing_page',
      entrada: { resto: 'paginas' },
      abas: [
        { resto: 'paginas', rotulo: 'Resultados' },
        { resto: 'paginas/eventos', rotulo: 'Eventos' },
        // Só o administrador: é nesta tela que aparece o token do webhook.
        ...(admin ? [{ resto: 'paginas/config', rotulo: 'Links e instalação' }] : []),
      ],
    },
    {
      id: 'whatsapp',
      rotulo: 'WhatsApp',
      produto: 'whatsapp',
      entrada: { resto: 'whatsapp/conversas' },
      abas: [
        { resto: 'whatsapp/conversas', rotulo: 'Conversas' },
        { resto: 'visao-geral', canal: 'whatsapp', rotulo: 'Resultados' },
        { resto: 'whatsapp/crm', rotulo: 'CRM' },
        { resto: 'whatsapp/eventos', rotulo: 'Eventos' },
        {
          resto: 'whatsapp',
          rotulo: 'Ajustes',
          sub: [
            { resto: 'whatsapp', rotulo: 'Conexão' },
            { resto: 'whatsapp/estagios', rotulo: 'Eventos enviados' },
            { resto: 'whatsapp/ia', rotulo: 'Análise por IA' },
          ],
        },
      ],
    },
  ];
  return areas.filter((a) => !a.produto || produtos.includes(a.produto));
}

export type Local = {
  area: Area;
  aba: Aba;
  sub: (Destino & { rotulo: string }) | null;
};

const canalDe = (canal: string | null | undefined): CanalNav | undefined =>
  canal === 'form' || canal === 'whatsapp' ? canal : undefined;

/**
 * Onde a tela atual fica no menu.
 *
 * Primeiro procura a rota exata, com o canal. Não achando, vale a aba cujo
 * caminho é o começo mais longo da rota, para telas de detalhe não perderem
 * o destaque.
 */
export function localizaTela(
  areas: readonly Area[],
  resto: string,
  canal: string | null | undefined,
): Local | null {
  const alvo = resto || 'visao-geral';
  const canalAlvo = alvo === 'visao-geral' ? canalDe(canal) : undefined;

  const candidatos: Local[] = areas.flatMap((area) =>
    area.abas.flatMap((aba) =>
      aba.sub
        ? aba.sub.map((sub) => ({ area, aba, sub }))
        : [{ area, aba, sub: null as Local['sub'] }],
    ),
  );
  const destino = (l: Local): Destino => l.sub ?? l.aba;

  const exato = candidatos.find(
    (l) => destino(l).resto === alvo && destino(l).canal === canalAlvo,
  );
  if (exato) return exato;

  const porPrefixo = candidatos
    .filter((l) => !destino(l).canal && alvo.startsWith(`${destino(l).resto}/`))
    .sort((a, b) => destino(b).resto.length - destino(a).resto.length);
  return porPrefixo[0] ?? null;
}

/** Endereço de um destino, levando junto o período escolhido na tela. */
export function hrefDestino(cliente: string, destino: Destino, filtros?: URLSearchParams): string {
  const busca = new URLSearchParams();
  if (destino.canal) busca.set('channel', destino.canal);
  filtros?.forEach((valor, chave) => busca.set(chave, valor));
  const qs = busca.toString();
  return `/app/${encodeURIComponent(cliente)}/${destino.resto}${qs ? `?${qs}` : ''}`;
}

/**
 * Para onde ir ao trocar de cliente no seletor: a mesma tela, se o outro
 * cliente também a tem; senão, o Início dele.
 */
export function destinoNaTroca(
  produtos: readonly Produto[],
  admin: boolean,
  resto: string,
  canal: string | null | undefined,
): Destino {
  const local = localizaTela(areasDoCliente(produtos, admin), resto, canal);
  const destino = local?.sub ?? local?.aba;
  return destino ? { resto: destino.resto, canal: destino.canal } : { resto: 'visao-geral' };
}
