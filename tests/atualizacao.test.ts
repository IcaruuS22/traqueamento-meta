import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instanteDaSync, precisaAtualizar, textoIdade } from '@/lib/atualizacao';

const MIN = 60_000;

test('sem sincronização conhecida, pede atualização', () => {
  assert.equal(precisaAtualizar(null, 1_000_000), true);
});

test('só pede atualização depois do limite', () => {
  const agora = 100 * MIN;
  assert.equal(precisaAtualizar(agora - 5 * MIN, agora), false);
  assert.equal(precisaAtualizar(agora - 10 * MIN, agora), true);
});

test('interpreta Date, ISO e valor inválido', () => {
  assert.equal(instanteDaSync(new Date(5000)), 5000);
  assert.equal(instanteDaSync('2026-12-19T12:00:00Z'), Date.UTC(2026, 11, 19, 12));
  assert.equal(instanteDaSync(null), null);
  assert.equal(instanteDaSync('lixo'), null);
});

test('texto de idade', () => {
  const agora = 1_000 * MIN;
  assert.equal(textoIdade(null, agora), 'Nunca atualizado por aqui');
  assert.equal(textoIdade(agora - 10_000, agora), 'Atualizado agora há pouco');
  assert.equal(textoIdade(agora - 12 * MIN, agora), 'Atualizado há 12 min');
  assert.equal(textoIdade(agora - 180 * MIN, agora), 'Atualizado há 3 h');
  assert.equal(textoIdade(agora - 24 * 60 * MIN, agora), 'Atualizado há 1 dia');
});
