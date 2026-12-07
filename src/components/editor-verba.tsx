'use client';

import { useActionState } from 'react';
import { acaoSalvarInvestimentoMensal } from '@/lib/acoes/clientes';
import type { EstadoFormulario } from '@/lib/auth/actions';
import { BotaoEnviar } from '@/components/form';

/** Verba aprovada do mês, editável no lugar. Só para administrador. */
export function EditorVerba({
  banco,
  valor,
  aConfirmar,
  nome,
}: {
  banco: string;
  valor: number | null;
  /** O valor é o repetido do mês anterior. */
  aConfirmar?: boolean;
  /** Nome do cliente, para o rótulo acessível do campo. */
  nome: string;
}) {
  const [estado, acao] = useActionState<EstadoFormulario, FormData>(
    acaoSalvarInvestimentoMensal,
    {},
  );

  return (
    <form action={acao} className="editor-verba">
      <input type="hidden" name="client_db" value={banco} />
      <div className="editor-verba-linha">
        <input
          // Remonta quando o valor salvo muda, para o campo acompanhar.
          key={valor ?? 'vazio'}
          name="monthly_fee"
          className="field editor-verba-campo"
          autoComplete="off"
          inputMode="decimal"
          maxLength={20}
          aria-label={`Verba aprovada no mês para ${nome}`}
          defaultValue={valor === null ? '' : String(valor).replace('.', ',')}
          placeholder="R$"
        />
        <BotaoEnviar carregando="…" className="btn-sm !w-auto">
          {aConfirmar ? 'Confirmar' : 'Salvar'}
        </BotaoEnviar>
      </div>
      {aConfirmar ? <span className="editor-verba-nota">Repetido do mês anterior</span> : null}
      {estado.erro ? (
        <span role="alert" className="editor-verba-nota text-red-500">
          {estado.erro}
        </span>
      ) : null}
    </form>
  );
}
