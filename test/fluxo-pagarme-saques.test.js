// Saques (TED) e tarifas da Pagar.me lidos pelo coletor (formato pagarme-movimentacoes) e o acerto das taxas de novembro.
// Dados inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { ajustePagarmeNov26 } from '../fluxo/conferencia.js';

const ctx = vm.createContext({ TextDecoder, console, Buffer, require: createRequire(import.meta.url) });
for (const f of ['importar', 'relatorios', 'chaves', 'rotina']) vm.runInContext(readFileSync(new URL(`../fluxo/${f}.js`, import.meta.url), 'utf8'), ctx, { filename: f + '.js' });
const R = vm.runInContext('RotinaBC', ctx), CH = vm.runInContext('ChavesBC', ctx), IMP = vm.runInContext('ImportarBC', ctx);
const limpo = x => JSON.parse(JSON.stringify(x));
const HOJE = '2026-12-10';
const CONTAS = () => new Map([['sicredi', { nome: 'Sicredi', tipo: 'banco' }], ['pagarme', { nome: 'Pagar.me', tipo: 'carteira', gestao: 'relatorio' }]]);
const REGRAS = { importacao: { bancos: { '748': 'sicredi' } } };
const DOCS = () => new Map([
  // saque antigo, que veio pelo extrato do banco (sem tarifa lançada)
  ['20261201-i002', { tipo: 'transferencia', data: '2026-12-01', valor: 500, conta: 'pagarme', contaDestino: 'sicredi', status: 'realizado', descricao: 'TED da Pagar.me para o Sicredi', extrato: { id: '24278901021', arquivo: 'extrato.ofx' } }],
  // estimativa do mês da tarifa de gateway
  ['20261209-gtwy', { tipo: 'saida', data: '2026-12-09', valor: 58, conta: 'pagarme', status: 'previsto', categoria: 'taxas-pagamento', descricao: 'Pagar.me, serviços de gateway do mês anterior (estimativa)', origem: 'regras' }],
]);
const ITENS = () => [
  { data: '2026-12-01', tipo: 'Transferência', id: '111', descricao: 'TED', saida: -50000, taxa: 0, liquido: -50000 },
  { data: '2026-12-01', tipo: 'Tarifa de transferência', id: '111-tarifa', descricao: 'Tarifa da TED', saida: -367, taxa: 0, liquido: -367 },
  { data: '2026-12-03', tipo: 'Cobrança de tarifa', id: '222', descricao: 'Serviços de gateway (01/11/2026 a 30/11/2026)', saida: -6110, taxa: 0, liquido: -6110 },
  { data: '2026-12-10', tipo: 'Transferência', id: '333', descricao: 'TED', saida: -140050, taxa: 0, liquido: -140050 },
  { data: '2026-12-10', tipo: 'Tarifa de transferência', id: '333-tarifa', descricao: 'Tarifa da TED', saida: -367, taxa: 0, liquido: -367 },
];
// como a conciliação automática do app roda uma leitura do coletor
function ler(docs, itens = ITENS()) {
  const arq = { formato: 'pagarme-movimentacoes', conta: 'pagarme', itens };
  const car = CH.carimbar(arq, new Map(docs), null).add;
  const r = R.processar(arq, { docs, contas: CONTAS(), R: REGRAS, planos: {}, legado: car.size ? { lancamentos: Object.fromEntries(car) } : null, hoje: HOJE, agora: '2026-12-10T18:00:00.000Z', nome: 'Pagar.me pelo coletor (10/12)' });
  for (const [id, ks] of car) { const b = docs.get(id); if (b) docs.set(id, { ...b, chaves: [...new Set([...(b.chaves || []), ...ks])] }); }
  return r;
}
const saldoPg = docs => { let s = 0; for (const [, d] of docs) { if (d.status !== 'realizado' || d.pulado) continue; const v = Math.round(d.valor * 100); if (d.conta === 'pagarme') s += d.tipo === 'entrada' ? v : -v; } return s; };

test('saque novo vira transferência para o Sicredi com a tarifa; saque que já veio pelo banco só ganha a tarifa; gateway dá baixa na estimativa', () => {
  const docs = DOCS(), r = ler(docs);
  assert.equal(r.imp.erro, undefined); assert.deepEqual(limpo(r.analisar), []);
  const novos = [...docs].filter(([id]) => !DOCS().has(id)).map(([, d]) => limpo(d));
  assert.deepEqual(novos.map(d => [d.data, d.tipo, d.valor, d.status, d.descricao]).sort(), [
    ['2026-12-01', 'saida', 3.67, 'realizado', 'Tarifa da TED Pagar.me para o Sicredi'],
    ['2026-12-10', 'saida', 3.67, 'realizado', 'Tarifa da TED Pagar.me para o Sicredi'],
    ['2026-12-10', 'transferencia', 1400.5, 'realizado', 'TED da Pagar.me para o Sicredi'],
  ]);
  const t = novos.find(d => d.tipo === 'transferencia'); assert.equal(t.conta, 'pagarme'); assert.equal(t.contaDestino, 'sicredi');
  const g = limpo(docs.get('20261209-gtwy'));
  assert.deepEqual([g.data, g.valor, g.status, g.descricao], ['2026-12-03', 61.1, 'realizado', 'Pagar.me, serviços de gateway (01/11/2026 a 30/11/2026)']);
  assert.equal(saldoPg(docs), -(50000 + 367 + 6110 + 140050 + 367));
});

test('ler a mesma coisa de novo não cria nem muda nada', () => {
  const docs = DOCS(); ler(docs); const antes = JSON.stringify([...docs]);
  const r = ler(docs);
  assert.equal(r.imp.novas, 0); assert.equal(r.itens.length, 0); assert.equal(JSON.stringify([...docs]), antes);
});

test('o extrato do Sicredi que chega depois reconhece o saque já lançado', () => {
  const docs = DOCS(); ler(docs);
  const p = IMP.propor({ formato: 'ofx', banco: '748', movs: [{ id: '24999999999', data: '2026-12-11', tipo: 'entrada', c: 140050, memo: 'TED RECEBIDA' }] }, { docs, R: REGRAS, hoje: '2026-12-12', contas: CONTAS() });
  assert.equal(p.itens[0].acao, 'ignorar'); assert.match(p.itens[0].nota, /Já lançado/);
});

test('sem estimativa por perto, a cobrança de tarifa vira despesa nova, uma vez', () => {
  const docs = DOCS(); docs.delete('20261209-gtwy');
  ler(docs);
  const c = [...docs.values()].filter(d => /gateway/.test(d.descricao || ''));
  assert.equal(c.length, 1); assert.deepEqual([c[0].tipo, c[0].valor, c[0].categoria, c[0].data], ['saida', 61.1, 'taxas-pagamento', '2026-12-03']);
  assert.equal(ler(docs).itens.length, 0);
});

test('acerto das taxas de novembro: só mexe no que ainda está com o valor errado, e uma vez', () => {
  const base = { tipo: 'saida', conta: 'pagarme', status: 'realizado', categoria: 'taxas-pagamento' };
  const docs = new Map([
    ['20261123-p004', { ...base, data: '2026-11-23', valor: 276.75, obs: 'x' }],
    ['20261125-p001', { ...base, data: '2026-11-25', valor: 1.19, chaves: ['pg|1|E|1', 'pg|1|C|1'] }],
    ['20261126-p001', { ...base, data: '2026-11-26', valor: 1.39 }],
    ['outro', { ...base, data: '2026-11-27', valor: 12.56 }],
  ]);
  const a = ajustePagarmeNov26({ docs, agora: 'agora' });
  assert.equal(a.itens.length, 3);
  for (const x of a.itens) docs.set(x.id, x.depois);
  assert.equal(docs.get('20261123-p004').valor, 274.17);
  assert.equal(docs.get('20261125-p001').pulado, true); assert.deepEqual(docs.get('20261125-p001').chaves, ['pg|1|E|1', 'pg|1|C|1']);
  assert.equal(docs.get('outro').valor, 12.56);
  assert.equal(ajustePagarmeNov26({ docs, agora: 'agora' }), null);
  assert.equal(ajustePagarmeNov26({ docs: new Map([['20261123-p004', { ...base, data: '2026-11-23', valor: 300 }]]), agora: 'a' }), null);
});

test('dois saques de mesmo valor em dias próximos viram dois lançamentos, na mesma leitura ou em leituras seguidas', () => {
  const T = (id, data) => [{ data, tipo: 'Transferência', id, descricao: 'TED', saida: -50000, taxa: 0, liquido: -50000 }, { data, tipo: 'Tarifa de transferência', id: id + '-tarifa', descricao: 'Tarifa da TED', saida: -367, taxa: 0, liquido: -367 }];
  const conta = docs => [[...docs.values()].filter(d => d.tipo === 'transferencia').length, [...docs.values()].filter(d => /Tarifa da TED/.test(d.descricao || '')).length];
  // o de 01/12 já veio pelo banco; chegam juntos o dele e um igual de 03/12
  const a = DOCS(); ler(a, [...T('111', '2026-12-01'), ...T('112', '2026-12-03')]);
  assert.deepEqual(conta(a), [2, 2]);
  // leituras seguidas, e dois saques iguais no mesmo dia
  const b = DOCS(); ler(b, T('111', '2026-12-01')); ler(b, [...T('111', '2026-12-01'), ...T('113', '2026-12-01')]);
  assert.deepEqual(conta(b), [2, 2]);
  assert.equal(ler(b, [...T('111', '2026-12-01'), ...T('113', '2026-12-01')]).itens.length, 0);
});

test('duas cobranças na mesma leitura: só a de gateway dá baixa na estimativa, e uma só', () => {
  const docs = DOCS();
  const r = ler(docs, [
    { data: '2026-12-02', tipo: 'Cobrança de tarifa', id: '201', descricao: 'Antifraude', saida: -900, taxa: 0, liquido: -900 },
    { data: '2026-12-03', tipo: 'Cobrança de tarifa', id: '202', descricao: 'Serviços de gateway (01/11/2026 a 30/11/2026)', saida: -6110, taxa: 0, liquido: -6110 },
    { data: '2026-12-04', tipo: 'Cobrança de tarifa', id: '203', descricao: 'Serviços de gateway (ajuste)', saida: -100, taxa: 0, liquido: -100 },
  ]);
  assert.deepEqual(limpo(r.analisar), []);
  assert.equal(docs.get('20261209-gtwy').valor, 61.1);
  assert.deepEqual([...docs.values()].filter(d => d.tipo === 'saida' && d.status === 'realizado').map(d => d.valor).sort((x, y) => x - y), [1, 9, 61.1]);
});

test('movimento anterior ao saldo inicial da conta não entra', () => {
  const docs = new Map(), contas = CONTAS(); contas.get('pagarme').dataSaldo = '2026-12-02';
  const arq = { formato: 'pagarme-movimentacoes', conta: 'pagarme', itens: ITENS() };
  R.processar(arq, { docs, contas, R: REGRAS, planos: {}, legado: null, hoje: HOJE, agora: 'a', nome: 'x' });
  assert.deepEqual([...docs.values()].map(d => d.data).sort(), ['2026-12-03', '2026-12-10', '2026-12-10']);
});
