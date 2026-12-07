/**
 * Barra de título da tela: nome à esquerda, ações (período, botões) à
 * direita. `descricao`, quando existe, vira uma faixa de nota logo abaixo;
 * fica só em telas de configuração, que precisam de instrução.
 */
export function PageHero({
  titulo,
  descricao,
  acoes,
}: {
  titulo: string;
  descricao?: string;
  acoes?: React.ReactNode;
}) {
  return (
    <>
      <div className="page-hero">
        <h1 className="text-heading-page">{titulo}</h1>
        {acoes ? <div className="page-hero-actions">{acoes}</div> : null}
      </div>
      {descricao ? <p className="page-nota">{descricao}</p> : null}
    </>
  );
}
