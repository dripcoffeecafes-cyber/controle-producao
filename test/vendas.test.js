// Regra do Adriano: cada venda conta uma vez (Pagar.me × Betalabs × venda direta × Mercado Pago).
import test from 'node:test';
import assert from 'node:assert/strict';
import { vendasDe, betalabsPago } from '../vendas-modelo.js';

const pg = (id, total, data, transacao) => ({ id, status: 'paid', data, total, pago: total, forma: 'credit_card', itens: [{ nome: 'Café 250 g', qtd: 1, preco: total }], cobrancas: [{ transacao }] });
const bl = (id, total, data, extra = {}) => ({ id, total, data, status: 'Paga', formaTipo: 'credit_card', cliente: { id: 7, nome: 'Maria Souza' }, itens: [{ produto: 10, qtd: 1, preco: total }], ...extra });

test('pedido da Betalabs pago no Pagar.me conta uma vez, com o valor do Pagar.me e o cliente da Betalabs', () => {
  const v = vendasDe({ 'pagarme_2026-11': { pedidos: [pg('or_1', 89.9, '2026-11-10', 'T1')] }, 'betalabs_2026-11': { pedidos: [bl(501, 89.9, '2026-11-10', { transacao: 'T1', custo: 40 })] } });
  assert.equal(v.length, 1);
  assert.equal(v[0].valor, 89.9);
  assert.equal(v[0].fonte, 'Betalabs e Pagar.me');
  assert.deepEqual(v[0].cliente, { id: 'bl:7', nome: 'Maria Souza' });
  assert.equal(v[0].custo, 40);
});

test('cartão cobrado de novo com outra transação: fica com o pedido pago, não com o negado, e não dobra (caso das 7 vendas de 08/12/2026)', () => {
  const v = vendasDe({
    'pagarme_2026-11': { pedidos: [pg('or_2', 144.57, '2026-11-05', 'T-NOVA')] },
    'betalabs_2026-11': { pedidos: [
      bl(601, 144.57, '2026-11-05', { status: 'Negada', transacao: 'T-VELHA' }),
      bl(602, 144.57, '2026-11-05', { status: 'Paga', transacao: 'T-OUTRA' }),
    ] },
  });
  assert.equal(v.length, 1);
  assert.equal(v[0].betalabs, '602');
});

test('pedido só na Betalabs entra se a loja diz que foi pago; negado, cancelado e aguardando ficam de fora', () => {
  const v = vendasDe({ 'betalabs_2026-11': { pedidos: [
    bl(701, 50, '2026-11-12', { formaTipo: 'pix' }),
    bl(702, 60, '2026-11-12', { status: 'Negada' }),
    bl(703, 70, '2026-11-12', { status: 'Aguardando pagamento' }),
    bl(704, 80, '2026-11-12', { status: 'Cancelado' }),
  ] } });
  assert.deepEqual(v.map(x => x.id), ['bl-701']);
  assert.equal(v[0].forma, 'pix');
  assert.equal(betalabsPago({ status: 'Reembolsada', pago: true }), false);
});

test('pedido de assinatura é sempre Clube', () => {
  const v = vendasDe({ 'pagarme_2026-11': { pedidos: [pg('or_3', 99, '2026-11-05', 'T9')] }, 'betalabs_2026-11': { pedidos: [bl(801, 99, '2026-11-05', { transacao: 'T9', assinatura: { id: 33, ciclo: 4 } })] } });
  assert.equal(v[0].canal, 'clube');
  assert.equal(v[0].assinatura, '33');
});

test('venda direta lançada e o mesmo pedido Pix da Betalabs: conta só a venda direta', () => {
  const direta = { id: 'vd1', data: '2026-12-08', mes: '2026-12', valor: 120, nomeInformado: 'Maria', canal: 'direta', itens: [] };
  const v = vendasDe({ 'betalabs_2026-12': { pedidos: [bl(901, 120, '2026-12-06', { formaTipo: 'pix' })] } }, [direta]);
  assert.equal(v.length, 1);
  assert.equal(v[0].id, 'vd1');
  assert.equal(v[0].betalabs, '901');
});

test('Mercado Pago: compra da empresa não é venda, estorno total sai, pedido do Mercado Livre pago em duas partes é uma venda só', () => {
  const v = vendasDe({ 'mercadopago_2026-11': { pagamentos: [
    { id: 1, status: 'approved', tipo: 'compra', data: '2026-11-03', total: 300, canal: 'mercadopago' },
    { id: 2, status: 'approved', tipo: 'venda', data: '2026-11-04', total: 50, estornado: 50, canal: 'mercadolivre', pedido: 'P1' },
    { id: 3, status: 'approved', tipo: 'venda', data: '2026-11-06', total: 70, liquido: 60, canal: 'mercadolivre', pedido: 'P2', forma: 'account_money' },
    { id: 4, status: 'approved', tipo: 'venda', data: '2026-11-06', total: 30, liquido: 26, canal: 'mercadolivre', pedido: 'P2', forma: 'credit_card' },
    { id: 5, status: 'rejected', tipo: 'venda', data: '2026-11-07', total: 99, canal: 'mercadolivre', pedido: 'P3' },
  ] } });
  assert.equal(v.length, 1);
  assert.equal(v[0].valor, 100);
  assert.equal(v[0].liquido, 86);
  assert.equal(v[0].canal, 'ml');
  assert.equal(v[0].partes.length, 2);
});

test('venda com data por vir só conta quando o dia chegar (card do mês e gráfico mês a mês iguais)', () => {
  const futura = { id: 'vd9', data: '2026-12-20', mes: '2026-12', valor: 1000, canal: 'direta', itens: [] };
  const hoje = { id: 'vd8', data: '2026-12-13', mes: '2026-12', valor: 50, canal: 'direta', itens: [] };
  assert.deepEqual(vendasDe({}, [hoje, futura], { ate: '2026-12-13' }).map(v => v.id), ['vd8']);
  assert.equal(vendasDe({}, [hoje, futura], { ate: '2026-12-20' }).length, 2);
});

// Adriano, 14/12/2026: pedido manual da Betalabs pago pelo link de cartão da Pagar.me é um pedido só (caso Valéria Nieto).
test('pedido manual pago pelo link da Pagar.me dias depois conta uma vez (pedido 736 de 12/12, link pago em 14/12)', () => {
  const link = { id: 'or_link', codigo: 'pl_x', status: 'paid', data: '2026-12-14', total: 497.89, pago: 497.89, forma: 'credit_card',
    cliente: { id: 'c1', nome: 'Valeria nieto' }, itens: [{ nome: 'Valéria Nieto', qtd: 70, preco: 6.9 }], cobrancas: [{ transacao: '4707788282' }] };
  const ped = bl(736, 497.89, '2026-12-12', { status: 'Enviada', canal: null, formaTipo: 'credit card', cliente: { id: 9, nome: 'Valéria Nieto' } });
  const v = vendasDe({ 'pagarme_2026-12': { pedidos: [link] }, 'betalabs_2026-12': { pedidos: [ped] } });
  assert.equal(v.length, 1);
  assert.equal(v[0].betalabs, '736');
  assert.equal(v[0].valor, 497.89);
  assert.deepEqual(v[0].cliente, { id: 'bl:9', nome: 'Valéria Nieto' });
  assert.equal(v[0]._pg, undefined);
});

test('link da Pagar.me de outro cliente, de outro valor ou de mais de 30 dias não junta com o pedido manual', () => {
  const ped = bl(740, 300, '2026-12-01', { canal: null, cliente: { id: 9, nome: 'Valéria Nieto' } });
  const link = (nome, total, data) => ({ id: `or_${nome}${total}${data}`, status: 'paid', data, total, pago: total, cliente: { nome }, itens: [], cobrancas: [] });
  for (const l of [link('Ana Nieto', 300, '2026-12-05'), link('Valeria Nieto', 299, '2026-12-05'), link('Valeria Nieto', 300, '2027-01-05')]) {
    assert.equal(vendasDe({ 'pagarme_2026-12': { pedidos: [l] }, 'betalabs_2026-12': { pedidos: [ped] } }).length, 2);
  }
  // pedido da loja do site (com canal) segue a regra antiga de 1 dia
  const site = bl(741, 300, '2026-12-01', { canal: 'Loja', cliente: { id: 9, nome: 'Valéria Nieto' } });
  assert.equal(vendasDe({ 'pagarme_2026-12': { pedidos: [link('Valeria Nieto', 300, '2026-12-05')] }, 'betalabs_2026-12': { pedidos: [site] } }).length, 2);
});

// Adriano, 17/12/2026: nome de empresa muda entre a venda direta e a Betalabs; basta uma palavra importante em comum.
test('venda direta casa com o pedido da Betalabs por uma palavra importante do nome', async () => {
  const { mesmaVendaDireta } = await import('../vendas-modelo.js');
  const b = { total: 235, data: '2026-12-16', cliente: { nome: 'Empresa de Transportes Gaurama Ltda' } };
  const d = nome => ({ valor: 235, data: '2026-12-14', nomeInformado: nome });
  assert.equal(mesmaVendaDireta(d('Gaurama Transportes'), b), true);
  assert.equal(mesmaVendaDireta(d('GAURAMA'), b), true);
  assert.equal(mesmaVendaDireta(d('Empresa Ltda'), b), false);          // só palavras genéricas: vale como sem nome (até 1 dia)
  assert.equal(mesmaVendaDireta(d('Cafeteria Aurora'), b), false);      // outro cliente
  assert.equal(mesmaVendaDireta({ ...d('Gaurama'), valor: 230 }, b), false);
  assert.equal(mesmaVendaDireta({ ...d('Gaurama'), data: '2026-12-09' }, b), false);
  assert.equal(mesmaVendaDireta({ valor: 235, data: '2026-12-16', nomeInformado: 'José' }, { total: 235, data: '2026-12-17', cliente: { nome: 'Jose Lima' } }), true);
});

// Adriano, 17/12/2026: venda direta marcada "Será emitida nota na Betalabs" casa por valor e nome em qualquer data.
test('venda direta com nota na Betalabs casa por valor e nome sem limite de data', async () => {
  const { mesmaVendaDireta, diretasDe } = await import('../vendas-modelo.js');
  const b = { total: 235, data: '2027-01-20', cliente: { nome: 'Empresa de Transportes Gaurama Ltda' } };
  const [d] = diretasDe([{ id: 'x', data: '2026-12-16', valor: 235, conta: 'dinheiro', cliente: 'Gaurama', notaBetalabs: true }]);
  assert.equal(d.notaBetalabs, true);
  assert.equal(mesmaVendaDireta(d, b), true);
  assert.equal(mesmaVendaDireta({ ...d, notaBetalabs: false }, b), false);           // sem a marca: até 5 dias
  assert.equal(mesmaVendaDireta({ ...d, nomeInformado: 'Aurora' }, b), false);         // nome diferente não casa
  assert.equal(mesmaVendaDireta({ ...d, valor: 230 }, b), false);                      // valor diferente não casa
});

test('nota na Betalabs: pedido muito antes da venda não casa', async () => {
  const { mesmaVendaDireta } = await import('../vendas-modelo.js');
  const d = { valor: 235, data: '2026-12-16', nomeInformado: 'Gaurama', notaBetalabs: true };
  assert.equal(mesmaVendaDireta(d, { total: 235, data: '2026-11-20', cliente: { nome: 'Gaurama Ltda' } }), false);
});
