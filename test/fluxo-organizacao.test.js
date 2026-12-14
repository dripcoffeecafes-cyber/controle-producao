// Fluxo reorganizado (v104): fatura de cada cartão por mês, saldo por tipo de conta, o mês com realizado separado do previsto
// e A pagar e receber por mês. Dados inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { montarEstado, calcular, faturasDosCartoes, saldosPorGrupo, resumoDoMes, noMes, atrasadosDe } from '../fluxo/calculo.js';

const HOJE = '2026-12-10';
const contas = new Map([
  ['banco', { nome: 'Banco', tipo: 'banco', saldoInicial: 1000, dataSaldo: '2026-10-01' }],
  ['pagarme', { nome: 'Pagar.me', tipo: 'carteira', gestao: 'relatorio', saldoInicial: 0, dataSaldo: '2026-10-01' }],
  ['carteira', { nome: 'Carteira', tipo: 'caixa', saldoInicial: 0, dataSaldo: '2026-10-01' }],
  ['cartao-a', { nome: 'Cartão A', tipo: 'cartao', pagaPor: 'banco', diaVencimento: 20, saldoInicial: 0, dataSaldo: '2026-10-01' }],
  ['cartao-b', { nome: 'Cartão B', tipo: 'cartao', pagaPor: 'carteira', diaVencimento: 10, saldoInicial: 0, dataSaldo: '2026-10-01' }],
]);
const categorias = new Map([['vendas', { nome: 'Vendas', tipo: 'entrada', grupo: 'Receita', classe: 'receita' }], ['insumos', { nome: 'Insumos', tipo: 'saida', grupo: 'Custo', classe: 'custo' }]]);
const L = (tipo, data, valor, conta, extra = {}) => ({ tipo, data, valor, conta, status: 'realizado', categoria: tipo === 'entrada' ? 'vendas' : tipo === 'saida' ? 'insumos' : '', ...extra });
const docs = new Map(Object.entries({
  // novembro: fatura do cartão A paga (compra + pagamento)
  n1: L('saida', '2026-11-20', 300, 'cartao-a'),
  n2: L('transferencia', '2026-11-20', 300, 'banco', { contaDestino: 'cartao-a' }),
  n3: L('entrada', '2026-11-05', 500, 'banco'),
  // dezembro: já aconteceu
  d1: L('entrada', '2026-12-02', 800, 'banco'),
  d2: L('saida', '2026-12-03', 200, 'banco'),
  d3: L('saida', '2026-12-04', 50, 'carteira'),
  // dezembro: falta
  d4: L('saida', '2026-12-20', 400, 'cartao-a', { status: 'previsto' }),
  d5: L('saida', '2026-12-20', 100, 'cartao-a', { status: 'previsto', dataCompra: '2026-11-25' }),
  d6: L('transferencia', '2026-12-20', 480, 'banco', { contaDestino: 'cartao-a', status: 'previsto' }), // pagamento previsto diferente das compras
  d7: L('saida', '2026-12-10', 250, 'cartao-b', { status: 'previsto' }),
  d8: L('entrada', '2026-12-15', 600, 'pagarme', { status: 'previsto', chaves: ['pg|1|C|1'] }),
  d9: L('entrada', '2026-12-01', 90, 'banco', { status: 'previsto' }), // atrasado: conta em hoje
  // janeiro
  j1: L('saida', '2027-01-20', 100, 'cartao-a', { status: 'previsto' }),
  j2: L('entrada', '2027-01-20', 700, 'pagarme', { status: 'previsto' }),
  j3: L('saida', '2027-01-20', 30, 'pagarme', { status: 'previsto' }),
}));
const E = montarEstado({ contas, categorias, docs, config: { geral: { horizonteFim: '2027-06-30' } } });
const M = calcular(E, HOJE);

test('cartões: cada fatura no mês em que vence, paga ou em aberto, com o que falta pagar', () => {
  const [a, b] = faturasDosCartoes(E, HOJE);
  assert.equal(a.conta, 'cartao-a');
  assert.deepEqual(a.faturas.map(f => [f.data, f.c, f.paga]), [['2026-11-20', 30000, true], ['2026-12-20', 50000, false], ['2027-01-20', 10000, false]]);
  assert.equal(a.aVencer, 60000); assert.equal(a.nAVencer, 2);
  assert.equal(a.faturas[1].itens[0].id, 'd5', 'compras em ordem da data da compra');
  assert.equal(a.faturas[1].dif, -2000, 'pagamento previsto (480) menor que as compras (500)');
  assert.equal(a.faturas[0].dif, 0, 'fatura paga não acusa diferença');
  assert.deepEqual(b.faturas.map(f => [f.ym, f.c, f.vencida]), [['2026-12', 25000, false]]);
});

test('saldo por tipo de conta: hoje bate com o saldo de todas as contas; cartão é sempre zero', () => {
  const g = saldosPorGrupo(E, M);
  assert.equal(g.disponivel, (1000 + 500 - 300 + 800 - 200) * 100);
  assert.equal(g.carteira, -5000); assert.equal(g.cartoes, 0);
  assert.equal(g.total, M.saldoHoje);
});

test('saldo por tipo de conta no fim do mês: a fatura sai de quem paga o cartão e o total bate com o saldo do mês', () => {
  const g = saldosPorGrupo(E, M, '2026-12-31');
  // banco 1800 + atrasado 90 - fatura A 500; Pagar.me + 600; carteira -50 - fatura B 250
  assert.equal(g.disponivel, (1800 + 90 - 500 + 600) * 100);
  assert.equal(g.carteira, -30000); assert.equal(g.cartoes, 0);
  assert.equal(g.total, M.mensal.find(p => p.ym === '2026-12').c);
  assert.equal(saldosPorGrupo(E, M, '2027-01-31').total, M.mensal.find(p => p.ym === '2027-01').c);
});

test('o mês com o realizado separado do previsto: início + entradas - saídas = fim', () => {
  const d = resumoDoMes(E, M, '2026-12');
  assert.deepEqual([d.ent, d.sai, d.entP, d.saiP, d.faturasP], [80000, 25000, 69000, 75000, 75000]);
  assert.equal(d.atual, true);
  assert.equal(d.ini + d.ent + d.entP - d.sai - d.saiP, d.fim);
  assert.equal(d.ini, M.mensal.find(p => p.ym === '2026-11').c);
  const j = resumoDoMes(E, M, '2027-01');
  assert.equal(j.ini, d.fim); assert.equal(j.futuro, true); assert.deepEqual([j.ent, j.sai, j.entP, j.saiP], [0, 0, 70000, 13000]);
  const n = resumoDoMes(E, M, '2026-11');
  assert.equal(n.passado, true); assert.deepEqual([n.entP, n.saiP], [0, 0]);
});

test('a pagar e receber por mês: sem os atrasados e com a conta por relatório cortada no mês', () => {
  const dez = noMes(M, '2026-12'), jan = noMes(M, '2027-01'), at = atrasadosDe(M);
  assert.equal(at.receber, 9000); assert.equal(at.n, 1);
  assert.equal(dez.receber, 60000); assert.equal(dez.pagar, 75000);
  assert.ok(dez.linhas.every(l => l.id !== 'd9'), 'o atrasado fica só em Atrasados');
  const pj = jan.linhas.find(l => l.relatorio);
  assert.equal(pj.c, 67000); assert.equal(pj.itens.length, 2); assert.match(pj.descricao, /previsto do Clube/);
  assert.equal(jan.pagar, 10000);
  // os meses somados fecham com o total do horizonte
  let rec = at.receber, pag = at.pagar;
  for (const ym of ['2026-12', '2027-01']) { const r = noMes(M, ym); rec += r.receber; pag += r.pagar; }
  assert.equal(rec - pag, M.rr.total - M.rp.total);
});

test('fatura aberta: despesa recorrente ainda não cobrada fica separada do que o banco já mostra', () => {
  const d = new Map(Object.entries({
    a: L('saida', '2027-01-20', 200, 'cartao-a', { status: 'previsto', chaves: ['it|c|2026-12-08|-|20000|1'] }),
    b: L('saida', '2027-01-20', 55, 'cartao-a', { status: 'previsto', regra: 'adob' }),
  }));
  const E = montarEstado({ contas, categorias, docs: d, config: { geral: {} } });
  const f = faturasDosCartoes(E, HOJE).find(c => c.conta === 'cartao-a').faturas[0];
  assert.equal(f.c, 25500); assert.equal(f.aEntrar, 5500); assert.equal(f.nAEntrar, 1); assert.equal(f.nBanco, 1);
});

test('a liberar de todo o período, sem o corte do "Planejado até" (Adriano, 14/12/2026)', () => {
  const d = new Map([...docs, ['j4', L('entrada', '2027-01-08', 250, 'pagarme', { status: 'previsto', chaves: ['pg|2|C|1'] })], ['j5', L('saida', '2027-01-08', 10, 'pagarme', { status: 'previsto', chaves: ['pg|2|T|1'] })]]);
  const curto = calcular(montarEstado({ contas, categorias, docs: d, config: { geral: { horizonteFim: '2026-12-31' } } }), HOJE);
  assert.equal(curto.aLiberar.get('pagarme'), 84000); // 600 de dez + 250 − 10 de jan (j2/j3 são só previsão, ficam fora)
  assert.equal(curto.receber.find(l => l.id === 'rel:pagarme').c, 60000); // A pagar e receber segue o período escolhido
});

test('venda já feita a receber no banco entra; previsão e conta fixa não (Adriano, 14/12/2026)', () => {
  const d = new Map([...docs,
    ['v1', L('entrada', '2027-02-18', 1100, 'banco', { status: 'previsto', origem: 'integracao', fonte: 'venda-direta' })],
    ['v2', L('entrada', '2026-12-28', 200, 'banco', { status: 'previsto', origem: 'integracao', fonte: 'betalabs-pedido' })],
    ['v3', L('saida', '2026-12-28', 5, 'banco', { status: 'previsto', origem: 'integracao', fonte: 'betalabs-pedido' })],
    ['v4', L('saida', '2027-01-05', 900, 'banco', { status: 'previsto', origem: 'extrato' })],
    ['v5', L('entrada', '2027-01-05', 139, 'banco', { status: 'previsto', origem: 'integracao', fonte: 'betalabs-assinatura' })]]);
  const M2 = calcular(montarEstado({ contas, categorias, docs: d, config: { geral: { horizonteFim: '2026-12-31' } } }), HOJE);
  assert.equal(M2.aLiberar.get('banco'), 129500);
  assert.equal(M2.aLiberar.get('carteira'), undefined);
});
