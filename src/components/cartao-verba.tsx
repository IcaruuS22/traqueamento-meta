import Link from 'next/link';
import { Card } from '@/components/dados';
import { EditorVerba } from '@/components/editor-verba';
import { TONS } from '@/components/orcamento-mensal';
import { fmtBRL } from '@/lib/format';
import { fraseOrcamento, type Orcamento } from '@/lib/orcamento';
import { marcaDoMes, ritmoDaVerba } from '@/lib/situacao-cliente';

/**
 * Verba do mês corrente: aprovada, gasto, o que resta e como fecha.
 *
 * Não segue o filtro de período da tela: verba é aprovada por mês. O app
 * recomenda; quem muda orçamento é a pessoa, na Meta.
 */
export function CartaoVerba({
  orcamento: o,
  banco,
  nome,
  admin,
  aConfirmar,
  linkAjuste,
  className,
}: {
  orcamento: Orcamento;
  banco: string;
  nome: string;
  admin: boolean;
  aConfirmar: boolean;
  /** Para onde "Ver onde ajustar" leva; omitido na própria tela de verba. */
  linkAjuste?: string;
  className?: string;
}) {
  const tom = TONS[o.recomendacao];
  const temVerba = o.investimento > 0;
  const pct = Math.round(o.consumo * 100);
  const marca = Math.round(marcaDoMes(o) * 100);

  return (
    <Card
      titulo={`Verba de ${o.mesRotulo}`}
      className={className}
      acessorio={
        linkAjuste ? (
          <Link href={linkAjuste} className="btn btn-secondary btn-sm">
            Ver onde ajustar
          </Link>
        ) : undefined
      }
    >
      <div className="verba-numeros">
        <div>
          <span className="verba-rotulo">Aprovada</span>
          {admin ? (
            <EditorVerba
              banco={banco}
              nome={nome}
              valor={temVerba ? o.investimento : null}
              aConfirmar={aConfirmar}
            />
          ) : (
            <strong>{temVerba ? fmtBRL(o.investimento) : '-'}</strong>
          )}
        </div>
        <div>
          <span className="verba-rotulo">Gasto no mês</span>
          <strong>{fmtBRL(o.gasto)}</strong>
          {temVerba ? <span className="verba-rotulo">{pct}% da verba</span> : null}
        </div>
        <div>
          <span className="verba-rotulo">Resta</span>
          <strong>{temVerba ? fmtBRL(o.restante) : '-'}</strong>
        </div>
        <div>
          <span className="verba-rotulo">Fecha o mês em</span>
          <strong>{o.diasCompletos > 0 ? fmtBRL(o.projecao) : '-'}</strong>
        </div>
      </div>

      {temVerba ? (
        <>
          <div className="verba-barra">
            <div className={`h-full ${tom.barra}`} style={{ width: `${Math.min(pct, 100)}%` }} />
            <i style={{ left: `${marca}%` }} aria-hidden="true" />
          </div>
          <p className="verba-rotulo mt-1">
            Dia {o.diasDecorridos} de {o.diasNoMes}. O traço marca onde o gasto estaria num ritmo
            constante ({marca}%).
          </p>
        </>
      ) : null}

      <p className="mt-3 text-sm">
        <strong className={tom.texto}>{ritmoDaVerba(o).texto}</strong>{' '}
        <span className="text-[var(--text-secondary)]">{fraseOrcamento(o)}</span>
      </p>
    </Card>
  );
}

/** Resumo da verba do mês para o Início: uma linha de números e a barra. */
export function ResumoVerba({
  orcamento: o,
  link,
  className,
}: {
  orcamento: Orcamento;
  /** Tela de verba, onde se edita e se vê o detalhe. */
  link: string;
  className?: string;
}) {
  const tom = TONS[o.recomendacao];
  const temVerba = o.investimento > 0;
  const pct = Math.round(o.consumo * 100);

  return (
    <Card
      titulo={`Verba de ${o.mesRotulo}`}
      className={className}
      acessorio={
        <Link href={link} className="btn btn-secondary btn-sm">
          Ver verba
        </Link>
      }
    >
      <p className="text-sm">
        {temVerba ? (
          <>
            <strong>{fmtBRL(o.gasto)}</strong> gastos de <strong>{fmtBRL(o.investimento)}</strong> (
            {pct}%) · resta <strong>{fmtBRL(o.restante)}</strong>
          </>
        ) : (
          <>
            <strong>{fmtBRL(o.gasto)}</strong> gastos no mês · sem verba aprovada
          </>
        )}{' '}
        · <strong className={tom.texto}>{ritmoDaVerba(o).texto}</strong>
      </p>
      {temVerba ? (
        <div className="verba-barra">
          <div className={`h-full ${tom.barra}`} style={{ width: `${Math.min(pct, 100)}%` }} />
          <i style={{ left: `${Math.round(marcaDoMes(o) * 100)}%` }} aria-hidden="true" />
        </div>
      ) : null}
    </Card>
  );
}
