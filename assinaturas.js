// Assinaturas: a gestão do Clube numa tela só. Situação de cada assinatura, receita recorrente, novas e
// cancelamentos por mês, churn, retenção por safra, planos, formas de pagamento, cobrança do mês em aberto e motivos
// de cancelamento, com a lista filtrável (com o ciclo de cada uma) e a ficha de cada assinatura. Os cards "Próximas
// cobranças" e "Falhas de cobrança" saíram a pedido do dono (08/12/2026: "não precisa dessas informações"); o card
// "Em aberto em <mês>" já mostra as negadas e as que aguardam.
// Tudo leva ao que gerou o número: tocar num número do topo, num status, plano, motivo ou mês de gráfico filtra a
// lista (no período escolhido no topo), e cada pedido do ciclo na ficha abre a venda dele.
// Usa os mesmos dados já ligados do painel (painel.dados(): assinaturas e pedidos da Betalabs, vendas do Clube já
// juntadas com o Pagar.me). Só leitura: nada é gravado aqui e nada é alterado na Betalabs. Valores dos planos só
// aparecem como estão na Betalabs; o app não mexe em preço nenhum.
import * as M from './vendas-modelo.js';
import * as U from './gestao-ui.js';
import * as A from './assinaturas-modelo.js';
import { ciclosDoMes } from './fluxo/integra.js';
import { colunas, legenda, segmentada, cliqueColunas, real, realInteiro, realCompacto } from './graficos.js';

const { esc } = U;
const pctTxt = x => (x == null ? '–' : `${(x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const mesesTxt = x => (x == null ? '–' : `${x.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${x >= 1 && x < 2 ? 'mês' : 'meses'}`);
const SITUACOES = [
  { v: 'viva', t: 'Com a assinatura (viva)' },
  { v: 'atraso', t: 'Em atraso' }, { v: 'falha', t: 'Com falha de cobrança (90 dias)' }, { v: 'pediu', t: 'Pediu cancelamento' },
  { v: 'cobra7', t: 'Cobrança nos próximos 7 dias' }, { v: 'pausa', t: 'Já pausou alguma vez' },
];
// Ciclo (pedido do dono, 08/12/2026: "colocar o ciclo, para poder filtrar por ciclo também"): o número do ciclo em que a
// assinatura está, o mesmo "ciclo atual" da Betalabs (current_cycle). Sem ele, o maior ciclo dos pedidos da assinatura.
// É diferente de "Ciclos pagos": um ciclo negado conta no número do ciclo e não nos pagos.
const cicloDe = a => {
  const c = Number(a.cicloAtual);
  if (c > 0) return c;
  const m = Math.max(0, ...(a.pedidos || []).map(p => Number(p.assinatura?.ciclo) || 0));
  return m || null;
};
const cicloTxt = c => (c ? `${c}º` : '');
// Período do topo: decide de quais meses são as novas, as canceladas e o cancelamento mostrados nos números.
const PERIODOS = [
  { id: 'mes', nome: 'Este mês', meses: ms => ms.slice(-1) },
  { id: 'passado', nome: 'Mês passado', meses: ms => ms.slice(-2, -1) },
  { id: '3m', nome: 'Últimos 3 meses', meses: ms => ms.slice(-3) },
  { id: '12m', nome: 'Últimos 12 meses', meses: ms => ms.slice(-12) },
];
// Filtros que os números, as listas e os gráficos ligam (um atalho troca estes e deixa os outros como estão).
const CAMPOS_ATALHO = ['status', 'situacao', 'safra', 'terminou', 'mov', 'vivaem'];
const mesDe = d => (d || '').slice(0, 7);
const proxMes = m => { const [y, k] = m.split('-').map(Number); return new Date(Date.UTC(y, k, 1)).toISOString().slice(0, 7); };
// viva no fim do mês: a mesma conta do gráfico (começou antes do mês seguinte e não terminou antes dele)
const vivaNoFim = (a, m) => { const prox = `${proxMes(m)}-01`; return Boolean(a.inicio) && a.inicio < prox && (!a.fimEm || a.fimEm >= prox); };
const iguais = (x = [], y = []) => x.length === y.length && x.every((v, i) => v === y[i]);

export function criarAssinaturas(ctx) {
  // ctx: { pode: () => boolean, dados: () => { assinaturas, vendas, porId } | null, estadoDados: () => { carregando, erro },
  //        abrirCliente: (id, op) => void, abrirVenda: id => void, hoje?: () => 'AAAA-MM-DD',
  //        fluxoDocs?: () => Map | null (lançamentos do fluxo, para saber se o Pix da assinatura já entrou) }
  const hoje = () => (ctx.hoje ? ctx.hoje() : M.hojeISO());
  const area = document.querySelector('#areaAssinaturas');
  const S = { F: null, ord: { col: 'inicio', dir: 'desc' }, lim: 100, sel: '', periodo: 'mes' };
  const nomeMov = v => `${v.startsWith('n:') ? 'novas' : 'canceladas'} de ${M.nomeMes(v.slice(2), true)}`;
  const opsMes = (campo, nome = m => M.nomeMes(m, true)) => (S.F?.[campo] || []).map(m => ({ v: m, t: nome(m) }));
  // todas as opções de moagem da loja, mesmo sem nenhuma assinatura, e as que só aparecem nos dados
  const moagens = lista => [...new Set([...A.MOAGENS, ...lista.map(a => a.moagemNome)])];
  const opsMoagem = lista => moagens(lista).map(m => ({ v: m, t: m }));
  const def = lista => {
    const ops = campo => A.distribuicao(lista.map(a => ({ ...a, viva: true })), campo).map(x => ({ v: x.nome, t: x.nome }));
    const meses12 = base()?.meses || [];
    return [
      { campo: 'busca', rotulo: 'Busca', tipo: 'busca', dica: 'Cliente, plano ou nº da assinatura', de: a => [a.cliente?.nome, a.nomePlano, a.id, a.cancelamento?.motivo, a.moagemNome].join(' ') },
      { campo: 'status', rotulo: 'Status', tipo: 'opcoes', de: a => a.status || '', opcoes: A.ORDEM_STATUS.map(s => ({ v: s, t: A.nomeStatus(s) })) },
      { campo: 'situacao', rotulo: 'Situação', tipo: 'opcoes', de: situacoes, opcoes: [...SITUACOES.slice(0, 2), { v: 'aberto', t: `Ciclo de ${M.nomeMes(mesDe(hoje()))} em aberto` }, ...SITUACOES.slice(2)] },
      { campo: 'plano', rotulo: 'Plano', tipo: 'opcoes', de: a => a.nomePlano, opcoes: ops('nomePlano') },
      { campo: 'ciclo', rotulo: 'Ciclo', tipo: 'opcoes', de: a => String(cicloDe(a) || 'sem'), opcoes: opsCiclo(lista) },
      { campo: 'pagamento', rotulo: 'Pagamento', tipo: 'opcoes', de: a => a.pagamentoNome, opcoes: ops('pagamentoNome') },
      { campo: 'canal', rotulo: 'Origem', tipo: 'opcoes', de: a => a.canalNome, opcoes: ops('canalNome') },
      { campo: 'moagem', rotulo: 'Moagem', tipo: 'opcoes', de: a => a.moagemNome, opcoes: opsMoagem(lista) },
      { campo: 'safra', rotulo: 'Começou em', tipo: 'opcoes', semLista: true, de: a => mesDe(a.inicio), opcoes: opsMes('safra') },
      { campo: 'terminou', rotulo: 'Terminou em', tipo: 'opcoes', semLista: true, de: a => mesDe(a.fimEm), opcoes: opsMes('terminou') },
      // gráfico "Novas e canceladas": um mês mostra as que começaram OU terminaram nele
      { campo: 'mov', rotulo: 'Mês', tipo: 'opcoes', semLista: true, de: a => [a.inicio ? `n:${mesDe(a.inicio)}` : '', a.fimEm ? `c:${mesDe(a.fimEm)}` : ''].filter(Boolean), opcoes: opsMes('mov', nomeMov) },
      { campo: 'vivaem', rotulo: 'Viva no fim de', tipo: 'opcoes', semLista: true, de: a => meses12.filter(m => vivaNoFim(a, m)), opcoes: opsMes('vivaem') },
      { campo: 'motivo', rotulo: 'Motivo', tipo: 'opcoes', semLista: true, de: motivoDe, opcoes: (S.F?.motivo || []).map(m => ({ v: m, t: m })) },
      { campo: 'valor', rotulo: 'Valor/mês R$', tipo: 'faixa', de: a => a.valorMes || 0 },
    ];
  };
  const opsCiclo = lista => {
    const ns = [...new Set(lista.map(cicloDe))];
    return [...ns.filter(Boolean).sort((x, y) => x - y).map(c => ({ v: String(c), t: `${c}º ciclo` })), ...(ns.includes(null) ? [{ v: 'sem', t: 'Sem ciclo na Betalabs' }] : [])];
  };
  // situação "ciclo do mês em aberto": a mesma lista do card "Em aberto em <mês>" (mês corrente)
  let abertoMemo = null;
  const abertoAgora = () => {
    const B = base(); if (!B) return new Set();
    const docs = ctx.fluxoDocs ? ctx.fluxoDocs() : null, chave = B.chave;
    if (abertoMemo?.chave === chave && abertoMemo.docs === docs) return abertoMemo.ids;
    const ids = new Set(emAberto([mesDe(hoje())]).linhas.map(x => String(x.sid)));
    abertoMemo = { chave, docs, ids };
    return ids;
  };
  const motivoDe = a => (a.fimEm || a.pediuCancelamento ? (String(a.cancelamento?.motivo || '').trim() || 'Sem motivo informado') : '');
  function situacoes(a) {
    const h = hoje(), em7 = new Date(`${h}T12:00:00Z`); em7.setUTCDate(em7.getUTCDate() + 7);
    const desde = new Date(`${h}T12:00:00Z`); desde.setUTCDate(desde.getUTCDate() - 90);
    const ate7 = em7.toISOString().slice(0, 10), d90 = desde.toISOString().slice(0, 10);
    return [
      a.viva ? 'viva' : '',
      a.status === 'overdue' ? 'atraso' : '',
      abertoAgora().has(String(a.id)) ? 'aberto' : '',
      a.falhas.some(f => f.data >= d90) ? 'falha' : '',
      a.pediuCancelamento && a.viva ? 'pediu' : '',
      a.proxima && a.proxima.data <= ate7 ? 'cobra7' : '',
      (a.pausas || []).length ? 'pausa' : '',
    ].filter(Boolean);
  }

  // ---------- dados ----------
  let cache = null;
  function base() {
    const D = ctx.dados();
    if (!D) return null;
    const chave = `${D.chave}|${hoje()}`;
    if (cache?.chave === chave) return cache;
    const lista = D.assinaturas || [];
    const meses = A.mesesAte(hoje(), 12);
    // pedido da Betalabs → venda do painel (a venda guarda o nº do pedido em v.betalabs, juntada ou não com o Pagar.me)
    const vendaDoPedido = new Map((D.vendas || []).filter(v => v.betalabs).map(v => [String(v.betalabs), v.id]));
    cache = { chave, D, lista, meses, pm: A.porMes(lista, meses), r: A.resumo(lista, hoje()), vm: M.porMes(D.vendas || [], meses), vendaDoPedido };
    return cache;
  }

  // ---------- pedaços ----------
  // alvo: { campo, valores } = o que o número mostra na lista ao tocar (situação usa data-situacao, como os links)
  const alvoAttr = alvo => (alvo.campo === 'situacao' ? `data-situacao="${esc(alvo.valores.join(','))}"` : `data-atalho="${esc(alvo.campo)}" data-valores="${esc(alvo.valores.join(','))}"`);
  const tile = (rot, val, extra = '', alvo = null) => alvo
    ? `<button type="button" class="ge-tile ge-clicavel" ${alvoAttr(alvo)} title="Ver na lista"><span>${esc(rot)}</span><strong>${val}</strong>${extra}</button>`
    : `<div class="ge-tile"><span>${esc(rot)}</span><strong>${val}</strong>${extra}</div>`;
  const nota = t => `<small class="ge-delta neutro">${t}</small>`;
  const cartao = (titulo, corpo, { sub = '', acao = '', classe = '', id = '' } = {}) => `
    <section class="ge-cartao ${classe}"${id ? ` id="${id}"` : ''}><header><div><h3>${esc(titulo)}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${acao}</header>${corpo}</section>`;
  const selo = s => `<span class="ge-st ge-st-${esc(s || 'nada')}">${esc(A.nomeStatus(s))}</span>`;
  // plano, pagamento e origem contam só as vivas: o toque mostra essas mesmas (o campo e "Situação: viva")
  const cliqueViva = (campo, valor, conteudo) => `<li><button type="button" class="ge-li-filtro${(S.F[campo] || []).includes(valor) ? ' ativo' : ''}" data-filtro-viva="${esc(campo)}" data-valor="${esc(valor)}">${conteudo}</button></li>`;
  const clique = (campo, valor, conteudo) => `<li><button type="button" class="ge-li-filtro${(S.F[campo] || []).includes(valor) ? ' ativo' : ''}" data-filtro="${esc(campo)}" data-valor="${esc(valor)}">${conteudo}</button></li>`;

  function colunasLista() {
    return [
      { id: 'cliente', nome: 'Cliente', tipo: 'texto', valor: a => a.cliente?.nome || 'Sem cliente' },
      { id: 'status', nome: 'Status', tipo: 'texto', valor: a => A.nomeStatus(a.status), html: a => selo(a.status), filtro: a => ({ campo: 'status', valor: a.status || '' }) },
      { id: 'plano', nome: 'Plano', tipo: 'texto', valor: a => a.nomePlano, filtro: a => ({ campo: 'plano', valor: a.nomePlano }) },
      { id: 'pagamento', nome: 'Pagamento', tipo: 'texto', valor: a => a.pagamentoNome, filtro: a => ({ campo: 'pagamento', valor: a.pagamentoNome }) },
      { id: 'moagem', nome: 'Moagem', tipo: 'texto', valor: a => a.moagemNome, filtro: a => ({ campo: 'moagem', valor: a.moagemNome }) },
      { id: 'valor', nome: 'Valor/mês', tipo: 'moeda', valor: a => a.valorMes },
      { id: 'inicio', nome: 'Começou', tipo: 'data', valor: a => a.inicio },
      { id: 'meses', nome: 'Meses', tipo: 'numero', valor: a => (a.meses == null ? null : Math.round(a.meses * 10) / 10) },
      { id: 'ciclo', nome: 'Ciclo', tipo: 'numero', valor: cicloDe, html: a => { const c = cicloDe(a); return c ? `${esc(cicloTxt(c))}${a.ciclos ? `<small class="ge-sub">de ${esc(a.ciclos)}</small>` : ''}` : ''; }, filtro: a => ({ campo: 'ciclo', valor: String(cicloDe(a) || ''), rotulo: `${cicloTxt(cicloDe(a))} ciclo` }) },
      { id: 'pagos', nome: 'Ciclos pagos', tipo: 'numero', valor: a => a.pagos },
      { id: 'recebido', nome: 'Recebido', tipo: 'moeda', valor: a => a.recebido },
      { id: 'proxima', nome: 'Próxima cobrança', tipo: 'data', valor: a => a.proxima?.data || '' },
      { id: 'fim', nome: 'Terminou', tipo: 'data', valor: a => a.fimEm },
    ];
  }

  // ---------- cobrança do mês em aberto (v81) ----------
  // Pedido do dono (08/12/2026): "AQUI VOCE PODERIA POR AS ASSINATURA DO MES COM FATURAMENTO EM ABERTO". A regra é a do fluxo
  // (fluxo/integra.js, ciclosDoMes): assinatura ativa cujo ciclo do mês não foi pago. No mês corrente entram também as que
  // ainda vão ser cobradas; nos meses passados, só o que ficou sem pagar. Substitui o antigo número "Em atraso" (status da
  // Betalabs), que ficava em 0 com cartão negado: a assinatura segue ativa na Betalabs enquanto a Pagar.me tenta de novo.
  // O status "Em atraso" da Betalabs continua na Situação de todas as assinaturas e no filtro da lista.
  const abertoTitulo = ms => (ms.length > 1 ? `Sem pagar nos últimos ${ms.length} meses` : ms[0] === mesDe(hoje()) ? `Em aberto em ${M.nomeMes(ms[0])}` : `Sem pagar em ${M.nomeMes(ms[0])}`);
  function emAberto(ms) {
    const B = base(), h = hoje(), subs = B.lista, pedidos = subs.flatMap(a => a.pedidos || []);
    const docs = ctx.fluxoDocs ? ctx.fluxoDocs() : null;
    // boleto e Pix pagos na Pagar.me: valem como pagos mesmo sem a Betalabs marcar (v106)
    const pagarme = (B.D.vendas || []).filter(v => String(v.id).startsWith('pg-') && ['boleto', 'pix'].includes(v.forma));
    const linhas = ms.flatMap(m => ciclosDoMes({ subs, pedidos, ym: m, hoje: h, docs, pagarme }).linhas);
    return { linhas, total: Math.round(linhas.reduce((t, x) => t + Math.round((x.valor || 0) * 100), 0)) / 100, comFluxo: Boolean(docs) };
  }
  const FORMA_NOME = { cartao: 'Cartão', pix: 'Pix', boleto: 'Boleto', deposito: 'Depósito', dinheiro: 'Dinheiro', outro: 'Outra' };
  const dm = d => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');
  function situacaoAberto(x, h) {
    if (x.estado === 'negada') return ['Cartão negado', 'a Pagar.me tenta de novo'];
    if (x.estado === 'vencida') return ['Cobrança vencida', `venceu ${dm(x.data)}, sem pedido na Betalabs`];
    if (x.estado === 'a-cobrar') return ['Ainda vai ser cobrada', `dia ${dm(x.data)}`];
    const t = x.forma === 'pix' ? 'Pix aguardando' : x.forma === 'boleto' ? 'Boleto aguardando' : 'Aguardando pagamento';
    return [t, `${x.data < h ? 'venceu' : 'vence'} ${dm(x.data)}`];
  }
  function abrirAberto() {
    const B = base(); if (!B) return;
    const h = hoje(), per = PERIODOS.find(p => p.id === S.periodo) || PERIODOS[0], ms = per.meses(B.meses), ab = emAberto(ms);
    const varios = ms.length > 1, atr = ab.linhas.filter(x => x.atrasada), vem = ab.linhas.filter(x => x.estado === 'a-cobrar');
    const soma = ls => real(ls.reduce((t, x) => t + (x.valor || 0), 0));
    const linhas = ab.linhas.map(x => { const [t, sub] = situacaoAberto(x, h); return `<tr data-sub="${esc(x.sid)}" tabindex="0"><td>${esc(x.cliente)}<small class="ge-sub">${esc(x.plano)}${varios ? ` · ${esc(M.nomeMes(x.mes, true))}` : ''}</small></td><td>${esc(FORMA_NOME[x.forma] || 'Outra')}</td><td>${x.atrasada ? `<span class="ge-st ge-st-overdue">${esc(t)}</span>` : esc(t)}<small class="ge-sub">${esc(sub)}</small></td><td class="num">${esc(real(x.valor))}</td></tr>`; });
    const corpo = `
      <div class="ge-mini ge-mini-3"><div><strong>${esc(real(ab.total))}</strong><span>em aberto, ${ab.linhas.length} ${ab.linhas.length === 1 ? 'assinatura' : 'assinaturas'}</span></div><div><strong>${esc(soma(atr))}</strong><span>${atr.length} ${atr.length === 1 ? 'atrasada' : 'atrasadas'}</span></div><div><strong>${esc(soma(vem))}</strong><span>${vem.length} ainda ${vem.length === 1 ? 'vai ser cobrada' : 'vão ser cobradas'}</span></div></div>
      ${linhas.length ? `<div class="ge-tabela-caixa"><table class="ge-tabela ge-tabela-clique"><thead><tr><th>Cliente</th><th>Forma</th><th>Situação</th><th class="num">Valor</th></tr></thead><tbody>${linhas.join('')}</tbody></table></div>` : `<p class="ge-vazio">${ms.includes(mesDe(h)) ? 'Todas as assinaturas ativas já pagaram o ciclo do mês.' : 'Nenhuma assinatura ativa ficou sem pagar o ciclo.'}</p>`}
      <p class="ge-nota">Assinaturas ativas cujo ciclo ${varios ? 'de cada mês' : 'do mês'} ainda não foi pago, pela mesma regra do fluxo de caixa: cada assinatura conta uma vez; cobrança refeita no cartão não é venda nova; quem trocou de Pix para cartão no mês já conta como pago; Pix que já entrou no Sicredi (extrato ou repasse da Safe2Pay ligado à assinatura no fluxo) conta como pago, mesmo que a Betalabs não tenha marcado. Pausadas não são cobradas; canceladas e adesões recusadas ficam fora.${ab.comFluxo ? '' : ' O fluxo de caixa não foi lido agora: o Pix pago fora da Betalabs pode aparecer como aguardando.'} Toque numa assinatura para ver tudo dela. Só leitura: nada é alterado na Betalabs.</p>`;
    const el = U.abrirLado(abertoTitulo(ms), corpo, { subtitulo: 'Valor de cada ciclo como está na Betalabs', largo: true });
    el.querySelectorAll('tr[data-sub]').forEach(tr => {
      const ir = () => abrir(tr.dataset.sub, { voltar: abrirAberto });
      tr.addEventListener('click', ir);
      tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ir(); } });
    });
  }

  function html() {
    const B = base();
    const { lista, meses, pm, r } = B;
    const h = hoje();
    if (!lista.length) return `${U.estado('vazio', 'Nenhuma assinatura lida da Betalabs ainda. Elas aparecem aqui depois da próxima coleta.')}`;
    const def0 = def(lista);
    const filtrada = U.aplicar(lista, def0, S.F);
    const per = PERIODOS.find(p => p.id === S.periodo) || PERIODOS[0], mesesPer = per.meses(meses);
    const pmPer = pm.filter(x => mesesPer.includes(x.mes));
    const novasPer = pmPer.reduce((s, x) => s + x.novas, 0), cancPer = pmPer.reduce((s, x) => s + x.canceladas, 0);
    const perTxt = mesesPer.length === 1 ? `em ${M.nomeMes(mesesPer[0])}` : `nos últimos ${mesesPer.length} meses`;
    const churnTxt = mesesPer.length === 1 ? `Cancelamento em ${M.nomeMes(mesesPer[0])}: ${pctTxt(pmPer[0]?.churn)} das que havia no começo do mês`
      : `Cancelamento médio: ${pctTxt(media(pmPer.map(x => x.churn)))} ao mês`;
    const saldo = novasPer - cancPer;
    const pausaram = lista.filter(a => (a.pausas || []).length).length;
    const COBRADAS = ['active', 'overdue'];
    const plano = A.distribuicao(lista, 'nomePlano'), pag = A.distribuicao(lista, 'pagamentoNome'), orig = A.distribuicao(lista, 'canalNome');
    const moa = (() => { const d = new Map(A.distribuicao(lista, 'moagemNome').map(x => [x.nome, x])); return moagens(lista).map(m => d.get(m) || { nome: m, qtd: 0, valor: 0 }).filter(x => x.qtd || A.MOAGENS.includes(x.nome)); })();
    const mot = A.motivos(lista), saf = A.safras(lista, h, 12);
    const partes = A.ORDEM_STATUS.filter(s => r.porStatus[s]).map(s => ({ id: `st-${s}`, nome: A.nomeStatus(s), valor: r.porStatus[s] }));
    const qtdTxt = n => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'assinatura' : 'assinaturas'}`;
    const ab = emAberto(mesesPer), abAtr = ab.linhas.filter(x => x.atrasada).length, abVem = ab.linhas.filter(x => x.estado === 'a-cobrar').length;
    const abNota = ab.linhas.length ? `${qtdTxt(ab.linhas.length)}${abAtr ? ` · ${abAtr} ${abAtr === 1 ? 'atrasada' : 'atrasadas'}` : ''}${abVem ? ` · ${abVem} ainda ${abVem === 1 ? 'vai ser cobrada' : 'vão ser cobradas'}` : ''}` : (mesesPer.includes(mesDe(h)) ? 'todas as ativas pagaram o mês' : 'nenhum ciclo ficou sem pagar');
    return `
      <div class="ge-filtros" role="toolbar" aria-label="Período dos números">
        <div class="ge-segmento" role="radiogroup" aria-label="Período">
          ${PERIODOS.map(p => `<button type="button" role="radio" aria-checked="${S.periodo === p.id}" data-periodo="${p.id}">${esc(p.nome)}</button>`).join('')}
        </div>
      </div>
      <div class="ge-grade ge-topo">
        <button type="button" class="ge-hero ge-clicavel" ${alvoAttr({ campo: 'status', valores: COBRADAS })} title="Ver na lista"><span>Receita recorrente por mês</span><strong>${esc(real(r.mrr))}</strong><small class="ge-delta neutro">soma do valor do plano das ${r.porStatus.active + r.porStatus.overdue} assinaturas ativas e em atraso, já com desconto${r.semValor ? `; ${r.semValor} sem valor na Betalabs` : ''}</small></button>
        ${tile('Assinaturas ativas', r.ativas.toLocaleString('pt-BR'), nota(`${r.vivas} vivas contando pausadas e em atraso`), { campo: 'status', valores: ['active'] })}
        ${tile('Ticket médio', esc(realInteiro(r.ticket)), nota('por assinatura cobrada, por mês'), { campo: 'status', valores: COBRADAS })}
        ${tile(`Novas ${perTxt}`, novasPer.toLocaleString('pt-BR'), nota(`saldo de ${saldo > 0 ? '+' : ''}${saldo.toLocaleString('pt-BR')} (novas menos canceladas)`), { campo: 'safra', valores: mesesPer })}
        ${tile(`Canceladas ${perTxt}`, cancPer.toLocaleString('pt-BR'), nota(esc(churnTxt)), { campo: 'terminou', valores: mesesPer })}
        ${tile('Pausadas', (r.porStatus.paused || 0).toLocaleString('pt-BR'), nota(`${pausaram} já ${pausaram === 1 ? 'pausou' : 'pausaram'} alguma vez`), { campo: 'status', valores: ['paused'] })}
        <button type="button" class="ge-tile ge-clicavel" data-em-aberto title="Ver a lista"><span>${esc(abertoTitulo(mesesPer))}</span><strong>${esc(real(ab.total))}</strong>${nota(esc(abNota))}</button>
        ${tile('Pediram cancelamento', r.pediram.toLocaleString('pt-BR'), nota('ainda vivas, com pedido aberto'), { campo: 'situacao', valores: ['pediu'] })}
      </div>
      ${cartao('Situação de todas as assinaturas', `${segmentada(partes, { formato: v => qtdTxt(v) })}
        <ul class="ge-lista-canais ge-lista-clique ge-lista-st">${A.ORDEM_STATUS.filter(s => r.porStatus[s]).map(s => clique('status', s, `<i class="g-chave g-s-st-${s}"></i><span>${esc(A.nomeStatus(s))}</span><b>${r.porStatus[s].toLocaleString('pt-BR')}</b>`)).join('')}</ul>`,
        { sub: `${qtdTxt(r.total)}. Adesão que nunca teve o primeiro pagamento aprovado não entra aqui nem nas canceladas. Toque num status para filtrar a lista.` })}
      <div class="ge-grade ge-2-1">
        ${cartao('Novas e canceladas, mês a mês', `<div class="ge-g" data-g="movimento"></div>${legenda([{ id: 'clube', nome: 'Novas' }, { id: 'st-inactive', nome: 'Canceladas' }])}`, { sub: 'Últimos 12 meses. Cancelada conta no mês em que terminou. Toque num mês para ver as novas e as canceladas dele.' })}
        ${cartao('Tempo de vida', `<div class="ge-mini ge-mini-2"><div><strong>${esc(mesesTxt(r.vidaEncerradas))}</strong><span>média de quem já cancelou</span></div><div><strong>${esc(mesesTxt(r.vidaVivas))}</strong><span>média de quem está com a assinatura</span></div></div>
          <p class="ge-nota"><button type="button" class="ge-link" data-atalho="status" data-valores="inactive,finalized">Ver quem cancelou →</button> · <button type="button" class="ge-link" data-situacao="viva">Ver quem está →</button></p>
          <p class="ge-nota">Churn médio dos últimos 3 meses: <b>${esc(pctTxt(media(pm.slice(-3).map(x => x.churn))))}</b> ao mês.</p>`, { sub: 'Do começo até o fim (ou até hoje).' })}
      </div>
      <div class="ge-grade ge-2-1">
        ${cartao('Assinaturas vivas no fim de cada mês', `<div class="ge-g" data-g="vivas"></div>`, { sub: 'Ativas, pausadas e em atraso. O mês atual conta até hoje. Toque num mês para ver quem estava com a assinatura no fim dele.' })}
        ${cartao('Recebido do Clube', `<div class="ge-g" data-g="recebido"></div>`, { sub: 'Vendas pagas do Clube por mês (Pagar.me com a Betalabs, sem contar duas vezes). Toque num mês para ver as vendas.' })}
      </div>
      ${cartao('Por moagem', `<ul class="ge-lista-canais ge-lista-clique">${moa.map(x => cliqueViva('moagem', x.nome, `<span>${esc(x.nome)}</span><small>${x.qtd} viva${x.qtd === 1 ? '' : 's'}</small><b>${esc(realInteiro(x.valor))}</b>`)).join('')}</ul>`, { sub: 'A moagem que cada assinante escolheu (vivas), com todas as opções da loja, mesmo as que ninguém escolheu. Nomes escritos de outro jeito na Betalabs entram na opção certa. Toque para ver essas assinaturas.' })}
      <div class="ge-grade ge-3">
        ${cartao('Por plano', plano.length ? `<ul class="ge-lista-canais ge-lista-clique">${plano.map(x => cliqueViva('plano', x.nome, `<span>${esc(x.nome)}</span><small>${x.qtd} viva${x.qtd === 1 ? '' : 's'}</small><b>${esc(realInteiro(x.valor))}</b>`)).join('')}</ul>` : '<p class="ge-vazio">Sem assinaturas vivas.</p>', { sub: 'Vivas e receita por mês. Toque para ver essas assinaturas.' })}
        ${cartao('Por forma de pagamento', pag.length ? `<ul class="ge-lista-canais ge-lista-clique">${pag.map(x => cliqueViva('pagamento', x.nome, `<span>${esc(x.nome)}</span><small>${x.qtd} viva${x.qtd === 1 ? '' : 's'}</small><b>${esc(realInteiro(x.valor))}</b>`)).join('')}</ul>` : '<p class="ge-vazio">Sem assinaturas vivas.</p>', { sub: 'Vivas e receita por mês. Toque para ver essas assinaturas.' })}
        ${cartao('Por origem', orig.length ? `<ul class="ge-lista-canais ge-lista-clique">${orig.map(x => cliqueViva('canal', x.nome, `<span>${esc(x.nome)}</span><small>${x.qtd} viva${x.qtd === 1 ? '' : 's'}</small><b>${esc(realInteiro(x.valor))}</b>`)).join('')}</ul>` : '<p class="ge-vazio">Sem assinaturas vivas.</p>', { sub: 'Onde a assinatura foi feita (vivas). Toque para ver essas assinaturas.' })}
      </div>
      <div class="ge-grade ge-2-1">
        ${cartao('Retenção por safra', saf.length ? tabelaSafras(saf) : '<p class="ge-vazio">Sem assinaturas novas nos últimos 12 meses.</p>', { sub: 'De quem começou em cada mês, quantos % ainda estavam com a assinatura depois de 1, 2, 3, 6 e 12 meses. Toque no mês para ver essas assinaturas.' })}
        ${cartao('Motivos de cancelamento', mot.length ? `<ul class="ge-lista-canais ge-lista-clique">${mot.map(x => clique('motivo', x.nome, `<span>${esc(x.nome)}</span><b>${x.qtd}</b>`)).join('')}</ul>` : '<p class="ge-vazio">Nenhum cancelamento.</p>', { sub: 'Canceladas e pedidos de cancelamento, pelo motivo que a Betalabs guardou. Toque para filtrar.' })}
      </div>
      <section class="ge-cartao" id="listaAssinaturas">
        <header><div><h3>Assinaturas</h3><p>${qtdTxt(filtrada.length)}${filtrada.length !== lista.length ? ` de ${lista.length}` : ''}. Toque numa assinatura para ver tudo dela; toque no status, plano ou pagamento para filtrar.</p></div>
        <div class="ge-acoes-cartao"><button type="button" class="btn" data-csv>Baixar CSV</button></div></header>
        ${U.barraFiltros(def0, S.F, { hoje: h, prefixo: 'a' })}
        ${U.tabela(colunasLista(), filtrada, { ordem: S.ord, limite: S.lim, selecionada: S.sel, vazio: 'Nenhuma assinatura com esses filtros.', totais: filtrada.length ? { valor: filtrada.filter(a => a.status === 'active' || a.status === 'overdue').reduce((s, a) => s + (a.valorMes || 0), 0), recebido: filtrada.reduce((s, a) => s + a.recebido, 0) } : null })}
      </section>
      <p class="ge-rodape">Atualizado ${esc(atualizado(B.D))}. Assinaturas, planos, cobranças e pedidos de cancelamento lidos da Betalabs (só leitura: nada é alterado lá). O valor por mês é o valor do plano na Betalabs menos o desconto da assinatura; o app não muda preço nenhum. A próxima cobrança vem do financeiro da Betalabs; quando ele não traz, é estimada pelo dia de cobrança do plano.</p>`;
  }
  const media = xs => { const v = xs.filter(x => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  function tabelaSafras(saf) {
    const cor = x => (x == null ? '' : ` style="background:color-mix(in srgb, var(--serie-1) ${Math.round(x * 38)}%, transparent)"`);
    return `<div class="ge-tabela-caixa"><table class="ge-tabela ge-safras"><thead><tr><th>Começou</th><th class="num">Novas</th>${A.MARCOS.map(k => `<th class="num">${k} ${k === 1 ? 'mês' : 'meses'}</th>`).join('')}<th class="num">Hoje</th></tr></thead><tbody>
      ${saf.slice().reverse().map(s => `<tr><td><button type="button" class="ge-link" data-filtro-safra="${esc(s.mes)}">${esc(M.nomeMes(s.mes, true))}</button></td><td class="num">${s.comecaram}</td>${A.MARCOS.map(k => `<td class="num"${cor(s.ret[k])}>${s.ret[k] == null ? '' : esc(pctTxt(s.ret[k]))}</td>`).join('')}<td class="num">${s.hoje}</td></tr>`).join('')}
    </tbody></table></div>`;
  }
  function atualizado(D) {
    const t = D?.assinaturasEm || D?.cadastroEm;
    if (!t) return 'na última coleta';
    const d = new Date(t);
    return Number.isNaN(d.getTime()) ? 'na última coleta' : `em ${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  }

  // ---------- gráficos ----------
  function desenhar(el) {
    const w = Math.floor(el.clientWidth);
    const B = base();
    if (!w || !B) return;
    const { meses, pm, vm } = B, alt = w < 520 ? 200 : 230;
    const cats = meses.map(m => ({ rotulo: M.nomeMes(m), dica: M.nomeMes(m, true) }));
    if (el.dataset.g === 'movimento') {
      // lado a lado: novas e canceladas não se somam
      el.innerHTML = colunas({ largura: w, altura: alt, inteiros: true, rotuloTopo: false, ladoALado: true, formato: v => `${v}`, categorias: cats,
        series: [{ id: 'clube', nome: 'Novas', valores: pm.map(x => x.novas) }, { id: 'st-inactive', nome: 'Canceladas', valores: pm.map(x => x.canceladas) }] });
    } else if (el.dataset.g === 'vivas') {
      el.innerHTML = colunas({ largura: w, altura: alt, inteiros: true, formato: v => `${v} vivas`, categorias: cats, destaque: meses.length - 1,
        series: [{ id: 'clube', nome: 'Vivas', valores: pm.map(x => x.noFim) }] });
    } else if (el.dataset.g === 'recebido') {
      el.innerHTML = colunas({ largura: w, altura: alt, categorias: cats, destaque: meses.length - 1, formato: realCompacto,
        series: [{ id: 'clube', nome: 'Clube', valores: vm.map(x => x.clube || 0) }] });
    }
  }
  const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(es => es.forEach(e => desenhar(e.target))) : null;

  // ---------- ficha da assinatura (painel lateral) ----------
  function abrir(id, { voltar = null } = {}) {
    const B = base();
    const a = B?.lista.find(x => String(x.id) === String(id));
    if (!a) return;
    S.sel = String(a.id);
    const h = hoje();
    const cliId = a.cliente?.id != null ? `bl:${a.cliente.id}` : '';
    const temCliente = cliId && B.D.porId?.has(cliId);
    const linhas = (cab, ls, vazio, classe = '') => (ls.length ? `<div class="ge-tabela-caixa"><table class="ge-tabela${classe ? ` ${classe}` : ''}"><thead><tr>${cab.map((c, i) => `<th${i ? ' class="num"' : ''}>${esc(c)}</th>`).join('')}</tr></thead><tbody>${ls.join('')}</tbody></table></div>` : `<p class="ge-vazio">${esc(vazio)}</p>`);
    // cada pedido do ciclo leva à venda que ele gerou (quando virou venda paga no painel)
    const pedidosLig = a.pedidos.slice().reverse().map(p => ({ p, venda: p.id != null ? B.vendaDoPedido.get(String(p.id)) || '' : '' }));
    const comVenda = Boolean(ctx.abrirVenda) && pedidosLig.some(x => x.venda);
    const dl = pares => `<dl class="ge-ficha">${pares.filter(([, v]) => v != null && v !== '').map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
    const corpo = `
      ${voltar ? '<button type="button" class="ge-link ge-voltar" data-voltar>← Voltar</button>' : ''}
      <div class="ge-mini ge-mini-4"><div><strong>${a.valorMes != null ? esc(realInteiro(a.valorMes)) : '–'}</strong><span>por mês</span></div><div><strong>${a.pagos}</strong><span>ciclos pagos</span></div><div><strong>${esc(realInteiro(a.recebido))}</strong><span>recebido</span></div><div><strong>${esc(mesesTxt(a.meses))}</strong><span>de vida</span></div></div>
      ${dl([
        ['Status', selo(a.status)],
        ['Cliente', esc(a.cliente?.nome || 'Sem cliente')],
        ['Plano', esc(a.nomePlano)],
        ['Valor do plano', a.valorPlano != null ? esc(real(a.valorPlano)) : 'não informado na Betalabs'],
        ['Desconto', a.desconto ? esc(real(a.desconto)) : ''],
        ['Frete', a.frete ? esc(real(a.frete)) : ''],
        ['Pagamento', esc(a.pagamentoNome)],
        ['Moagem', `${esc(a.moagemNome)}${a.variacao && a.variacao !== a.moagemNome ? `<small class="ge-sub">na Betalabs: ${esc(a.variacao)}</small>` : ''}`],
        ['Origem', esc(a.canalNome)],
        ['Começou', esc(U.dataBR(a.inicio))],
        ['Terminou', esc(U.dataBR(a.fimEm))],
        ['Em atraso desde', a.atrasadaDesde && a.viva ? esc(U.dataBR(a.atrasadaDesde)) : ''],
        ['Ciclo atual', a.cicloAtual != null ? `${a.cicloAtual}${a.ciclos ? ` de ${a.ciclos}` : ''}` : ''],
        ['Renova sozinha', a.renovaSozinha == null ? '' : a.renovaSozinha ? 'Sim' : 'Não'],
        ['Próxima cobrança', a.proxima ? `${esc(U.dataBR(a.proxima.data))}${a.proxima.valor != null ? ` · ${esc(real(a.proxima.valor))}` : ''}${a.proxima.estimada ? ' (pelo dia do plano)' : ''}` : ''],
        ['Nº na Betalabs', esc(a.id)],
      ])}
      ${a.cancelamento ? `<h3 class="ge-lado-h">Pedido de cancelamento</h3>${dl([['Motivo', esc(a.cancelamento.motivo || 'Sem motivo informado')], ['Data', esc(U.dataBR(a.cancelamento.data))], ['Situação', esc(a.cancelamento.situacao || '')]])}` : ''}
      ${a.falhas.length ? `<h3 class="ge-lado-h">Falhas de cobrança</h3>${linhas(['O que houve', 'Data', 'Valor'], a.falhas.map(f => `<tr><td>${esc(f.motivo)}</td><td class="num">${esc(U.dataBR(f.data))}</td><td class="num">${f.valor ? esc(realInteiro(f.valor)) : '–'}</td></tr>`), '')}` : ''}
      <h3 class="ge-lado-h">Cobranças</h3>
      ${linhas(['Vencimento', 'Pago em', 'Valor'], (a.cobrancas || []).slice().sort((x, y) => String(y.vencimento).localeCompare(String(x.vencimento))).map(c => `<tr><td>${esc(U.dataBR(c.vencimento))}${!c.pago && c.vencimento < h ? ' <span class="ge-st ge-st-overdue">vencida</span>' : ''}</td><td class="num">${c.pago ? esc(U.dataBR(c.pagoEm) || 'pago') : 'em aberto'}</td><td class="num">${c.valor != null ? esc(real(c.valor)) : '–'}</td></tr>`), 'A Betalabs não trouxe cobranças desta assinatura.')}
      <h3 class="ge-lado-h">Pedidos dos ciclos</h3>
      ${linhas(['Data', 'Situação', 'Valor'], pedidosLig.map(({ p, venda }) => `<tr${venda ? ` data-venda="${esc(venda)}" tabindex="0" title="Ver a venda"` : ''}><td>${esc(U.dataBR(p.data))}${venda ? '' : '<small class="ge-sub">sem venda paga</small>'}</td><td class="num">${esc(p.status || '')}</td><td class="num">${esc(real(p.total))}</td></tr>`), 'Nenhum pedido desta assinatura nos meses lidos.', comVenda ? 'ge-tabela-clique' : '')}
      ${comVenda ? '<p class="ge-nota">Toque num pedido para ver a venda dele.</p>' : ''}
      ${(a.pausas || []).length ? `<h3 class="ge-lado-h">Pausas</h3>${linhas(['Quando', 'Ciclos', 'Motivo'], a.pausas.map(p => `<tr><td>${esc(U.dataBR(p.inicio))}</td><td class="num">${p.ciclos ?? ''}</td><td class="num">${esc(p.motivo || '')}</td></tr>`), '')}` : ''}
      ${(a.historico || []).length ? `<h3 class="ge-lado-h">Mudanças de status</h3>${linhas(['Data', 'Status'], a.historico.slice().reverse().map(x => `<tr><td>${esc(U.dataBR(x.data))}</td><td class="num">${esc(A.STATUS[x.status] || x.nome || x.status || '')}</td></tr>`), '')}` : ''}
      ${temCliente && ctx.abrirCliente ? '<div class="vd-botoes"><button type="button" class="btn" data-ver-cliente>Ver cliente</button></div>' : ''}
      <p class="ge-nota">Só leitura: para mudar a assinatura, use a Betalabs.</p>`;
    const el = U.abrirLado(a.cliente?.nome || `Assinatura ${a.id}`, corpo, { voltar, subtitulo: `${A.nomeStatus(a.status)} · ${a.nomePlano}`, largo: true, aoFechar: () => { S.sel = ''; } });
    el.querySelector('[data-voltar]')?.addEventListener('click', () => voltar());
    if (comVenda) el.querySelectorAll('tr[data-venda]').forEach(tr => {
      const ir = () => ctx.abrirVenda(tr.dataset.venda, { voltar: () => abrir(a.id, { voltar }) });
      tr.addEventListener('click', ir);
      tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ir(); } });
    });
    el.querySelector('[data-ver-cliente]')?.addEventListener('click', () => ctx.abrirCliente(cliId, { voltar: () => abrir(a.id, { voltar }) }));
  }

  // ---------- tela ----------
  function render({ foco = '' } = {}) {
    if (!area || area.hidden) return;
    const pagina = h => `<div class="ge-pagina">${h}</div>`;
    if (!ctx.pode()) { area.innerHTML = pagina(U.estado('semAcesso')); return; }
    const est = ctx.estadoDados();
    if (est.erro) { area.innerHTML = pagina(U.estado('erro', 'Não foi possível carregar as assinaturas agora. Verifique a internet; os dados voltam sozinhos.')); return; }
    if (est.carregando || !ctx.dados()) { if (!area.querySelector('.ge-pagina')) area.innerHTML = pagina(U.estado('carregando', 'Lendo as assinaturas.')); return; }
    const B = base(), lista = B.lista;
    if (!S.F) S.F = U.filtroVazio(def(lista));
    const rolagem = window.scrollY;
    area.innerHTML = pagina(html());
    area.querySelectorAll('[data-g]').forEach(el => { desenhar(el); obs?.observe(el); });
    const de = ({ foco: f } = {}) => render({ foco: f });
    const irLista = () => area.querySelector('#listaAssinaturas')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const listaEl = area.querySelector('#listaAssinaturas');
    U.ligarBarra(listaEl?.querySelector('[data-barra="a"]'), def(lista), S.F, o => { S.lim = 100; de(o); }, { hoje: hoje() });
    U.ligarTabela(listaEl, {
      ordem: S.ord, aoOrdenar: o => { S.ord = o; de(); },
      aoFiltrar: (campo, valor) => { U.alternar(S.F, campo, valor); S.lim = 100; de(); },
      aoAbrir: id => abrir(id), aoMais: () => { S.lim += 200; de(); },
    });
    // atalho: um número, link ou coluna mostra na lista as assinaturas que o geraram. Troca só os filtros de atalho
    // (status, situação, meses); busca, plano, pagamento, origem, motivo e valor ficam como estão.
    const atalho = (campo, valores) => { for (const c of CAMPOS_ATALHO) S.F[c] = []; S.F[campo] = valores.filter(Boolean); S.lim = 100; de(); irLista(); };
    area.querySelectorAll('[data-periodo]').forEach(b => b.addEventListener('click', () => {
      const ms = B.meses, antes = (PERIODOS.find(p => p.id === S.periodo) || PERIODOS[0]).meses(ms);
      S.periodo = b.dataset.periodo;
      const agora = (PERIODOS.find(p => p.id === S.periodo) || PERIODOS[0]).meses(ms);
      // se a lista mostra as novas ou as canceladas do período, ela acompanha o novo período
      for (const c of ['safra', 'terminou']) if (iguais(S.F[c], antes)) S.F[c] = agora;
      de({ foco: `[data-periodo="${S.periodo}"]` });
    }));
    area.querySelectorAll('.ge-li-filtro[data-filtro]').forEach(b => b.addEventListener('click', () => {
      U.alternar(S.F, b.dataset.filtro, b.dataset.valor); S.lim = 100; de();
      if ((S.F[b.dataset.filtro] || []).includes(b.dataset.valor)) irLista();
    }));
    area.querySelectorAll('.ge-li-filtro[data-filtro-viva]').forEach(b => b.addEventListener('click', () => {
      const campo = b.dataset.filtroViva, v = b.dataset.valor;
      if (iguais(S.F[campo], [v])) { S.F[campo] = []; S.lim = 100; de(); return; }
      S.F[campo] = [v]; atalho('situacao', ['viva']);
    }));
    area.querySelector('[data-em-aberto]')?.addEventListener('click', abrirAberto);
    area.querySelectorAll('[data-situacao]').forEach(b => b.addEventListener('click', () => atalho('situacao', b.dataset.situacao.split(','))));
    area.querySelectorAll('[data-atalho]').forEach(b => b.addEventListener('click', () => atalho(b.dataset.atalho, b.dataset.valores.split(','))));
    area.querySelectorAll('[data-filtro-safra]').forEach(b => b.addEventListener('click', () => atalho('safra', [b.dataset.filtroSafra])));
    const graf = g => area.querySelector(`[data-g="${g}"]`);
    cliqueColunas(graf('movimento'), i => { const m = B.meses[i]; if (m) atalho('mov', [`n:${m}`, `c:${m}`]); });
    cliqueColunas(graf('vivas'), i => { const m = B.meses[i]; if (m) atalho('vivaem', [m]); });
    // recebido do Clube: abre Vendas no canal Clube daquele mês
    if (ctx.abrirVendas) cliqueColunas(graf('recebido'), i => { const m = B.meses[i]; if (!m) return; const [y, mm] = m.split('-').map(Number); const fim = new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10); ctx.abrirVendas({ canal: 'clube', de: `${m}-01`, ate: fim }); });
    area.querySelectorAll('tr[data-sub]').forEach(tr => {
      tr.addEventListener('click', () => abrir(tr.dataset.sub));
      tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(tr.dataset.sub); } });
    });
    area.querySelector('[data-csv]')?.addEventListener('click', () => {
      const cols = [...colunasLista(), { id: 'motivo', nome: 'Motivo do cancelamento', tipo: 'texto', valor: motivoDe }, { id: 'origem', nome: 'Origem', tipo: 'texto', valor: a => a.canalNome }, { id: 'nr', nome: 'Nº na Betalabs', tipo: 'texto', valor: a => a.id }];
      U.baixar(`assinaturas-${hoje()}.csv`, U.csv(cols, U.ordenar(cols, U.aplicar(lista, def(lista), S.F), S.ord)));
    });
    if (foco) U.voltarFoco(area, foco);
    window.scrollTo(0, rolagem);
  }

  return { render, abrir };
}
