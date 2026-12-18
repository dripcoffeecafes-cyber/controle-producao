// Adriano, 18/12/2026: venda paga por link criado direto na Pagar.me (sem pedido na Betalabs) entrou no fluxo como
// "Assinatura nova no cartão" e sem cliente. Assinatura só vem da Betalabs; o cliente vem da Pagar.me e é conciliado.
// Dados inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pagarmePorTransacao, vendasDe, diretasDe } from '../vendas-modelo.js';
import { unificar } from '../clientes-modelo.js';

const ctx = vm.createContext({ TextDecoder, console, Buffer, require: createRequire(import.meta.url) });
for (const f of ['importar', 'relatorios', 'chaves', 'rotina']) vm.runInContext(readFileSync(new URL(`../fluxo/${f}.js`, import.meta.url), 'utf8'), ctx, { filename: f + '.js' });
const R = vm.runInContext('RotinaBC', ctx);
const HOJE = '2026-12-18';
const CONTAS = () => new Map([['sicredi', { nome: 'Sicredi', tipo: 'banco' }], ['pagarme', { nome: 'Pagar.me', tipo: 'carteira', gestao: 'relatorio' }]]);
const PLANOS = { precos: { 'Clube Drip Coffee': 179 } };
const CLI = { id: 'cus_9', nome: 'Paulo Teixeira', email: 'paulo@exemplo.com', documento: '111.222.333-44', pj: false, telefones: [{ ddd: '54', numero: '999990000' }] };
const linha = (o = {}) => ({ pagamento: '2027-01-04', criacao: HOJE, tipo: 'Crédito', transacao: '9100', metodo: 'cartao', parcela: 1, status: 'waiting_funds', bruto: 19920, taxa: 900, liquido: 19020, cliente: 'Paulo Teixeira', ...o });
const pedidoPg = (o = {}) => ({ id: 'or_9', codigo: 'pl_AbC9', status: 'paid', data: HOJE, total: 199.2, pago: 199.2, forma: 'credit_card', cliente: CLI, itens: [{ nome: 'Paulo Teixeira', qtd: 1, preco: 199.2 }], cobrancas: [{ transacao: '9100' }], ...o });
const ler = (docs, vendas, itens = [linha()]) => R.processar({ formato: 'pagarme-recebiveis', conta: 'pagarme', itens }, { docs, contas: CONTAS(), R: {}, planos: PLANOS, vendas, legado: null, hoje: HOJE, agora: HOJE + 'T15:00:00.000Z', nome: 'Pagar.me pelo coletor (18/12)' });
const entradas = docs => [...docs.values()].filter(d => d.tipo === 'entrada');

test('link da Pagar.me com valor de tabela + frete entra como venda, nunca assinatura', () => {
  const docs = new Map(), r = ler(docs, pagarmePorTransacao({ 'pagarme_2026-12': { pedidos: [pedidoPg()] } }));
  const [d] = entradas(docs);
  assert.equal(d.categoria, 'vendas-b2b'); assert.equal(d.contraparte, 'Paulo Teixeira'); assert.equal(d.status, 'previsto');
  assert.match(d.descricao, /^Venda por link da Pagar\.me no cartão: Paulo Teixeira, de 18\/12$/);
  assert.match(d.obs, /assinatura só vem da Betalabs/);
  assert.ok(!r.analisar.some(a => /adesão/.test(a)));
});

test('link com item de nome "Clube" também não vira assinatura em Vendas nem no fluxo', () => {
  const docs0 = { 'pagarme_2026-12': { pedidos: [pedidoPg({ itens: [{ nome: 'Clube Drip Coffee', qtd: 1, preco: 199.2 }] })] } };
  assert.equal(vendasDe(docs0)[0].canal, 'loja');
  const docs = new Map(); ler(docs, pagarmePorTransacao(docs0));
  assert.equal(entradas(docs)[0].categoria, 'vendas-b2b');
});

test('pedido que a Betalabs criou na Pagar.me com o item do plano continua no Clube', () => {
  const docs0 = { 'pagarme_2026-12': { pedidos: [pedidoPg({ codigo: 'X7KQ2', itens: [{ nome: 'Clube Drip Coffee', qtd: 1, preco: 199.2 }] })] } };
  assert.equal(vendasDe(docs0)[0].canal, 'clube');
  const docs = new Map(); ler(docs, pagarmePorTransacao(docs0));
  assert.equal(entradas(docs)[0].categoria, 'assinaturas');
});

test('a "Assinatura nova no cartão" já lançada para o link passa a venda na leitura seguinte, uma vez só', () => {
  const docs = new Map(); ler(docs, null);
  const [id] = [...docs].find(([, d]) => d.tipo === 'entrada');
  assert.match(docs.get(id).descricao, /^Assinatura nova no cartão \(Clube Drip Coffee\)/);
  const V = pagarmePorTransacao({ 'pagarme_2026-12': { pedidos: [pedidoPg()] } });
  ler(docs, V);
  const d = docs.get(id);
  assert.equal(d.categoria, 'vendas-b2b'); assert.equal(d.valor, 199.2); assert.equal(d.status, 'previsto'); assert.equal(d.contraparte, 'Paulo Teixeira');
  assert.match(d.descricao, /^Venda por link da Pagar\.me no cartão: Paulo Teixeira, de 18\/12$/);
  assert.match(d.obs, /Antes: Assinatura nova no cartão/);
  const antes = JSON.stringify([...docs]); ler(docs, V);
  assert.equal(JSON.stringify([...docs]), antes);
});

test('cliente da Pagar.me: cadastro no app com os dados de lá', () => {
  const v = vendasDe({ 'pagarme_2026-12': { pedidos: [pedidoPg()] } });
  const U = unificar(v, [], []), c = U.porId.get(U.deVenda.get('pg-or_9'));
  assert.equal(c.nome, 'Paulo Teixeira'); assert.equal(c.doPagarme, true); assert.equal(c.email, 'paulo@exemplo.com');
  assert.equal(c.cadastro.documento, '111.222.333-44'); assert.equal(c.cadastro.origem, 'Pagar.me'); assert.equal(c.telefone, '(54) 999990000');
});

test('cliente da Pagar.me concilia com a Betalabs pelo CPF, pelo e-mail ou pelo nome', () => {
  const v = vendasDe({ 'pagarme_2026-12': { pedidos: [pedidoPg()] } });
  assert.equal(unificar(v, [{ id: 7, nome: 'P. Teixeira', documento: '11122233344' }], []).deVenda.get('pg-or_9'), 'bl:7');
  assert.equal(unificar(v, [{ id: 8, nome: 'Outro', email: 'PAULO@exemplo.com' }], []).deVenda.get('pg-or_9'), 'bl:8');
  assert.equal(unificar(v, [{ id: 9, nome: 'Paulo  Teixeira' }], []).deVenda.get('pg-or_9'), 'bl:9');
});

test('mais de uma venda da mesma pessoa (outro link, venda lançada no app) fica num cadastro só', () => {
  const pedidos = [pedidoPg(), pedidoPg({ id: 'or_10', codigo: 'pl_Z1', cliente: { ...CLI, id: 'cus_10', email: null }, cobrancas: [{ transacao: '9101' }], total: 50, pago: 50 })];
  const diretas = diretasDe([{ id: 'x', data: '2026-12-19', valor: 80, conta: 'sicredi', cliente: 'paulo teixeira' }]);
  const U = unificar(vendasDe({ 'pagarme_2026-12': { pedidos } }, diretas), [], []);
  const id = U.deVenda.get('pg-or_9');
  assert.equal(U.deVenda.get('pg-or_10'), id); assert.equal(U.deVenda.get('vd-x'), id);
  const c = U.porId.get(id); assert.equal(c.pedidos, 3); assert.equal(c.total, 329.2);
});

test('venda casada com pedido da Betalabs fica com o cliente da Betalabs', () => {
  const docs0 = { 'pagarme_2026-12': { pedidos: [pedidoPg({ codigo: 'K2' })] }, 'betalabs_2026-12': { pedidos: [{ id: 900, data: HOJE, total: 199.2, status: 'Paga', canal: 'loja', transacao: '9100', cliente: { id: 5, nome: 'Paulo T.' } }] } };
  const U = unificar(vendasDe(docs0), [], []);
  assert.equal(U.deVenda.get('pg-or_9'), 'bl:5');
});
