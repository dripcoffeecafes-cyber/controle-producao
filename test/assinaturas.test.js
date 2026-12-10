import test from 'node:test';
import assert from 'node:assert/strict';
import { montar, nuncaAprovada, resumo, porMes } from '../assinaturas-modelo.js';

const h = (...st) => st.map((s, i) => ({ data: `2026-10-${String(10 + i).padStart(2, '0')}`, status: s }));
const ped = (sid, status, data = '2026-10-10') => ({ id: `p${sid}${data}`, sid: String(sid), data, status, total: 99, assinatura: { id: String(sid), ciclo: 1 } });
const sub = (id, status, extra = {}) => ({ id: String(id), status, inicio: '2026-10-10', cicloAtual: 1, cobrancas: [{ pago: false, vencimento: '2026-10-10' }], historico: [], ...extra });

test('adesão recusada (processando direto para inativa, pedido negado) nunca foi aprovada', () => {
  const a = sub(1, 'inactive', { inativaDesde: '2026-10-10', historico: h('processing', 'processing', 'inactive') });
  assert.equal(nuncaAprovada(a, [ped(1, 'Negada')]), true);
  assert.equal(nuncaAprovada(a, []), true); // boleto que nunca foi pago: nem pedido tem
});

test('quem já foi aprovada continua contando como cancelada', () => {
  const ativou = sub(2, 'inactive', { historico: h('processing', 'active', 'inactive') });
  assert.equal(nuncaAprovada(ativou, [ped(2, 'Cancelado')]), false);
  const retentou = sub(3, 'inactive', { historico: h('processing', 'inactive', 'active', 'inactive') });
  assert.equal(nuncaAprovada(retentou, []), false);
  const antiga = sub(4, 'inactive', { historico: h('inactive'), cobrancas: [{ pago: true }] }); // sem histórico do começo
  assert.equal(nuncaAprovada(antiga, []), false);
  assert.equal(nuncaAprovada(sub(5, 'inactive', { historico: h('inactive'), cicloAtual: 6 }), []), false);
  assert.equal(nuncaAprovada(sub(6, 'inactive', { historico: h('processing', 'inactive') }), [ped(6, 'Entregue')]), false);
});

test('assinatura viva nunca é escondida', () => {
  for (const st of ['active', 'paused', 'overdue', 'processing']) assert.equal(nuncaAprovada(sub(7, st, { historico: h('processing') }), []), false);
});

test('montar deixa as nunca aprovadas fora da lista, das canceladas e das novas', () => {
  const subs = [
    sub(1, 'inactive', { inativaDesde: '2026-10-10', historico: h('processing', 'inactive') }),
    sub(2, 'inactive', { inativaDesde: '2026-10-10', historico: h('processing', 'inactive') }),
    sub(3, 'active', { historico: h('processing', 'active') }),
    sub(4, 'inactive', { inicio: '2026-08-10', inativaDesde: '2026-10-20', cicloAtual: 3, historico: h('inactive') }),
  ];
  const lista = montar(subs, [ped(1, 'Negada'), ped(2, 'Negada'), ped(3, 'Entregue')], '2026-12-10');
  assert.deepEqual(lista.map(a => a.id), ['3', '4']);
  const r = resumo(lista, '2026-12-10');
  assert.equal(r.total, 2); assert.equal(r.porStatus.inactive, 1); assert.equal(r.ativas, 1);
  const out = porMes(lista, ['2026-10'])[0];
  assert.equal(out.novas, 1); assert.equal(out.canceladas, 1);
});
