'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { acaoLogout } from '@/lib/auth/actions';
import type { SessaoUsuario } from '@/lib/auth/guard';
import { IconesMenu } from '@/components/icones';
import { PRODUTOS, type Produto } from '@/lib/produtos';
import {
  areasDoCliente,
  destinoNaTroca,
  hrefDestino,
  localizaTela,
  type Area,
  type Destino,
} from '@/lib/navegacao';

/**
 * Casca do app: menu lateral e abas da área.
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

  const [gaveta, setGaveta] = useState(false);
  const [tema, setTema] = useState<'dark' | 'light'>('dark');
  // Último cliente aberto. "Todos os clientes", Configurações e Ajuda não
  // vivem dentro de um cliente, e sem isto a barra perderia as áreas dele.
  const [ultimoCliente, setUltimoCliente] = useState<string | null>(null);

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

  // Esc fecha a gaveta do celular.
  useEffect(() => {
    function aoTeclar(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setGaveta(false);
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
  // propósito: quem manda nas abas e no item destacado continua sendo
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

  const item = (
    destino: string,
    rotulo: string,
    Icone: (p?: { className?: string }) => React.ReactElement,
    ativo: boolean,
    contagem?: number,
  ) => (
    <Link
      key={rotulo}
      href={destino}
      title={rotulo}
      aria-current={ativo ? 'page' : undefined}
      className={`nav-item${ativo ? ' active' : ''}`}
      onClick={() => setGaveta(false)}
    >
      <Icone />
      <span>{rotulo}</span>
      {contagem === undefined ? null : <em className="nav-chip">{contagem}</em>}
    </Link>
  );

  const itemArea = (area: Area) =>
    item(href(area.entrada), area.rotulo, IconesMenu[area.id], local?.area.id === area.id);

  const dasAreas = areas.filter((a) => !a.produto);
  const dosProdutos = areas.filter((a) => a.produto);
  const inicial = usuario.nome.trim().charAt(0).toUpperCase() || '?';

  return (
    <div className="app-shell">
      <aside className={`sidebar${gaveta ? ' drawer-open' : ''}`}>
        <div className="brand-block">
          <div className="logo-mark" aria-hidden="true">
            T
          </div>
          <div className="brand-text">
            <span className="brand-nome">Trakeamento</span>
            {clienteExibido ? (
              <select
                className="brand-cliente"
                aria-label="Cliente"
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
            ) : (
              <span className="brand-sub">Painel</span>
            )}
          </div>
        </div>

        <nav className="nav-list" aria-label="Menu principal">
          <div className="nav-grupo">
            <div className="nav-section-label">Agência</div>
            {item('/app', 'Todos os clientes', IconesMenu.clientes, pathname === '/app', clientes.length)}
          </div>
          {dasAreas.length ? (
            <div className="nav-grupo">
              <div className="nav-section-label">Cliente</div>
              {dasAreas.map(itemArea)}
            </div>
          ) : null}
          {dosProdutos.length ? (
            <div className="nav-grupo">
              <div className="nav-section-label">Produtos</div>
              {dosProdutos.map(itemArea)}
            </div>
          ) : null}
          <div className="nav-grupo">
            <div className="nav-section-label">{admin ? 'Administração' : 'Suporte'}</div>
            {admin
              ? item('/admin', 'Configurações', IconesMenu.configuracoes, pathname.startsWith('/admin'))
              : null}
            {item('/app/tutorial', 'Ajuda', IconesMenu.ajuda, pathname === '/app/tutorial')}
          </div>
        </nav>

        <div className="sidebar-footer">
          <div className="avatar-circle" aria-hidden="true">
            {inicial}
          </div>
          <div className="profile-text">
            <span>{usuario.nome}</span>
            <span>{admin ? 'Administração' : 'Acesso de cliente'}</span>
          </div>
          <div className="footer-acoes">
            <button
              type="button"
              className="icon-btn"
              onClick={trocaTema}
              aria-label="Alternar tema claro/escuro"
              title="Alternar tema"
            >
              {tema === 'dark' ? <IconesMenu.lua /> : <IconesMenu.sol />}
            </button>
            <form action={acaoLogout}>
              <button type="submit" className="icon-btn" aria-label="Sair" title="Sair">
                <IconesMenu.sair />
              </button>
            </form>
          </div>
        </div>
      </aside>

      <div
        className={`mobile-overlay${gaveta ? ' drawer-open' : ''}`}
        onClick={() => setGaveta(false)}
        aria-hidden="true"
      />

      <div className="main-col">
        <button
          type="button"
          className="burger"
          onClick={() => setGaveta(true)}
          aria-label="Abrir menu"
          aria-expanded={gaveta}
        >
          <IconesMenu.menu width={18} height={18} />
        </button>

        <main className="main-content">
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
