import { DIAS_SEM_GASTO } from '@/lib/situacao-cliente';
import { epochSecParaData } from '@/lib/periodo';
import type { Produto } from '@/lib/produtos';

/**
 * Regras da tela "Saúde": por que um cliente parou de receber dado.
 *
 * Puro de propósito (sem banco nem rede), para as regras terem teste.
 */

export type EstadoToken =
  /** A Meta aceitou o token e ele enxerga a conta de anúncios. */
  | { estado: 'ok' }
  | { estado: 'sem_token' }
  | { estado: 'sem_conta' }
  | { estado: 'invalido'; detalhe: string }
  | { estado: 'sem_permissao'; detalhe: string }
  /** Não deu para perguntar (rede, instabilidade): o token pode estar bom. */
  | { estado: 'nao_verificado'; detalhe: string };

export type ErroDeEnvio = {
  /** Epoch em segundos. */
  quando: number;
  evento: string;
  mensagem: string;
  origem: 'formularios_whatsapp' | 'pagina';
};

export type DadosSaude = {
  produtos: Produto[];
  /** Epochs em segundos; `null` = nunca. */
  ultimoLead: number | null;
  ultimoEventoPagina: number | null;
  ultimaMensagemWhatsapp: number | null;
  sincronizacaoPedida: number | null;
  dadosMetaAtualizados: number | null;
  /** "YYYY-MM-DD" */
  ultimoGasto: string | null;
  /** Envios à Meta que falharam nos últimos 7 dias. */
  falhas: number;
  ultimoErro: ErroDeEnvio | null;
  token: EstadoToken;
  lacunas: string[];
};

export type ProblemaSaude = {
  tom: 'erro' | 'aviso';
  texto: string;
};

export type NivelSaude = 'erro' | 'aviso' | 'ok';

/** A partir de quantos dias sem entrada de dado vale avisar. */
export const DIAS_SEM_ENTRADA = 3;

const DIA_SEC = 86_400;

function diasDesde(epochSec: number, agoraSec: number): number {
  return Math.floor((agoraSec - epochSec) / DIA_SEC);
}

export function problemasDeSaude(d: DadosSaude, agoraSec: number): ProblemaSaude[] {
  const problemas: ProblemaSaude[] = [];
  const erro = (texto: string) => problemas.push({ tom: 'erro', texto });
  const aviso = (texto: string) => problemas.push({ tom: 'aviso', texto });

  switch (d.token.estado) {
    case 'invalido':
      erro('Token da Meta expirado ou revogado');
      break;
    case 'sem_permissao':
      erro('Token da Meta sem acesso à conta de anúncios');
      break;
    case 'sem_token':
      aviso('Sem token da Meta cadastrado');
      break;
    case 'sem_conta':
      aviso('ID da conta de anúncios ausente ou inválido');
      break;
    case 'nao_verificado':
      aviso('Não foi possível verificar o token agora');
      break;
  }

  if (d.falhas > 0) {
    erro(
      d.falhas === 1
        ? '1 evento para a Meta falhou nos últimos 7 dias'
        : `${d.falhas} eventos para a Meta falharam nos últimos 7 dias`,
    );
  }

  // Só cobra entrada do que o cliente usa.
  const entrada = (momento: number | null, nunca: string, parado: string) => {
    if (momento === null) return aviso(nunca);
    const dias = diasDesde(momento, agoraSec);
    if (dias >= DIAS_SEM_ENTRADA) aviso(`${parado} há ${dias} dias`);
  };
  entrada(d.ultimoLead, 'Nenhum lead recebido até agora', 'Sem lead novo');
  if (d.produtos.includes('landing_page')) {
    entrada(d.ultimoEventoPagina, 'A página nunca enviou evento', 'Sem evento da página');
  }
  if (d.produtos.includes('whatsapp')) {
    entrada(d.ultimaMensagemWhatsapp, 'Nenhuma mensagem de WhatsApp', 'Sem mensagem de WhatsApp');
  }

  if (d.ultimoGasto) {
    const hoje = epochSecParaData(agoraSec);
    const dias = Math.round((Date.parse(hoje) - Date.parse(d.ultimoGasto)) / (DIA_SEC * 1000));
    if (dias >= DIAS_SEM_GASTO) aviso(`Sem gasto da Meta registrado há ${dias} dias`);
  }

  if (d.lacunas.length > 0) aviso(`Banco desatualizado: falta ${d.lacunas.join(', ')}`);

  // Erros primeiro: é a ordem em que se resolve.
  return problemas.sort((a, b) => Number(b.tom === 'erro') - Number(a.tom === 'erro'));
}

export function nivelDeSaude(problemas: ProblemaSaude[]): NivelSaude {
  if (problemas.some((p) => p.tom === 'erro')) return 'erro';
  return problemas.length ? 'aviso' : 'ok';
}

/**
 * Prepara uma mensagem de erro para ir à tela.
 *
 * O texto vem de resposta da Meta ou de automação e pode repetir a URL
 * chamada, com o token junto. Nenhum token chega ao navegador.
 */
export function limpaTextoDeErro(texto: unknown, limite = 300): string {
  const limpo = String(texto ?? '')
    .replace(/(access_token["']?\s*[=:]\s*["']?)[^&\s"',}]+/gi, '$1***')
    .replace(/(Bearer\s+)[A-Za-z0-9._|-]+/gi, '$1***')
    .replace(/EAA[A-Za-z0-9]{20,}/g, '***')
    .trim();
  return limpo.length > limite ? `${limpo.slice(0, limite)}…` : limpo;
}
