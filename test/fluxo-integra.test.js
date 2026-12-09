// Regra do Adriano: tudo que entra na Betalabs conta no fluxo; cartão cai na Pagar.me, Pix no Sicredi, pelo valor bruto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { desejadosPedidosBetalabs, desejadosVendas, BL_PEDIDOS_DESDE, INTEGRA_DESDE } from '../fluxo/integra.js';

const ped = (id, extra = {}) => ({ id, data: '2026-12-05', total: 150.5, status: 'Paga', formaTipo: 'pix', canal: 'site', cliente: { id: 1, nome: 'João Lima' }, itens: [{ nome: 'Drip', qtd: 2 }], ...extra });

test('pedido Pix vira a receber no Sicredi pelo bruto, previsto até o extrato confirmar, uma vez só', () => {
  const d = desejadosPedidosBetalabs({ pedidos: [ped(10), ped(10)] });
  assert.equal(d.length, 1);
  assert.equal(d[0].k, 'bl-10');
  assert.equal(d[0].doc.conta, 'sicredi');
  assert.equal(d[0].doc.valor, 150.5);
  assert.equal(d[0].doc.status, 'previsto');
  assert.equal(d[0].doc.tipo, 'entrada');
});

test('cartão não cria nada (o recebível da Pagar.me já é o a receber); boleto vira previsto na Pagar.me', () => {
  assert.equal(desejadosPedidosBetalabs({ pedidos: [ped(11, { formaTipo: 'credit_card' })] }).length, 0);
  const b = desejadosPedidosBetalabs({ pedidos: [ped(12, { formaTipo: 'bank_slip', transacao: 'TB' })] });
  assert.equal(b[0].doc.conta, 'pagarme');
  assert.equal(b[0].doc.forma, 'boleto');
});

test('ficam de fora: negado, cancelado, pedido de assinatura, pedido sem valor e pedido anterior ao início', () => {
  const antes = '2026-11-30'; assert.ok(antes < BL_PEDIDOS_DESDE);
  const d = desejadosPedidosBetalabs({ pedidos: [
    ped(20, { status: 'Negada' }), ped(21, { status: 'Cancelado' }), ped(22, { assinatura: { id: 5 } }),
    ped(23, { total: 0 }), ped(24, { data: antes }),
  ] });
  assert.equal(d.length, 0);
});

test('pedido lançado à mão na Betalabs (sem canal) é venda B2B; pedido do site é venda avulsa', () => {
  assert.equal(desejadosPedidosBetalabs({ pedidos: [ped(30, { canal: null })] })[0].doc.categoria, 'vendas-b2b');
  assert.equal(desejadosPedidosBetalabs({ pedidos: [ped(31)] })[0].doc.categoria, 'vendas-avulsas');
});

test('venda direta entra no fluxo na conta onde o dinheiro caiu; venda antiga só entra se veio da tela única', () => {
  const hoje = '2026-12-09';
  const d = desejadosVendas({ hoje, diretas: [
    { id: 'a', conta: 'sicredi', data: '2026-12-08', valor: 80, nomeInformado: 'Ana' },
    { id: 'b', conta: 'dinheiro', data: '2026-12-08', valor: 20 },
    { id: 'c', conta: 'sicredi', data: '2026-11-01', valor: 50 },
    { id: 'd', conta: 'sicredi', data: '2026-11-01', valor: 50, noFluxo: true },
    { id: 'e', conta: 'sicredi', data: '2026-12-08', valor: 0 },
  ] });
  assert.ok(INTEGRA_DESDE > '2026-11-01');
  assert.deepEqual(d.map(x => x.k), ['a', 'b', 'd']);
  assert.equal(d[0].doc.conta, 'sicredi');
  assert.equal(d[0].doc.status, 'realizado');
  assert.equal(d[1].doc.conta, 'carteira');
});

// Adriano, 09/12/2026: "ainda aparece essas duas assinaturas". A parcela do mês da assinatura paga por fora sai das
// regras; o Pix em aberto na Betalabs entra pela integração. O que foi tirado da previsão não pode segurar essa entrada.
test('assinatura por fora tirada da previsão no mês: o Pix em aberto entra sozinho pela Betalabs', async () => {
  const { planoAssinaturasMes } = await import('../fluxo/integra.js');
  const { ajusteProjetado1209c } = await import('../fluxo/projetado.js');
  const subs = [{ id: 118, status: 'active', plano: { nome: 'Duo' }, cliente: { nome: 'Ricardo de Oliveira' } }];
  const pedidos = [{ id: 900, data: '2026-12-04', assinatura: { id: 118, ciclo: 4 }, total: 139, formaTipo: 'pix', pagamento: 'Pix', status: 'Aguardando pagamento', cliente: { nome: 'Ricardo de Oliveira' } }];
  const manual = { tipo: 'entrada', categoria: 'assinaturas', conta: 'sicredi', status: 'previsto', origem: 'regras', regra: 'pric', data: '2026-12-05', valor: 139, orcamento: 139, contraparte: 'Ricardo de Oliveira' };
  const docs = new Map([['20261205-pric', manual]]);
  // com o lançamento manual vivo, a integração não cria outro
  assert.equal(planoAssinaturasMes({ subs, pedidos, docs, hoje: '2026-12-09', agora: 'x' }).itens.length, 0);
  const R = { offline: [{ sufixo: 'pric', cliente: 'Ricardo de Oliveira', plano: 'Clube Duo', conta: 'sicredi', dia: 5, forma: 'pix', desde: '2026-11', ate: '2026-12' }, { sufixo: 'coc1', cliente: 'COC Medicina', desde: '2026-11' }] };
  const S2 = { excluidas: { 'r|pric': { desde: '2027-01', regra: 'pric', kind: 'offline', tipo: 'entrada' } } };
  assert.equal(ajusteProjetado1209c({ docs, R, S2, hoje: '2026-12-09', agora: 'x', temBL: false }), null);
  const a = ajusteProjetado1209c({ docs, R, S2, hoje: '2026-12-09', agora: '2026-12-09T21:00:00Z', por: 'teste', temBL: true });
  assert.equal(a.itens.length, 1); assert.equal(a.itens[0].depois.valor, 0); assert.ok(a.itens[0].depois.excluido);
  const N = a.config.find(c => c.id === 'regras').depois;
  assert.equal(N.offline[0].ate, '2026-11'); assert.equal(N.offline[1].ate, undefined);
  assert.equal(a.config.find(c => c.id === 'revisao-series').depois.excluidas['r|pric'].desde, '2026-12');
  // depois: a lápide não segura; entra o previsto da Betalabs, pelo mesmo valor, como "Assinatura do mês (Betalabs)"
  const depois = planoAssinaturasMes({ subs, pedidos, docs: new Map([['20261205-pric', a.itens[0].depois]]), hoje: '2026-12-09', agora: 'x' });
  assert.equal(depois.itens.length, 1); assert.equal(depois.itens[0].id, '20261205-b118');
  assert.equal(depois.itens[0].depois.valor, 139); assert.equal(depois.itens[0].depois.fonte, 'betalabs-assinatura');
  // já com recebimento ligado ao previsto manual: não mexe
  const pago = new Map([...docs, ['20261207-x', { tipo: 'entrada', status: 'realizado', valor: 139, orcamentoDe: '20261205-pric' }]]);
  assert.equal(ajusteProjetado1209c({ docs: pago, R, S2, hoje: '2026-12-09', agora: 'x', temBL: true }).itens.length, 0);
});
