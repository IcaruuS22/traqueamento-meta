'use client';

import { useActionState } from 'react';
import { acaoSalvarUrlsN8n } from '@/lib/acoes/integracoes';
import type { EstadoFormulario } from '@/lib/auth/actions';
import { Alerta, BotaoEnviar } from '@/components/form';

export type CampoUrlN8n = {
  chave: string;
  rotulo: string;
  descricao: string;
  valor: string;
  padrao: string | null;
};

/** Formulário das URLs dos webhooks do n8n (Configurações > Integrações). */
export function FormUrlsN8n({ campos, tabelaExiste }: { campos: CampoUrlN8n[]; tabelaExiste: boolean }) {
  const [estado, acao] = useActionState<EstadoFormulario, FormData>(acaoSalvarUrlsN8n, {});

  return (
    <form action={acao} className="space-y-4">
      {campos.map((c) => (
        <label key={c.chave} className="block">
          <span className="mb-1 block text-sm font-medium">{c.rotulo}</span>
          <span className="mb-1.5 block text-xs text-[var(--text-tertiary)]">{c.descricao}</span>
          <input
            name={c.chave}
            type="url"
            className="field"
            autoComplete="off"
            spellCheck={false}
            maxLength={500}
            defaultValue={c.valor}
            placeholder={c.padrao ?? 'https://…/webhook/painel-api/…'}
            disabled={!tabelaExiste}
          />
          <span className="mt-1 block text-xs text-[var(--text-tertiary)]">
            {c.valor
              ? 'Usando a URL acima. Apague o campo e salve para voltar ao padrão.'
              : c.padrao
                ? `Em branco: usa o padrão ${c.padrao}`
                : 'Em branco e sem N8N_WEBHOOK_BASE_URL: este botão não funciona.'}
          </span>
        </label>
      ))}

      <BotaoEnviar carregando="Salvando…" className="!w-auto px-4" disabled={!tabelaExiste}>
        Salvar URLs
      </BotaoEnviar>

      {estado.erro ? <Alerta tipo="erro">{estado.erro}</Alerta> : null}
      {estado.sucesso ? <Alerta tipo="sucesso">{estado.sucesso}</Alerta> : null}
    </form>
  );
}
