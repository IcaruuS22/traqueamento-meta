'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta } from '@/components/form';
import { DialogoConfirma } from '@/components/dialogo-confirma';
import { instanteDaSync, precisaAtualizar, textoIdade } from '@/lib/atualizacao';

/**
 * Botões "Atualizar dados da Meta" e "Importar histórico".
 *
 * Os dois disparam webhooks que continuam no n8n, mas passando pelo app
 * (`/api/clientes/[cliente]/…`): assim a chamada carrega a sessão de quem
 * clicou, é registrada na auditoria e o token do n8n não vai para o
 * navegador. No painel antigo o `fetch` ia direto do HTML para o n8n com
 * Basic Auth.
 *
 * Terminada a chamada, `router.refresh()` recarrega os dados renderizados
 * no servidor — sem ele a tela continuaria mostrando o que já estava lá,
 * que é justamente o que a pessoa acabou de pedir para atualizar.
 *
 * O estado não muda o tamanho de nada: o rótulo do botão é fixo (o que
 * indica trabalho é o spinner) e as mensagens flutuam sob o grupo, fora do
 * fluxo. Antes o rótulo trocava por "Sincronizando…" e o aviso entrava
 * como parágrafo, então a barra inteira do cabeçalho se rearranjava a cada
 * clique.
 */

type Estado = { tipo: 'erro' | 'sucesso' | 'aviso'; texto: string } | null;

/** Quanto tempo a confirmação fica na tela. Erro não some sozinho. */
const MS_ATE_SUMIR = 6000;

export function BotoesMeta({
  cliente,
  mostrarImportacao = false,
  ultimaSync = null,
}: {
  cliente: string;
  /** Quando o n8n começou a última sincronização (ISO). Vazio = nunca. */
  ultimaSync?: string | null;
  /** A importação de 90 dias só aparece na tela de Campanhas. */
  mostrarImportacao?: boolean;
}) {
  const router = useRouter();
  const [estado, setEstado] = useState<Estado>(null);
  const [acao, setAcao] = useState<'sync' | 'historico' | null>(null);
  const [confirmaImportacao, setConfirmaImportacao] = useState(false);
  const [pendente, iniciar] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoDisparada = useRef(false);
  const [sincEm, setSincEm] = useState<number | null>(instanteDaSync(ultimaSync));
  const [agora, setAgora] = useState<number | null>(null);

  useEffect(() => {
    if (!estado || estado.tipo === 'erro') return;
    timer.current = setTimeout(() => setEstado(null), MS_ATE_SUMIR);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [estado]);

  // O n8n só sincroniza sozinho a cada 6 h. Ao abrir a tela com dados
  // velhos, o painel pede a sincronização por conta própria — uma vez a
  // cada 10 min por navegador, para não repetir a cada troca de aba.
  useEffect(() => {
    const t = Date.now();
    setAgora(t);
    const relogio = setInterval(() => setAgora(Date.now()), 60_000);
    const chave = `autosync:${cliente}`;
    let tentouEm = 0;
    try {
      tentouEm = Number(window.sessionStorage.getItem(chave)) || 0;
    } catch {
      /* sessionStorage bloqueado: segue sem a trava local */
    }
    if (
      !autoDisparada.current &&
      precisaAtualizar(instanteDaSync(ultimaSync), t) &&
      precisaAtualizar(tentouEm || null, t)
    ) {
      autoDisparada.current = true;
      try {
        window.sessionStorage.setItem(chave, String(t));
      } catch {
        /* idem */
      }
      chama('sync', true);
    }
    return () => clearInterval(relogio);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function chama(qual: 'sync' | 'historico', automatica = false) {
    setEstado(null);
    setAcao(qual);
    iniciar(async () => {
      const rota = qual === 'sync' ? 'sync' : 'importar-historico';
      try {
        const r = await fetch(
          `/api/clientes/${encodeURIComponent(cliente)}/${rota}`,
          { method: 'POST' },
        );
        const corpo = (await r.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: { executou: boolean; mensagem: string };
          erro?: string;
        };
        if (!r.ok || !corpo.ok || !corpo.data) {
          // A busca automática falhar não deve gritar: quem abriu a tela
          // não pediu nada, e o botão manual continua ali.
          if (!automatica) {
            setEstado({ tipo: 'erro', texto: corpo.erro || 'Não foi possível concluir.' });
          }
          return;
        }
        if (qual === 'sync') setSincEm(Date.now());
        // "Já em andamento" não é falha: é o segundo clique encontrando a
        // trava de 60s do n8n. Aviso, e os dados do banco seguem na tela.
        setEstado({
          tipo: corpo.data.executou ? 'sucesso' : 'aviso',
          texto: corpo.data.mensagem,
        });
        router.refresh();
      } catch {
        if (!automatica) setEstado({ tipo: 'erro', texto: 'Falha de conexão com o app.' });
      } finally {
        setAcao(null);
      }
    });
  }

  const ocupado = pendente;

  return (
    <div className="acoes-estado">
      <DialogoConfirma
        aberto={confirmaImportacao}
        titulo="Importar 90 dias de métricas?"
        texto="A importação varre até 90 dias na conta do Meta e pode levar alguns minutos."
        rotuloConfirma="Importar"
        onConfirma={() => {
          setConfirmaImportacao(false);
          chama('historico');
        }}
        onCancela={() => setConfirmaImportacao(false)}
      />

      <button
        type="button"
        onClick={() => chama('sync')}
        disabled={ocupado}
        aria-busy={ocupado && acao === 'sync'}
        className="btn-ghost btn-largura-fixa disabled:opacity-50"
      >
        {ocupado && acao === 'sync' ? <span className="spinner-inline" aria-hidden /> : null}
        Atualizar dados da Meta
      </button>

      {mostrarImportacao ? (
        <button
          type="button"
          // Confirmação porque a importação ocupa a conta do Meta por
          // minutos e reescreve 90 dias de métricas; o painel antigo
          // também perguntava, com `window.confirm`.
          onClick={() => setConfirmaImportacao(true)}
          disabled={ocupado}
          aria-busy={ocupado && acao === 'historico'}
          className="btn-ghost btn-largura-fixa disabled:opacity-50"
        >
          {ocupado && acao === 'historico' ? (
            <span className="spinner-inline" aria-hidden />
          ) : null}
          Importar histórico (90 dias)
        </button>
      ) : null}

      <div className="acoes-estado-aviso">
        {ocupado ? (
          <p className="text-xs text-[var(--text-tertiary)]">
            {acao === 'historico'
              ? 'A importação varre até 90 dias de métricas e pode levar alguns minutos.'
              : 'Buscando os últimos 3 dias de métricas na Meta.'}
          </p>
        ) : estado ? (
          <Alerta tipo={estado.tipo}>{estado.texto}</Alerta>
        ) : agora !== null ? (
          <p className="text-xs text-[var(--text-tertiary)]">{textoIdade(sincEm, agora)}</p>
        ) : null}
      </div>
    </div>
  );
}
