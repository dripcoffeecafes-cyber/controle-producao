// Venda do Mercado Livre devolvida com reclamação e previsto com vendas que passam a liberar em dias diferentes (v132).
// Valores reais de 16/12/2026, ids inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const ctx = vm.createContext({ TextDecoder, console, Buffer, require: createRequire(import.meta.url) });
for (const f of ['importar', 'relatorios', 'chaves', 'rotina']) vm.runInContext(readFileSync(new URL(`../fluxo/${f}.js`, import.meta.url), 'utf8'), ctx, { filename: f + '.js' });
const R = vm.runInContext('RotinaBC', ctx), CH = vm.runInContext('ChavesBC', ctx);
const limpo = x => JSON.parse(JSON.stringify(x));
const HOJE = '2026-12-16', AGORA = '2026-12-16T15:00:00.000Z';
const CONTAS = () => new Map([['mercado-pago', { nome: 'Mercado Pago', tipo: 'carteira', saldoInicial: 0, dataSaldo: '2026-10-01' }], ['sicredi', { nome: 'Sicredi', tipo: 'banco' }]]);
const DEV = '100000007148', A = '100000004910', B = '100000005585', C2 = '100000001482', X = '100000001835', Y = '100000009590';
const prev = (data, ids, bruto, tarifa, rot) => {
  const dia = rot.replace(/-/g, ''), ex = { arquivo: 'Mercado Pago pelo coletor', em: '2026-12-14T12:00:00Z', id: 'mp-' + rot + '-' + ids.join('+') };
  return [
    [dia + '-mpvd', { tipo: 'entrada', data, conta: 'mercado-pago', categoria: 'vendas-mercado-livre', contraparte: 'Mercado Livre', valor: bruto, status: 'previsto', origem: 'extrato', descricao: `Vendas Mercado Livre liberadas em ${rot.slice(8)}/${rot.slice(5, 7)} (${ids.length})`, obs: 'Relatório de conciliação por liberação (x). Valor bruto das vendas: ' + ids.map(i => i + ' venda 07/12 R$ 179,55').join('; ') + '.', chaves: ids.map(i => 'mpl|' + i), extrato: ex }],
    [dia + '-mptx', { tipo: 'saida', data, conta: 'mercado-pago', categoria: 'taxas-pagamento', contraparte: 'Mercado Livre', valor: tarifa, status: 'previsto', origem: 'extrato', descricao: 'Tarifas Mercado Livre da liberação de ' + rot.slice(8), extrato: ex }],
  ];
};
const DOCS = () => new Map([
  ...prev('2027-01-11', [DEV], 179.55, 55.86, '2027-01-11'),
  ...prev('2026-12-21', [A, B, C2], 359.10, 111.72, '2027-01-05'),
  ...prev('2027-01-09', [X, Y], 359.10, 111.72, '2027-01-09'),
  // o que a leitura de 16/12 13h33 lançou antes desta versão: as duas retenções, em A classificar, com a mesma chave
  ['20261215-mp01', { tipo: 'saida', data: '2026-12-15', conta: 'mercado-pago', categoria: 'a-classificar-saida', valor: 55.86, status: 'realizado', origem: 'extrato', descricao: 'Reclamação (mediation)', chaves: ['mpl|' + DEV + '-mediation'], extrato: { id: DEV + '-mediation' } }],
  ['20261215-mp02', { tipo: 'saida', data: '2026-12-15', conta: 'mercado-pago', categoria: 'a-classificar-saida', valor: 123.69, status: 'realizado', origem: 'extrato', descricao: 'Reclamação (mediation)', chaves: ['mpl|' + DEV + '-mediation'], extrato: { id: DEV + '-mediation' } }],
]);
const lib = (id, liberacao, bruto, liquido) => ({ liberacao, pagamentoId: id, operacao: '', dataVenda: '2026-12-07', status: 'approved', liberado: false, canal: 'mercadolivre', metodo: 'account_money', bruto, tarifas: bruto - liquido, liquido, estornado: 0 });
const LEITURA = (segunda = '-mediation-2') => ({
  liberacoes: [lib(A, '2026-12-20', 17955, 12369), lib(B, '2026-12-21', 10586, 5000), lib(C2, '2026-12-21', 7369, 7369), lib(X, '2026-12-23', 17955, 12369), lib(Y, '2027-01-09', 17955, 12369)],
  compras: [], canceladas: [{ pagamentoId: DEV, dataVenda: '2026-12-13', status: 'refunded', bruto: 17955 }],
  extrato: { ate: '2026-12-15', saldo: 0, itens: [
    { data: '2026-12-15', tipo: 'Devolução (refund)', id: DEV + '-refund', liquido: 5586 },
    { data: '2026-12-15', tipo: 'Reclamação (mediation)', id: DEV + '-mediation', liquido: -5586 },
    { data: '2026-12-15', tipo: 'Liberação de venda (payment)', id: DEV, liquido: 12369 },
    { data: '2026-12-15', tipo: 'Reclamação (mediation)', id: DEV + segunda, liquido: -12369 },
  ] },
});
// como conciliarAuto (fluxo.js) roda uma leitura do coletor
function ler(docs, d = LEITURA()) {
  const a = CH.acertarMP(d, docs, { hoje: HOJE, agora: AGORA }), analisar = [];
  const arqs = [{ formato: 'mp-liberacao', conta: 'mercado-pago', itens: d.liberacoes.filter(r => r.liberado || r.liberacao > HOJE) },
    { formato: 'mp-conta', conta: 'mercado-pago', itens: d.extrato.itens, saldo: d.extrato.saldo, hoje: d.extrato.ate }];
  let saldo = null;
  for (const arq of arqs) {
    const car = CH.carimbar(arq, new Map(docs), null).add;
    const r = R.processar(arq, { docs, contas: CONTAS(), R: {}, planos: {}, legado: car.size ? { lancamentos: Object.fromEntries(car) } : null, devolvidas: a.devolvidas, hoje: arq.hoje || HOJE, agora: AGORA, nome: 'Mercado Pago pelo coletor (16/12)' });
    for (const [id, ks] of car) { const b = docs.get(id); if (b) docs.set(id, { ...b, chaves: [...new Set([...(b.chaves || []), ...ks])] }); }
    analisar.push(...r.analisar); if (r.imp.saldoArquivo != null) saldo = [r.imp.saldoPainel, r.imp.saldoArquivo];
  }
  return { analisar, saldo, acertos: a.itens.length };
}
const vale = d => d && d.pulado !== true && d.conta === 'mercado-pago';
const efeito = d => (d.tipo === 'entrada' ? 1 : -1) * Math.round(d.valor * 100);
const saldoMP = docs => [...docs.values()].filter(d => vale(d) && d.status === 'realizado').reduce((s, d) => s + efeito(d), 0);
const aLiberar = docs => [...docs.values()].filter(d => vale(d) && d.status === 'previsto').reduce((s, d) => s + efeito(d), 0);
const porDia = docs => { const m = {}; for (const d of docs.values()) if (vale(d) && d.status === 'previsto') m[d.data] = (m[d.data] || 0) + efeito(d); return m; };

test('venda devolvida: sai do a liberar, o vai-e-volta fica fora do saldo e nada vai para A classificar', () => {
  const docs = DOCS(), r = ler(docs);
  assert.equal(saldoMP(docs), 0, 'saldo igual ao do Mercado Pago (R$ 0,00)');
  assert.deepEqual(r.saldo, [0, 0]);
  assert.equal(aLiberar(docs), 49476, 'a liberar = só as vendas não devolvidas (247,38 + 247,38)');
  assert.deepEqual(limpo(r.analisar), []);
  const p = docs.get('20270111-mpvd'), t = docs.get('20270111-mptx');
  assert.equal(p.pulado, true); assert.equal(t.pulado, true); assert.ok(p.chaves.includes('mpl|' + DEV));
  for (const id of ['20261215-mp01', '20261215-mp02']) { const x = docs.get(id); assert.equal(x.pulado, true); assert.equal(x.categoria, 'devolucoes'); }
  const novos = [...docs].filter(([id]) => !DOCS().has(id) && docs.get(id).categoria === 'devolucoes').map(([, d]) => [d.tipo, d.valor, d.pulado]);
  assert.deepEqual(novos, [['entrada', 55.86, true]], 'a tarifa devolvida entra como devolução fora do saldo; a 2ª retenção liga ao lançamento que já existia');
});

test('previsto agrupado se separa pelo dia em que cada venda libera', () => {
  const docs = DOCS(); ler(docs);
  assert.deepEqual(porDia(docs), { '2026-12-20': 12369, '2026-12-21': 12369, '2026-12-23': 12369, '2027-01-09': 12369 });
  const g = docs.get('20270105-mpvd'); assert.equal(g.valor, 179.55); assert.equal(g.descricao, 'Vendas Mercado Livre liberadas em 05/01 (2)');
  assert.ok(!g.obs.includes(A)); assert.equal(g.extrato.id, 'mp-2027-01-05-' + B + '+' + C2);
  assert.equal(docs.get('20270105-mptx').valor, 55.86);
});

test('ler a mesma coisa de novo não muda nada', () => {
  const docs = DOCS(); ler(docs); const antes = JSON.stringify([...docs]);
  const r = ler(docs);
  assert.equal(r.acertos, 0); assert.deepEqual(limpo(r.analisar), []); assert.equal(JSON.stringify([...docs]), antes);
});

test('venda devolvida depois de entrar no saldo: a devolução é saída de verdade', () => {
  const docs = new Map([['20261201-mpvd', { tipo: 'entrada', data: '2026-12-01', conta: 'mercado-pago', categoria: 'vendas-mercado-livre', valor: 179.55, status: 'realizado', origem: 'extrato', descricao: 'Vendas Mercado Livre liberadas em 01/12 (1)', chaves: ['mpl|' + DEV], extrato: { id: 'mp-2026-12-01-' + DEV } }]]);
  const d = { liberacoes: [], compras: [], canceladas: [{ pagamentoId: DEV, dataVenda: '2026-11-25', status: 'refunded', bruto: 17955 }], extrato: { ate: '2026-12-15', saldo: 0, itens: [{ data: '2026-12-15', tipo: 'Devolução (refund)', id: DEV + '-refund', liquido: -17955 }] } };
  const r = ler(docs, d);
  const dev = [...docs.values()].find(x => x.categoria === 'devolucoes');
  assert.deepEqual([dev.tipo, dev.valor, dev.pulado], ['saida', 179.55, undefined]);
  assert.deepEqual(r.saldo, [0, 0]);
});
