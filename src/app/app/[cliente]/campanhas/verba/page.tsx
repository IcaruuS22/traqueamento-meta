import type { Metadata } from 'next';
import { requireClientAccessPagina } from '@/lib/auth/guard';
import { LacunasDeEsquema } from '@/lib/db/pool';
import {
  buscaOrcamentoDoMes,
  gastoPorMes,
  leCampanhasClassificaveis,
  leCategoriasVerba,
  leVerbasMensais,
} from '@/lib/db/orcamento';
import { hojeEmSaoPaulo } from '@/lib/db/painel-clientes';
import { leCampanhasParaPlano } from '@/lib/db/plano-verba';
import { montaPlano, textoDoPlano, type PlanoVerba } from '@/lib/plano-verba';
import { mesAnterior, montaHistorico, type MesDoHistorico } from '@/lib/historico-verba';
import { fmtBRL } from '@/lib/format';
import { Card, Vazio } from '@/components/dados';
import { CartaoVerba } from '@/components/cartao-verba';
import { CopiarPlano } from '@/components/copiar-plano';
import { VerbaPorCategoria } from '@/components/orcamento-mensal';
import { PageHero } from '@/components/hero';
import { GestaoVerba } from '@/components/gestao-verba';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Verba | Trakeamento' };

/**
 * Anúncios > Verba: verba do mês, onde ajustar as diárias, meses
 * anteriores e a divisão em categorias de campanha.
 *
 * As duas metades do assunto ficam juntas de propósito: cadastrar
 * "Remarketing — R$ 1.200" e não dizer quais campanhas são de remarketing
 * deixa a categoria com verba e sem gasto, e o card da Visão geral passa a
 * mentir de um jeito difícil de perceber. Na mesma tela, a lista de
 * campanhas sem categoria fica à vista logo abaixo do formulário.
 *
 * O objetivo da Meta aparece em cada campanha e serve de filtro. Não é a
 * categoria — duas campanhas de "Cadastros" podem ser uma de captação e
 * outra de remarketing — mas é o que torna a classificação viável numa
 * conta com dezenas de campanhas: filtra por objetivo, marca todas,
 * atribui de uma vez, corrige as exceções depois.
 */
export default async function PaginaVerbaPorCategoria({
  params,
}: {
  params: Promise<{ cliente: string }>;
}) {
  const { cliente } = await params;
  const { usuario, conta, db } = await requireClientAccessPagina(decodeURIComponent(cliente));

  // As duas leituras compartilham o coletor: banco sem a migração das
  // categorias derruba as duas listas do mesmo jeito, e a tela avisa uma
  // vez só em vez de aparecer meio quebrada.
  const lacunas = new LacunasDeEsquema();
  const mesAtual = hojeEmSaoPaulo().slice(0, 7);
  const [categorias, campanhas, doMes, paraPlano, verbas, gastos] = await Promise.all([
    leCategoriasVerba(conta.client_db_name, lacunas),
    leCampanhasClassificaveis(db, conta.client_db_name, lacunas),
    buscaOrcamentoDoMes(conta.client_db_name, db, null),
    leCampanhasParaPlano(db),
    leVerbasMensais(conta.client_db_name),
    gastoPorMes(db, mesAnterior(mesAtual, 6)),
  ]);

  const { orcamento } = doMes;
  const plano = montaPlano(paraPlano.campanhas, orcamento.diarioIdeal, orcamento.recomendacao);
  const historico = montaHistorico({ verbas: verbas ?? new Map(), gastos, mesAtual });
  const admin = usuario.papel === 'admin';

  return (
    <>
      <PageHero
        titulo="Verba"
        descricao="Verba do mês, onde ajustar as diárias e a divisão por categoria."
      />

      {lacunas.lista().length ? (
        <p className="mb-4 rounded-[var(--radius-control)] bg-amber-50 px-3 py-2 text-sm text-amber-700">
          O banco ainda não tem tudo o que esta tela usa. Falta:{' '}
          <strong>{lacunas.lista().join(', ')}</strong>. Rode{' '}
          <code>Banco de Dados/migracao_verba_por_categoria.sql</code> no banco central.
        </p>
      ) : null}

      <CartaoVerba
        orcamento={orcamento}
        banco={conta.client_db_name}
        nome={conta.account_name}
        admin={admin}
        aConfirmar={
          orcamento.investimento > 0 && verbas !== null && !verbas.has(orcamento.mes)
        }
      />

      <OndeAjustar
        plano={plano}
        semDiaria={paraPlano.semDiaria}
        cliente={conta.account_name}
        temVerba={orcamento.investimento > 0}
      />

      <VerbaPorCategoria
        categorias={doMes.categorias}
        mesRotulo={orcamento.mesRotulo}
        className="mt-4"
      />

      <MesesAnteriores meses={historico} temTabela={verbas !== null} />

      <h2 className="mb-3 mt-6 text-lg font-semibold">Categorias e campanhas</h2>

      <GestaoVerba
        cliente={conta.client_db_name}
        categorias={categorias}
        campanhas={campanhas}
        podeEditarVerba={admin}
      />
    </>
  );
}

function OndeAjustar({
  plano,
  semDiaria,
  cliente,
  temVerba,
}: {
  plano: PlanoVerba;
  semDiaria: number;
  cliente: string;
  temVerba: boolean;
}) {
  return (
    <Card
      titulo="Onde ajustar"
      descricao="Aumento vai para campanhas dentro do custo médio por lead (últimos 30 dias). Corte começa pela mais cara. O app sugere; quem muda é você."
      className="mt-4"
      acessorio={
        temVerba && plano.linhas.length ? (
          <CopiarPlano texto={textoDoPlano(cliente, plano)} />
        ) : undefined
      }
    >
      {plano.aviso ? <p className="mb-3 text-sm text-amber-500">{plano.aviso}</p> : null}

      {plano.linhas.length === 0 ? (
        <Vazio>Nenhuma campanha ativa com orçamento diário.</Vazio>
      ) : (
        <div className="table-wrap">
          <table className="tabela-painel">
            <thead>
              <tr>
                <th>Campanha</th>
                <th>Custo/lead</th>
                <th>Diária hoje</th>
                <th>Diária sugerida</th>
              </tr>
            </thead>
            <tbody>
              {plano.linhas.map((l) => (
                <tr key={l.id}>
                  <td>
                    {l.nome}
                    {l.nosConjuntos ? (
                      <span className="verba-rotulo"> · nos conjuntos</span>
                    ) : null}
                  </td>
                  <td
                    className={`tabular-nums ${
                      l.dentroDaMedia ? 'text-emerald-500' : l.gasto > 0 ? 'text-amber-500' : ''
                    }`}
                  >
                    {l.cpl !== null ? fmtBRL(l.cpl) : l.gasto > 0 ? 'sem lead' : '-'}
                  </td>
                  <td className="tabular-nums">{fmtBRL(l.diaria)}</td>
                  <td className="tabular-nums font-medium">
                    {!temVerba || l.sugerida === l.diaria
                      ? 'Manter'
                      : l.sugerida > 0
                        ? `${l.sugerida > l.diaria ? '↑' : '↓'} ${fmtBRL(l.sugerida)}`
                        : 'Pausar'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {plano.linhas.length ? (
        <p className="verba-rotulo mt-3">
          Total por dia: {fmtBRL(plano.totalAtual)}
          {temVerba ? `, sugerido ${fmtBRL(plano.totalSugerido)}` : ''}.
          {semDiaria > 0
            ? ` ${semDiaria} campanha(s) ativa(s) sem orçamento diário ficaram de fora.`
            : ''}
        </p>
      ) : null}
    </Card>
  );
}

function MesesAnteriores({ meses, temTabela }: { meses: MesDoHistorico[]; temTabela: boolean }) {
  return (
    <Card
      titulo="Meses anteriores"
      descricao={
        temTabela
          ? 'Mês sem valor próprio repete o último aprovado.'
          : 'Para guardar o valor aprovado de cada mês, rode "Banco de Dados/migracao_verba_mensal.sql" no banco central.'
      }
      className="mt-4"
    >
      {meses.length === 0 ? (
        <Vazio>Ainda não há meses anteriores com verba ou gasto.</Vazio>
      ) : (
        <div className="table-wrap">
          <table className="tabela-painel">
            <thead>
              <tr>
                <th>Mês</th>
                <th>Aprovada</th>
                <th>Gasto</th>
                <th>Diferença</th>
              </tr>
            </thead>
            <tbody>
              {meses.map((m) => (
                <tr key={m.mes}>
                  <td>{m.rotulo}</td>
                  <td className="tabular-nums">{m.aprovada === null ? '-' : fmtBRL(m.aprovada)}</td>
                  <td className="tabular-nums">{fmtBRL(m.gasto)}</td>
                  <td className="tabular-nums">
                    {m.diferenca === null
                      ? '-'
                      : `${m.diferenca > 0 ? '+' : ''}${fmtBRL(m.diferenca)}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
