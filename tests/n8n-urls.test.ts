import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { urlPadraoN8n, validaUrlN8n } from '../src/lib/n8n-urls';

describe('URLs dos webhooks do n8n', () => {
  test('padrão sai da variável de ambiente, com ou sem barra final', () => {
    assert.equal(
      urlPadraoN8n('https://n8n.exemplo.test/webhook/', 'sync-meta-agora'),
      'https://n8n.exemplo.test/webhook/painel-api/sync-meta-agora',
    );
  });

  test('vazio volta ao padrão', () => {
    assert.deepEqual(validaUrlN8n('   '), { url: null });
  });

  test('aceita https e tira barra final', () => {
    assert.deepEqual(validaUrlN8n(' https://n8n.exemplo.test/webhook/painel-api/sync-meta-agora/ '), {
      url: 'https://n8n.exemplo.test/webhook/painel-api/sync-meta-agora',
    });
  });

  test('recusa http, credencial na URL, query string e texto solto', () => {
    for (const ruim of [
      'http://n8n.exemplo.test/webhook/x',
      'https://u:s@n8n.exemplo.test/webhook/x',
      'https://n8n.exemplo.test/webhook/x?client_db=a',
      'n8n.exemplo.test/webhook/x',
    ]) {
      assert.ok('erro' in validaUrlN8n(ruim), ruim);
    }
  });
});
