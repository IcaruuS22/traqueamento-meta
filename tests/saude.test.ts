import { test } from 'node:test';
import assert from 'node:assert/strict';

import { limpaTextoDeErro, nivelDeSaude, problemasDeSaude, type DadosSaude } from '@/lib/saude';

// 2026-12-14 12:00 em São Paulo.
const AGORA = Date.parse('2026-12-14T15:00:00Z') / 1000;
const HA_1_DIA = AGORA - 86_400;
const HA_5_DIAS = AGORA - 5 * 86_400;

const saudavel: DadosSaude = {
  produtos: ['formularios'],
  ultimoLead: HA_1_DIA,
  ultimoEventoPagina: null,
  ultimaMensagemWhatsapp: null,
  sincronizacaoPedida: null,
  dadosMetaAtualizados: HA_1_DIA,
  ultimoGasto: '2026-12-13',
  falhas: 0,
  ultimoErro: null,
  token: { estado: 'ok' },
  lacunas: [],
};

test('cliente em dia não tem problema, e produto não contratado não é cobrado', () => {
  assert.deepEqual(problemasDeSaude(saudavel, AGORA), []);
  assert.equal(nivelDeSaude([]), 'ok');
});

test('erros vêm antes dos avisos e definem o nível', () => {
  const p = problemasDeSaude(
    { ...saudavel, ultimoLead: HA_5_DIAS, falhas: 2, token: { estado: 'invalido', detalhe: '' } },
    AGORA,
  );
  assert.deepEqual(
    p.map((x) => x.tom),
    ['erro', 'erro', 'aviso'],
  );
  assert.equal(p[2]!.texto, 'Sem lead novo há 5 dias');
  assert.equal(nivelDeSaude(p), 'erro');
});

test('cobra página e WhatsApp só de quem contratou, e o gasto parado', () => {
  const textos = problemasDeSaude(
    { ...saudavel, produtos: ['landing_page', 'whatsapp'], ultimoGasto: '2026-12-10' },
    AGORA,
  ).map((x) => x.texto);
  assert.deepEqual(textos, [
    'A página nunca enviou evento',
    'Nenhuma mensagem de WhatsApp',
    'Sem gasto da Meta registrado há 4 dias',
  ]);
});

test('mensagem de erro não carrega token', () => {
  const limpo = limpaTextoDeErro(
    'GET https://graph.facebook.com/x?access_token=abc123&a=1 Authorization: Bearer xyz.987 EAABsbCS1234567890abcdefgh',
  );
  assert.doesNotMatch(limpo, /abc123|xyz\.987|EAABsb/);
  assert.match(limpo, /&a=1/);
  assert.equal(limpaTextoDeErro('x'.repeat(400)).length, 301);
});
