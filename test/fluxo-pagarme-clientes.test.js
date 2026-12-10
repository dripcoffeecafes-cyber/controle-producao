// Venda B2B no cartão (Pagar.me) com o cliente vindo do pedido da Pagar.me, e COC Medicina numa série só (10/12/2026).
// Dados inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { grupoDe, agrupar } from '../fluxo/revisao.js';
import { normLanc } from '../fluxo/calculo.js';

const ctx = vm.createContext({ TextDecoder, console, Buffer, require: createRequire(import.meta.url) });
for (const f of ['importar', 'relatorios', 'chaves', 'rotina']) vm.runInContext(readFileSync(new URL(`../fluxo/${f}.js`, import.meta.url), 'utf8'), ctx, { filename: f + '.js' });
const R = vm.runInContext('RotinaBC', ctx), CH = vm.runInContext('ChavesBC', ctx);
const limpo = x => JSON.parse(JSON.stringify(x));
const HOJE = '2026-12-10';
const CONTAS = () => new Map([['sicredi', { nome: 'Sicredi', tipo: 'banco' }], ['pagarme', { nome: 'Pagar.me', tipo: 'carteira', gestao: 'relatorio' }]]);
const linha = (o = {}) => ({ pagamento: '2026-12-08', criacao: '2026-11-23', tipo: 'Crédito', transacao: '900', metodo: 'cartao', parcela: 1, status: 'paid', bruto: 31362, taxa: 900, liquido: 30462, ...o });

function ler(docs, itens) {
  const arq = { formato: 'pagarme-recebiveis', conta: 'pagarme', itens };
  const car = CH.carimbar(arq, new Map(docs), null).add;
  const r = R.processar(arq, { docs, contas: CONTAS(), R: {}, planos: {}, legado: car.size ? { lancamentos: Object.fromEntries(car) } : null, hoje: HOJE, agora: '2026-12-10T18:00:00.000Z', nome: 'Pagar.me pelo coletor (10/12)' });
  for (const [id, ks] of car) { const b = docs.get(id); if (b) docs.set(id, { ...b, chaves: [...new Set([...(b.chaves || []), ...ks])] }); }
  return r;
}
const vendas = docs => [...docs].filter(([, d]) => d.categoria === 'vendas-b2b').map(([id, d]) => [id, limpo(d)]);

test('venda B2B nova no cartão já entra com o cliente do pedido', () => {
  const docs = new Map(); ler(docs, [linha({ cliente: 'Ana Souza' })]);
  const [[, d]] = vendas(docs);
  assert.equal(d.contraparte, 'Ana Souza');
  assert.match(d.descricao, /^Venda B2B no cartão \(Pagar\.me\): Ana Souza, cobrança de 23\/11/);
  assert.doesNotMatch(d.obs, /cliente a informar/i);
});

test('venda B2B lançada sem cliente ganha o nome quando a leitura o traz, uma vez só', () => {
  const docs = new Map(); ler(docs, [linha()]);
  let [[id, d]] = vendas(docs);
  assert.equal(d.contraparte, undefined); assert.match(d.obs, /O pedido da Pagar\.me não trouxe o cliente/);
  // lançamento antigo (importado do xlsx) com o texto de antes
  docs.set(id, { ...docs.get(id), descricao: 'Venda B2B no cartão (Pagar.me), cobrança de 23/11 em 3x', obs: 'Valor fora da tabela de assinaturas: venda B2B (regra do dono, 19/11/2026). Sem nome no extrato; cliente a informar. Transação 900.' });
  const r = ler(docs, [linha({ cliente: 'Daniel Faustino' })]);
  [[id, d]] = vendas(docs);
  assert.equal(d.contraparte, 'Daniel Faustino');
  assert.equal(d.descricao, 'Venda B2B no cartão (Pagar.me): Daniel Faustino, cobrança de 23/11 em 3x');
  assert.doesNotMatch(d.obs, /cliente a informar/i); assert.match(d.obs, /Transação 900\. Cliente pelo pedido da Pagar\.me\.$/);
  assert.equal(d.valor, 313.62); assert.equal(d.status, 'realizado');
  assert.equal(r.imp.novas, 0);
  const antes = JSON.stringify([...docs]); ler(docs, [linha({ cliente: 'Daniel Faustino' })]);
  assert.equal(JSON.stringify([...docs]), antes);
});

test('venda B2B prevista ganha o nome e baixa na mesma leitura', () => {
  const docs = new Map(); ler(docs, [linha({ pagamento: '2026-12-15' })]);
  let [[id, d]] = vendas(docs); assert.equal(d.status, 'previsto');
  const amanha = { ...docs.get(id) }; docs.set(id, amanha);
  const arq = { formato: 'pagarme-recebiveis', conta: 'pagarme', itens: [linha({ pagamento: '2026-12-15', cliente: 'Valéria Nieto' })] };
  R.processar(arq, { docs, contas: CONTAS(), R: {}, planos: {}, legado: null, hoje: '2026-12-15', agora: '2026-12-15T18:00:00.000Z', nome: 'Pagar.me pelo coletor (15/12)' });
  [[id, d]] = vendas(docs);
  assert.deepEqual([d.status, d.contraparte], ['realizado', 'Valéria Nieto']);
});

test('COC Medicina: os meses lançados antes da regra e os da regra são uma série só', () => {
  const R0 = { offline: [{ sufixo: 'coc1', cliente: 'COC Medicina', plano: 'Clube Business', conta: 'carteira', dia: 10, desde: '2026-11' }] };
  const antigo = { tipo: 'entrada', status: 'previsto', origem: 'chat', data: '2027-01-10', valor: 229, conta: 'carteira', categoria: 'assinaturas', descricao: 'Clube Business 1kg, COC Medicina (01/2027)' };
  const novo = { tipo: 'entrada', status: 'previsto', origem: 'regras', regra: 'coc1', data: '2028-11-10', valor: 229, conta: 'carteira', categoria: 'assinaturas', descricao: 'Clube Business, COC Medicina' };
  assert.deepEqual(grupoDe('20270110-coc1', antigo, { R: R0 }), { key: 'r|coc1', kind: 'offline', regra: 'coc1' });
  const gs = agrupar([normLanc('20270110-coc1', antigo), normLanc('20281110-coc1', novo)], { R: R0 });
  assert.equal(gs.length, 1); assert.equal(gs[0].itens.length, 2);
});
