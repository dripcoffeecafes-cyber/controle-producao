// Adriano, 17/12/2026: venda lançada no app mostra o cliente; escolhe da Betalabs (sugestão por nome parecido) ou fica "cliente sem dados".
import test from 'node:test';
import assert from 'node:assert/strict';
import { clientesParecidos, mesmoNome, diretasDe, vendasDe } from '../vendas-modelo.js';
import { unificar } from '../clientes-modelo.js';

const cad = [{ id: 10, nome: 'Alexandra Nava' }, { id: 11, nome: 'Alexandre Souza' }, { id: 12, nome: 'Empresa de Transportes Gaurama Ltda' }, { id: 13, nome: 'Ana Lima' }, { id: 14, nome: 'Ana Lima' }];

test('sugere clientes de nome parecido, sem acento e sem palavras genéricas', () => {
  assert.deepEqual(clientesParecidos('alex', cad).map(c => c.id), [10, 11]);
  assert.deepEqual(clientesParecidos('Alexandra N', cad).map(c => c.id), [10]);
  assert.deepEqual(clientesParecidos('gaurama', cad).map(c => c.id), [12]);
  assert.deepEqual(clientesParecidos('Ltda', cad), []);
  assert.equal(mesmoNome('ALEXANDRA  nava', 'Alexandra Nava'), true);
});

test('venda direta: cliente escolhido, nome igual a um só cadastro, ou cliente sem dados', () => {
  const diretas = diretasDe([
    { id: 'a', data: '2026-12-10', valor: 519, conta: 'dinheiro', cliente: 'Alexandra Nava' },             // nome igual: liga
    { id: 'b', data: '2026-12-11', valor: 50, conta: 'dinheiro', cliente: 'Gaurama', clienteBL: 12 },      // escolhido na lista
    { id: 'c', data: '2026-12-12', valor: 80, conta: 'sicredi', cliente: 'Padaria do Zé' },                 // sem cadastro
    { id: 'd', data: '2026-12-13', valor: 90, conta: 'sicredi', cliente: 'Ana Lima' },                      // nome repetido no cadastro: sem dados
  ]);
  const v = vendasDe({}, diretas);
  const U = unificar(v, cad, []);
  assert.equal(U.deVenda.get('vd-a'), 'bl:10');
  assert.equal(U.deVenda.get('vd-b'), 'bl:12');
  const sd = U.porId.get(U.deVenda.get('vd-c'));
  assert.equal(sd.semDados, true); assert.equal(sd.nome, 'Padaria do Zé'); assert.equal(sd.total, 80);
  assert.equal(U.porId.get(U.deVenda.get('vd-d')).semDados, true);
});
