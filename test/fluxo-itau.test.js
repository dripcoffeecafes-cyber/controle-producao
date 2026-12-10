// Importação das faturas do Itaú (modelo de 10/12/2026: fatura paga e fatura aberta, dois cartões). Dados inventados.
// O motor (importar, relatorios, chaves, rotina) é carregado como na página: scripts clássicos, um depois do outro.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const ctx = vm.createContext({ TextDecoder, console });
for (const f of ['importar', 'relatorios', 'chaves', 'rotina']) vm.runInContext(readFileSync(new URL(`../fluxo/${f}.js`, import.meta.url), 'utf8'), ctx, { filename: f + '.js' });
const R = vm.runInContext('RotinaBC', ctx), CH = vm.runInContext('ChavesBC', ctx);

const serie = iso => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 864e5); // data como o Excel guarda
// planilha no formato do Itaú: título, cartão + valor + vencimento, cabeçalho e linhas [data, loja, parcela, valor, cartão]
const planilha = ({ titulo, cartao, valor, venc, linhas }) => [
  [' '], [], [null, 'Nome', 'Fulano'], [],
  [null, titulo], [null, 'Cartão', null, null, null, null, 'Valor', null, 'Vencimento'],
  [null, cartao, null, null, null, null, valor, null, serie(venc)], [],
  [null, 'Lançamentos'],
  [null, 'Data', 'Lançamento', 'Parcelamento', 'Valor', null, 'Titularidade', 'Nome', 'Tipo do cartão', 'Número do cartão'],
  ...linhas.map(([d, loja, parc, v, num]) => [null, serie(d), loja, parc || null, v, null, 'Titular', 'Fulano', 'Físico', '****' + (num || '1111')]),
  [null, null, null, 'Subtotal  '],
];
const CONTAS = () => new Map([
  ['cartao-itau', { tipo: 'cartao', banco: 'Itaú', final: '1111', nome: 'Cartão Itaú Visa Infinite', pagaPor: 'carteira' }],
  ['cartao-itau-black', { tipo: 'cartao', banco: 'Itaú', final: '2222', nome: 'Cartão Itaú Personnalité Black', pagaPor: 'carteira' }],
  ['cartao-sicredi', { tipo: 'cartao', nome: 'Cartão Sicredi', pagaPor: 'sicredi' }],
]);
const REGRAS = { classificacao: [
  { padrao: 'LOJA BOA', conta: 'cartao-itau', tipo: 'saida', categoria: 'insumos', descricao: 'Loja Boa' },
  { padrao: '\\bADOBE\\b', tipo: 'saida', categoria: 'sistemas', descricao: 'Adobe, assinatura' },
] };
const ler = (p, contas) => R.ler('fatura.xlsx', new Uint8Array([0x50, 0x4b]), planilha(p), contas);
const importar = (p, docs, contas = CONTAS(), hoje = '2026-12-10') => {
  const arq = ler(p, contas);
  return { arq, r: R.processar(arq, { docs, contas, R: REGRAS, planos: {}, legado: null, hoje, agora: hoje + 'T12:00:00.000Z', nome: 'fatura.xlsx' }) };
};
const VISA = 'Itau Personnalite Infinite Ii Visa - final 1111', BLACK = 'Personnalite Black Mastercard - final 9999';

test('lê a fatura: situação, vencimento, pagamentos de fora e total pela soma das linhas', () => {
  const arq = ler({ titulo: 'Fatura Paga - Dezembro/2026', cartao: VISA, valor: 0, venc: '2026-12-10', linhas: [
    ['2026-11-10', 'Pagamento Boleto', '', -500], ['2026-12-05', 'Pagamento Com Saldo', '', -90],
    ['2026-11-20', 'Loja Boa', 'Parcela 1 de 3', 100], ['2026-11-21', 'Cancelamento De Compra - Loja Boa', '', -10]] }, CONTAS());
  assert.equal(arq.formato, 'fatura-itau'); assert.equal(arq.situacao, 'paga'); assert.equal(arq.venc, '2026-12-10');
  assert.equal(arq.conta, 'cartao-itau'); assert.equal(arq.total, 9000);
  assert.equal(arq.movs.map(m => m.pagamento).join(), 'true,true,false,false');
});

test('reconhece o cartão pelo nome quando o final mudou, e para se não souber qual é', () => {
  const linhas = [['2026-11-20', 'Loja Boa', '', 100, '9999']];
  assert.equal(ler({ titulo: 'Fatura Aberta - Janeiro/2027', cartao: BLACK, valor: 100, venc: '2027-01-15', linhas }, CONTAS()).conta, 'cartao-itau-black');
  // sem nome que ajude, vale o número de um cartão das linhas
  assert.equal(ler({ titulo: 'Fatura Aberta - Janeiro/2027', cartao: 'Cartão - final 9999', valor: 100, venc: '2027-01-15', linhas: [['2026-11-20', 'Loja Boa', '', 100, '2222']] }, CONTAS()).conta, 'cartao-itau-black');
  const docs = new Map(), { r } = importar({ titulo: 'Fatura Aberta - Janeiro/2027', cartao: 'Cartão - final 9999', valor: 100, venc: '2027-01-15', linhas }, docs);
  assert.match(r.imp.erro, /Não reconheci/); assert.equal(r.itens.length, 0);
});

test('várias parcelas da mesma compra na mesma fatura não projetam meses seguintes; estorno não é "já lançado"', () => {
  const docs = new Map();
  const { r } = importar({ titulo: 'Fatura Aberta - Janeiro/2027', cartao: VISA, valor: 0, venc: '2027-01-11', linhas: [
    ['2026-12-02', 'Canc Parcela Sem Juros - Loja Boa', 'Parcela 3 de 3', -50], ['2026-12-02', 'Canc Parcela Sem Juros - Loja Boa', 'Parcela 2 de 3', -50], ['2026-12-02', 'Canc Parcela Sem Juros - Loja Boa', 'Parcela 1 de 3', -50],
    ['2026-12-02', 'Loja Boa', 'Parcela 3 de 3', 50], ['2026-12-02', 'Loja Boa', 'Parcela 2 de 3', 50], ['2026-12-02', 'Loja Boa', 'Parcela 1 de 3', 50]] }, docs);
  assert.equal(r.imp.criados, 6); assert.equal(r.imp.totalPainel, 0); assert.equal(r.imp.totalArquivo, 0);
  assert.ok([...docs.values()].every(d => d.data === '2027-01-11'));
  const est = [...docs.values()].filter(d => d.tipo === 'entrada');
  assert.equal(est.length, 3); assert.ok(est.every(d => d.categoria === 'insumos' && /^Estorno, Loja Boa/.test(d.descricao)));
});

test('parcela única projeta as seguintes uma vez; a fatura do mês seguinte casa com o previsto mesmo vencendo em outro dia', () => {
  const docs = new Map();
  const dez = importar({ titulo: 'Fatura Paga - Dezembro/2026', cartao: VISA, valor: 200.02, venc: '2026-12-10', linhas: [
    ['2026-11-12', 'Loja Boa', 'Parcela 1 de 3', 100.01], ['2026-11-12', 'Loja Boa', 'Parcela 1 de 3', 100.01], ['2026-11-10', 'Pagamento Boleto', '', -300]] }, docs).r;
  assert.equal(dez.imp.criados, 2 + 4 + 1); // 2 compras iguais, 2 parcelas futuras de cada e o pagamento da fatura paga
  assert.equal(docs.get('20261210-pgit').valor, 200.02); assert.equal(docs.get('20261210-pgit').status, 'realizado');
  assert.ok([...docs.values()].filter(d => d.data === '2026-12-10').every(d => d.status === 'realizado'));
  // janeiro vence dia 11 no arquivo (dia 10 é domingo); os previstos estão no dia 10 e o valor veio 1 centavo menor
  const jan = importar({ titulo: 'Fatura Aberta - Janeiro/2027', cartao: VISA, valor: 200, venc: '2027-01-11', linhas: [
    ['2026-11-12', 'Loja Boa', 'Parcela 2 de 3', 100], ['2026-11-12', 'Loja Boa', 'Parcela 2 de 3', 100], ['2026-12-10', 'Pagamento Boleto', '', -200.02]] }, docs).r;
  assert.equal(jan.imp.vencimento, '2027-01-10'); assert.equal(jan.imp.criados, 0); assert.equal(jan.imp.alterados, 2);
  assert.equal(jan.imp.totalPainel, 20000); assert.equal(jan.imp.totalArquivo, 20000);
  assert.equal([...docs.values()].filter(d => d.conta === 'cartao-itau').length, 6);
  // o mesmo arquivo de novo: nada entra
  const de_novo = importar({ titulo: 'Fatura Aberta - Janeiro/2027', cartao: VISA, valor: 200, venc: '2027-01-11', linhas: [
    ['2026-11-12', 'Loja Boa', 'Parcela 2 de 3', 100], ['2026-11-12', 'Loja Boa', 'Parcela 2 de 3', 100], ['2026-12-10', 'Pagamento Boleto', '', -200.02]] }, docs).r;
  assert.equal(de_novo.itens.length, 0); assert.equal(de_novo.imp.novas, 0);
});

test('parcela prevista para os meses seguintes que vem antecipada muda para a fatura em que veio', () => {
  const p = (data, k) => ({ tipo: 'saida', data, valor: 30, conta: 'cartao-itau', status: 'previsto', categoria: 'insumos', descricao: `Loja Boa, parcela ${k} de 4`, dataCompra: '2026-11-17', obs: 'Parcela estimada com o valor da 1ª.' });
  const docs = new Map([['20270110-lb', p('2027-01-10', 2)], ['20270210-lb', p('2027-02-10', 3)], ['20270310-lb', p('2027-03-10', 4)]]);
  const { r } = importar({ titulo: 'Fatura Aberta - Janeiro/2027', cartao: VISA, valor: 89.97, venc: '2027-01-11', linhas: [
    ['2026-11-17', 'Loja Boa', 'Parcela 4 de 4', 29.99], ['2026-11-17', 'Loja Boa', 'Parcela 3 de 4', 29.99], ['2026-11-17', 'Loja Boa', 'Parcela 2 de 4', 29.99]] }, docs);
  assert.equal(r.imp.criados, 0); assert.equal(docs.size, 3);
  assert.ok([...docs.values()].every(d => d.data === '2027-01-10' && d.valor === 29.99 && d.chaves.length === 1));
  assert.equal(r.imp.totalPainel, 8997);
});

test('classificação: nome colado na cidade, IOF e estorno seguem a regra da loja; o outro cartão usa as regras do principal', () => {
  const docs = new Map();
  importar({ titulo: 'Fatura Aberta - Janeiro/2027', cartao: BLACK, valor: 0, venc: '2027-01-15', linhas: [
    ['2026-12-01', 'Ebn *Adobecuritibabr', '', 55], ['2026-12-01', 'Iof Internacional - Ebn *Adobecuritibabr', '', 2],
    ['2026-12-02', 'Cancelamento Parcial De Compra - Loja Boaosascobr', '', -5], ['2026-12-03', 'Loja Nova', '', 9]] }, docs);
  const por = v => [...docs.values()].find(d => d.valor === v);
  assert.equal(por(55).categoria, 'sistemas'); assert.equal(por(55).conta, 'cartao-itau-black');
  assert.equal(por(2).descricao, 'IOF internacional, Adobe, assinatura'); assert.equal(por(2).categoria, 'sistemas');
  assert.equal(por(5).tipo, 'entrada'); assert.equal(por(5).categoria, 'insumos'); assert.equal(por(5).descricao, 'Estorno, Loja Boa');
  assert.equal(por(9).categoria, 'a-classificar-saida');
});

test('crédito de contestação liga ao pedido cancelado cujo total bate, mesmo com a 1ª parcela cobrada na fatura anterior', () => {
  const docs = new Map();
  const { r } = importar({ titulo: 'Fatura Paga - Dezembro/2026', cartao: BLACK, valor: 0, venc: '2026-12-15', linhas: [
    ['2026-11-11', 'Credito Prov Contestacao', '', -300.02],
    ['2026-11-04', 'Mlp*magalu-loja Xcidadebra', 'Parcela 3 de 3', 100], ['2026-11-04', 'Mlp*magalu-loja Xcidadebra', 'Parcela 2 de 3', 100],
    ['2026-11-20', 'Openaiopenai.comus', '', 50], ['2026-11-20', 'Iof Internacional - Openaiopenai.comus', '', 1.75]] }, docs, CONTAS(), '2026-12-10');
  const por = v => [...docs.values()].find(d => d.valor === v);
  assert.equal(por(300.02).tipo, 'entrada'); assert.equal(por(300.02).categoria, 'equipamentos');
  assert.match(por(300.02).descricao, /^Estorno \(pedido cancelado\), Magalu/);
  assert.equal(por(100).categoria, 'equipamentos'); assert.equal(por(50).categoria, 'sistemas'); assert.equal(por(1.75).categoria, 'sistemas');
  assert.equal(r.analisar.filter(a => /^A classificar/.test(a)).length, 0);
});

test('fatura paga antes do vencimento (pagamento com saldo) fica paga no fluxo, sem esperar o dia do vencimento', () => {
  const docs = new Map();
  importar({ titulo: 'Fatura Paga - Dezembro/2026', cartao: BLACK, valor: 0, venc: '2026-12-15', linhas: [
    ['2026-12-05', 'Pagamento Com Saldo', '', -150], ['2026-11-20', 'Loja Boa', '', 100], ['2026-11-21', 'Loja Boa', '', 50]] }, docs, CONTAS(), '2026-12-10');
  const todos = [...docs.values()];
  assert.equal(todos.filter(d => d.status === 'previsto').length, 0);
  const pg = todos.find(d => d.tipo === 'transferencia'); assert.equal(pg.valor, 150); assert.equal(pg.contaDestino, 'cartao-itau-black');
});
