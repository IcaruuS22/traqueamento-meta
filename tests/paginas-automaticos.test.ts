import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { estaDesligado, leDesligados, serializaDesligados } from '@/lib/paginas-automaticos';

describe('eventos automáticos desligados', () => {
  it('lê só nomes conhecidos, sem repetir', () => {
    assert.deepEqual(leDesligados('PageView, Lead,Lead,Foo'), ['PageView', 'Lead']);
    assert.deepEqual(leDesligados(null), []);
  });

  it('serializa vazio como null', () => {
    assert.equal(serializaDesligados([]), null);
    assert.equal(serializaDesligados(['Lead', 'x']), 'Lead');
  });

  it('confere se um evento está desligado', () => {
    assert.equal(estaDesligado(['Lead'], 'Lead'), true);
    assert.equal(estaDesligado(undefined, 'Lead'), false);
  });
});
