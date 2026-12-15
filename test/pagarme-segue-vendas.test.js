// Cobrança da Pagar.me segue a classificação de Vendas (15/12/2026): pedido da loja do site pago por Pix pela Pagar.me,
// R$ 106,20 = plano "Clube Drip Coffee" (R$ 96) + R$ 10,20, tinha entrado como adesão do Clube. Dados inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { vendasLojaPorTransacao } from '../vendas-modelo.js';

const ctx = vm.createContext({ TextDecoder, console, Buffer, require: createRequire(import.meta.url) });
for (const f of ['importar', 'relatorios', 'chaves', 'rotina']) vm.runInContext(readFileSync(new URL(`../fluxo/${f}.js`, import.meta.url), 'utf8'), ctx, { filename: f + '.js' });
const R = vm.runInContext('RotinaBC', ctx);
const HOJE = '2026-12-15';
const CONTAS = () => new Map([['sicredi', { nome: 'Sicredi', tipo: 'banco' }], ['pagarme', { nome: 'Pagar.me', tipo: 'carteira', gestao: 'relatorio' }]]);
const PLANOS = { precos: { 'Clube Drip Coffee': 96 } };
const linha = (o = {}) => ({ pagamento: HOJE, criacao: HOJE, tipo: 'Crédito', transacao: '4700', metodo: 'pix', parcela: 1, status: 'paid', bruto: 10620, taxa: 95, liquido: 10525, ...o });
const V = (pedidoBL = {}, itens = [{ nome: 'Café Mantiqueira 250g', qtd: 1, preco: 96 }]) => ({
  'pagarme_2026-12': { pedidos: [{ id: 'or_1', status: 'paid', data: HOJE, total: 106.2, pago: 106.2, forma: 'pix', itens, cobrancas: [{ transacao: '4700' }] }] },
  'betalabs_2026-12': { pedidos: [{ id: 801, data: HOJE, total: 106.2, status: 'Paga', canal: 'loja', formaTipo: 'pix', transacao: '4700', cliente: { id: 9, nome: 'Ana Souza' }, ...pedidoBL }] },
});
const ler = (docs, vendas, itens = [linha()]) => R.processar({ formato: 'pagarme-recebiveis', conta: 'pagarme', itens }, { docs, contas: CONTAS(), R: {}, planos: PLANOS, vendas, legado: null, hoje: HOJE, agora: HOJE + 'T18:00:00.000Z', nome: 'Pagar.me pelo coletor (15/12)' });
const entradas = docs => [...docs.values()].filter(d => d.tipo === 'entrada');

test('Vendas diz loja: tabela + frete entra como venda da loja, não como adesão', () => {
  const docs = new Map(), r = ler(docs, vendasLojaPorTransacao(V()));
  const [d] = entradas(docs);
  assert.equal(d.categoria, 'vendas-avulsas'); assert.equal(d.forma, 'pix'); assert.equal(d.pedidoBetalabs, '801'); assert.equal(d.contraparte, 'Ana Souza');
  assert.match(d.descricao, /^Venda da loja no Pix \(Pagar\.me\): Ana Souza, pedido 801 da Betalabs/);
  assert.ok(!r.analisar.some(a => /adesão/.test(a)));
});

test('sem Vendas (ou venda do Clube) a regra do valor continua', () => {
  let docs = new Map(); ler(docs, null);
  assert.equal(entradas(docs)[0].categoria, 'assinaturas');
  docs = new Map(); ler(docs, vendasLojaPorTransacao(V({ assinatura: { id: 5 } })));
  assert.equal(entradas(docs)[0].categoria, 'assinaturas');
  docs = new Map(); ler(docs, vendasLojaPorTransacao(V({}, [{ nome: 'Clube Drip Coffee', qtd: 1, preco: 106.2 }])));
  assert.equal(entradas(docs)[0].categoria, 'assinaturas');
});

test('pedido lançado à mão na Betalabs = venda B2B', () => {
  const docs = new Map(); ler(docs, vendasLojaPorTransacao(V({ canal: null })));
  assert.equal(entradas(docs)[0].categoria, 'vendas-b2b');
});

test('adesão já lançada pela regra do valor passa a venda na leitura seguinte, uma vez só', () => {
  const docs = new Map(); ler(docs, null);
  const [id] = [...docs].find(([, d]) => d.tipo === 'entrada');
  assert.match(docs.get(id).descricao, /^Assinatura nova no cartão/);
  const r = ler(docs, vendasLojaPorTransacao(V()));
  const d = docs.get(id);
  assert.equal(d.categoria, 'vendas-avulsas'); assert.equal(d.forma, 'pix'); assert.equal(d.valor, 106.2); assert.equal(d.status, 'realizado');
  assert.match(d.descricao, /^Venda da loja no Pix \(Pagar\.me\): Ana Souza, pedido 801 da Betalabs, de 15\/12$/);
  assert.match(d.obs, /Antes: Assinatura nova no cartão/); assert.match(d.obs, /Transação 4700/);
  assert.equal(r.imp.novas, 0);
  const antes = JSON.stringify([...docs]); ler(docs, vendasLojaPorTransacao(V()));
  assert.equal(JSON.stringify([...docs]), antes);
});
