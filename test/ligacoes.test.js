// Adriano, 14/12/2026: "quando eu clico numa venda ou despesa o sistema levar para as informações ... tudo precisa estar
// interligado". A venda acha os lançamentos do fluxo que a trazem, e o lançamento acha as vendas, pelas marcas que a
// integração já grava (int|vd-, int|bl-, pedidoBetalabs, pg|transação|, mpl|/mpv|, int|ass-).
import test from 'node:test';
import assert from 'node:assert/strict';
import { vendasDe, marcasDaVenda, marcasDoLancamento, indicePorMarca, idsPorMarcas } from '../vendas-modelo.js';

const pg = (id, total, data, transacao) => ({ id, status: 'paid', data, total, pago: total, forma: 'credit_card', itens: [{ nome: 'Café 250 g', qtd: 1, preco: total }], cobrancas: [{ transacao }] });
const docs = {
  'pagarme_2026-11': { pedidos: [pg('or_1', 89.9, '2026-11-10', '4618200123'), pg('or_2', 139, '2026-11-05', '4618200999')] },
  'betalabs_2026-11': { pedidos: [
    { id: 501, total: 89.9, data: '2026-11-10', status: 'Paga', formaTipo: 'credit_card', transacao: '4618200123', itens: [{ produto: 1, qtd: 1, preco: 89.9 }] },
    { id: 736, total: 497.89, data: '2026-11-12', status: 'Paga', formaTipo: 'pix', itens: [{ produto: 2, qtd: 1, preco: 497.89 }] },
  ] },
  'mercadopago_2026-11': { pagamentos: [
    { id: 187967858426, status: 'approved', data: '2026-11-05', total: 100, canal: 'mercadolivre', pedido: 'ML9', itens: [{ nome: 'Drip', qtd: 1, preco: 100 }] },
    { id: 187967858427, status: 'approved', data: '2026-11-05', total: 50, canal: 'mercadolivre', pedido: 'ML9' },
  ] },
};
const lancs = [
  ['20261110-p001', { tipo: 'entrada', conta: 'pagarme', data: '2026-11-24', descricao: 'Assinaturas no cartão', chaves: ['pg|4618200123|C|1', 'pg|4618200999|C|1', 'pg|4618200999|C|2'] }],
  ['20261112-b736', { tipo: 'entrada', conta: 'sicredi', data: '2026-11-12', descricao: 'Pedido 736 da Betalabs', pedidoBetalabs: '736', chaves: ['int|bl-736'] }],
  ['20261112-tx', { tipo: 'saida', conta: 'sicredi', data: '2026-11-12', descricao: 'Taxa Safe2Pay do pedido 736', chaves: ['int|bl-736|taxa'] }],
  ['20261211-mpvd', { tipo: 'entrada', conta: 'mercado-pago', data: '2026-12-11', descricao: 'Venda ML', chaves: ['mpl|187967858427'] }],
  ['20261201-vd', { tipo: 'entrada', conta: 'sicredi', data: '2026-12-01', descricao: 'Venda direta', chaves: ['int|vd-abc'] }],
  ['20261205-ass', { tipo: 'entrada', conta: 'sicredi', data: '2026-12-05', descricao: 'Clube', chaves: ['int|ass-9007-2026-12'] }],
  ['20261201-luz', { tipo: 'saida', conta: 'sicredi', data: '2026-12-01', descricao: 'Luz' }],
];

test('venda da Pagar.me (com o pedido da Betalabs) acha a liberação que a traz; o lançamento acha as duas vendas da liberação', () => {
  const vendas = vendasDe(docs, [{ id: 'vd-abc', data: '2026-12-01', valor: 50, itens: [] }]);
  const ixL = indicePorMarca(lancs, marcasDoLancamento);
  const v = vendas.find(x => x.betalabs === '501');
  assert.deepEqual(idsPorMarcas(marcasDaVenda(v), ixL), ['20261110-p001']);
  const ixV = indicePorMarca(vendas.map(x => [x.id, x]), marcasDaVenda);
  assert.deepEqual(idsPorMarcas(marcasDoLancamento(lancs[0][1]), ixV).sort(), ['pg-or_1', 'pg-or_2']);
});

test('pedido só da Betalabs (Pix) acha a entrada e a taxa; Mercado Livre pago em partes acha a liberação de qualquer parte', () => {
  const vendas = vendasDe(docs, []);
  const ixL = indicePorMarca(lancs, marcasDoLancamento);
  assert.deepEqual(idsPorMarcas(marcasDaVenda(vendas.find(x => x.id === 'bl-736')), ixL).sort(), ['20261112-b736', '20261112-tx']);
  const ml = vendas.find(x => x.canal === 'ml');
  assert.deepEqual(idsPorMarcas(marcasDaVenda(ml), ixL), ['20261211-mpvd']);
});

test('venda direta e assinatura têm a marca; despesa comum não liga a nada', () => {
  assert.ok(marcasDaVenda({ id: 'vd-abc' }).has('vd:abc'));
  assert.ok(marcasDoLancamento(lancs[4][1]).has('vd:abc'));
  assert.ok(marcasDoLancamento(lancs[5][1]).has('ass:9007'));
  assert.equal(marcasDoLancamento(lancs[6][1]).size, 0);
});

test('tarifas da liberação do Mercado Pago (extrato mp-data-ids-taxa) ligam às vendas da liberação', () => {
  const m = marcasDoLancamento({ tipo: 'saida', conta: 'mercado-pago', extrato: { id: 'mp-2026-11-03-181149630279+181149630280-taxa' } });
  assert.ok(m.has('mp:181149630279') && m.has('mp:181149630280'));
});
