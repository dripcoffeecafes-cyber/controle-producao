// Saldo das contas e resultado do mês: transferência não é receita nem despesa, previsto não mexe no saldo de hoje.
import test from 'node:test';
import assert from 'node:assert/strict';
import { montarEstado, calcular, resultadoMes } from '../fluxo/calculo.js';
import { coletaAtrasada, idLancamentoNovo } from '../fluxo.js';

const contas = new Map([
  ['sicredi', { nome: 'Sicredi', tipo: 'corrente', saldoInicial: 1000, dataSaldo: '2026-11-30' }],
  ['pagarme', { nome: 'Pagar.me', tipo: 'recebiveis', saldoInicial: 0, dataSaldo: '2026-11-30' }],
]);
const categorias = new Map([['vendas-avulsas', { nome: 'Vendas avulsas', tipo: 'entrada' }], ['cafe', { nome: 'Café', tipo: 'saida' }]]);
const docs = new Map([
  ['20261202-n001', { tipo: 'entrada', categoria: 'vendas-avulsas', conta: 'pagarme', valor: 500, data: '2026-12-02', status: 'realizado' }],
  ['20261203-n001', { tipo: 'saida', categoria: 'cafe', conta: 'sicredi', valor: 200, data: '2026-12-03', status: 'realizado' }],
  ['20261204-n001', { tipo: 'transferencia', conta: 'pagarme', contaDestino: 'sicredi', valor: 400, data: '2026-12-04', status: 'realizado' }],
  ['20261220-n001', { tipo: 'saida', categoria: 'cafe', conta: 'sicredi', valor: 100, data: '2026-12-20', status: 'previsto' }],
]);

test('saldo de hoje: entra, sai e transfere entre contas; o previsto ainda não conta', () => {
  const M = calcular(montarEstado({ contas, categorias, docs, config: { geral: { horizonteFim: '2027-01-31' } } }), '2026-12-09');
  assert.equal(M.saldos.get('sicredi'), 120000); // 1.000 - 200 + 400, em centavos
  assert.equal(M.saldos.get('pagarme'), 10000);  // 500 - 400
});

test('mês: transferência fica fora de entradas e saídas; realizado e previsto separados', () => {
  const M = calcular(montarEstado({ contas, categorias, docs, config: { geral: { horizonteFim: '2027-01-31' } } }), '2026-12-09');
  const r = resultadoMes(M, '2026-12');
  assert.equal(r.ent, 50000);
  assert.equal(r.sai, 20000);
  assert.equal(r.saiP, 10000);
  assert.equal(r.entP, 0);
});

test('coleta atrasada: 5 horas de dia, 9 horas de noite e de manhã cedo (horário de Brasília)', () => {
  const t = (ultima, agora) => coletaAtrasada(ultima, new Date(agora));
  assert.equal(t('2026-12-09T13:17:00Z', '2026-12-09T15:30:00Z'), false); // 12h30, coleta de 10h17
  assert.equal(t('2026-12-09T10:17:00Z', '2026-12-09T15:30:00Z'), true);  // 12h30, última às 7h17
  assert.equal(t('2026-12-09T00:17:00Z', '2026-12-09T06:10:00Z'), false); // 3h10, última às 21h17: normal
  assert.equal(t('2026-12-08T20:17:00Z', '2026-12-09T06:10:00Z'), true);  // quase 10 horas
  assert.equal(coletaAtrasada('', new Date()), false);
});

test('lançamento à mão: dois aparelhos com a mesma foto do banco não tiram o mesmo código, e a ordem do dia segue', () => {
  const banco = ['20261209-n001', '20261209-n002abc', '20261208-n001'];
  for (let i = 0; i < 300; i++) {
    const a = idLancamentoNovo('2026-12-09', banco), b = idLancamentoNovo('2026-12-09', banco);
    assert.match(a, /^20261209-n003[a-z0-9]{3}$/);
    assert.notEqual(a, b);
  }
  const fixo = idLancamentoNovo('2026-12-10', banco, () => 'zzz');
  assert.equal(fixo, '20261210-n001zzz');
});

// Caso real de 09/12/2026: a linha "Pagar.me: a liberar" juntava o que a Pagar.me ia liberar com 13 meses de assinaturas
// previstas, e entrava inteira no "a receber em 7 dias" (R$ 106.217,21 no lugar de R$ 1.477,35).
test('a receber em 7 dias: só o que vence no prazo; previsão de meses à frente e atrasados ficam fora', async () => {
  const { vencendoAte, atrasadosDe } = await import('../fluxo/calculo.js');
  const cs = new Map([
    ['sicredi', { nome: 'Sicredi', tipo: 'banco', saldoInicial: 0, dataSaldo: '2026-10-01' }],
    ['pagarme', { nome: 'Pagar.me', tipo: 'carteira', gestao: 'relatorio', saldoInicial: 0, dataSaldo: '2026-10-01' }],
  ]);
  const cat = new Map([['assinaturas', { nome: 'Assinaturas', tipo: 'entrada' }], ['taxas-pagamento', { nome: 'Taxas', tipo: 'saida' }], ['vendas-b2b', { nome: 'B2B', tipo: 'entrada' }]]);
  const d = new Map([
    // Pagar.me, já vendido: libera em 15/12 (dentro dos 7 dias) e em 05/01 (fora)
    ['20261215-p001', { tipo: 'entrada', categoria: 'assinaturas', conta: 'pagarme', valor: 500.8, data: '2026-12-15', status: 'previsto', origem: 'extrato', chaves: ['pg|1|C|1'] }],
    ['20261215-p002', { tipo: 'saida', categoria: 'taxas-pagamento', conta: 'pagarme', valor: 29.45, data: '2026-12-15', status: 'previsto', origem: 'extrato' }],
    ['20270105-p001', { tipo: 'entrada', categoria: 'assinaturas', conta: 'pagarme', valor: 7755.8, data: '2027-01-05', status: 'previsto', origem: 'extrato', chaves: ['pg|2|C|1'] }],
    // Pagar.me, só previsão das regras: assinaturas dos próximos meses
    ['20270120-asct', { tipo: 'entrada', categoria: 'assinaturas', conta: 'pagarme', valor: 7820.11, orcamento: 7820.11, data: '2027-01-20', status: 'previsto', origem: 'regras', regra: 'asct' }],
    ['20270220-asct', { tipo: 'entrada', categoria: 'assinaturas', conta: 'pagarme', valor: 7820.11, orcamento: 7820.11, data: '2027-02-20', status: 'previsto', origem: 'regras', regra: 'asct' }],
    // boleto de pedido da Betalabs na Pagar.me, vencido ontem
    ['int-bl-729', { tipo: 'entrada', categoria: 'vendas-b2b', conta: 'pagarme', valor: 435, data: '2026-12-08', status: 'previsto', origem: 'integracao', fonte: 'betalabs-pedido' }],
    // Sicredi: um a receber atrasado e um para daqui a 3 dias
    ['int-bl-666', { tipo: 'entrada', categoria: 'vendas-b2b', conta: 'sicredi', valor: 2065, data: '2026-12-03', status: 'previsto' }],
    ['20261212-n001', { tipo: 'entrada', categoria: 'vendas-b2b', conta: 'sicredi', valor: 1006, data: '2026-12-12', status: 'previsto' }],
  ]);
  const M = calcular(montarEstado({ contas: cs, categorias: cat, docs: d, config: { geral: { horizonteFim: '2027-12-31' } } }), '2026-12-09');
  // A pagar e receber: o já vendido e a previsão em linhas separadas
  const linha = id => M.receber.find(l => l.id === id);
  assert.equal(linha('rel:pagarme').descricao, 'Pagar.me: a liberar');
  assert.equal(linha('rel:pagarme').c, 50080 - 2945 + 775580 + 43500);
  assert.equal(linha('rel:pagarme|previsto').descricao, 'Pagar.me: previsto dos próximos meses');
  assert.equal(linha('rel:pagarme|previsto').c, 2 * 782011);
  // 7 dias: o que libera em 15/12 (líquido da taxa) e o do Sicredi de 12/12; nada da previsão, nada atrasado
  const p7 = vencendoAte(M, '2026-12-16');
  assert.equal(p7.receber, 50080 - 2945 + 100600);
  assert.equal(p7.pagar, 0);
  assert.deepEqual(p7.linhas.map(l => l.id), ['20261212-n001', 'rel:pagarme#prazo']);
  assert.deepEqual(p7.linhas[1].itens.map(i => i.id).sort(), ['20261215-p001', '20261215-p002']);
  // atrasados: o do Sicredi e o boleto parado na Pagar.me, em reais
  const at = atrasadosDe(M);
  assert.equal(at.receber, 206500 + 43500);
  assert.equal(at.n, 2);
  assert.equal(at.linhas.find(l => l.parcial).descricao, 'Pagar.me: passou da data, aguardando');
});

// Ajuste pedido pelo Adriano em 09/12/2026: receita prevista só do Clube pede despesa prevista só do Clube e das fixas.
test('ajuste do projetado de 09/12: permuta e BNI saem do mês que vem em diante, Vivo a 45 e anúncios a 200', async () => {
  const { ajusteProjetado1209 } = await import('../fluxo/projetado.js');
  const R = { parametros: { orcamentoAnuncios: 500 }, fixas: [
    { sufixo: 'sprk', tipo: 'saida', valor: 198, dia: 5 }, { sufixo: 'lead', tipo: 'saida', valor: 281.67, dia: 10 },
    { sufixo: 'vivo', tipo: 'saida', valor: 155, dia: 10 }, { sufixo: 'ctbl', tipo: 'saida', valor: 557, dia: 5 }] };
  const p = (regra, data, valor, mais = {}) => ({ tipo: 'saida', status: 'previsto', origem: 'regras', regra, data, valor, ...mais });
  const docs = new Map([
    ['20261205-sprk', p('sprk', '2026-12-05', 198)], ['20270105-sprk', p('sprk', '2027-01-05', 198)],
    ['20261210-lead', p('lead', '2026-12-10', 281.67)], ['20270110-lead', p('lead', '2027-01-10', 281.67)],
    ['20261210-vivo', p('vivo', '2026-12-10', 155)], ['20270110-vivo', p('vivo', '2027-01-10', 155)],
    ['20261220-fbor', p('fbor', '2026-12-20', 380, { orcamento: 500 })], ['20270120-fbor', p('fbor', '2027-01-20', 500, { orcamento: 500 })],
    ['20261203-fb', { tipo: 'saida', status: 'realizado', data: '2026-12-03', valor: 120, orcamentoDe: '20261220-fbor' }],
    ['20270110-b72', p('b72', '2027-01-10', 198, { tipo: 'entrada', conta: 'carteira', serieBL: true })],
    ['20270105-b84', p('b84', '2027-01-05', 139, { tipo: 'entrada', conta: 'sicredi', serieBL: true })],
    ['20270105-ctbl', p('ctbl', '2027-01-05', 557)],
  ]);
  const a = ajusteProjetado1209({ docs, R, A: {}, S2: {}, hoje: '2026-12-09', agora: '2026-12-09T20:00:00Z', por: 'teste' });
  const dep = id => a.itens.find(x => x.id === id)?.depois;
  // dezembro fica como está; de janeiro em diante a permuta (saída e entrada) e a BNI viram lápide, com Voltar
  assert.equal(dep('20261205-sprk'), undefined); assert.equal(dep('20261210-lead'), undefined);
  for (const id of ['20270105-sprk', '20270110-lead', '20270110-b72']) { assert.equal(dep(id).valor, 0); assert.ok(dep(id).excluido); }
  assert.equal(dep('20270105-b84'), undefined); assert.equal(dep('20270105-ctbl'), undefined);
  // valores novos já neste mês; o orçamento de anúncios desconta o que já foi cobrado
  assert.equal(dep('20261210-vivo').valor, 45); assert.equal(dep('20270110-vivo').valor, 45);
  assert.equal(dep('20261220-fbor').orcamento, 200); assert.equal(dep('20261220-fbor').valor, 80); assert.equal(dep('20270120-fbor').valor, 200);
  const N = a.config.find(c => c.id === 'regras').depois, fx = s => N.fixas.find(f => f.sufixo === s);
  assert.equal(fx('sprk').ate, '2026-12'); assert.equal(fx('lead').ate, '2026-12'); assert.equal(fx('vivo').valor, 45); assert.equal(fx('ctbl').ate, undefined);
  assert.equal(N.parametros.orcamentoAnuncios, 200);
  assert.equal(a.config.find(c => c.id === 'revisao-assinaturas').depois['72'].ate, '2026-12');
  assert.deepEqual(Object.keys(a.config.find(c => c.id === 'revisao-series').depois.excluidas).sort(), ['r|b72', 'r|lead', 'r|sprk']);
  // rodar de novo sobre as regras já ajustadas não muda nada
  assert.equal(ajusteProjetado1209({ docs, R: N, A: {}, S2: {}, hoje: '2026-12-09', agora: 'x' }), null);
});

// Adriano, 09/12/2026: "o que é via api eu não preciso conferir, isso só me dá trabalho desnecessario".
test('Revisar previstos: o que vem das integrações não pede conferência; o que é manual ou de regra pede', async () => {
  const { situacao, viaApi } = await import('../fluxo/revisao.js');
  for (const kind of ['pedido', 'assmes', 'bl', 'agregada', 'rel', 'venda', 'orc', 'fatura', 'pgfatura']) { assert.equal(viaApi({ kind }), true); assert.equal(situacao({ kind, key: 'k' }, {}), 'api'); }
  for (const kind of ['fixa', 'offline', 'rep', 'par', 'manual', 'painel', 'importado']) { assert.equal(viaApi({ kind }), false); assert.equal(situacao({ kind, key: 'k' }, {}), 'conferir'); }
});

// Adriano, 09/12/2026: "todas as assinaturas hoje são gerenciadas pelo api da beta, então todos os lançamentos manuais
// assinaturas previstas você pode apagar". A receita não pode sumir: encerrada a regra por fora, a Betalabs assume.
test('assinatura paga por fora que está na Betalabs: encerrada a regra, o previsto passa a vir da Betalabs pelo mesmo valor', async () => {
  const { readFileSync } = await import('node:fs');
  const G = new Function(readFileSync(new URL('../fluxo/motor.js', import.meta.url), 'utf8') + '\nreturn RegrasBC;')();
  const { ajusteProjetado1209b } = await import('../fluxo/projetado.js');
  const B = { lista: [{ id: 118, cliente: 'Ricardo de Oliveira', plano: 'Duo', forma: 'pix', valorC: 13900 }], avisos: [] };
  const R = { mesesAFrente: 2, series: {}, parametros: { orcamentoAnuncios: 200 }, fixas: [{ sufixo: 'sprk', tipo: 'saida', valor: 198, dia: 5, ate: '2026-12' }],
    offline: [{ sufixo: 'pric', cliente: 'Ricardo de Oliveira', plano: 'Clube Duo', conta: 'sicredi', dia: 5, forma: 'pix', desde: '2026-11' }, { sufixo: 'coc1', cliente: 'COC Medicina', plano: 'Clube Business', conta: 'carteira', dia: 10, forma: 'dinheiro', desde: '2026-11' }] };
  const planos = { precos: { 'Clube Duo': 139, 'Clube Business': 229 }, gramasCafe: { 'Clube Duo': 500, 'Clube Business': 1000 } };
  const ids = p => [...p.desejado.keys()].filter(id => /-(pric|b118|coc1)$/.test(id)).sort();
  const antes = G.planejar(new Map(), R, planos, '2026-12-09', B);
  assert.deepEqual(ids(antes), ['20270105-pric', '20270110-coc1', '20270205-pric', '20270210-coc1']);
  // o ajuste: a regra por fora que está na Betalabs para em dezembro; a COC (fora da Betalabs) fica; sobras da Spark e dos anúncios
  const docs = new Map([
    ['20270105-pric', { tipo: 'entrada', status: 'previsto', origem: 'regras', regra: 'pric', data: '2027-01-05', valor: 139 }],
    ['20261205-pric', { tipo: 'entrada', status: 'previsto', origem: 'regras', regra: 'pric', data: '2026-12-05', valor: 139 }],
    ['20270110-coc1', { tipo: 'entrada', status: 'previsto', origem: 'chat', data: '2027-01-10', valor: 229 }],
    ['20261205-sprk', { tipo: 'saida', status: 'previsto', origem: 'chat', data: '2026-12-05', valor: 198 }],
    ['20270105-sprk', { tipo: 'saida', status: 'previsto', origem: 'chat', data: '2027-01-05', valor: 198 }],
    ['20261220-fbor', { tipo: 'saida', status: 'previsto', origem: 'chat', data: '2026-12-20', valor: 368.56, orcamento: 500 }],
    ['20261203-fb', { tipo: 'saida', status: 'realizado', data: '2026-12-03', valor: 131.44, orcamentoDe: '20261220-fbor' }],
  ]);
  assert.equal(ajusteProjetado1209b({ docs, R: { ...R, fixas: [] }, hoje: '2026-12-09', agora: 'x', temBL: false, offline: ['pric'] })?.config.length ?? 0, 0); // sem a Betalabs carregada não mexe nas assinaturas
  const a = ajusteProjetado1209b({ docs, R, S2: {}, hoje: '2026-12-09', agora: '2026-12-09T21:00:00Z', por: 'teste', temBL: true, offline: ['pric', 'pgab'] });
  const dep = id => a.itens.find(x => x.id === id)?.depois;
  assert.equal(dep('20270105-pric').valor, 0); assert.ok(dep('20270105-pric').excluido); assert.equal(dep('20261205-pric'), undefined);
  assert.equal(dep('20270110-coc1'), undefined);
  assert.equal(dep('20270105-sprk').valor, 0); assert.equal(dep('20261205-sprk'), undefined);
  assert.equal(dep('20261220-fbor').orcamento, 200); assert.equal(dep('20261220-fbor').valor, 68.56);
  const N = a.config.find(c => c.id === 'regras').depois;
  assert.equal(N.offline.find(o => o.sufixo === 'pric').ate, '2026-12'); assert.equal(N.offline.find(o => o.sufixo === 'coc1').ate, undefined);
  assert.ok(a.config.find(c => c.id === 'revisao-series').depois.excluidas['r|pric'].parte);
  // depois do ajuste: a mesma assinatura, pelo mesmo valor, agora vinda da Betalabs; a COC continua
  const depois = G.planejar(new Map(), N, planos, '2026-12-09', B);
  assert.deepEqual(ids(depois), ['20270105-b118', '20270110-coc1', '20270205-b118', '20270210-coc1']);
  assert.equal(depois.desejado.get('20270105-b118').valor, 139); assert.equal(depois.desejado.get('20270105-b118').conta, 'sicredi');
});

test('Revisar previstos: a soma das assinaturas no cartão que veio do painel antigo é a mesma das regras (automática)', async () => {
  const { grupoDe, viaApi } = await import('../fluxo/revisao.js');
  const g = grupoDe('20270120-asct', { origem: 'chat', regra: 'asct', tipo: 'entrada', conta: 'pagarme' }, {});
  assert.deepEqual(g, { key: 'r|asct', kind: 'agregada', regra: 'asct' }); assert.equal(viaApi(g), true);
  assert.equal(grupoDe('20270210-asbl', { origem: 'chat', tipo: 'entrada' }, {}).kind, 'agregada');
  assert.equal(grupoDe('20270120-asct', { origem: 'regras', regra: 'asct' }, {}).key, 'r|asct');
  // o resto do painel antigo continua igual: COC e contas fixas antigas pedem conferência
  assert.equal(grupoDe('20270110-coc1', { origem: 'chat', tipo: 'entrada', conta: 'carteira' }, {}).kind, 'painel');
  assert.equal(grupoDe('20270105-ctbl', { origem: 'chat', tipo: 'saida', conta: 'sicredi' }, {}).kind, 'painel');
});

test('revisar previstos (v99): despesa automática não pede conferência', async () => {
  const { grupoDe, viaApi, agrupar, situacao } = await import('../fluxo/revisao.js');
  const { normLanc } = await import('../fluxo/calculo.js');
  const R = { fixas: [{ sufixo: 'ctbl' }] }, op = { R, cartao: c => c.startsWith('cartao') };
  // orçamento e conta fixa que nasceram no painel antigo: valem pelo fim do código
  assert.deepEqual(grupoDe('20270102-cafo', { origem: 'chat', regra: 'cafo', tipo: 'saida', conta: 'sicredi' }, op), { key: 'r|cafo', kind: 'orc', regra: 'cafo' });
  assert.equal(grupoDe('20261220-das1', { origem: 'chat', tipo: 'saida' }, op).kind, 'orc');
  assert.deepEqual(grupoDe('20270105-ctbl', { origem: 'chat', tipo: 'saida', conta: 'sicredi' }, op), { key: 'r|ctbl', kind: 'fixa', regra: 'ctbl' });
  // compra da fatura e pagamento da fatura são automáticos; parcela do painel antigo e dívida de extrato ficam para conferir
  const fat = grupoDe('20261220-c009', { origem: 'extrato', extrato: { id: 'x' }, tipo: 'saida', conta: 'cartao-sicredi' }, op);
  assert.equal(fat.kind, 'fatura'); assert.equal(viaApi(fat), true);
  const pg = grupoDe('20261210-pgit', { origem: 'chat', tipo: 'transferencia', conta: 'carteira', contaDestino: 'cartao-itau' }, op);
  assert.equal(pg.kind, 'pgfatura'); assert.equal(viaApi(pg), true);
  assert.equal(viaApi({ kind: 'orc' }), true); assert.equal(situacao({ kind: 'fixa', key: 'r|ctbl' }, {}), 'conferir');
  assert.equal(viaApi(grupoDe('20270110-ml44', { origem: 'chat', tipo: 'saida', conta: 'cartao-itau' }, op)), false);
  assert.equal(viaApi(grupoDe('20270101-e010', { origem: 'extrato', extrato: { id: 'y' }, tipo: 'saida', conta: 'sicredi' }, op)), false);
  // parcelas com texto depois do número da parcela viram um grupo só
  const d = (id, data, n) => normLanc(id, { tipo: 'saida', valor: 119, data, status: 'previsto', conta: 'cartao-itau-black', categoria: 'retiradas', descricao: `Samsung, parcela ${n} de 21 (presente)`, origem: 'chat' });
  assert.equal(agrupar([d('20270115-sam2', '2027-01-15', 17), d('20270215-sam2', '2027-02-15', 18)], op).length, 1);
});

// Adriano, 09/12/2026: "Não vamos projetar as compras de embalagem, apenas o que já foi comprado, e conforme for comprado vamos lançando".
test('projetado (v100): não cria orçamento de embalagens do Clube e tira o que versões antigas criaram; café e parcelas ficam', async () => {
  const { readFileSync } = await import('node:fs');
  const G = new Function(readFileSync(new URL('../fluxo/motor.js', import.meta.url), 'utf8') + '\nreturn RegrasBC;')();
  const { custoDoClube } = await import('../fluxo/projetado.js');
  const C = { configs: { Duo: { gramas: 500, embalagem: 27.94, frete: 15 } }, custoKgMao: 115.79 };
  const R = { mesesAFrente: 2, parametros: {}, series: { cafo: { contraparte: 'Território do Café', dias: [2, 16], desde: '2026-11', conta: 'sicredi', forma: 'boleto' } } };
  const B = custoDoClube({ lista: [{ id: 1, cliente: 'A', plano: 'Duo', forma: 'pix', valorC: 13900 }, { id: 2, cliente: 'B', plano: 'Duo', forma: 'pix', valorC: 13900 }], avisos: [] }, { C, R });
  const docs = new Map([
    ['20270110-emba', { tipo: 'saida', categoria: 'embalagens', status: 'previsto', origem: 'regras', regra: 'emba', data: '2027-01-10', valor: 55.88, orcamento: 55.88, orcamentoCat: 'embalagens' }],
    ['20261210-emba', { tipo: 'saida', categoria: 'embalagens', status: 'previsto', origem: 'regras', regra: 'emba', data: '2026-12-10', valor: 55.88, orcamento: 55.88, orcamentoCat: 'embalagens' }],
    ['20270110-ali1', { tipo: 'saida', categoria: 'embalagens', status: 'previsto', origem: 'chat', data: '2027-01-10', valor: 88.16 }],
    ['20261203-n001', { tipo: 'saida', categoria: 'embalagens', status: 'realizado', data: '2026-12-03', valor: 10 }],
  ]);
  const p = G.planejar(docs, R, {}, '2026-12-09', B);
  assert.equal([...p.desejado.keys()].filter(id => /-emba$/.test(id)).length, 0);
  const emba = p.mudancas.filter(m => /-emba$/.test(m.id));
  assert.deepEqual(emba.map(m => m.op + ' ' + m.id), ['apagar 20261210-emba', 'apagar 20270110-emba']);
  assert.equal(p.mudancas.some(m => /ali1|n001/.test(m.id)), false); // parcela já comprada e compra realizada ficam como estão
  assert.equal(p.desejado.get('20270102-cafo').orcamento, 57.9); // café segue só o Clube: 2 × 500 g × R$ 115,79 o kg, metade em cada boleto
});

// Adriano, 09/12/2026: "o vencimento é dia 10 sempre" (Internet GL Fibra) e "Porque a spark ainda aparece".
test('ajuste de 10/12 (v101): internet vai para o dia 10 e a Spark do mês atual sai; pago e já excluído ficam', async () => {
  const { readFileSync } = await import('node:fs');
  const G = new Function(readFileSync(new URL('../fluxo/motor.js', import.meta.url), 'utf8') + '\nreturn RegrasBC;')();
  const { ajusteProjetado1210 } = await import('../fluxo/projetado.js');
  const intr = { contraparte: 'GL Fibra', categoria: 'utilidades', dia: 5, tipo: 'saida', descricao: 'Internet, plano mensal', forma: 'boleto', sufixo: 'intr', conta: 'sicredi', desde: '2026-11', valor: 154.9 };
  const R = { mesesAFrente: 2, series: {}, parametros: {}, fixas: [intr, { sufixo: 'sprk', tipo: 'saida', valor: 198, dia: 5, desde: '2026-11', ate: '2026-12', conta: 'carteira', categoria: 'marketing', descricao: 'Spark' }] };
  const S2 = { excluidas: { 'r|sprk': { desde: '2027-01', regra: 'sprk', rotulo: 'Spark', kind: 'fixa', parte: { x: 1 } } } };
  const p = (data, valor, mais = {}) => ({ tipo: 'saida', status: 'previsto', origem: 'chat', data, valor, ...mais });
  const docs = new Map([
    ['20261105-intr', p('2026-11-05', 154.9, { status: 'realizado' })],
    ['20261205-intr', p('2026-12-05', 154.9, { conta: 'sicredi', categoria: 'utilidades' })], ['20270105-intr', p('2027-01-05', 154.9, { conta: 'sicredi', categoria: 'utilidades' })],
    ['20261205-sprk', p('2026-12-05', 198)], ['20270105-sprk', p('2027-01-05', 0, { fixo: true, excluido: { valor: 198 } })],
  ]);
  const a = ajusteProjetado1210({ docs, R, S2, hoje: '2026-12-10', agora: 'x', por: 'teste' });
  const dep = id => a.itens.find(x => x.id === id);
  assert.equal(dep('20261205-intr').depois, null); assert.equal(dep('20270105-intr').depois, null); assert.equal(dep('20261105-intr'), undefined);
  assert.equal(dep('20261210-intr').depois.data, '2026-12-10'); assert.equal(dep('20261210-intr').depois.valor, 154.9); assert.equal(dep('20270110-intr').depois.data, '2027-01-10');
  assert.ok(dep('20261205-sprk').depois.excluido); assert.equal(dep('20261205-sprk').depois.valor, 0); assert.equal(dep('20270105-sprk'), undefined);
  const N = a.config.find(c => c.id === 'regras').depois;
  assert.equal(N.fixas.find(f => f.sufixo === 'intr').dia, 10); assert.equal(N.fixas.find(f => f.sufixo === 'sprk').ate, '2026-11');
  const E = a.config.find(c => c.id === 'revisao-series').depois.excluidas['r|sprk'];
  assert.equal(E.desde, '2026-12'); assert.deepEqual(E.parte, { x: 1 });
  // depois do ajuste, as regras não mexem em dezembro nem janeiro: só criam o mês seguinte da internet, já no dia 10; a Spark não volta
  const depois = new Map(docs); for (const i of a.itens) { if (i.depois) depois.set(i.id, i.depois); else depois.delete(i.id); }
  const pl = G.planejar(depois, N, {}, '2026-12-10', null);
  assert.deepEqual(pl.mudancas.filter(m => /-(intr|sprk)$/.test(m.id)).map(m => m.op + ' ' + m.id), ['criar 20270210-intr']);
  assert.equal(ajusteProjetado1210({ docs: depois, R: N, S2: { excluidas: { 'r|sprk': E } }, hoje: '2026-12-10', agora: 'y' }), null); // rodar de novo não muda nada
});
