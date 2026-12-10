import test from 'node:test';
import assert from 'node:assert/strict';
import { ciclosDoMes } from '../fluxo/integra.js';

// Dados inventados. Regra da v105: Pix despachado que a Betalabs não marcou pago segue "aguardando" até o dinheiro aparecer.
const sub = (id, pagamento = 'pix') => ({ id: String(id), status: 'active', pagamento, cliente: { nome: `Cliente ${id}` }, plano: { nome: 'Plano' }, cobrancas: [] });
const ped = (sid, status, extra = {}) => ({ id: `p${sid}`, data: '2026-12-05', status, total: 139, pagamento: 'pix', cliente: { nome: `Cliente ${sid}` }, assinatura: { id: String(sid), ciclo: 3 }, ...extra });
const rodar = (pedidos, docs = null) => ciclosDoMes({ subs: [sub(1), sub(2), sub(3), sub(4)], pedidos, ym: '2026-12', hoje: '2026-12-10', docs }).linhas;

test('Pix despachado sem pagamento na Betalabs fica aguardando; pago ou sem a informação segue pago', () => {
  const linhas = rodar([
    ped(1, 'Entregue', { pago: false }),                         // despachado, Betalabs diz não pago
    ped(2, 'Processando etiqueta', { pago: true }),              // pago
    ped(3, 'Enviada'),                                           // pedido antigo, sem o campo pago: vale o status
    ped(4, 'Entregue', { pago: false, pagamento: 'Cartão de crédito', formaTipo: 'credit_card' }), // cartão: vale o status
  ]);
  assert.deepEqual(linhas.map(l => [l.sid, l.estado, l.valor]), [['1', 'aguardando', 139]]);
});

test('quando o dinheiro aparece no fluxo, o Pix sai da lista', () => {
  const docs = new Map([['20261205-b1', { tipo: 'entrada', categoria: 'assinaturas', conta: 'sicredi', data: '2026-12-05', status: 'realizado', valor: 139 }]]);
  assert.equal(rodar([ped(1, 'Entregue', { pago: false })], docs).filter(l => l.sid === '1').length, 0);
});

test('boleto pago na Pagar.me conta como pago mesmo sem a Betalabs marcar; uma venda cobre um ciclo só', () => {
  const bol = sid => ped(sid, 'Processando etiqueta', { pago: false, pagamento: 'Boleto', formaTipo: 'bank slip', data: '2026-12-04' });
  const args = { subs: [sub(1, 'Boleto'), sub(2, 'Boleto'), sub(3)], pedidos: [bol(1), bol(2), ped(3, 'Entregue', { pago: false })], ym: '2026-12', hoje: '2026-12-10' };
  assert.equal(ciclosDoMes(args).linhas.length, 3);
  const pagarme = [{ id: 'pg-1', data: '2026-12-05', valor: 139, forma: 'boleto' }, { id: 'pg-2', data: '2026-12-05', valor: 139, forma: 'credit_card' }];
  const linhas = ciclosDoMes({ ...args, pagarme }).linhas;
  assert.deepEqual(linhas.map(l => l.forma).sort(), ['boleto', 'pix']); // um boleto baixado; o outro boleto e o Pix seguem
});
