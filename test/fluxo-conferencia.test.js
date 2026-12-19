// Conferência automática contra as fontes: o número da tela (cálculo do app) contra o número pronto da fonte. Dados inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { conferirNoApp, juntar, htmlConferencia, dataDoSaldo } from '../fluxo/conferencia.js';

const HOJE = '2026-12-10';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CONTAS = () => new Map([
  ['sicredi', { nome: 'Sicredi', tipo: 'banco', saldoInicial: 100, dataSaldo: '2026-10-01' }],
  ['pagarme', { nome: 'Pagar.me', tipo: 'carteira', saldoInicial: 0, dataSaldo: '2026-10-01', gestao: 'relatorio' }],
  ['mercado-pago', { nome: 'Mercado Pago', tipo: 'carteira', saldoInicial: 10, dataSaldo: '2026-10-01', gestao: 'relatorio' }],
  ['cartao-x', { nome: 'Cartão X', tipo: 'cartao', saldoInicial: 0, dataSaldo: '2026-10-01', pagaPor: 'sicredi' }],
]);
const DOCS = () => new Map([
  ['a1', { tipo: 'entrada', data: '2026-12-01', valor: 50, conta: 'sicredi', status: 'realizado', categoria: 'vendas' }],
  ['a2', { tipo: 'saida', data: '2026-12-02', valor: 20.1, conta: 'sicredi', status: 'realizado', categoria: 'luz' }],
  ['a3', { tipo: 'saida', data: '2026-12-05', valor: 7, conta: 'sicredi', status: 'realizado', categoria: 'luz' }],
  ['a4', { tipo: 'transferencia', data: '2026-12-03', valor: 30, conta: 'pagarme', contaDestino: 'sicredi', status: 'realizado' }],
  ['p1', { tipo: 'entrada', data: '2026-12-02', valor: 40, conta: 'pagarme', status: 'realizado', categoria: 'vendas' }],
  ['m1', { tipo: 'entrada', data: '2026-12-04', valor: 15, conta: 'mercado-pago', status: 'realizado', categoria: 'vendas' }],
  ['c1', { tipo: 'saida', data: '2026-12-20', valor: 100, conta: 'cartao-x', status: 'previsto', categoria: 'insumos', chaves: ['it|c|2026-11-25|-|10000|1'] }],
  ['c2', { tipo: 'entrada', data: '2026-12-20', valor: 10, conta: 'cartao-x', status: 'previsto', categoria: 'insumos', chaves: ['it|c|2026-11-26|-|-1000|1'] }],
  ['c3', { tipo: 'saida', data: '2026-12-20', valor: 55, conta: 'cartao-x', status: 'previsto', categoria: 'sistemas', regra: 'adobe' }],
]);
const rodar = (extra = {}) => conferirNoApp({ contas: CONTAS(), categorias: new Map(), docs: DOCS(), hoje: HOJE, ...extra });
const item = (l, id) => l.find(i => i.id === id);

test('saldo da conta do banco: o da tela, no dia do extrato, contra o saldo final que o banco informou', () => {
  const ok = rodar({ config: { fontes: { saldos: { sicredi: { valor: 15990, data: '2026-12-03' } } } } });
  assert.equal(item(ok, 'saldo:sicredi').tela, 15990); assert.equal(item(ok, 'saldo:sicredi').estado, 'ok');
  const ruim = rodar({ config: { fontes: { saldos: { sicredi: { valor: 16000, data: '2026-12-03' } } } } });
  assert.equal(item(ruim, 'saldo:sicredi').estado, 'difere'); assert.equal(item(ruim, 'saldo:sicredi').dif, -10);
  assert.deepEqual(rodar().map(i => i.id), ['duplicados']); // sem número da fonte só sobra a busca de dobro
});

test('Pagar.me e Mercado Pago: só depois que as rotinas automáticas rodaram', () => {
  const dados = { receb: { fontes: { pagarme: { saldo: { disponivel: 10 } } } }, mp: { extrato: { ate: '2026-12-08', saldo: 2500, itens: [{ saldo: 9999 }] } } }; // a última linha do CSV não é o saldo final
  const r = rodar(dados);
  assert.equal(item(r, 'saldo:pagarme').estado, 'ok'); assert.equal(item(r, 'saldo:mercado-pago').estado, 'ok');
  assert.equal(rodar({ ...dados, pronto: false }).filter(i => i.grupo === 'saldo').length, 0);
  assert.equal(item(rodar({ receb: { fontes: { pagarme: { saldo: { disponivel: 0 } } } } }), 'saldo:pagarme').dif, 1000);
});

test('fatura: aberta compara o que o banco já mostra; fechada compara tudo', () => {
  const f = (total, situacao) => ({ config: { fontes: { faturas: { 'cartao-x|2026-12-20': { total, situacao, em: '2026-12-09T10:00:00Z' } } } } });
  assert.equal(item(rodar(f(9000, 'aberta')), 'fatura:cartao-x|2026-12-20').estado, 'ok');
  const fechada = item(rodar(f(9000, 'fechada')), 'fatura:cartao-x|2026-12-20');
  assert.equal(fechada.estado, 'difere'); assert.equal(fechada.dif, 5500);
  assert.equal(item(rodar(f(14500, 'paga')), 'fatura:cartao-x|2026-12-20').estado, 'ok');
});

test('fatura aberta: compra lançada à mão ou orçamento no mesmo vencimento não é erro; dobro aparece e some ao vivo', () => {
  const docs = DOCS(); docs.set('mao', { tipo: 'saida', data: '2026-12-20', valor: 70, conta: 'cartao-x', status: 'previsto', categoria: 'insumos' });
  const r = conferirNoApp({ contas: CONTAS(), categorias: new Map(), docs, hoje: HOJE, config: { fontes: { faturas: { 'cartao-x|2026-12-20': { total: 9000, situacao: 'aberta', em: '2026-12-09T10:00:00Z' } } } } });
  assert.equal(item(r, 'fatura:cartao-x|2026-12-20').estado, 'ok');
  assert.equal(item(r, 'duplicados').estado, 'ok');
  docs.set('c1b', { ...docs.get('c1') });
  const d = conferirNoApp({ contas: CONTAS(), categorias: new Map(), docs, hoje: HOJE });
  assert.equal(item(d, 'duplicados').estado, 'difere'); assert.equal(item(d, 'duplicados').tela, 1);
  // o aviso diz quais são (Adriano, 16/12/2026: "não diz qual lançamento")
  const lista = item(d, 'duplicados').lista; assert.equal(lista.length, 1); assert.deepEqual(lista[0].itens.map(x => x.id), ['c1', 'c1b']);
  const html = htmlConferencia(juntar(null, d, HOJE), s => String(s).replace(/</g, '&lt;'));
  const c1 = docs.get('c1'); assert.ok(html.includes(c1.descricao || 'Lançamento')); assert.match(html, /fx-conf-dobro/); assert.match(html, /Causa provável: A mesma linha/);
  // o coletor acusou dobro às 3h; apagado o dobro, o aviso some na hora
  const doc = { feitaEm: new Date().toISOString(), itens: [{ id: 'duplicados', grupo: 'duplicados', nome: 'Lançamentos em dobro', estado: 'difere', app: 1, fonte: 0, unidade: 'n', causa: 'x' }] };
  assert.equal(juntar(doc, rodar(), HOJE).difere, 0);
});

test('assinaturas ativas: o número da tela contra a contagem da Betalabs', () => {
  assert.equal(item(rodar({ ativasTela: 61, ativasFonte: 61 }), 'assinaturas:ativas').estado, 'ok');
  assert.equal(item(rodar({ ativasTela: 59, ativasFonte: 61 }), 'assinaturas:ativas').estado, 'difere');
});

test('o cálculo da conferência não mexe nos lançamentos que a tela usa', () => {
  const docs = DOCS(), antes = JSON.stringify([...docs]);
  conferirNoApp({ contas: CONTAS(), categorias: new Map(), docs, config: { fontes: { saldos: { sicredi: { valor: 1, data: '2026-12-03' } } } }, hoje: HOJE });
  assert.equal(JSON.stringify([...docs]), antes);
});

const DOC = () => ({ feitaEm: new Date().toISOString(), itens: [
  { id: 'saldo:sicredi', grupo: 'saldo', nome: 'Sicredi', app: 15990, fonte: 15990, data: '2026-12-03', estado: 'ok', dif: 0 },
  { id: 'saldo:pagarme', grupo: 'saldo', nome: 'Pagar.me', app: 1000, fonte: 0, data: HOJE, estado: 'difere', dif: 1000, causa: 'Saque que o fluxo ainda não conhece.', pistas: [] },
  { id: 'fatura:cartao-x|2027-01-20', grupo: 'fatura', nome: 'Cartão X, fatura que vence 20/01', app: 8000, estado: 'sem-fonte', falta: 'Falta importar.' },
  { id: 'assinaturas:ativas', grupo: 'assinaturas', nome: 'Assinaturas ativas', fonte: 61, unidade: 'n', estado: 'fonte' },
] });
test('juntar: vale o mais novo; a causa vem de quem achou a diferença', () => {
  // só o coletor (Painel sem o fluxo carregado)
  const so = juntar(DOC(), [], HOJE);
  assert.equal(so.difere, 1); assert.equal(so.ok, 1); assert.equal(so.semFonte, 1); assert.equal(so.atrasada, false);
  // a tela agora bate onde o coletor acusava às 3h: fica ok
  const corrigido = juntar(DOC(), [{ id: 'saldo:pagarme', grupo: 'saldo', nome: 'Pagar.me', tela: 0, fonte: 0, data: HOJE, estado: 'ok', dif: 0 }], HOJE);
  assert.equal(corrigido.difere, 0);
  // o coletor bateu às 3h com a mesma fonte e a tela mostra outro número: o aviso diz isso
  const tela = juntar(DOC(), [{ id: 'saldo:sicredi', grupo: 'saldo', nome: 'Sicredi', tela: 15000, fonte: 15990, data: '2026-12-03', estado: 'difere', dif: -990 }], HOJE);
  const it = tela.itens.find(i => i.id === 'saldo:sicredi');
  assert.equal(it.estado, 'difere'); assert.match(it.causa, /cálculo da tela/);
  // os dois acusam: fica a causa do coletor
  const dois = juntar(DOC(), [{ id: 'saldo:pagarme', grupo: 'saldo', nome: 'Pagar.me', tela: 1000, fonte: 0, data: HOJE, estado: 'difere', dif: 1000 }], HOJE);
  assert.equal(dois.itens.find(i => i.id === 'saldo:pagarme').causa, 'Saque que o fluxo ainda não conhece.');
  // assinaturas: o coletor só traz a fonte; com a tela vira ok ou difere
  assert.equal(juntar(DOC(), [{ id: 'assinaturas:ativas', grupo: 'assinaturas', nome: 'Assinaturas ativas', tela: 60, fonte: 61, unidade: 'n', estado: 'difere', dif: -1 }], HOJE).difere, 2);
  // conferência diária parada há mais de um dia e meio
  assert.equal(juntar({ ...DOC(), feitaEm: new Date(Date.now() - 40 * 36e5).toISOString() }, [], HOJE).atrasada, true);
  assert.equal(juntar(null, [], HOJE).atrasada, true);
});

test('aviso na tela: uma linha quando tudo bate, lista com a causa quando não bate, e nada perigoso no HTML', () => {
  const ruim = htmlConferencia(juntar(DOC(), [], HOJE), esc);
  assert.match(ruim, /1 número não bate\./); assert.match(ruim, /Causa provável: Saque/); assert.match(ruim, /1 item que ainda não dá para conferir/);
  const d = DOC(); d.itens[1] = { ...d.itens[1], estado: 'ok', app: 0, dif: 0, causa: '' };
  const bom = htmlConferencia(juntar(d, [], HOJE), esc);
  assert.match(bom, /nada fora do lugar/); assert.doesNotMatch(bom, /não bate\./);
  const x = DOC(); x.itens[1].nome = '<img src=x onerror=alert(1)>';
  assert.doesNotMatch(htmlConferencia(juntar(x, [], HOJE), esc), /<img/);
  assert.equal(htmlConferencia(juntar(null, [], HOJE), esc), '');
});

// o motor de importação guarda o número pronto do banco em imp.fonte
const ctx = vm.createContext({ TextDecoder, console });
for (const f of ['importar', 'relatorios', 'chaves', 'rotina']) vm.runInContext(readFileSync(new URL(`../fluxo/${f}.js`, import.meta.url), 'utf8'), ctx, { filename: f + '.js' });
const R = vm.runInContext('RotinaBC', ctx);
const serie = iso => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 864e5);
const planilha = ({ titulo, cartao, valor, venc, linhas }) => [[' '], [], [null, 'Nome', 'Fulano'], [], [null, titulo], [null, 'Cartão', null, null, null, null, 'Valor', null, 'Vencimento'], [null, cartao, null, null, null, null, valor, null, serie(venc)], [], [null, 'Lançamentos'],
  [null, 'Data', 'Lançamento', 'Parcelamento', 'Valor', null, 'Titularidade', 'Nome', 'Tipo do cartão', 'Número do cartão'],
  ...linhas.map(([dt, loja, v]) => [null, serie(dt), loja, null, v, null, 'Titular', 'Fulano', 'Físico', '****1111'])];
const CARTOES = () => new Map([['cartao-itau', { tipo: 'cartao', banco: 'Itaú', final: '1111', nome: 'Cartão Itaú', pagaPor: 'carteira' }], ['sicredi', { tipo: 'banco', nome: 'Sicredi' }]]);
const importar = (arq, docs = new Map(), nome = 'arquivo') => R.processar(arq, { docs, contas: CARTOES(), R: { importacao: { bancos: { 748: 'sicredi' } } }, planos: {}, legado: null, hoje: HOJE, agora: HOJE + 'T12:00:00.000Z', nome });

test('importação da fatura do Itaú guarda o total do topo; paga com zero no topo guarda a soma das linhas e avisa', () => {
  const aberta = R.ler('f.xlsx', new Uint8Array([0x50, 0x4b]), planilha({ titulo: 'Fatura Aberta - Janeiro/2027', cartao: 'Visa - final 1111', valor: 150, venc: '2027-01-10', linhas: [['2026-12-01', 'LOJA A', 100], ['2026-12-02', 'LOJA B', 50]] }), CARTOES());
  const f1 = importar(aberta).imp.fonte;
  assert.deepEqual({ tipo: f1.tipo, conta: f1.conta, venc: f1.venc, total: f1.total, impresso: f1.impresso, situacao: f1.situacao }, { tipo: 'fatura', conta: 'cartao-itau', venc: '2027-01-10', total: 15000, impresso: true, situacao: 'aberta' });
  const paga = R.ler('f.xlsx', new Uint8Array([0x50, 0x4b]), planilha({ titulo: 'Fatura Paga - Dezembro/2026', cartao: 'Visa - final 1111', valor: 0, venc: '2026-12-10', linhas: [['2026-11-01', 'LOJA A', 80]] }), CARTOES());
  const f2 = importar(paga).imp.fonte;
  assert.equal(f2.total, 8000); assert.equal(f2.impresso, false); assert.equal(f2.situacao, 'paga');
});

test('importação do extrato (OFX) guarda o saldo final e a data que o banco informa', () => {
  const ofx = `OFXHEADER:100\n<OFX><BANKID>748<ACCTID>123\n<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261203<TRNAMT>50.00<FITID>20261203001<MEMO>PIX RECEBIDO</STMTTRN>\n<LEDGERBAL><BALAMT>-1040.09<DTASOF>20261207</LEDGERBAL></OFX>`;
  const arq = R.ler('extrato.ofx', new TextEncoder().encode(ofx), null, CARTOES());
  const r = importar(arq, new Map(), 'extrato.ofx');
  assert.deepEqual(JSON.parse(JSON.stringify(r.imp.fonte)), { tipo: 'saldo', conta: 'sicredi', valor: -104009, data: '2026-12-07', ate: '2026-12-03', arquivo: 'extrato.ofx' });
  // Sicredi com DTASOF no fim do período: a data vai só até o dia da importação (HOJE)
  const fim = R.ler('e.ofx', new TextEncoder().encode(ofx.replace('20261207', '20261231')), null, CARTOES());
  assert.equal(importar(fim, new Map(), 'e.ofx').imp.fonte.data, HOJE);
});

test('Sicredi com DTASOF no fim do período (31/12): o saldo vale no dia da importação, e o arquivo novo substitui o antigo', () => {
  const r = rodar({ config: { fontes: { saldos: { sicredi: { valor: 15990, data: '2026-12-31', em: '2026-12-03T18:00:00.000Z' } } } } });
  assert.equal(item(r, 'saldo:sicredi').estado, 'ok'); assert.equal(item(r, 'saldo:sicredi').data, '2026-12-03');
  // importado às 22h de Brasília (01h UTC do dia seguinte) vale no dia de Brasília
  assert.equal(dataDoSaldo({ data: '2026-12-31', em: '2026-12-04T01:00:00.000Z' }), '2026-12-03');
  assert.equal(dataDoSaldo({ data: '2026-12-02', em: '2026-12-03T18:00:00.000Z' }), '2026-12-02');
  assert.equal(dataDoSaldo({ data: '2026-12-31' }), '2026-12-31');
  // Pix de sábado (19/12) que o banco põe na segunda (21/12): o saldo vale até o último movimento do arquivo
  assert.equal(dataDoSaldo({ data: '2026-12-31', ate: '2026-12-21', em: '2026-12-19T17:36:00.000Z' }), '2026-12-21');
  // a regra de troca (fluxo.js): o guardado de 13/12 com data 31/12 não barra o arquivo de 19/12
  assert.ok(!(dataDoSaldo({ data: '2026-12-31', em: '2026-12-13T15:35:48.886Z' }) > '2026-12-19'));
});
