import test from 'node:test';
import assert from 'node:assert/strict';
import { vendasComTaxas, resumoPorCanal, outrasCobrancas, linhaDaTaxa, freteMlPorLancamento } from '../fluxo/taxas.js';
import { montarDre, itensDe } from '../fluxo/dre.js';
import { montarEstado } from '../fluxo/calculo.js';

const V = {
  'pagarme_2026-12': { pedidos: [
    { id: 'or_1', data: '2026-12-03', cliente: { nome: 'Ana' }, itens: [{ nome: 'Clube 2 cafés' }], cobrancas: [{ id: 'ch_1', status: 'paid', forma: 'credit_card', pago: 100, pagoEm: '2026-12-03', parcelas: 3, transacao: 't1',
      taxas: { venda: 4, antecipacao: 2.5, antifraude: 0.5 }, liquido: 93, liberacoes: [{ data: '2026-12-05', valor: 31 }, { data: '2027-01-05', valor: 31 }, { data: '2027-02-05', valor: 31 }] }] },
    { id: 'or_2', data: '2026-12-04', cobrancas: [{ id: 'ch_2', status: 'failed', forma: 'credit_card', pago: 0 }] },
    { id: 'or_3', data: '2026-12-06', cobrancas: [{ id: 'ch_3', status: 'paid', forma: 'boleto', pago: 50, pagoEm: '2026-12-07' }] },
  ] },
  'mercadopago_2026-12': { pagamentos: [
    { id: '11', tipo: 'venda', canal: 'mercadolivre', status: 'approved', data: '2026-12-02', total: 179.55, frete: 0, estornado: 0, liquido: 123.69, forma: 'credit_card', parcelas: 4, liberadoEm: '2026-12-20', titulo: 'Drip',
      taxas: { comissao: 29.76, processamento: 5.08, parcelamento: 1.02, frete: 20, outras: 0 } },
    { id: '12', tipo: 'compra', canal: 'mercadolivre', status: 'approved', data: '2026-12-02', total: 30 },
    { id: '13', tipo: 'venda', canal: 'mercadopago', status: 'approved', data: '2026-11-30', total: 250, liquido: 250 },
  ] },
};
const docs = new Map(Object.entries({
  'p1': { tipo: 'entrada', conta: 'pagarme', valor: 300, data: '2026-12-05', categoria: 'assinaturas', extrato: { id: 'pagarme-2026-12-05' } },
  'p2': { tipo: 'saida', conta: 'pagarme', valor: 12, data: '2026-12-05', categoria: 'taxas-pagamento', contraparte: 'Pagar.me', descricao: 'Taxas Pagar.me da liquidação de 05/12', extrato: { id: 'pagarme-2026-12-05' } },
  'p3': { tipo: 'saida', conta: 'pagarme', valor: 3.67, data: '2026-12-10', categoria: 'taxas-pagamento', contraparte: 'Pagar.me', descricao: 'Tarifa da TED Pagar.me para o Sicredi', extrato: { id: 'pagarme-op_9-tarifa' } },
  's1': { tipo: 'entrada', conta: 'sicredi', valor: 138, data: '2026-12-08', categoria: 'vendas-avulsas', contraparte: 'Bia', descricao: 'Pedido 700' },
  's1-taxa': { tipo: 'saida', conta: 'sicredi', valor: 3.88, data: '2026-12-08', categoria: 'taxas-pagamento', contraparte: 'Safe2Pay', descricao: 'Taxa Safe2Pay do pedido 700' },
  'm1': { tipo: 'entrada', conta: 'mercado-pago', valor: 179.55, data: '2026-12-20', categoria: 'vendas-mercado-livre', status: 'previsto', extrato: { id: 'mp-2026-12-20-11' } },
  'm2': { tipo: 'saida', conta: 'mercado-pago', valor: 55.86, data: '2026-12-20', categoria: 'taxas-pagamento', status: 'previsto', descricao: 'Tarifas Mercado Livre da liberação de 20/12', contraparte: 'Mercado Livre', extrato: { id: 'mp-2026-12-20-11' } },
}));

test('cada venda do mês com bruto, cada taxa, líquido e os lançamentos do fluxo', () => {
  const vs = vendasComTaxas({ V, docs, ym: '2026-12' });
  assert.deepEqual(vs.map(v => v.id).sort(), ['mp-11', 'pg-ch_1', 'pg-ch_3', 's2p-s1']);
  const pg = vs.find(v => v.id === 'pg-ch_1');
  assert.equal(pg.forma, 'Cartão em 3x'); assert.equal(pg.bruto, 10000); assert.equal(pg.total, 700); assert.equal(pg.liquido, 9300);
  assert.deepEqual(pg.lancs, ['p1', 'p2']); assert.equal(pg.liberacoes.length, 3);
  const bol = vs.find(v => v.id === 'pg-ch_3'); assert.equal(bol.canal, 'boleto'); assert.equal(bol.semDetalhe, true); assert.equal(bol.liquido, null);
  const pix = vs.find(v => v.id === 's2p-s1'); assert.equal(pix.bruto, 13800); assert.equal(pix.taxas.venda, 388); assert.equal(pix.liquido, 13412); assert.deepEqual(pix.lancs, ['s1', 's1-taxa']);
  const ml = vs.find(v => v.id === 'mp-11'); assert.equal(ml.canal, 'ml'); assert.equal(ml.total, 5586); assert.equal(ml.bruto - ml.total, ml.liquido); assert.equal(ml.taxas.frete, 2000); assert.equal(ml.taxas.outras, 508); assert.deepEqual(ml.lancs, ['m1', 'm2']);
  const R = resumoPorCanal(vs);
  assert.equal(R.total.n, 4); assert.equal(R.total.total, 700 + 388 + 5586); assert.equal(R.canais.find(c => c.id === 'ml').pct, 5586 / 17955);
});

test('outras cobranças: só o que não é taxa do dia das vendas', () => {
  assert.deepEqual(outrasCobrancas({ docs, ym: '2026-12' }).map(o => o.id), ['p3']);
});

test('DRE: taxas abertas por plataforma e o frete do ML em Fretes, abrindo o mesmo lançamento', () => {
  const E = montarEstado({ contas: new Map(), categorias: new Map(), docs });
  const l = id => E.lancs.find(x => x.id === id);
  assert.equal(linhaDaTaxa(l('p2')), 'de-tx-pagarme'); assert.equal(linhaDaTaxa(l('p3')), 'de-tx-saques');
  assert.equal(linhaDaTaxa(l('s1-taxa')), 'de-tx-pix'); assert.equal(linhaDaTaxa(l('m2')), 'de-tx-ml');
  const frete = freteMlPorLancamento(docs, V); assert.deepEqual([...frete], [['m2', 2000]]);
  const D = montarDre(E.lancs, new Map(), [], { hoje: '2026-12-14', de: '2026-12', ate: '2026-12', frete });
  assert.equal(D.linhas.get('de-tx-ml').total, -3586); assert.equal(D.linhas.get('dv-frete').total, -2000);
  assert.equal(D.linhas.get('de-taxas').itens.length, 0);
  assert.deepEqual(itensDe(D, 'dv-frete', '2026-12').map(i => i.id), ['m2']);
  // o resultado não muda: as linhas só se abrem
  const D0 = montarDre(E.lancs, new Map(), [], { hoje: '2026-12-14', de: '2026-12', ate: '2026-12' });
  assert.equal(D.totais.get('RLQ').total, D0.totais.get('RLQ').total);
});
