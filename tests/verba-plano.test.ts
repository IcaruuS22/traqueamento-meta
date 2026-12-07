import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avaliaOrcamento } from '../src/lib/orcamento';
import { montaPlano, type CampanhaVerba } from '../src/lib/plano-verba';
import { mesAnterior, montaHistorico } from '../src/lib/historico-verba';
import {
  alertasDoCliente,
  prioridadeDaVerba,
  ritmoDaVerba,
  textoDiaria,
} from '../src/lib/situacao-cliente';

const campanha = (id: string, diaria: number, gasto: number, leads: number): CampanhaVerba => ({
  id,
  nome: id,
  diaria,
  gasto,
  leads,
  nosConjuntos: false,
});

const base = [campanha('barata', 100, 1000, 100), campanha('cara', 100, 1000, 20)];

test('aumento vai só para quem está dentro do custo médio', () => {
  const p = montaPlano(base, 300, 'aumentar');
  assert.equal(p.linhas.find((l) => l.id === 'barata')?.sugerida, 200);
  assert.equal(p.linhas.find((l) => l.id === 'cara')?.sugerida, 100);
});

test('corte começa pela mais cara e para no limite da primeira passada', () => {
  const p = montaPlano(base, 140, 'reduzir');
  assert.equal(p.linhas.find((l) => l.id === 'cara')?.sugerida, 50);
  assert.equal(p.linhas.find((l) => l.id === 'barata')?.sugerida, 90);
  assert.equal(p.totalSugerido, 140);
});

test('gasto sem lead é cortado primeiro', () => {
  const p = montaPlano([...base, campanha('vazia', 100, 500, 0)], 260, 'reduzir');
  assert.equal(p.linhas.find((l) => l.id === 'vazia')?.sugerida, 60);
});

test('no alvo não muda nada; estourado pausa tudo', () => {
  assert.equal(montaPlano(base, 999, 'manter').totalSugerido, 200);
  assert.equal(montaPlano(base, 0, 'estourado').totalSugerido, 0);
});

test('diárias acima do alvo com conta entregando pouco geram aviso', () => {
  const p = montaPlano(base, 150, 'aumentar');
  assert.equal(p.totalSugerido, 200);
  assert.match(p.aviso ?? '', /entregando menos/);
});

test('histórico repete o último valor registrado', () => {
  const linhas = montaHistorico({
    verbas: new Map([['2026-09', 1000]]),
    gastos: new Map([
      ['2026-11', 900],
      ['2026-08', 500],
    ]),
    mesAtual: '2026-12',
  });
  assert.deepEqual(
    linhas.map((l) => [l.mes, l.aprovada, l.gasto]),
    [
      ['2026-11', 1000, 900],
      ['2026-10', 1000, 0],
      ['2026-09', 1000, 0],
      ['2026-08', null, 500],
    ],
  );
  assert.equal(mesAnterior('2026-01'), '2025-12');
});

test('cliente sem verba é sinalizado, mas depois de quem precisa ajustar', () => {
  const sem = avaliaOrcamento({ investimento: null, gasto: 10, mes: '2026-12', hoje: '2026-12-07' });
  const estourou = avaliaOrcamento({
    investimento: 100,
    gasto: 150,
    mes: '2026-12',
    hoje: '2026-12-07',
  });
  assert.equal(ritmoDaVerba(sem).texto, '! Sem verba');
  assert.equal(textoDiaria(sem), 'Cadastrar verba');
  assert.ok(prioridadeDaVerba(estourou) < prioridadeDaVerba(sem));
});

test('alertas: falha de envio e dias sem gasto', () => {
  const s = { falhasCapi: 2, ultimoGasto: '2026-12-01', hoje: '2026-12-07', lacunas: [] };
  assert.equal(alertasDoCliente(s).length, 2);
  assert.equal(
    alertasDoCliente({ ...s, falhasCapi: 0, ultimoGasto: '2026-12-06' }).length,
    0,
  );
});
