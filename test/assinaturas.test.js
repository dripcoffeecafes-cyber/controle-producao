import test from 'node:test';
import assert from 'node:assert/strict';
import { montar, nuncaAprovada, resumo, porMes, moagemDe, MOAGENS } from '../assinaturas-modelo.js';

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

test('moagem: os nomes escritos de vários jeitos na Betalabs caem nas opções da loja (dados reais de 18/12/2026)', () => {
  const casos = {
    'Torrado em Grãos ': MOAGENS[0], 'Em Grãos ': MOAGENS[0], 'Torrado em Grãos - Média ou Clara': MOAGENS[0],
    'Moagem Fina (Espresso e Moka) ': MOAGENS[1],
    'Moagem Média': MOAGENS[2], 'Moagem Média (Coado) ': MOAGENS[2], 'Moagem Média (Coado, Filtro)': MOAGENS[2],
    'Moagem Grossa': MOAGENS[3], 'Moagem Grossa (Prensa Francesa) ': MOAGENS[3],
    '\tMisto (Moagem média + Grãos)': MOAGENS[4], 'Misto (Grãos + Moagem Média) ': MOAGENS[4],
    'Média Fina (Drip Coffee)': 'Média Fina (Drip Coffee)', '': 'Não informada', 'teste': 'teste',
  };
  for (const [txt, esperado] of Object.entries(casos)) assert.equal(moagemDe(txt), esperado, txt);
  const [a] = montar([{ id: '160', status: 'active', inicio: '2026-12-17', variacao: 'Torrado em Grãos', plano: { id: '6', nome: 'Duo', valor: 139 } }], [], '2026-12-18');
  assert.equal(a.moagemNome, 'Torrado em Grãos');
  const [b] = montar([{ id: '1', status: 'active', inicio: '2026-12-01', plano: { id: '6', nome: 'Duo', valor: 139 } }], [], '2026-12-18');
  assert.equal(b.moagemNome, 'Não informada');
});
