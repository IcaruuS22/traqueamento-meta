import {test} from 'node:test';
import assert from 'node:assert/strict';
import {origemCompra, confirmaRecebimento, eventoFinanceiro} from '../src/lib/origem-compra';
import {leCompra, eventIdDaCompra} from '../src/lib/paginas-web';

import { leDesligados, serializaDesligados } from '../src/lib/paginas-automaticos';

test('configuração de Purchase fica isolada por site', () => {
  const flags = leDesligados(serializaDesligados(['Purchase','PurchaseGG','Lead']));
  assert.equal(origemCompra(flags),'ggcheckout');
  assert.equal(origemCompra(['Purchase']),'webhook');
  assert.equal(origemCompra(['Lead']),'padrao');
});

test('lote unitário exige confirmação da API', () => {
  for (const resposta of [null, {}, {events_received:0}]) assert.equal(confirmaRecebimento(resposta),false);
  assert.equal(confirmaRecebimento({events_received:1}),true);
});

test('quatro pagamentos, duas expirações e webhook repetido geram quatro IDs de compra', () => {
  const ids = new Set();
  for (const id of [1,2,3,4,5,6,1]) {
    const status = id <= 4 ? 'paid' : 'expired';
    const compra = leCompra('ggcheckout',{ event:'pix.'+status, payment:{id:String(id), status, amount:10}});
    if (compra?.situacao === 'aprovada') ids.add(eventIdDaCompra(compra.pedido));
  }
  assert.equal(ids.size,4);
});

test('eventos financeiros permanecem distintos da compra e têm status explícito prioritário', () => {
  assert.equal(eventoFinanceiro('expired','pix.paid'),'PaymentExpired');
  assert.equal(eventoFinanceiro('pending','pix.generated'),'PaymentPending');
  assert.equal(eventoFinanceiro('','card.refunded'),'PaymentRefunded');
  assert.equal(eventoFinanceiro('paid','pix.paid'),null);
});
