import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../marketing-modelo.js';

const HOJE = '2026-12-17';
const cad = (ddd, numero, extra = {}) => ({ telefones: [{ ddd, numero }], ...extra });
const ass = (o) => ({ id: o.id, status: 'active', viva: true, inicio: '2026-01-10', fimEm: '', meses: 5, pagos: 3, valorMes: 100, nomePlano: 'Duo',
  pedidos: [], falhas: [], historico: [], pausas: [], cliente: { id: o.cli || o.id, nome: o.nome || 'Ana Souza' }, proxima: null, pediuCancelamento: false, ...o });

test('marca da venda: Clube, Drip (empresa ou item personalizado) e Blooming', () => {
  assert.equal(K.marcaDaVenda({ canal: 'clube' }), 'clube');
  assert.equal(K.marcaDaVenda({ canal: 'direta', empresa: 'Drip Coffee Label' }), 'drip');
  assert.equal(K.marcaDaVenda({ canal: 'direta', empresa: 'Blooming Club', itens: [{ nome: 'Café 250 g' }] }), 'blooming');
  assert.equal(K.marcaDaVenda({ canal: 'loja', itens: [{ nome: 'Drip personalizado 10x12' }] }), 'drip');
  assert.equal(K.marcaDaVenda({ canal: 'ml', itens: [{ nome: 'Caixa de Drip 100 g' }] }), 'blooming');
});

test('WhatsApp: número com DDI 55 e link com a mensagem', () => {
  assert.equal(K.numeroWhats(cad('54', '99999-1234')), '5554999991234');
  assert.equal(K.numeroWhats(cad('', '123')), '');
  assert.match(K.linkWhats('5554999991234', 'Oi, Ana!'), /^https:\/\/wa\.me\/5554999991234\?text=Oi%2C%20Ana!$/);
  assert.equal(K.linkWhats('', 'x'), '');
});

test('saúde do Clube: LTV pelo tempo de vida de quem saiu e mês perigoso', () => {
  const lista = [
    ass({ id: 1, valorMes: 100 }), ass({ id: 2, valorMes: 200 }),
    ass({ id: 3, status: 'inactive', viva: false, fimEm: '2026-06-01', pagos: 2 }),
    ass({ id: 4, status: 'inactive', viva: false, fimEm: '2026-07-01', pagos: 2 }),
    ass({ id: 5, status: 'inactive', viva: false, fimEm: '2026-08-01', pagos: 5 }),
  ];
  const s = K.saudeClube(lista, HOJE);
  assert.equal(s.ativas, 2);
  assert.equal(s.ticket, 150);
  assert.equal(s.vida, 3);
  assert.equal(s.ltv, 450);
  assert.equal(s.perigoso, 2);
  assert.equal(s.faixas[1].qtd, 2);
});

test('fila do dia: cada momento da régua, sem preço e uma vez por cliente', () => {
  const porId = new Map([['bl:10', { nome: 'Ana Souza', cadastro: cad('54', '999991234', { nascimento: '1990-12-20' }) }]]);
  const lista = [
    ass({ id: 1, cli: 10, inicio: '2026-12-14', pagos: 1, pedidos: [{ data: '2026-12-14', status: 'Paga' }] }),
    ass({ id: 2, cli: 11, nome: 'Bruno Lima', falhas: [{ data: '2026-12-12', motivo: 'Pedido negada' }] }),
    ass({ id: 3, cli: 12, nome: 'Carla', status: 'paused', historico: [{ data: '2026-10-01', status: 'paused' }] }),
    ass({ id: 4, cli: 13, nome: 'Davi', status: 'inactive', viva: false, fimEm: '2026-11-15', pagos: 4 }),
    ass({ id: 5, cli: 14, nome: 'Eva', pagos: 1, proxima: { data: '2026-12-20' } }),
    ass({ id: 6, cli: 15, nome: 'Fabi', inicio: '2026-06-14', pagos: 6 }),
  ];
  const f = K.filaClube(lista, porId, HOJE, { perigoso: 2 });
  const de = m => f.filter(x => x.momento === m).map(x => x.nome);
  assert.deepEqual(de('boasvindas'), ['Ana Souza']);
  assert.deepEqual(de('nascimento'), ['Ana Souza']);
  assert.deepEqual(de('negada'), ['Bruno Lima']);
  assert.deepEqual(de('pausada'), ['Carla']);
  assert.deepEqual(de('volta'), ['Davi']);
  assert.deepEqual(de('perigoso'), ['Eva']);
  assert.deepEqual(de('aniversario'), ['Fabi']);
  assert.equal(f.find(x => x.momento === 'boasvindas').whats, '5554999991234');
  for (const x of f) assert.doesNotMatch(x.texto, /R\$|desconto|cupom|%/i);
});

test('volta de quem saiu não entra se o cliente já tem outra assinatura viva', () => {
  const lista = [ass({ id: 1, cli: 20, status: 'inactive', viva: false, fimEm: '2026-11-15', pagos: 3 }), ass({ id: 2, cli: 20 })];
  assert.equal(K.filaClube(lista, new Map(), HOJE).filter(x => x.momento === 'volta').length, 0);
});

test('RFM: grupos e quem é melhor para o Clube; assinante vivo fica de fora', () => {
  const v = (data, valor = 80, canal = 'loja') => ({ data, valor, canal });
  const clientes = [
    { id: 'bl:1', nome: 'Ana', vendas: [v('2026-12-01'), v('2026-11-01'), v('2026-10-01')] },
    { id: 'bl:2', nome: 'Bia', vendas: [v('2026-08-01'), v('2026-07-01')] },
    { id: 'bl:3', nome: 'Caio', vendas: [v('2026-12-10')] },
    { id: 'bl:4', nome: 'Duda', vendas: [v('2025-01-01')] },
    { id: 'bl:5', nome: 'Edu', vendas: [v('2026-03-01'), v('2026-02-01')] },
    { id: 'bl:6', nome: 'Fê', assinante: true, vendas: [v('2026-12-01'), v('2026-11-01')] },
    { id: 'bl:7', nome: 'Gil', vendas: [v('2026-12-01', 100, 'clube')] },
  ];
  const r = Object.fromEntries(K.rfmLoja(clientes, HOJE).map(x => [x.nome, x]));
  assert.equal(r.Ana.segmento, 'campeoes');
  assert.equal(r.Bia.segmento, 'fieis');
  assert.equal(r.Caio.segmento, 'novos');
  assert.equal(r.Duda.segmento, 'perdidos');
  assert.equal(r.Edu.segmento, 'risco');
  assert.equal(r.Fê, undefined);
  assert.equal(r.Gil, undefined);
  assert.equal(r.Ana.candidato, true);
  assert.equal(r.Caio.candidato, false);
});

test('calendário: Páscoa e datas móveis, quando divulgar e o ano passado', () => {
  const d27 = K.datasDoAno(2027);
  assert.equal(d27.find(x => x.id === 'pascoa').data, '2027-03-28');
  assert.equal(d27.find(x => x.id === 'maes').data, '2027-05-09');
  assert.equal(d27.find(x => x.id === 'pais').data, '2027-08-08');
  const cal = K.calendario(HOJE, [{ id: 'vd-1', data: '2025-11-20', valor: 900 }, { id: 'vd-2', data: '2025-12-24', valor: 100 }]);
  const natal = cal.find(x => x.id === 'natal');
  assert.equal(natal.data, '2026-12-25');
  assert.equal(natal.situacao, 'agora');
  assert.equal(natal.anoPassado.pedidos, 2);
  assert.equal(cal.find(x => x.id === 'mulher').situacao, 'depois');
  assert.ok(cal.every(x => x.data >= HOJE));
});

test('recompra: quem faz um ano de compra nos próximos 60 dias e não comprou de novo', () => {
  const vs = [
    { id: 'vd-1', data: '2026-01-20', valor: 1200, canal: 'direta', nomeInformado: 'Clínica Sorriso', itens: [{ nome: 'Drips logo' }] },
    { id: 'vd-2', data: '2026-01-10', valor: 500, canal: 'direta', nomeInformado: 'Escola Alfa' },
    { id: 'vd-3', data: '2026-12-01', valor: 500, canal: 'direta', nomeInformado: 'Escola Alfa' },
    { id: 'vd-4', data: '2025-06-01', valor: 300, canal: 'direta', nomeInformado: 'Antiga' },
  ];
  const r = K.recompraDrip(vs, new Map(), HOJE);
  assert.deepEqual(r.map(x => x.nome), ['Clínica Sorriso']);
  assert.equal(r[0].umAno, '2027-01-20');
  assert.doesNotMatch(r[0].texto, /R\$|desconto/i);
});
