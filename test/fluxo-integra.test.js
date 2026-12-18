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
  assert.equal(d[0].doc.status, 'previsto'); // Sicredi: só o extrato passa a realizado (v142)
  assert.equal(d[1].doc.conta, 'carteira');
  assert.equal(d[1].doc.status, 'realizado');
});

// Adriano, 09/12/2026: "ainda aparece essas duas assinaturas". O Pix em aberto na Betalabs entra pela integração; um previsto
// manual vivo segura essa entrada, mas o que foi tirado da previsão (lápide) não.
test('previsto manual vivo segura a assinatura do mês; tirado da previsão, o Pix em aberto entra pela Betalabs', async () => {
  const { planoAssinaturasMes } = await import('../fluxo/integra.js');
  const subs = [{ id: 118, status: 'active', plano: { nome: 'Duo' }, cliente: { nome: 'Ricardo de Oliveira' } }];
  const pedidos = [{ id: 900, data: '2026-12-04', assinatura: { id: 118, ciclo: 4 }, total: 139, formaTipo: 'pix', pagamento: 'Pix', status: 'Aguardando pagamento', cliente: { nome: 'Ricardo de Oliveira' } }];
  const manual = { tipo: 'entrada', categoria: 'assinaturas', conta: 'sicredi', status: 'previsto', origem: 'regras', regra: 'pric', data: '2026-12-05', valor: 139, orcamento: 139, contraparte: 'Ricardo de Oliveira' };
  assert.equal(planoAssinaturasMes({ subs, pedidos, docs: new Map([['20261205-pric', manual]]), hoje: '2026-12-09', agora: 'x' }).itens.length, 0);
  const lapide = { ...manual, valor: 0, fixo: true, excluido: { em: 'x', por: 'teste' } };
  const depois = planoAssinaturasMes({ subs, pedidos, docs: new Map([['20261205-pric', lapide]]), hoje: '2026-12-09', agora: 'x' });
  assert.equal(depois.itens.length, 1); assert.equal(depois.itens[0].id, '20261205-b118');
  assert.equal(depois.itens[0].depois.valor, 139); assert.equal(depois.itens[0].depois.fonte, 'betalabs-assinatura');
});

// Adriano, 14/12/2026: pedido manual pode ser pago por Pix/depósito/TED no Sicredi ou por link de cartão da Pagar.me.
test('pedido manual pago pelo link da Pagar.me não vira a receber no Sicredi; sem pagamento ainda, fica previsto no Sicredi mesmo marcado cartão', () => {
  const p = ped(736, { canal: null, formaTipo: 'credit card', total: 497.89, data: '2026-12-12', cliente: { id: 9, nome: 'Valéria Nieto' } });
  const link = { id: 'or_link', status: 'paid', data: '2026-12-14', total: 497.89, pago: 497.89, cliente: { nome: 'Valeria nieto' } };
  assert.equal(desejadosPedidosBetalabs({ pedidos: [p], pagarme: [link] }).length, 0);
  const aguardando = desejadosPedidosBetalabs({ pedidos: [p], pagarme: [{ ...link, status: 'pending' }] });
  assert.equal(aguardando.length, 1);
  assert.equal(aguardando[0].doc.conta, 'sicredi');
  // Pix ou depósito manual pago pelo link: também sai do Sicredi
  assert.equal(desejadosPedidosBetalabs({ pedidos: [{ ...p, formaTipo: 'payment on shipping', pagamento: 'Deposito' }], pagarme: [link] }).length, 0);
  // um link paga um pedido só
  assert.equal(desejadosPedidosBetalabs({ pedidos: [p, { ...p, id: 737 }], pagarme: [link] }).length, 1);
});

// Adriano, 17/12/2026: venda lançada no app (venda direta) e cadastrada na Betalabs só para emitir a nota conta uma vez.
test('pedido da Betalabs que já é uma venda direta não vira a receber no Sicredi (pedido 741 da Gaurama)', async () => {
  const { diretasDe, vendasDe } = await import('../vendas-modelo.js');
  const vds = diretasDe([{ id: 'abc', data: '2026-12-16', valor: 235, conta: 'dinheiro', cliente: 'Empresa de Transportes Gaurama Ltda', descricao: 'Kit Prensa Francesa', noFluxo: true }]);
  const p = ped(741, { canal: null, data: '2026-12-16', pagoEm: '2026-12-15', total: 235, status: 'Entregue', formaTipo: 'payment on shipping', pagamento: 'Deposito', cliente: { id: 5, nome: 'Empresa de Transportes Gaurama Ltda' } });
  assert.equal(desejadosPedidosBetalabs({ pedidos: [p], diretas: vds }).length, 0);
  assert.equal(desejadosVendas({ diretas: vds, hoje: '2026-12-17' }).length, 1);
  // sem a venda direta, segue previsto no Sicredi; uma venda direta serve a um pedido só
  assert.equal(desejadosPedidosBetalabs({ pedidos: [p] }).length, 1);
  assert.equal(desejadosPedidosBetalabs({ pedidos: [p, { ...p, id: 742 }], diretas: vds }).length, 1);
  // Vendas mostra uma venda só, a direta, com o cliente da Betalabs
  const v = vendasDe({ 'betalabs_2026-12': { pedidos: [p] } }, vds);
  assert.equal(v.length, 1); assert.equal(v[0].id, 'vd-abc'); assert.equal(v[0].betalabs, '741');
});

// Adriano, 18/12/2026: "o lançamento virá realizado somente após conferência pelo arquivo, até lá ela fica como prevista".
test('venda com Pix no Sicredi fica a receber até o extrato; dinheiro segue realizado; extrato já importado liga ao crédito', async () => {
  const { planoIntegracao } = await import('../fluxo/integra.js');
  const hoje = '2026-12-18';
  const d = desejadosVendas({ hoje, diretas: [
    { id: 'vd-1', conta: 'sicredi', data: '2026-12-18', valor: 1100, nomeInformado: 'Leonardo' },
    { id: 'vd-2', conta: 'dinheiro', data: '2026-12-18', valor: 30 },
  ] });
  assert.equal(d[0].doc.status, 'previsto');
  assert.equal(d[1].doc.status, 'realizado');
  // lançamento que já tinha virado realizado sozinho volta a previsto
  const ja = { ...d[0].doc, status: 'realizado', chaves: ['int|vd-1'], criadoEm: 'x' };
  let p = planoIntegracao([d[0]], new Map([['int-vd-1', ja]]), { hoje, agora: 'z' });
  assert.equal(p.itens.length, 1);
  assert.equal(p.itens[0].depois.status, 'previsto');
  // conciliado com o extrato: não mexe mais
  p = planoIntegracao([d[0]], new Map([['int-vd-1', { ...ja, extrato: { id: '2026121800001' } }]]), { hoje, agora: 'z' });
  assert.equal(p.itens.length, 0);
  // OFX importado antes de lançar a venda: liga ao crédito do extrato, não cria outro a receber
  const ofx = { tipo: 'entrada', status: 'realizado', conta: 'sicredi', valor: 1100, data: '2026-12-17', origem: 'extrato', chaves: ['ofx|123'], extrato: { id: '123' } };
  p = planoIntegracao([d[0]], new Map([['20261217-x01', ofx]]), { hoje, agora: 'z' });
  assert.equal(p.itens.length, 1);
  assert.equal(p.itens[0].id, '20261217-x01');
  assert.ok(p.itens[0].depois.chaves.includes('int|vd-1'));
});
