import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areasDoCliente, destinoNaTroca, hrefDestino, localizaTela } from '../src/lib/navegacao';

const todas = areasDoCliente(['formularios', 'landing_page', 'whatsapp'], true);

test('produto não contratado não vira área', () => {
  const ids = areasDoCliente(['whatsapp'], true).map((a) => a.id);
  assert.ok(ids.includes('whatsapp'));
  assert.ok(!ids.includes('formularios'));
  assert.ok(!ids.includes('landing_page'));
});

test('o canal separa Início de Resultados do produto', () => {
  assert.equal(localizaTela(todas, 'visao-geral', null)?.area.id, 'inicio');
  assert.equal(localizaTela(todas, 'visao-geral', 'form')?.area.id, 'formularios');
  assert.equal(localizaTela(todas, 'visao-geral', 'whatsapp')?.area.id, 'whatsapp');
});

test('rota mais específica vence', () => {
  assert.equal(localizaTela(todas, 'campanhas/verba', null)?.aba.rotulo, 'Verba');
  assert.equal(localizaTela(todas, 'formularios/ia', null)?.sub?.rotulo, 'Análise por IA');
});

test('instalação da página é só de administrador', () => {
  const abas = areasDoCliente(['landing_page'], false)
    .find((a) => a.id === 'landing_page')!
    .abas.map((a) => a.resto);
  assert.ok(!abas.includes('paginas/config'));
});

test('troca de cliente mantém a tela quando o outro a tem', () => {
  assert.equal(destinoNaTroca(['whatsapp'], true, 'whatsapp/crm', null).resto, 'whatsapp/crm');
  assert.equal(destinoNaTroca([], true, 'whatsapp/crm', null).resto, 'visao-geral');
});

test('endereço leva o canal e o cliente codificado', () => {
  assert.equal(
    hrefDestino('cliente x', { resto: 'visao-geral', canal: 'form' }),
    '/app/cliente%20x/visao-geral?channel=form',
  );
});
