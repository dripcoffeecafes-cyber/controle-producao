// Saldo das contas e resultado do mês: transferência não é receita nem despesa, previsto não mexe no saldo de hoje.
import test from 'node:test';
import assert from 'node:assert/strict';
import { montarEstado, calcular, resultadoMes } from '../fluxo/calculo.js';
import { coletaAtrasada, idLancamentoNovo } from '../fluxo.js';

const contas = new Map([
  ['sicredi', { nome: 'Sicredi', tipo: 'corrente', saldoInicial: 1000, dataSaldo: '2026-11-30' }],
  ['pagarme', { nome: 'Pagar.me', tipo: 'recebiveis', saldoInicial: 0, dataSaldo: '2026-11-30' }],
]);
const categorias = new Map([['vendas-avulsas', { nome: 'Vendas avulsas', tipo: 'entrada' }], ['cafe', { nome: 'Café', tipo: 'saida' }]]);
const docs = new Map([
  ['20261202-n001', { tipo: 'entrada', categoria: 'vendas-avulsas', conta: 'pagarme', valor: 500, data: '2026-12-02', status: 'realizado' }],
  ['20261203-n001', { tipo: 'saida', categoria: 'cafe', conta: 'sicredi', valor: 200, data: '2026-12-03', status: 'realizado' }],
  ['20261204-n001', { tipo: 'transferencia', conta: 'pagarme', contaDestino: 'sicredi', valor: 400, data: '2026-12-04', status: 'realizado' }],
  ['20261220-n001', { tipo: 'saida', categoria: 'cafe', conta: 'sicredi', valor: 100, data: '2026-12-20', status: 'previsto' }],
]);

test('saldo de hoje: entra, sai e transfere entre contas; o previsto ainda não conta', () => {
  const M = calcular(montarEstado({ contas, categorias, docs, config: { geral: { horizonteFim: '2027-01-31' } } }), '2026-12-09');
  assert.equal(M.saldos.get('sicredi'), 120000); // 1.000 - 200 + 400, em centavos
  assert.equal(M.saldos.get('pagarme'), 10000);  // 500 - 400
});

test('mês: transferência fica fora de entradas e saídas; realizado e previsto separados', () => {
  const M = calcular(montarEstado({ contas, categorias, docs, config: { geral: { horizonteFim: '2027-01-31' } } }), '2026-12-09');
  const r = resultadoMes(M, '2026-12');
  assert.equal(r.ent, 50000);
  assert.equal(r.sai, 20000);
  assert.equal(r.saiP, 10000);
  assert.equal(r.entP, 0);
});

test('coleta atrasada: 5 horas de dia, 9 horas de noite e de manhã cedo (horário de Brasília)', () => {
  const t = (ultima, agora) => coletaAtrasada(ultima, new Date(agora));
  assert.equal(t('2026-12-09T13:17:00Z', '2026-12-09T15:30:00Z'), false); // 12h30, coleta de 10h17
  assert.equal(t('2026-12-09T10:17:00Z', '2026-12-09T15:30:00Z'), true);  // 12h30, última às 7h17
  assert.equal(t('2026-12-09T00:17:00Z', '2026-12-09T06:10:00Z'), false); // 3h10, última às 21h17: normal
  assert.equal(t('2026-12-08T20:17:00Z', '2026-12-09T06:10:00Z'), true);  // quase 10 horas
  assert.equal(coletaAtrasada('', new Date()), false);
});

test('lançamento à mão: dois aparelhos com a mesma foto do banco não tiram o mesmo código, e a ordem do dia segue', () => {
  const banco = ['20261209-n001', '20261209-n002abc', '20261208-n001'];
  for (let i = 0; i < 300; i++) {
    const a = idLancamentoNovo('2026-12-09', banco), b = idLancamentoNovo('2026-12-09', banco);
    assert.match(a, /^20261209-n003[a-z0-9]{3}$/);
    assert.notEqual(a, b);
  }
  const fixo = idLancamentoNovo('2026-12-10', banco, () => 'zzz');
  assert.equal(fixo, '20261210-n001zzz');
});
