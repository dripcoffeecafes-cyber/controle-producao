// Adriano, 15/12/2026: Pix de pedido do site vai pela Pagar.me; Pix de pedido lançado à mão na Betalabs cai no Sicredi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { desejadosPedidosBetalabs, planoAssinaturasMes, pixPagoNaPagarme, PIX_SITE_PAGARME_DESDE } from '../fluxo/integra.js';
import { vendasComTaxas, CANAIS } from '../fluxo/taxas.js';

const ped = (id, extra = {}) => ({ id, data: '2026-12-15', total: 106.2, status: 'Paga', formaTipo: 'pix', canal: 'Blooming Club Cafés Especiais', cliente: { id: 1, nome: 'Ana Souza' }, itens: [], ...extra });
const pg = (cid, extra = {}) => ({ id: `or_${cid}`, data: '2026-12-15', status: 'paid', total: 106.2, pago: 106.2, cliente: { nome: 'Ana Souza' },
  cobrancas: [{ id: cid, status: 'paid', forma: 'pix', transacao: `T${cid}`, valor: 106.2, pago: 106.2, pagoEm: '2026-12-15', taxas: { venda: 0.95, antecipacao: 0, antifraude: 0 }, liquido: 105.25, liberacoes: [{ data: '2026-12-15', valor: 105.25 }] }], ...extra });

test('Pix do site pago na Pagar.me: não cria a receber no Sicredi (o recebível já é o dinheiro)', () => {
  assert.equal(desejadosPedidosBetalabs({ pedidos: [ped(1)], pagarme: [pg('ch_1')] }).length, 0);
});
test('Pix do site ainda não pago: previsto na Pagar.me, não no Sicredi', () => {
  const d = desejadosPedidosBetalabs({ pedidos: [ped(2, { status: 'Aguardando pagamento' })], pagarme: [] });
  assert.equal(d.length, 1); assert.equal(d[0].doc.conta, 'pagarme'); assert.equal(d[0].doc.forma, 'pix');
});
test('Pix do site antes da troca segue no Sicredi (Safe2Pay); pedido manual por Pix segue no Sicredi', () => {
  const antes = '2026-12-01'; assert.ok(antes < PIX_SITE_PAGARME_DESDE);
  assert.equal(desejadosPedidosBetalabs({ pedidos: [ped(3, { data: antes })], pagarme: [pg('ch_3', { data: antes })] })[0].doc.conta, 'sicredi');
  const m = desejadosPedidosBetalabs({ pedidos: [ped(4, { canal: null })], pagarme: [] });
  assert.equal(m[0].doc.conta, 'sicredi');
});
test('cada cobrança Pix da Pagar.me serve a um pedido só; nome diferente não casa', () => {
  const d = desejadosPedidosBetalabs({ pedidos: [ped(5), ped(6)], pagarme: [pg('ch_5')] });
  assert.equal(d.length, 1); assert.equal(d[0].doc.conta, 'pagarme');
  const pagos = [{ id: 'x', transacao: '', valor: 106.2, data: '2026-12-15', nome: 'Bruno Lima' }];
  assert.equal(pixPagoNaPagarme(ped(7), pagos, new Set()), null);
  assert.ok(pixPagoNaPagarme(ped(8, { transacao: 'TT' }), [{ ...pagos[0], transacao: 'TT' }], new Set()));
});
test('assinatura por Pix paga pela Pagar.me: o Pix previsto no Sicredi vai a zero', () => {
  const subs = [{ id: 77, status: 'active', cliente: { nome: 'Ana Souza' }, plano: { nome: 'Clube 1 café' } }];
  const pedidos = [{ id: 900, data: '2027-01-05', total: 119, status: 'Paga', formaTipo: 'pix', assinatura: { id: '77' }, cliente: { nome: 'Ana Souza' } }];
  const docs = new Map([['20270105-b77', { tipo: 'entrada', categoria: 'assinaturas', conta: 'sicredi', forma: 'pix', data: '2027-01-05', status: 'previsto', orcamento: 119, valor: 119, contraparte: 'Ana Souza' }]]);
  const pagarme = [pg('ch_9', { data: '2027-01-05', total: 119, cobrancas: [{ id: 'ch_9', status: 'paid', forma: 'pix', valor: 119, pago: 119, pagoEm: '2027-01-05' }] })];
  const r = planoAssinaturasMes({ subs, pedidos, docs, hoje: '2027-01-06', agora: 'x', pagarme });
  const z = r.itens.find(x => x.id === '20270105-b77');
  assert.ok(z, 'zerou'); assert.equal(z.depois.valor, 0);
  const sem = planoAssinaturasMes({ subs, pedidos, docs, hoje: '2027-01-06', agora: 'x', pagarme: [] });
  assert.ok(!sem.itens.some(x => x.id === '20270105-b77' && x.depois?.valor === 0));
});
test('Taxas por venda: Pix da Pagar.me tem canal próprio, separado do Pix pela Safe2Pay', () => {
  const v = vendasComTaxas({ V: { 'pagarme_2026-12': { pedidos: [pg('ch_t')] } }, ym: '2026-12' });
  assert.equal(v[0].canal, 'pix-pagarme'); assert.equal(v[0].taxas.venda, 95); assert.equal(v[0].liquido, 10525);
  assert.ok(CANAIS.some(c => c.id === 'pix-pagarme') && CANAIS.some(c => c.id === 'pix'));
});
