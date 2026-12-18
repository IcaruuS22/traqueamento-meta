import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SUGESTOES_EVENTO,
  ehNomeEvento,
  leRegras,
  nomeLiberado,
  normalizaAlvo,
  validaRegras,
} from '../src/lib/paginas-eventos';
import { montaScript } from '../src/lib/paginas-script';

test('nome de evento: formato e reservados', () => {
  assert.equal(ehNomeEvento('Contact'), true);
  assert.equal(ehNomeEvento('1abc'), false);
  assert.equal(ehNomeEvento('com espaço'), false);
  assert.ok(!SUGESTOES_EVENTO.includes('Purchase' as never));
  assert.ok(!SUGESTOES_EVENTO.includes('Lead' as never));
});

test('alvo por gatilho', () => {
  assert.equal(normalizaAlvo('rolagem', '75'), '75');
  assert.equal(normalizaAlvo('rolagem', '5'), null);
  assert.equal(normalizaAlvo('tempo', '30'), '30');
  assert.equal(normalizaAlvo('tempo', '9999'), null);
  assert.equal(normalizaAlvo('url', '/obrigado'), '/obrigado');
  assert.equal(normalizaAlvo('url', 'obrigado'), '/obrigado');
  assert.equal(normalizaAlvo('clique', 'a.whats'), 'a.whats');
  assert.equal(normalizaAlvo('clique', ''), null);
});

test('validaRegras recusa reservados e aceita válidos', () => {
  assert.ok(validaRegras([{ nome: 'Purchase', gatilho: 'clique', alvo: 'a' }]).erro);
  assert.ok(validaRegras([{ nome: 'Contact', gatilho: 'tempo', alvo: '0' }]).erro);
  const ok = validaRegras([{ nome: 'Contact', gatilho: 'clique', alvo: 'a.whats' }]);
  assert.equal(ok.erro, undefined);
  assert.equal(ok.regras.length, 1);
});

test('leRegras tolera lixo e nomeLiberado confere o nome', () => {
  assert.deepEqual(leRegras('lixo'), []);
  assert.deepEqual(leRegras(null), []);
  const regras = [{ nome: 'Contact', gatilho: 'clique' as const, alvo: 'a' }];
  assert.equal(nomeLiberado(regras, 'Contact'), true);
  assert.equal(nomeLiberado(regras, 'Outro'), false);
});

test('montaScript leva eventos e lista de padrão na config', () => {
  const js = montaScript({
    endpoint: 'https://x.test/api',
    chave: 'k',
    pixel: '1',
    rolagem: 0,
    eventos: [{ nome: 'Contact', gatilho: 'clique', alvo: 'a.whats' }],
  });
  assert.match(js, /"nome":"Contact"/);
  assert.match(js, /"padrao":\[/);
  assert.match(js, /trackSingleCustom/);
});
