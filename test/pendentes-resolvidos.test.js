// "Para conferir": notas que já se resolveram saem da lista (v134). Textos reais de 16/12/2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import { notaResolvida } from '../fluxo/conferencia.js';

const REFUND = 'Mercado Pago, extrato de conta: linha nova sem lançamento | mpl|195109267148-refund | "bruto":0,"data":"2026-12-15","id":"195109267148-refund","liquido":5586,"saldo":5586,"tarifas":5586,"tipo":"Devolução (refund)"';
const ENTRADA = 'Mercado Pago, extrato de conta: Entrada no extrato de conta que não está no painel: se for liberação de venda, falta o relatório de conciliação por liberação deste período. | {"bruto":0,"data":"2026-12-15","id":"195109267148-refund","liquido":5586,"saldo":5586,"tarifas":5586,"tipo":"Devolução (refund)"}';
const AC = 'A classificar | 20261215-mp01 | 2026-12-15 | R$ 55,86 | Reclamação (mediation)';
const SALDO = 'Mercado Pago, extrato de conta: saldo do painel R$ -179,55 diferente do arquivo R$ 0,00.';
const ADESAO = 'Pagar.me 15/12: R$ 106,20 lançado como adesão (Clube Drip Coffee + frete R$ 10,20); conferir se não é venda B2B. Transação 4709990712.';

test('antes da correção tudo continua para conferir', () => {
  const docs = new Map([
    ['20261215-mp01', { categoria: 'a-classificar-saida', valor: 55.86 }],
    ['20261215-p004', { categoria: 'assinaturas', descricao: 'Assinatura nova no cartão (Clube Drip Coffee), adesão em 15/12, com frete de R$ 10,20', chaves: ['pg|4709990712|x'] }],
  ]);
  const c = { docs, chaves: new Set(['pg|4709990712|x']), maisNova: true, saldoOk: false };
  for (const a of [REFUND, ENTRADA, AC, SALDO, ADESAO]) assert.equal(notaResolvida(a, c), false, a.slice(0, 40));
});

test('depois da v131/v132 nada sobra para conferir', () => {
  const docs = new Map([
    ['20261215-mp01', { categoria: 'devolucoes', valor: 55.86, pulado: true }],
    ['20261215-mp03', { categoria: 'devolucoes', valor: 55.86, pulado: true, chaves: ['mpl|195109267148-refund'] }],
    ['20261215-p004', { categoria: 'vendas-avulsas', descricao: 'Venda da loja no Pix (Pagar.me): cliente, pedido 739 da Betalabs', chaves: ['pg|4709990712|x'] }],
  ]);
  const c = { docs, chaves: new Set(['mpl|195109267148-refund', 'pg|4709990712|x']), maisNova: false, saldoOk: true };
  for (const a of [REFUND, ENTRADA, AC, SALDO, ADESAO]) assert.equal(notaResolvida(a, c), true, a.slice(0, 40));
  assert.equal(notaResolvida('Outra coisa qualquer para olhar', c), false);
});
