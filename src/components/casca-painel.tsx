'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { acaoLogout } from '@/lib/auth/actions';
import type { SessaoUsuario } from '@/lib/auth/guard';
import { IconesNav } from '@/components/icones';
import { PRODUTOS, type Produto } from '@/lib/produtos';
import {
  areasDoCliente,
  destinoNaTroca,
  hrefDestino,
  localizaTela,
  type Area,
  type Destino,
  type IdArea,
} from '@/lib/navegacao';

/**
 * Casca do app: menu lateral, barra superior e trilha de navegação.
 *
 * O menu lateral lista as áreas do cliente; o que cada área contém aparece
 * como abas acima do conteúdo. O mapa das duas coisas está em
 * `lib/navegacao`, e o "estado da aba" vem do pathname.
 */

export type ClienteMenu = {
  client_db_name: string;
  account_name: string;
  /**
   * Produtos contratados. Decide quais áreas aparecem no menu: cliente
   * só de WhatsApp não vê Formulários nem Página de vendas. `null` quando
   * a lista não pôde ser lida — aí o menu mostra tudo, em vez de esconder
   * telas que o cliente usa.
   */
  produtos: Produto[] | null;
};

const TEMA_KEY = 'painel_theme';
const CLIENTE_KEY = 'painel_ultimo_cliente';

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

const ICONES_AREA: Partial<Record<IdArea, (p?: { className?: string }) => React.ReactElement>> =
  {
    inicio: IconesNav.metricas,
    anuncios: IconesNav.campanhas,
    leads: IconesNav.rastreamento,
  };

/**
 * Telas que ocupam a largura toda da janela, em vez dos 1360px do resto
 * do painel.
 *
 * O limite padrão existe para não esticar texto corrido: linha longa
 * demais cansa de ler. Os quadros do CRM e a tabela de Campanhas não
 * são texto corrido, são colunas de largura fixa — as dos quadros têm
 * 270px, e a tabela tem 19 colunas. Limitar essas telas a 1360px não melhora
 * leitura nenhuma: só empurra coluna para a rolagem horizontal enquanto
 * sobra tela vazia dos dois lados.
 *
 * A chave é o resto da rota depois do cliente.
 */
const TELAS_LARGAS = new Set([
  'formularios/crm',
  'whatsapp/crm',
  'campanhas',
  'campanhas/verba',
]);

export function CascaPainel({
  usuario,
  clientes,
  children,
}: {
  usuario: SessaoUsuario;
  clientes: ClienteMenu[];
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? '/app';
  const params = useSearchParams();
  const router = useRouter();
  const canal = params.get('channel') ?? 'geral';

  const [recolhido, setRecolhido] = useState(false);
  const [gaveta, setGaveta] = useState(false);
  const [tema, setTema] = useState<'dark' | 'light'>('dark');
  const [sino, setSino] = useState(false);
  // Último cliente aberto. "Todos os clientes", Configurações e Ajuda não
  // vivem dentro de um cliente, e sem isto a barra perderia as áreas dele.
  const [ultimoCliente, setUltimoCliente] = useState<string | null>(null);
  const campoBusca = useRef<HTMLInputElement>(null);

  // O tema já foi aplicado antes da pintura pelo script do layout raiz;
  // aqui só espelhamos o valor para o ícone sair certo.
  useEffect(() => {
    const salvo = document.documentElement.getAttribute('data-theme');
    setTema(salvo === 'light' ? 'light' : 'dark');
  }, []);

  const trocaTema = useCallback(() => {
    const novo = tema === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', novo);
    try {
      window.localStorage.setItem(TEMA_KEY, novo);
    } catch {
      // Navegação anônima com storage bloqueado: o tema vale só nesta aba.
    }
    setTema(novo);
  }, [tema]);

  // Fecha a gaveta ao trocar de rota — sem isso ela fica aberta por cima
  // da tela nova no celular.
  useEffect(() => {
    setGaveta(false);
  }, [pathname]);

  // ⌘K / Ctrl+K foca a busca, igual ao painel.
  useEffect(() => {
    function aoTeclar(ev: KeyboardEvent) {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        campoBusca.current?.focus();
      }
    }
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, []);

  // Qual cliente está aberto: o segmento depois de `/app` é o nome do banco.
  const segmentos = useMemo(() => pathname.split('/').filter(Boolean), [pathname]);
  const segCliente = useMemo(
    () =>
      segmentos[0] === 'app' && segmentos[1] && segmentos[1] !== 'tutorial'
        ? decodeURIComponent(segmentos[1])
        : null,
    [segmentos],
  );
  // Memoizado porque o ramo de fallback CRIA um objeto novo a cada
  // render. Sem isso `clienteAtivo` nunca é igual a si mesmo, e todo
  // useMemo que depende dele — `clienteExibido`, e por tabela `areas` —
  // recalculava em toda renderização da casca: memo escrito, memo sem
  // efeito nenhum.
  const clienteAtivo = useMemo(
    () =>
      segCliente
        ? (clientes.find((c) => c.client_db_name === segCliente) ?? {
            client_db_name: segCliente,
            account_name: segCliente,
            produtos: null,
          })
        : null,
    [segCliente, clientes],
  );

  useEffect(() => {
    if (segCliente) {
      setUltimoCliente(segCliente);
      try {
        localStorage.setItem(CLIENTE_KEY, segCliente);
      } catch {
        // Navegador sem storage: a barra cai no primeiro cliente da lista.
      }
      return;
    }
    try {
      const salvo = localStorage.getItem(CLIENTE_KEY);
      if (salvo) setUltimoCliente(salvo);
    } catch {
      // idem
    }
  }, [segCliente]);

  // De qual cliente são as áreas da barra: o da URL quando existe, senão
  // o último visitado, senão o primeiro da lista. Só entra o que ainda
  // está na lista de clientes do usuário — acesso revogado não deve
  // sobreviver no localStorage. Fica separado de `clienteAtivo` de
  // propósito: quem manda nas migalhas e no item destacado continua sendo
  // a URL, e em /admin não há cliente nenhum aberto.
  const clienteExibido = useMemo(() => {
    if (clienteAtivo) return clienteAtivo;
    const alvo = ultimoCliente ?? clientes[0]?.client_db_name;
    return clientes.find((c) => c.client_db_name === alvo) ?? null;
  }, [clienteAtivo, ultimoCliente, clientes]);

  const admin = usuario.papel === 'admin';
  const areas = useMemo(
    () => (clienteExibido ? areasDoCliente(clienteExibido.produtos ?? PRODUTOS, admin) : []),
    [clienteExibido, admin],
  );

  const restoDaRota = clienteAtivo ? segmentos.slice(2).join('/') : '';
  const local = clienteAtivo ? localizaTela(areas, restoDaRota, canal) : null;
  const rotuloForaDoCliente = pathname.startsWith('/admin/usuarios')
    ? 'Usuários'
    : pathname.startsWith('/admin/clientes/novo')
      ? 'Novo cliente'
      : pathname.startsWith('/admin')
        ? 'Configurações'
        : pathname.startsWith('/app/tutorial')
          ? 'Ajuda'
          : 'Todos os clientes';
  const migalhas = clienteAtivo
    ? [
        clienteAtivo.account_name,
        ...(local
          ? [local.area.rotulo, local.aba.rotulo, local.sub?.rotulo].filter(
              (v, i, lista): v is string => !!v && lista.indexOf(v) === i,
            )
          : []),
      ]
    : [rotuloForaDoCliente];

  const telaLarga = clienteAtivo ? TELAS_LARGAS.has(restoDaRota) : pathname === '/app';

  const emClientes = pathname === '/app';
  const buscaAtual = params.get('q') ?? '';

  const aoBuscar = (valor: string) => {
    const busca = new URLSearchParams(emClientes ? params.toString() : '');
    if (valor) busca.set('q', valor);
    else busca.delete('q');
    const qs = busca.toString();
    router.replace(`/app${qs ? `?${qs}` : ''}`);
  };

  // Período escolhido acompanha a troca de tela — sem isso, sair do Início
  // para Campanhas jogaria a pessoa no padrão.
  const filtros = new URLSearchParams();
  for (const chave of ['range', 'date_from', 'date_to'] as const) {
    const v = params.get(chave);
    if (v) filtros.set(chave, v);
  }
  const href = (destino: Destino) =>
    hrefDestino(clienteExibido?.client_db_name ?? '', destino, filtros);

  const aoTrocarCliente = (nome: string) => {
    const novo = clientes.find((c) => c.client_db_name === nome);
    if (!novo) return;
    const destino = clienteAtivo
      ? destinoNaTroca(novo.produtos ?? PRODUTOS, admin, restoDaRota, canal)
      : { resto: 'visao-geral' };
    router.push(hrefDestino(nome, destino, filtros));
  };

  const itemArea = (area: Area) => {
    const ativo = local?.area.id === area.id;
    const Icone = ICONES_AREA[area.id];
    return (
      <Link
        key={area.id}
        href={href(area.entrada)}
        title={area.rotulo}
        aria-current={ativo ? 'page' : undefined}
        className={`nav-item${ativo ? ' active' : ''}`}
      >
        {Icone ? <Icone /> : <i className="nav-dot" data-produto={area.id} aria-hidden="true" />}
        <span>{area.rotulo}</span>
      </Link>
    );
  };

  const itemPrincipal = (
    destino: string,
    rotulo: string,
    Icone: (p?: { className?: string }) => React.ReactElement,
    ativo: boolean,
  ) => (
    <Link
      key={destino}
      href={destino}
      title={rotulo}
      aria-current={ativo ? 'page' : undefined}
      className={`nav-item${ativo ? ' active' : ''}`}
    >
      <Icone />
      <span>{rotulo}</span>
    </Link>
  );

  return (
    <div className="app-shell">
      <aside
        className={`sidebar${recolhido ? ' sidebar-collapsed' : ''}${gaveta ? ' drawer-open' : ''}`}
      >
        <div className="sidebar-inner">
          <div className="brand-block">
            <div className="logo-mark">
              <IconesNav.logo />
            </div>
            <div className="brand-text">
              <span className="text-heading-brand">Trakeamento</span>
              <span className="text-body-regular">
                {usuario.papel === 'admin' ? 'Painel Admin' : 'Painel'}
              </span>
            </div>
          </div>

          {clienteExibido ? (
            <div className="nav-client-divider">
              <label className="nav-client-label" htmlFor="seletor-cliente">
                Cliente
              </label>
              <select
                id="seletor-cliente"
                className="field nav-client-select"
                value={clienteExibido.client_db_name}
                onChange={(ev) => aoTrocarCliente(ev.target.value)}
              >
                {clientes.some((c) => c.client_db_name === clienteExibido.client_db_name) ? null : (
                  <option value={clienteExibido.client_db_name}>
                    {clienteExibido.account_name}
                  </option>
                )}
                {clientes.map((c) => (
                  <option key={c.client_db_name} value={c.client_db_name}>
                    {c.account_name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <nav className="nav-list">
            {itemPrincipal('/app', 'Todos os clientes', IconesNav.usuarios, pathname === '/app')}
            {areas.length ? (
              <>
                <div className="nav-section-label">Cliente</div>
                {areas.filter((a) => !a.produto).map(itemArea)}
                {areas.some((a) => a.produto) ? (
                  <div className="nav-section-label">Produtos</div>
                ) : null}
                {areas.filter((a) => a.produto).map(itemArea)}
              </>
            ) : null}
          </nav>

          {/* Configurações, cadastro e Ajuda ficam presos ao pé da barra: são
              destinos ocasionais, e no meio do menu disputavam espaço com a
              navegação do cliente. */}
          <div className="nav-bottom">
            {admin
              ? itemPrincipal(
                  '/admin',
                  'Configurações',
                  IconesNav.configEventos,
                  pathname.startsWith('/admin') && !pathname.startsWith('/admin/clientes/novo'),
                )
              : null}
            {admin
              ? itemPrincipal(
                  '/admin/clientes/novo',
                  'Novo cliente',
                  IconesNav.paginas,
                  pathname.startsWith('/admin/clientes/novo'),
                )
              : null}
            {itemPrincipal(
              '/app/tutorial',
              'Ajuda',
              IconesNav.tutorial,
              pathname === '/app/tutorial',
            )}
          </div>

          <div className="sidebar-footer">
            <div className="profile-pill">
              <div className="avatar-circle">{iniciais(usuario.nome)}</div>
              <div className="profile-text">
                <span className="text-heading-brand">{usuario.nome}</span>
                <span className="text-body-regular">
                  {usuario.papel === 'admin' ? 'Administração' : 'Acesso de cliente'}
                </span>
              </div>
            </div>
            <button
              type="button"
              className="icon-btn btn-collapse"
              onClick={() => setRecolhido((v) => !v)}
              aria-label={recolhido ? 'Expandir menu' : 'Recolher menu'}
            >
              <IconesNav.recolher />
            </button>
          </div>
        </div>
      </aside>

      <div
        className={`mobile-overlay${gaveta ? ' drawer-open' : ''}`}
        onClick={() => setGaveta(false)}
        aria-hidden="true"
      />

      <div className="main-col">
        <header className="topheader">
          <button
            type="button"
            className="icon-btn mobile-only"
            onClick={() => setGaveta((v) => !v)}
            aria-label="Abrir menu"
            aria-expanded={gaveta}
          >
            <IconesNav.menu />
          </button>

          <div className="header-search">
            <IconesNav.busca />
            <input
              ref={campoBusca}
              type="text"
              defaultValue={buscaAtual}
              onChange={(ev) => aoBuscar(ev.target.value)}
              placeholder="Buscar cliente por nome, Ad Account ou CRM Account..."
              aria-label="Buscar cliente"
            />
            <span className="kbd-chip text-body-small">⌘K</span>
          </div>

          <div className="header-spacer" />

          <div className="header-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={trocaTema}
              aria-label="Alternar tema claro/escuro"
            >
              {tema === 'dark' ? <IconesNav.lua /> : <IconesNav.sol />}
            </button>

            <div className="dropdown-wrap">
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSino((v) => !v)}
                aria-label="Notificações"
                aria-expanded={sino}
              >
                <IconesNav.sino />
              </button>
              {sino ? (
                <div className="dropdown-panel text-body-regular">
                  Nenhuma notificação no momento.
                </div>
              ) : null}
            </div>

            <form action={acaoLogout}>
              <button type="submit" className="icon-btn" aria-label="Sair">
                <IconesNav.sair />
              </button>
            </form>
          </div>
        </header>

        <div className="breadcrumb-bar">
          <Link href="/app" className="crumb-link">
            Painel
          </Link>
          <span className="crumb-sep">
            <IconesNav.crumbSep />
          </span>
          {migalhas.map((texto, i) => (
            <Fragment key={texto}>
              {i > 0 ? (
                <span className="crumb-sep">
                  <IconesNav.crumbSep />
                </span>
              ) : null}
              <span className="crumb-current">{texto}</span>
            </Fragment>
          ))}
        </div>

        <main className={telaLarga ? 'main-content main-content--larga' : 'main-content'}>
          {local && local.area.abas.length > 1 ? (
            <nav className="abas" aria-label={`Telas de ${local.area.rotulo}`}>
              {local.area.abas.map((aba) => {
                const ativa = aba === local.aba;
                return (
                  <Link
                    key={`${aba.resto}-${aba.canal ?? ''}`}
                    href={href(aba)}
                    aria-current={ativa ? 'page' : undefined}
                    className={`aba${ativa ? ' ativa' : ''}`}
                  >
                    {aba.rotulo}
                  </Link>
                );
              })}
            </nav>
          ) : null}
          {local?.aba.sub ? (
            <nav className="subabas" aria-label={local.aba.rotulo}>
              {local.aba.sub.map((sub) => {
                const ativa = sub === local.sub;
                return (
                  <Link
                    key={sub.resto}
                    href={href(sub)}
                    aria-current={ativa ? 'page' : undefined}
                    className={`subaba${ativa ? ' ativa' : ''}`}
                  >
                    {sub.rotulo}
                  </Link>
                );
              })}
            </nav>
          ) : null}
          {children}
        </main>
      </div>
    </div>
  );
}
