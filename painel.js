// Painéis de gestão: Painel (visão geral), Vendas e Clientes.
// Lê vendas/* e financeiro/recebiveis (gravados a cada coleta pelo coletor gestao-coletor).
// Só aparece para quem tem financeiro: true no perfil. Só leitura: nada é gravado aqui. O cadastro de clientes vem só
// da Betalabs (vendas/clientes_betalabs_pN, copiado pelo coletor); venda sem cliente da Betalabs é "Cliente não informado".
import * as M from './vendas-modelo.js';
import { colunas, ranking, segmentada, legenda, ligarDicas, cliqueColunas, real, realInteiro, realCompacto } from './graficos.js';
import { totais as totaisRecebiveis } from './financeiro.js';
import * as U from './gestao-ui.js';
import * as C from './clientes-modelo.js';
import * as A from './assinaturas-modelo.js';
import { htmlConferencia } from './fluxo/conferencia.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = x => `${x >= 0 ? '+' : '−'}${Math.abs(Math.round(x * 100))}%`;
const dataCurta = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const fimDoMes = mes => { const [a, m] = mes.split('-').map(Number); return `${mes}-${String(new Date(a, m, 0).getDate()).padStart(2, '0')}`; };
// atributo com as instruções de um clique (lido de volta com JSON.parse)
const jsonAttr = o => esc(JSON.stringify(o));

export function criarPainel(ctx) {
  // ctx: { store: () => store, pode: () => boolean, irPara: area => void, hoje?: () => 'AAAA-MM-DD', toast?: texto => void, quem?: () => nome,
  //        abrirAssinatura?: (id, { voltar }) => void, lancarVenda?: () => void, editarVenda?: idDaVenda => void,
  //        caixa?: () => ({ saldo, pagar7, receber7, atrasados (quantos), atrasadosReceber, atrasadosPagar }) | null }
  const S = { grupos: new Map(), docs: undefined, receb: undefined, erro: null, periodo: 'mes', canal: '', lanc: [], pedidos: [], versao: 0,
    vf: null, vord: { col: 'data', dir: 'desc' }, vlim: 100, vsel: '',
    cf: { busca: '', de: '', ate: '', tipo: [], uf: [], canal: [], totalMin: '', totalMax: '', pedidosMin: '', pedidosMax: '', compra: [], novo: [], voltou: [] }, cord: { col: 'total', dir: 'desc' }, clim: 100, csel: '' };
  const hoje = () => (ctx.hoje ? ctx.hoje() : M.hojeISO());
  // filtros de Vendas: começa no mês atual
  S.vf = { busca: '', de: hoje().slice(0, 8) + '01', ate: hoje(), canal: [], origem: [], fonte: [], forma: [], situacao: [], valorMin: '', valorMax: '', cliente: [], produto: [] };
  const areas = { painel: document.querySelector('#areaPainel'), vendas: document.querySelector('#areaVendas'), clientes: document.querySelector('#areaClientes') };
  let atual = null;
  ligarDicas();

  function conectar() {
    S.docs = undefined; S.receb = undefined; S.erro = null; S.lanc = []; S.pedidos = []; S.versao++;
    const s = ctx.store();
    if (!ctx.pode() || !s?.onVendas) return [];
    const re = () => { S.versao++; if (atual && !areas[atual].hidden) render(atual); ctx.aoDados?.(); };
    return [
      s.onVendas(d => { S.docs = d; S.erro = null; re(); }, err => { S.erro = err; re(); }),
      s.onFinanceiro ? s.onFinanceiro(d => { S.receb = d; re(); }, () => { S.receb = null; re(); }) : null,
      // vendas diretas: lançamentos da tela Venda direta e pedidos pagos da Produção
      s.onColecao ? s.onColecao('vendasDiretas', d => { S.lanc = d; re(); }, () => { S.lanc = []; re(); }) : null,
      s.onPedidos ? s.onPedidos(d => { S.pedidos = d; re(); }) : null,
    ];
  }

  // ---------- pedaços ----------
  const filtros = (comCanal = false, comVenda = false) => `
    <div class="ge-filtros" role="toolbar" aria-label="Filtros">
      <div class="ge-segmento" role="radiogroup" aria-label="Período">
        ${M.PERIODOS.map(p => `<button type="button" role="radio" aria-checked="${S.periodo === p.id}" data-periodo="${p.id}">${esc(p.nome)}</button>`).join('')}
      </div>
      ${comCanal ? `<select data-canal aria-label="Canal"><option value="">Todos os canais</option>${M.CANAIS.map(c => `<option value="${c.id}"${S.canal === c.id ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select>` : ''}
      ${comVenda ? BOTAO_VENDA : ''}
    </div>`;

  const delta = (agora, antes, rotulo) => {
    const v = M.variacao(agora, antes);
    if (v == null) return '<small class="ge-delta neutro">sem período anterior para comparar</small>';
    return `<small class="ge-delta ${v >= 0 ? 'sobe' : 'desce'}"><span aria-hidden="true">${v >= 0 ? '▲' : '▼'}</span> ${pct(v)} <span>vs. ${esc(rotulo)}</span></small>`;
  };
  const tile = (rot, val, extra = '') => `<div class="ge-tile"><span>${esc(rot)}</span><strong>${val}</strong>${extra}</div>`;
  // número que leva ao que o gerou: attrs = atributos do clique (data-vendas, data-clientes, data-ir...)
  const tileClique = (rot, val, extra, attrs, titulo) => `<button type="button" class="ge-tile ge-clicavel" ${attrs} title="${esc(titulo)}"><span>${esc(rot)}</span><strong>${val}</strong>${extra}</button>`;
  const cartao = (titulo, corpo, { sub = '', acao = '', classe = '', id = '' } = {}) => `
    <section class="ge-cartao ${classe}"${id ? ` id="${id}"` : ''}><header><div><h3>${esc(titulo)}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${acao}</header>${corpo}</section>`;
  const tabela = (cab, linhas, { classe = '' } = {}) => `
    <div class="ge-tabela-caixa"><table class="ge-tabela ${classe}"><thead><tr>${cab.map((c, i) => `<th${i ? ' class="num"' : ''}>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${linhas.join('')}</tbody></table></div>`;
  const ver = (rot, area) => `<button type="button" class="ge-link" data-ir="${area}">${esc(rot)} →</button>`;
  const BOTAO_VENDA = '<button type="button" class="btn btn-primary ge-acao-venda" data-lancar>+ Lançar venda</button>';
  const janelaDe = (de, ate) => `${de}|${ate}`;

  function base() {
    const vendas = M.vendasDe(S.docs || {}, M.diretasDe(S.lanc, S.pedidos), { ate: hoje() });
    const p = M.periodo(S.periodo, hoje());
    return { vendas, p, doPer: M.noPeriodo(vendas, p.de, p.ate), antes: M.noPeriodo(vendas, p.comp.de, p.comp.ate) };
  }
  const desde = vendas => { const m = M.primeiroMes(vendas); return m ? `Dados desde ${M.nomeMes(m, true)}.` : ''; };

  // ---------- Painel ----------
  // Caixa (do Fluxo de caixa): só aparece quando o app passa ctx.caixa e ele tem números
  function htmlCaixa() {
    let c = null;
    try { c = ctx.caixa?.() || null; } catch { c = null; }
    if (!c) return '';
    // cada número abre a parte do Fluxo que o forma: saldo e 7 dias no Resumo (Contas e Próximos 7 dias), atrasados em A pagar e receber
    const item = (val, rot, aba, dica) => `<div class="ge-clicavel" role="button" tabindex="0" data-ir-fluxo="${aba}" title="${esc(dica)}"><strong>${esc(realCompacto(val))}</strong><span>${esc(rot)}</span></div>`;
    return cartao('Caixa', `<div class="ge-mini ge-mini-4 ge-caixa">
        ${item(c.saldo, 'saldo nas contas', 'hoje', 'Ver o saldo de cada conta')}${item(c.receber7, 'a receber em 7 dias', 'hoje', 'Ver o que entra nos próximos 7 dias')}${item(c.pagar7, 'a pagar em 7 dias', 'hoje', 'Ver o que sai nos próximos 7 dias')}<div class="ge-clicavel" role="button" tabindex="0" data-ir-fluxo="agenda" title="Atrasados: ${esc(realCompacto(c.atrasadosReceber || 0))} a receber e ${esc(realCompacto(c.atrasadosPagar || 0))} a pagar. Abrir o Fluxo de caixa"><strong${Number(c.atrasados) > 0 ? ' class="ge-atrasado"' : ''}>${Number(c.atrasados) || 0}</strong><span>${Number(c.atrasados) === 1 ? 'atrasado' : 'atrasados'}</span></div>
      </div>`, { sub: 'Contas da empresa e o que vence nos próximos 7 dias, sem os atrasados', acao: ver('Fluxo de caixa', 'fluxo') });
  }
  // conferência automática contra as fontes (a mesma do Fluxo): aqui só aparece quando algum número não bate
  function htmlConf() {
    let J = null;
    try { J = ctx.conferencia?.() || null; } catch { J = null; }
    return J && J.difere ? htmlConferencia(J, esc) : '';
  }
  // Acesso rápido (Adriano, 12/12/2026: "a ideia do painel principal deve ser essa, facilitar o acesso"): o que mais se usa,
  // em um toque, com o número que pede atenção. A lista vem do app (ctx.atalhos); aqui só desenha e chama ctx.atalho(id).
  function htmlAtalhos() {
    let lista = [];
    try { lista = ctx.atalhos?.() || []; } catch { lista = []; }
    if (!lista.length) return '';
    return `<nav class="pn-atalhos" aria-label="Acesso rápido">${lista.map(a => `<button type="button" class="pn-atalho${a.destaque ? ' pn-atalho-destaque' : ''}" data-atalho="${esc(a.id)}">
        <span class="pn-atalho-nome">${esc(a.nome)}</span>
        ${a.valor != null ? `<strong${a.alerta ? ' class="ge-atrasado"' : ''}>${esc(a.valor)}</strong>` : ''}
        <small>${esc(a.nota || '')}</small>
      </button>`).join('')}</nav>`;
  }
  function htmlPainel() {
    const { vendas, p, doPer, antes } = base();
    const r = M.resumo(doPer), rc = M.resumo(antes);
    const t = S.receb ? totaisRecebiveis(S.receb, hoje()) : null;
    const cl = M.clientes(vendas, p.de, p.ate);
    const top = M.produtos(doPer).slice(0, 5);
    const canais = M.CANAIS.map(c => ({ ...c, valor: r.porCanal[c.id].valor }));
    const per = { de: p.de, ate: p.ate }, jan = janelaDe(p.de, p.ate);
    const vendasDo = (extra = {}) => `data-vendas="${jsonAttr({ ...per, ...extra })}"`;
    const clientesCom = o => `data-clientes="${jsonAttr(o)}"`;
    return `
      ${htmlAtalhos()}
      ${filtros(false, true)}
      ${htmlConf()}
      <div class="ge-grade ge-topo">
        <button type="button" class="ge-hero ge-clicavel" ${vendasDo()} title="Ver as vendas do período"><span>Faturamento · ${esc(p.rotulo)}</span><strong>${esc(real(r.valor))}</strong>${delta(r.valor, rc.valor, p.rotuloComp)}</button>
        ${tileClique('Pedidos', r.pedidos.toLocaleString('pt-BR'), delta(r.pedidos, rc.pedidos, p.rotuloComp), vendasDo(), 'Ver os pedidos do período')}
        ${tileClique('Ticket médio', esc(realInteiro(r.ticket)), delta(r.ticket, rc.ticket, p.rotuloComp), vendasDo(), 'Ver as vendas do período')}
        ${tileClique('A receber em 30 dias', t ? esc(realCompacto(t.trinta)) : '–', `<small class="ge-delta neutro">${t ? `${esc(realCompacto(t.sete))} nos próximos 7 dias` : 'aguardando a coleta'}</small>`, 'data-ir="financeiro"', 'Ver os recebíveis dia a dia')}
      </div>
      ${htmlCaixa()}
      <div class="ge-grade ge-2-1">
        ${cartao('Faturamento mês a mês', `<div class="ge-g" data-g="mensal"></div>${legenda(M.CANAIS)}`, { sub: `Últimos 12 meses, por canal. Toque num mês para ver as vendas dele. ${desde(vendas)}`, acao: ver('Vendas', 'vendas') })}
        ${cartao('Por canal', `${segmentada(canais)}
          <ul class="ge-lista-canais ge-lista-clique">${canais.map(c => `<li><button type="button" class="ge-li-filtro" ${vendasDo({ canal: c.id })} title="Ver as vendas deste canal"><i class="g-chave g-s-${c.id}"></i><span>${esc(c.nome)}</span><b>${esc(realInteiro(c.valor))}</b></button></li>`).join('')}</ul>`, { sub: `${esc(p.rotulo)}. Toque num canal para ver as vendas.` })}
      </div>
      <div class="ge-grade ge-3">
        ${cartao('Mais vendidos', top.length ? `<div data-top>${ranking(top.map(x => ({ nome: x.nome, valor: x.valor, canal: x.canais[0], detalhe: `${x.qtd.toLocaleString('pt-BR')} un.` })))}</div>` : '<p class="ge-vazio">Sem vendas no período.</p>', { sub: `${esc(p.rotulo)}. Toque num produto para ver as vendas.`, acao: ver('Todos', 'vendas') })}
        ${cartao('Clientes da loja', `
          <div class="ge-mini">
            <div class="ge-clicavel" role="button" tabindex="0" ${clientesCom({ compra: [jan] })} title="Ver quem comprou no período"><strong>${cl.ativos}</strong><span>compraram</span></div>
            <div class="ge-clicavel" role="button" tabindex="0" ${clientesCom({ novo: [jan] })} title="Ver quem comprou pela primeira vez no período"><strong>${cl.novos}</strong><span>novos</span></div>
            <div class="ge-clicavel" role="button" tabindex="0" ${clientesCom({ voltou: [jan] })} title="Ver quem já era cliente e voltou a comprar no período"><strong>${cl.voltaram}</strong><span>voltaram</span></div>
          </div>
          <p class="ge-nota">${Math.round(cl.recompra * 100)}% dos ${cl.total} clientes da loja já compraram mais de uma vez. <button type="button" class="ge-link" ${clientesCom({ tipo: ['recompra'] })}>Ver quem →</button></p>`, { sub: esc(p.rotulo), acao: ver('Clientes', 'clientes') })}
        ${cartao('A receber', t ? `<div class="ge-g" data-g="receber"></div><p class="ge-nota">Valores líquidos, pela data em que caem na conta. Toque para ver dia a dia.</p>` : '<p class="ge-vazio">Aguardando a primeira coleta.</p>', { sub: 'Próximos 30 dias', acao: ver('Detalhes', 'financeiro') })}
      </div>
      <p class="ge-rodape">Atualizado ${esc(atualizado())}. Vendas pagas: loja e Clube pelo Pagar.me, juntos com os pedidos da Betalabs sem contar duas vezes; Mercado Livre e outros pelo Mercado Pago, já sem estornos e sem as compras da empresa; vendas diretas lançadas no app. Toque em qualquer número para ver as vendas ou os clientes que o formam.</p>`;
  }

  // ---------- dados ligados: vendas + clientes da Betalabs + assinaturas ----------
  let cacheLig = null;
  function ligados() {
    const chave = `${S.versao}|${hoje()}`;
    if (cacheLig && cacheLig.chave === chave) return cacheLig;
    const docs = S.docs || {};
    // venda com data por vir (venda direta com o pagamento marcado para depois): fica fora do faturamento, dos clientes e
    // dos números até o dia chegar, mas já aparece na lista de Vendas como "A receber" (Adriano, 17/12/2026: lançou a venda
    // com o pagamento para amanhã e não a achou em Vendas)
    const todas = M.vendasDe(docs, M.diretasDe(S.lanc, S.pedidos)), h = hoje();
    const vendas = todas.filter(v => v.data <= h);
    const aReceber = todas.filter(v => v.data > h).map(v => ({ ...v, aReceber: true, situacao: 'A receber' }));
    const cadastro = C.lerCadastro(docs);
    const assinaturas = A.montar(A.lerAssinaturas(docs), A.pedidosDeAssinatura(docs), hoje());
    const U = C.unificar(vendas, cadastro, assinaturas);
    // venda a receber: mostra o cliente dela, sem entrar nos números do cliente até o dia chegar
    const F = C.unificar(aReceber, cadastro, []);
    for (const [vid, cid] of F.deVenda) { U.deVenda.set(vid, cid); if (!U.porId.has(cid)) U.porId.set(cid, F.porId.get(cid)); }
    const ixMarcas = M.indicePorMarca(vendas.map(v => [v.id, v]), M.marcasDaVenda);
    cacheLig = { chave, vendas, aReceber, naLista: [...vendas, ...aReceber], ixMarcas, cadastro, assinaturas, cadastroEm: docs.clientes_betalabs?.atualizado || '', assinaturasEm: docs.assinaturas_betalabs?.atualizado || '', ...U };
    return cacheLig;
  }
  const nomeForma = M.nomeForma;
  const origemDe = v => (v.manual ? 'manual' : 'api');
  const ORIGENS = [{ v: 'api', t: 'Automática (API)' }, { v: 'manual', t: 'Lançada à mão' }];
  const distintos = (lista, f) => [...new Set(lista.map(f).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')).map(x => ({ v: x, t: x }));
  const resumoItens = v => (v.itens || []).map(i => `${i.qtd > 1 ? `${i.qtd}× ` : ''}${i.nome}`).join(', ');

  // ---------- Vendas ----------
  function defVendas() {
    const { naLista: vendas, porId, deVenda } = ligados();
    return [
      { campo: 'busca', rotulo: 'Busca', tipo: 'busca', dica: 'Cliente, produto ou nº do pedido', de: v => [v.cliente?.nome, resumoItens(v), v.ref, v.betalabs, v.descricao, v.id].join(' ') },
      { campo: 'periodo', rotulo: 'Período', tipo: 'periodo', de: v => v.data },
      { campo: 'canal', rotulo: 'Canal', tipo: 'opcoes', de: v => v.canal, opcoes: M.CANAIS.map(c => ({ v: c.id, t: c.nome })) },
      { campo: 'origem', rotulo: 'Origem', tipo: 'opcoes', de: origemDe, opcoes: ORIGENS },
      { campo: 'fonte', rotulo: 'Fonte', tipo: 'opcoes', de: v => v.fonte, opcoes: distintos(vendas, v => v.fonte) },
      { campo: 'forma', rotulo: 'Pagamento', tipo: 'opcoes', de: nomeForma, opcoes: distintos(vendas, nomeForma) },
      { campo: 'situacao', rotulo: 'Situação', tipo: 'opcoes', de: v => v.situacao, opcoes: distintos(vendas, v => v.situacao) },
      { campo: 'valor', rotulo: 'Valor R$', tipo: 'faixa', de: v => v.valor },
      { campo: 'cliente', rotulo: 'Cliente', tipo: 'opcoes', semLista: true, de: v => deVenda.get(v.id) || '', opcoes: [...porId.values()].filter(c => (S.vf.cliente || []).includes(c.id)).map(c => ({ v: c.id, t: c.nome })) },
      { campo: 'produto', rotulo: 'Produto', tipo: 'opcoes', semLista: true, de: v => (v.itens || []).map(i => i.nome.trim()), opcoes: (S.vf.produto || []).map(x => ({ v: x, t: x })) },
      { campo: 'grupo', rotulo: 'Do lançamento', tipo: 'opcoes', semLista: true, de: v => [...S.grupos].filter(([, g]) => g.ids.has(v.id)).map(([k]) => k), opcoes: [...S.grupos].map(([k, g]) => ({ v: k, t: g.rotulo })) },
    ];
  }
  function colunasVendas() {
    const { deVenda, porId } = ligados();
    return [
      { id: 'data', nome: 'Data', tipo: 'data', valor: v => v.data },
      { id: 'cliente', nome: 'Cliente', tipo: 'texto', valor: v => (deVenda.get(v.id) ? porId.get(deVenda.get(v.id))?.nome || v.cliente?.nome || '' : C.NAO_INFORMADO), html: v => (deVenda.get(v.id) ? esc(porId.get(deVenda.get(v.id))?.nome || v.cliente?.nome || '') + (porId.get(deVenda.get(v.id))?.semDados ? `<small class="ge-sub">${C.SEM_DADOS}</small>` : '') : `<span class="ge-fraco">${C.NAO_INFORMADO}</span>`), filtro: v => (deVenda.get(v.id) ? { campo: 'cliente', valor: deVenda.get(v.id), rotulo: porId.get(deVenda.get(v.id))?.nome || v.cliente?.nome } : null) },
      { id: 'itens', nome: 'Itens', tipo: 'texto', valor: resumoItens, html: v => `<span class="ge-corta">${esc(resumoItens(v))}</span>` },
      { id: 'canal', nome: 'Canal', tipo: 'texto', valor: v => M.NOME_CANAL[v.canal], html: v => `<i class="g-chave g-s-${esc(v.canal)}"></i>${esc(M.NOME_CANAL[v.canal])}`, filtro: v => ({ campo: 'canal', valor: v.canal }) },
      { id: 'origem', nome: 'Origem', tipo: 'texto', valor: v => (v.manual ? 'Lançada à mão' : 'Automática'), html: v => `<span class="ge-badge ${v.manual ? 'ge-badge-manual' : 'ge-badge-api'}">${v.manual ? 'Manual' : 'API'}</span>`, filtro: v => ({ campo: 'origem', valor: origemDe(v) }) },
      { id: 'forma', nome: 'Pagamento', tipo: 'texto', valor: nomeForma, filtro: v => ({ campo: 'forma', valor: nomeForma(v) }) },
      { id: 'situacao', nome: 'Situação', tipo: 'texto', valor: v => v.situacao || '', filtro: v => (v.situacao ? { campo: 'situacao', valor: v.situacao } : null) },
      { id: 'valor', nome: 'Valor', tipo: 'moeda', valor: v => v.valor },
    ];
  }
  // a mesma janela logo antes, com os mesmos outros filtros (para a comparação dos números)
  function janelaAntes(F) {
    if (!F.de) return null;
    const ate = F.ate || hoje(), dias = Math.round((new Date(`${ate}T12:00:00`) - new Date(`${F.de}T12:00:00`)) / 864e5) + 1;
    const fim = new Date(`${F.de}T12:00:00`); fim.setDate(fim.getDate() - 1);
    const ini = new Date(fim); ini.setDate(ini.getDate() - (dias - 1));
    return { de: M.hojeISO(ini), ate: M.hojeISO(fim) };
  }
  function vendasFiltradas() {
    const def = defVendas(), { vendas, aReceber } = ligados();
    const lista = U.aplicar(vendas, def, S.vf);
    // a receber: aparece quando o período escolhido chega até hoje (o padrão), qualquer que seja a data do pagamento
    const fut = !S.vf.ate || S.vf.ate >= hoje() ? U.aplicar(aReceber, def, { ...S.vf, ate: '' }) : [];
    const tudo = [...lista, ...fut];
    const j = janelaAntes(S.vf);
    const antes = j ? U.aplicar(vendas, def, { ...S.vf, ...j }) : null;
    return { def, lista, tudo, antes, vendas };
  }
  const deltaDe = (agora, antes) => (antes == null ? '<small class="ge-delta neutro">escolha um período para comparar</small>' : delta(agora, antes, 'o mesmo tanto de dias antes'));

  function htmlVendas() {
    const { def, lista, tudo, antes } = vendasFiltradas();
    const futuras = tudo.filter(v => v.aReceber), somaFut = futuras.reduce((s, v) => s + v.valor, 0);
    const r = M.resumo(lista), rc = antes ? M.resumo(antes) : null;
    const prods = M.produtos(lista);
    const fm = M.formas(lista);
    const rot = S.vf.de || S.vf.ate ? `${S.vf.de ? U.dataBR(S.vf.de) : 'início'} a ${U.dataBR(S.vf.ate || hoje())}` : 'todo o período';
    const linhaClique = (campo, valor, conteudo, ativo) => `<li><button type="button" class="ge-li-filtro${ativo ? ' ativo' : ''}" data-filtro="${esc(campo)}" data-valor="${esc(valor)}">${conteudo}</button></li>`;
    return `
      ${U.barraFiltros(def, S.vf, { hoje: hoje(), prefixo: 'v', extra: BOTAO_VENDA })}
      <div class="ge-grade ge-topo">
        <button type="button" class="ge-hero ge-clicavel" data-ir-lista title="Ver as vendas na lista"><span>Faturamento · ${esc(rot)}</span><strong>${esc(real(r.valor))}</strong>${deltaDe(r.valor, rc?.valor)}</button>
        ${tileClique('Pedidos', r.pedidos.toLocaleString('pt-BR'), deltaDe(r.pedidos, rc?.pedidos), 'data-ir-lista', 'Ver os pedidos na lista')}
        ${tileClique('Ticket médio', esc(realInteiro(r.ticket)), deltaDe(r.ticket, rc?.ticket), 'data-ir-lista="valor"', 'Ver as vendas da maior para a menor')}
        ${tileClique('Produtos vendidos', prods.reduce((s, x) => s + x.qtd, 0).toLocaleString('pt-BR'), `<small class="ge-delta neutro">${prods.length} produtos diferentes</small>`, 'data-ir-produtos', 'Ver os produtos vendidos')}
      </div>
      ${cartao(graficoPorMes() ? 'Faturamento por mês' : 'Faturamento por dia', `<div class="ge-g" data-g="vendas"></div>${legenda(M.CANAIS.filter(c => lista.some(v => v.canal === c.id)))}`, { sub: `${esc(rot)}. Toque numa coluna para ver só ${graficoPorMes() ? 'aquele mês' : 'aquele dia'}.` })}
      <div class="ge-grade ge-2-1">
        ${cartao('Por canal', `<ul class="ge-lista-canais ge-lista-clique">${M.CANAIS.filter(c => r.porCanal[c.id].pedidos).map(c => { const x = r.porCanal[c.id]; return linhaClique('canal', c.id, `<i class="g-chave g-s-${c.id}"></i><span>${esc(c.nome)}</span><small>${x.pedidos} ped. · ticket ${esc(realInteiro(x.ticket))}</small><b>${esc(realInteiro(x.valor))}</b>`, (S.vf.canal || []).includes(c.id)); }).join('') || '<li class="ge-vazio">Sem vendas.</li>'}</ul>`, { sub: 'Toque num canal para filtrar.' })}
        ${cartao('Formas de pagamento', fm.length ? `<ul class="ge-lista-canais ge-lista-clique">${fm.map(f => linhaClique('forma', f.nome, `<span>${esc(f.nome)}</span><b>${esc(realInteiro(f.valor))}</b>`, (S.vf.forma || []).includes(f.nome))).join('')}</ul>` : '<p class="ge-vazio">Sem vendas.</p>', { sub: 'Toque para filtrar.' })}
      </div>
      <section class="ge-cartao" id="listaVendas">
        <header><div><h3>Vendas</h3><p>${lista.length.toLocaleString('pt-BR')} ${lista.length === 1 ? 'venda' : 'vendas'} · ${esc(real(r.valor))}.${futuras.length ? ` Mais ${futuras.length} a receber (${esc(real(somaFut))}), que ${futuras.length === 1 ? 'entra' : 'entram'} no faturamento quando chegar o dia do pagamento.` : ''} Toque numa venda para ver os detalhes; toque no cliente, canal, origem ou pagamento para filtrar.</p></div>
        <div class="ge-acoes-cartao"><button type="button" class="btn" data-csv="vendas">Baixar CSV</button></div></header>
        ${U.tabela(colunasVendas(), tudo, { ordem: S.vord, limite: S.vlim, selecionada: S.vsel, vazio: 'Nenhuma venda com esses filtros. Tire um filtro ou aumente o período.', totais: lista.length ? { valor: r.valor } : null })}
      </section>
      ${cartao('Produtos', prods.length ? `<ul class="ge-lista-canais ge-lista-clique">${prods.slice(0, 15).map(x => linhaClique('produto', x.nome, `<span>${esc(x.nome)}</span><small>${x.qtd.toLocaleString('pt-BR')} un.</small><b>${esc(realInteiro(x.valor))}</b>`, (S.vf.produto || []).includes(x.nome))).join('')}</ul>` : '<p class="ge-vazio">Sem vendas.</p>', { sub: `Do maior faturamento para o menor${prods.length > 15 ? ' (15 primeiros)' : ''}. Toque para filtrar.`, id: 'produtosVendas' })}
      <p class="ge-rodape">Atualizado ${esc(atualizado())}. ${desde(ligados().vendas)} Vendas pagas: loja e Clube pelo Pagar.me (com a Betalabs, sem contar duas vezes), Mercado Livre pelo Mercado Pago, vendas diretas e pedidos pagos da Produção. Só leitura: nada é alterado na Betalabs, no Pagar.me ou no Mercado Pago.</p>`;
  }
  const graficoPorMes = () => { const de = S.vf.de || ligados().vendas[0]?.data || hoje(); const ate = S.vf.ate || hoje(); return (new Date(`${ate}T12:00:00`) - new Date(`${de}T12:00:00`)) / 864e5 > 62; };

  // detalhes de uma venda (painel lateral)
  function abrirVenda(id, { voltar = null } = {}) {
    const { naLista, deVenda, porId } = ligados();
    const v = naLista.find(x => x.id === id);
    if (!v) return;
    S.vsel = id;
    const cli = porId.get(deVenda.get(v.id));
    const sid = assinaturaDaVenda(v);
    const podeEditar = v.manual && /^(vd|pd)-/.test(v.id) && typeof ctx.editarVenda === 'function';
    const campos = [
      ['Data', U.dataBR(v.data)], ['Canal', M.NOME_CANAL[v.canal]], ['Origem', v.manual ? 'Lançada à mão' : 'Automática (API)'], ['Fonte', v.fonte || ''],
      ['Pagamento', nomeForma(v)], ...(v.partes || []).map(x => [`Pago com ${M.FORMAS[x.forma] || 'outra forma'}`, real(x.valor)]), ['Situação', v.situacao || ''], ['Nº na fonte', v.ref || v.betalabs || v.id.replace(/^[a-z]+-/, '')], ...(v.betalabs && v.fonte !== 'Betalabs' ? [['Pedido na Betalabs', v.betalabs]] : []),
    ];
    const html = `
      ${voltar ? '<button type="button" class="ge-link ge-voltar" data-voltar>← Voltar</button>' : ''}
      <div class="ge-lado-total"><span>Valor</span><strong>${esc(real(v.valor))}</strong>${v.liquido != null && v.liquido !== v.valor ? `<small>${esc(real(v.liquido))} caiu na conta, sem as taxas</small>` : ''}</div>
      ${v.aReceber ? `<p class="ge-nota">A receber em ${esc(U.dataBR(v.data))}: entra no faturamento e nos números quando chegar esse dia.</p>` : ''}
      <dl class="ge-ficha">${campos.filter(([, x]) => x).map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
      <h3 class="ge-lado-h">Cliente</h3>
      ${cli ? `<p class="ge-lado-cli"><b>${esc(cli.nome)}</b><small>${cli.pedidos} ${cli.pedidos === 1 ? 'pedido' : 'pedidos'} · ${esc(real(cli.total))} no total</small></p>
        <div class="vd-botoes"><button type="button" class="btn" data-lado-cli="${esc(cli.id)}">Ver cliente</button><button type="button" class="btn" data-lado-filtrar="${esc(cli.id)}">Só vendas deste cliente</button></div>` : `<p class="ge-vazio">${C.NAO_INFORMADO}. ${v.canal === 'ml' || v.canal === 'outros' ? 'O Mercado Pago não informa o cliente.' : 'Esta venda não tem cliente na Betalabs nem na Pagar.me.'}</p>`}
      <h3 class="ge-lado-h">Itens</h3>
      ${U.tabela([{ id: 'nome', nome: 'Item', tipo: 'texto', valor: i => i.nome }, { id: 'qtd', nome: 'Qtd.', tipo: 'numero', valor: i => i.qtd }, { id: 'valor', nome: 'Valor', tipo: 'moeda', valor: i => i.valor }], (v.itens || []).map((i, k) => ({ ...i, id: String(k) })), { clicavel: false })}
      ${v.obs ? `<p class="ge-nota">${esc(v.obs)}</p>` : ''}
      ${htmlNoFluxo(v)}
      ${podeEditar || sid ? `<div class="vd-botoes">${podeEditar ? `<button type="button" class="btn" data-editar-venda>Editar lançamento</button>` : ''}${sid ? '<button type="button" class="btn" data-ver-assinatura>Ver assinatura</button>' : ''}</div>` : ''}
      <p class="ge-nota">${!v.manual ? 'Vem da fonte por leitura automática: o app não altera nada lá.' : v.origem === 'pedido' ? `Pedido da Produção marcado como pago. ${podeEditar ? 'Para mudar, toque em Abrir o pedido.' : 'Para mudar, abra o pedido na Produção.'}` : podeEditar ? 'Lançada no app. Para mudar, toque em Editar lançamento.' : 'Lançada no app. Para mudar, abra a tela Venda direta.'}</p>`;
    const corpo = U.abrirLado(v.itens?.[0]?.nome || 'Venda', html, { voltar, subtitulo: `${U.dataBR(v.data)} · ${M.NOME_CANAL[v.canal]}`, aoFechar: () => { S.vsel = ''; marcarSelecao(); } });
    marcarSelecao();
    corpo.querySelector('[data-voltar]')?.addEventListener('click', voltar);
    corpo.querySelector('[data-lado-cli]')?.addEventListener('click', e => abrirCliente(e.currentTarget.dataset.ladoCli, { voltar: () => abrirVenda(id, { voltar }) }));
    corpo.querySelector('[data-lado-filtrar]')?.addEventListener('click', e => { filtrarVendasDoCliente(e.currentTarget.dataset.ladoFiltrar); });
    corpo.querySelector('[data-editar-venda]')?.addEventListener('click', () => { U.fecharLado(); ctx.editarVenda(v.id); });
    corpo.querySelector('[data-ver-assinatura]')?.addEventListener('click', () => ctx.abrirAssinatura(sid, { voltar: () => abrirVenda(id, { voltar }) }));
    corpo.querySelectorAll('[data-lado-lanc]').forEach(b => b.addEventListener('click', () => ctx.abrirLancamento(b.dataset.ladoLanc)));
  }
  // os lançamentos do fluxo de caixa que trazem esta venda (a entrada, a liberação da Pagar.me ou do Mercado Pago, a taxa)
  function htmlNoFluxo(v) {
    if (typeof ctx.lancamentosDaVenda !== 'function' || typeof ctx.abrirLancamento !== 'function') return '';
    const ls = ctx.lancamentosDaVenda(M.marcasDaVenda(v));
    if (ls == null) return '';
    const linha = l => `<li><button type="button" class="ge-li-filtro" data-lado-lanc="${esc(l.id)}" title="Abrir o lançamento"><span>${esc(U.dataBR(l.data))} · ${esc(l.descricao)}<small class="ge-sub">${esc(l.conta)} · ${l.status === 'previsto' ? 'previsto' : 'já aconteceu'}${l.vendas > 1 ? ` · junta ${l.vendas} vendas` : ''}</small></span><b class="${l.tipo === 'saida' ? 'fx-neg' : ''}">${l.tipo === 'saida' ? '− ' : ''}${esc(real(l.valor))}</b></button></li>`;
    return `<h3 class="ge-lado-h">No fluxo de caixa</h3>${ls.length ? `<ul class="ge-lista-canais ge-lista-clique">${ls.map(linha).join('')}</ul><p class="ge-nota">Toque para abrir o lançamento.</p>`
      : '<p class="ge-vazio">Nenhum lançamento do fluxo traz esta venda ainda: o dinheiro entra quando a Pagar.me ou o Mercado Pago libera, ou quando o extrato do banco mostra. Venda de antes do fluxo integrado entrou pelo extrato, sem a marca da venda.</p>'}`;
  }
  // de um lançamento do fluxo: as vendas e as assinaturas que ele traz (o Fluxo mostra os botões no formulário)
  function ligacoesDoLancamento(d) {
    const { vendas, ixMarcas, assinaturas } = ligados();
    const marcas = M.marcasDoLancamento(d);
    const ids = new Set(M.idsPorMarcas(marcas, ixMarcas));
    const subs = [...marcas].filter(m => m.startsWith('ass:')).map(m => m.slice(4)).filter(sid => assinaturas.some(a => String(a.id) === sid));
    return { vendas: vendas.filter(v => ids.has(v.id)), assinaturas: subs };
  }
  // abre Vendas só com estas vendas (etiqueta "Do lançamento", que sai no × como os outros filtros)
  function abrirVendasDe(ids, rotulo) {
    S.grupos.set('g1', { ids: new Set(ids), rotulo });
    const F = U.filtroVazio(defVendas());
    F.grupo = ['g1'];
    S.vf = F; S.vlim = 100;
    U.fecharLado();
    ctx.irPara('vendas');
    rolarAte('vendas', '#listaVendas');
  }
  // assinatura do Clube de onde veio a venda: o código que a Betalabs grava no pedido ou, se faltar, o pedido nos ciclos da assinatura
  function assinaturaDaVenda(v) {
    if (!ctx.abrirAssinatura) return '';
    const { assinaturas } = ligados();
    if (v.assinatura && assinaturas.some(a => String(a.id) === v.assinatura)) return v.assinatura;
    if (!v.betalabs) return '';
    const a = assinaturas.find(x => (x.pedidos || []).some(p => String(p.id) === v.betalabs));
    return a ? String(a.id) : '';
  }
  function marcarSelecao() {
    const a = areas[atual];
    a?.querySelectorAll('tr[data-linha]').forEach(tr => { if (tr.dataset.linha === (atual === 'vendas' ? S.vsel : S.csel)) tr.setAttribute('aria-selected', 'true'); else tr.removeAttribute('aria-selected'); });
  }
  const filtrarVendasDoCliente = cid => abrirVendas({ cliente: cid });

  // Abre Vendas só com os filtros dados (os outros são limpos) e rola até a lista.
  // o: { de, ate, busca, canal, origem, fonte, forma, situacao, cliente, produto } (texto ou lista nos campos de opção)
  const CAMPOS_VENDA = ['canal', 'origem', 'fonte', 'forma', 'situacao', 'cliente', 'produto'];
  function abrirVendas(o = {}) {
    const F = U.filtroVazio(defVendas());
    if (o.de) F.de = String(o.de);
    if (o.ate) F.ate = String(o.ate);
    if (o.busca) F.busca = String(o.busca);
    for (const k of CAMPOS_VENDA) if (o[k] != null && o[k] !== '') F[k] = [].concat(o[k]).map(String);
    S.vf = F; S.vlim = 100;
    U.fecharLado();
    ctx.irPara('vendas');
    rolarAte('vendas', '#listaVendas');
  }
  // Abre Clientes só com os filtros dados e rola até a lista.
  // o: { de, ate (última compra), tipo, uf, canal, compra, novo, voltou: ['AAAA-MM-DD|AAAA-MM-DD'] }
  const CAMPOS_CLIENTE = ['tipo', 'uf', 'canal', 'compra', 'novo', 'voltou'];
  function abrirClientes(o = {}) {
    const F = U.filtroVazio(defClientes());
    if (o.de) F.de = String(o.de);
    if (o.ate) F.ate = String(o.ate);
    for (const k of CAMPOS_CLIENTE) if (o[k] != null && o[k] !== '') F[k] = [].concat(o[k]).map(String);
    S.cf = F; S.clim = 100;
    U.fecharLado();
    ctx.irPara('clientes');
    rolarAte('clientes', '#listaClientes');
  }
  const rolarAte = (tela, sel) => setTimeout(() => areas[tela]?.querySelector(sel)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);

  // ---------- Clientes (cadastro só da Betalabs, só leitura) ----------
  const tagsCliente = c => [c.assinante ? 'assinante' : '', c.clube ? 'clube' : '', c.pedidos > 1 ? 'recompra' : '', c.pedidos === 0 ? 'semcompra' : '', c.semDados ? 'semdados' : c.cadastro ? '' : 'semcadastro'].filter(Boolean);
  function defClientes() {
    const { clientes } = ligados();
    return [
      { campo: 'busca', rotulo: 'Busca', tipo: 'busca', dica: 'Nome, e-mail, telefone, CPF, cidade', de: c => [c.nome, c.email, c.telefone, c.cadastro?.documento, c.cidade, c.uf, ...(c.cadastro?.tags || [])].join(' ') },
      { campo: 'periodo', rotulo: 'Última compra', tipo: 'periodo', de: c => c.ultima },
      { campo: 'tipo', rotulo: 'Situação', tipo: 'opcoes', de: tagsCliente, opcoes: [{ v: 'assinante', t: 'Assinatura ativa' }, { v: 'clube', t: 'Já foi do Clube' }, { v: 'recompra', t: 'Comprou mais de uma vez' }, { v: 'semcompra', t: 'Sem compras' }, { v: 'semcadastro', t: 'Cadastro ainda não copiado' }, { v: 'semdados', t: 'Cliente sem dados (só o nome, venda lançada no app)' }] },
      { campo: 'uf', rotulo: 'UF', tipo: 'opcoes', de: c => c.uf, opcoes: distintos(clientes, c => c.uf) },
      { campo: 'canal', rotulo: 'Canal', tipo: 'opcoes', de: c => [...c.canais], opcoes: M.CANAIS.map(c => ({ v: c.id, t: c.nome })) },
      { campo: 'total', rotulo: 'Total R$', tipo: 'faixa', de: c => c.total },
      { campo: 'pedidos', rotulo: 'Pedidos', tipo: 'faixa', de: c => c.pedidos },
      // janelas que chegam de um toque num número (Painel, topo de Clientes, gráfico): não aparecem como lista, só como etiqueta
      { campo: 'compra', rotulo: 'Comprou', tipo: 'opcoes', semLista: true, de: c => (S.cf.compra || []).filter(k => c.vendas.some(v => naJanela(v.data, k))), opcoes: (S.cf.compra || []).map(k => ({ v: k, t: rotuloJanela(k) })) },
      { campo: 'novo', rotulo: 'Primeira compra', tipo: 'opcoes', semLista: true, de: c => (S.cf.novo || []).filter(k => naJanela(c.primeira, k)), opcoes: (S.cf.novo || []).map(k => ({ v: k, t: rotuloJanela(k) })) },
      { campo: 'voltou', rotulo: 'Voltou a comprar', tipo: 'opcoes', semLista: true, de: c => (S.cf.voltou || []).filter(k => c.primeira && c.primeira < k.slice(0, 10) && c.vendas.some(v => naJanela(v.data, k))), opcoes: (S.cf.voltou || []).map(k => ({ v: k, t: rotuloJanela(k) })) },
    ];
  }
  // janela 'AAAA-MM-DD|AAAA-MM-DD' (de|até)
  const naJanela = (data, k) => { const [de, ate] = String(k).split('|'); return Boolean(data) && data >= de && data.slice(0, 10) <= ate; };
  const rotuloJanela = k => {
    const [de, ate] = String(k).split('|');
    if (de.endsWith('-01') && de.slice(0, 7) === ate.slice(0, 7) && (ate === fimDoMes(de.slice(0, 7)) || ate === hoje())) return M.nomeMes(de.slice(0, 7), true);
    return `${U.dataBR(de)} a ${U.dataBR(ate)}`;
  };
  function colunasClientes() {
    return [
      { id: 'nome', nome: 'Cliente', tipo: 'texto', valor: c => c.nome, html: c => `${esc(c.nome)}${c.semDados ? `<small class="ge-sub">${C.SEM_DADOS}</small>` : ''}${c.doPagarme ? '<small class="ge-sub">Cadastro da Pagar.me</small>' : ''}${c.assinante ? ' <span class="ge-selo">Clube</span>' : ''}${c.cadastro?.pj ? '<small class="ge-sub">Empresa</small>' : ''}` },
      { id: 'email', nome: 'E-mail', tipo: 'texto', valor: c => c.email },
      { id: 'telefone', nome: 'Telefone', tipo: 'texto', valor: c => c.telefone },
      { id: 'cidade', nome: 'Cidade', tipo: 'texto', valor: c => [c.cidade, c.uf].filter(Boolean).join(' / ') },
      { id: 'pedidos', nome: 'Pedidos', tipo: 'numero', valor: c => c.pedidos },
      { id: 'total', nome: 'Total comprado', tipo: 'moeda', valor: c => c.total },
      { id: 'ticket', nome: 'Ticket médio', tipo: 'moeda', valor: c => (c.pedidos ? c.ticket : null) },
      { id: 'ultima', nome: 'Última compra', tipo: 'data', valor: c => c.ultima },
      { id: 'desde', nome: 'Cadastro desde', tipo: 'data', valor: c => c.clienteDesde },
    ];
  }
  function htmlClientes() {
    const { vendas, p } = base();
    const cl = M.clientes(vendas, p.de, p.ate);
    const def = defClientes(), { clientes, cadastro, cadastroEm } = ligados();
    const lista = U.aplicar(clientes, def, S.cf);
    const soma = lista.reduce((s, c) => s + c.total, 0), ped = lista.reduce((s, c) => s + c.pedidos, 0);
    const semCad = clientes.filter(c => !c.cadastro).length;
    const jan = janelaDe(p.de, p.ate), ativos = clientes.filter(c => c.assinante).length;
    const com = o => `data-clientes="${jsonAttr(o)}"`;
    return `
      ${filtros()}
      <div class="ge-grade ge-topo">
        <button type="button" class="ge-hero ge-clicavel" ${com({ compra: [jan] })} title="Ver quem comprou no período"><span>Clientes que compraram · ${esc(p.rotulo)}</span><strong>${cl.ativos.toLocaleString('pt-BR')}</strong><small class="ge-delta neutro">${cl.novos} novos e ${cl.voltaram} que já eram clientes</small></button>
        ${tileClique('Clientes na Betalabs', cadastro.length.toLocaleString('pt-BR'), `<small class="ge-delta neutro">${ativos} com assinatura ativa</small>`, com({}), 'Ver todos os clientes, sem filtros')}
        ${tileClique('Compraram mais de uma vez', `${Math.round(cl.recompra * 100)}%`, '<small class="ge-delta neutro">dos clientes da Betalabs com compra</small>', com({ tipo: ['recompra'] }), 'Ver quem comprou mais de uma vez')}
        ${tileClique('Novos no período', cl.novos.toLocaleString('pt-BR'), '<small class="ge-delta neutro">primeira compra</small>', com({ novo: [jan] }), 'Ver quem comprou pela primeira vez no período')}
      </div>
      <section class="ge-cartao" id="listaClientes">
        <header><div><h3>Controle de clientes</h3><p>${lista.length.toLocaleString('pt-BR')} ${lista.length === 1 ? 'cliente' : 'clientes'} · ${ped.toLocaleString('pt-BR')} pedidos · ${esc(real(soma))}. Toque num cliente para ver o cadastro completo e o histórico.</p></div>
        <div class="ge-acoes-cartao"><button type="button" class="btn" data-csv="clientes">Baixar CSV</button></div></header>
        ${U.barraFiltros(def, S.cf, { hoje: hoje(), prefixo: 'c' })}
        ${U.tabela(colunasClientes(), lista, { ordem: S.cord, limite: S.clim, selecionada: S.csel, vazio: clientes.length ? 'Nenhum cliente com esses filtros.' : 'O cadastro de clientes chega da Betalabs na próxima coleta.' })}
      </section>
      ${cartao('Novos e que voltaram, mês a mês', `<div class="ge-g" data-g="clientes"></div>${legenda([{ id: 'clube', nome: 'Já eram clientes' }, { id: 'loja', nome: 'Novos' }])}`, { sub: `Últimos 12 meses, clientes da Betalabs. Toque num mês para ver quem comprou nele. No começo da série, "novo" inclui quem já era cliente antes de ${esc(M.nomeMes(M.primeiroMes(vendas) || M.ultimosMeses(hoje())[0], true))}.` })}
      <p class="ge-rodape">Cadastro copiado da Betalabs ${cadastroEm ? esc(quando(cadastroEm)) : 'na próxima coleta'}${semCad ? ` (${semCad} ${semCad === 1 ? 'cliente das vendas ainda sem o cadastro copiado' : 'clientes das vendas ainda sem o cadastro copiado'})` : ''}. A Betalabs é a única fonte do cadastro: o app só lê, não cadastra nem altera nada. Venda sem cliente na Betalabs (Mercado Livre, venda direta) aparece como "${C.NAO_INFORMADO}".</p>`;
  }
  const quando = ts => { const t = new Date(ts), min = Math.round((Date.now() - t) / 60000); return isNaN(min) ? '' : min < 2 ? 'agora' : min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.round(min / 60)} h` : `em ${t.toLocaleDateString('pt-BR')}`; };

  // perfil do cliente (painel lateral): cadastro completo da Betalabs, assinaturas e compras
  function abrirCliente(id, { voltar = null } = {}) {
    const { porId } = ligados();
    const c = porId.get(id);
    if (!c) return;
    S.csel = id;
    const d = c.cadastro || {};
    const ficha = c.cadastro ? [
      ['Tipo', d.pj ? 'Empresa' : 'Pessoa'], [d.pj ? 'CNPJ' : 'CPF', d.documento], [d.pj ? 'Inscrição estadual' : 'RG', d.documento2],
      ['E-mail', d.email], ['Telefone', (d.telefones || []).map(C.telefoneTexto).filter(Boolean).join(' · ')],
      ['Nascimento', U.dataBR(d.nascimento)], ['Sexo', d.genero === 'f' ? 'Feminino' : d.genero === 'm' ? 'Masculino' : d.genero],
      ...(d.enderecos || []).map((e, k) => [d.enderecos.length > 1 ? `Endereço ${k + 1}` : 'Endereço', C.enderecoTexto(e)]),
      ['Consumidor final', d.consumidorFinal == null ? '' : d.consumidorFinal ? 'Sim' : 'Não (revenda)'], ['Etiquetas', (d.tags || []).join(', ')],
      ...(c.doPagarme ? [['Código na Pagar.me', d.id]] : [['Cadastro na Betalabs', U.dataBR(d.criadoEm)], ['Última alteração lá', U.dataBR(d.atualizadoEm)], ['Código na Betalabs', d.id]]),
      ...Object.entries(d.outros || {}).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k.replace(/_/g, ' '), String(v)]),
    ].filter(([, x]) => x) : [];
    const subs = c.assinaturas.slice().sort((a, b) => String(b.inicio).localeCompare(String(a.inicio)));
    const html = `
      ${voltar ? '<button type="button" class="ge-link ge-voltar" data-voltar>← Voltar</button>' : ''}
      <div class="ge-mini ge-mini-4"><div><strong>${esc(realInteiro(c.total))}</strong><span>total comprado</span></div><div><strong>${c.pedidos}</strong><span>${c.pedidos === 1 ? 'pedido' : 'pedidos'}</span></div><div><strong>${c.pedidos ? esc(realInteiro(c.ticket)) : '–'}</strong><span>ticket médio</span></div><div><strong>${c.ultima ? esc(U.dataBR(c.ultima)) : '–'}</strong><span>última compra</span></div></div>
      <h3 class="ge-lado-h">${c.doPagarme ? 'Cadastro da Pagar.me' : 'Cadastro na Betalabs'}</h3>
      ${c.doPagarme ? '<p class="ge-nota">Cliente de venda paga por link criado direto na Pagar.me, sem cadastro na Betalabs. Os dados vêm da Pagar.me e o cadastro fica só no app. Se ele for cadastrado na Betalabs com o mesmo CPF, e-mail ou nome, as vendas passam para o cadastro de lá sozinhas.</p>' : ''}
      ${ficha.length ? `<dl class="ge-ficha">${ficha.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>` : c.semDados ? `<p class="ge-vazio">${C.SEM_DADOS}: só o nome digitado na venda lançada no app, sem cadastro na Betalabs. Se ele for cadastrado lá com o mesmo nome, as vendas passam para o cadastro sozinhas.</p>` : '<p class="ge-vazio">O cadastro deste cliente chega da Betalabs na próxima coleta.</p>'}
      ${subs.length ? `<h3 class="ge-lado-h">Assinaturas</h3><div data-t-subs>${U.tabela([
        { id: 'plano', nome: 'Plano', tipo: 'texto', valor: a => a.nomePlano },
        { id: 'status', nome: 'Situação', tipo: 'texto', valor: a => A.nomeStatus(a.status), html: a => `<span class="ge-st ge-st-${esc(a.status)}">${esc(A.nomeStatus(a.status))}</span>` },
        { id: 'inicio', nome: 'Desde', tipo: 'data', valor: a => a.inicio },
        { id: 'valor', nome: 'Por mês', tipo: 'moeda', valor: a => a.valorMes },
      ], subs, { clicavel: Boolean(ctx.abrirAssinatura) })}</div>${ctx.abrirAssinatura ? '<p class="ge-nota">Toque numa assinatura para ver as cobranças e os pedidos dela.</p>' : ''}` : ''}
      <div class="vd-botoes">${c.pedidos ? '<button type="button" class="btn" data-ver-vendas>Ver na lista de vendas</button>' : ''}</div>
      <h3 class="ge-lado-h">Histórico de compras</h3>
      <div data-t-vendas>${U.tabela([
        { id: 'data', nome: 'Data', tipo: 'data', valor: v => v.data },
        { id: 'itens', nome: 'Itens', tipo: 'texto', valor: resumoItens, html: v => `<span class="ge-corta">${esc(resumoItens(v))}</span>` },
        { id: 'canal', nome: 'Canal', tipo: 'texto', valor: v => M.NOME_CANAL[v.canal], html: v => `<i class="g-chave g-s-${esc(v.canal)}"></i>${esc(M.NOME_CANAL[v.canal])}` },
        { id: 'valor', nome: 'Valor', tipo: 'moeda', valor: v => v.valor },
      ], c.vendas, { vazio: 'Ainda sem compras.', totais: c.vendas.length ? { valor: c.total } : null })}</div>
      ${c.vendas.length ? '<p class="ge-nota">Toque numa compra para ver os detalhes.</p>' : ''}
      <p class="ge-nota">Dados da Betalabs, só leitura. Para corrigir o cadastro, altere na Betalabs; a cópia aqui se atualiza sozinha na coleta seguinte.</p>`;
    const corpo = U.abrirLado(c.nome, html, { voltar, subtitulo: c.primeira ? `Cliente desde ${U.dataBR(c.primeira)}` : (c.clienteDesde ? `Cadastro desde ${U.dataBR(c.clienteDesde)}` : 'Sem compras ainda'), largo: true, aoFechar: () => { S.csel = ''; marcarSelecao(); } });
    marcarSelecao();
    corpo.querySelector('[data-voltar]')?.addEventListener('click', voltar);
    corpo.querySelector('[data-ver-vendas]')?.addEventListener('click', () => filtrarVendasDoCliente(c.id));
    const tSubs = corpo.querySelector('[data-t-subs]'), tVendas = corpo.querySelector('[data-t-vendas]');
    const parado = () => {}; // as tabelas do painel lateral não reordenam
    if (tSubs && ctx.abrirAssinatura) U.ligarTabela(tSubs, { aoOrdenar: parado, aoAbrir: sid => ctx.abrirAssinatura(sid, { voltar: () => abrirCliente(id, { voltar }) }) });
    if (tVendas) U.ligarTabela(tVendas, { aoOrdenar: parado, aoAbrir: vid => abrirVenda(vid, { voltar: () => abrirCliente(id, { voltar }) }) });
  }

  function baixarCSV(tipo) {
    const dia = hoje();
    if (tipo === 'vendas') {
      const { lista } = vendasFiltradas();
      U.baixar(`vendas-${dia}.csv`, U.csv(colunasVendas(), U.ordenar(colunasVendas(), lista, S.vord)));
    } else {
      const lista = U.aplicar(ligados().clientes, defClientes(), S.cf);
      U.baixar(`clientes-${dia}.csv`, U.csv(colunasClientes(), U.ordenar(colunasClientes(), lista, S.cord)));
    }
  }

  function atualizado() {
    const ts = Object.values(S.docs || {}).map(d => d?.atualizado).filter(Boolean).sort().pop();
    if (!ts) return 'agora';
    const t = new Date(ts), min = Math.round((Date.now() - t) / 60000);
    if (min < 2) return 'agora'; if (min < 60) return `há ${min} min`;
    if (min < 1440) return `há ${Math.round(min / 60)} h`;
    return `em ${t.toLocaleDateString('pt-BR')}`;
  }

  // ---------- gráficos (dependem da largura) ----------
  function desenhar(el) {
    const w = Math.floor(el.clientWidth);
    if (!w) return;
    const { vendas } = base();
    const tipo = el.dataset.g;
    const alt = w < 520 ? 200 : 240;
    // faixa de datas de cada coluna (o toque na coluna leva às vendas ou clientes dela)
    const mesInteiro = m => ({ de: `${m}-01`, ate: fimDoMes(m) < hoje() ? fimDoMes(m) : hoje() });
    if (tipo === 'mensal') {
      const meses = M.ultimosMeses(hoje()), pm = M.porMes(vendas, meses);
      el._faixas = meses.map(mesInteiro);
      el.innerHTML = colunas({ largura: w, altura: alt, categorias: meses.map(m => ({ rotulo: M.nomeMes(m), dica: M.nomeMes(m, true) })),
        series: M.CANAIS.map(c => ({ id: c.id, nome: c.nome, valores: pm.map(x => x[c.id]) })), destaque: meses.length - 1 });
    } else if (tipo === 'vendas') {
      const { lista } = vendasFiltradas();
      const series = M.CANAIS.filter(c => lista.some(v => v.canal === c.id));
      const de = S.vf.de || lista.map(v => v.data).sort()[0] || hoje(), ate = S.vf.ate || hoje();
      if (graficoPorMes()) {
        const meses = []; for (let m = de.slice(0, 7); m <= ate.slice(0, 7); ) { meses.push(m); const d = new Date(`${m}-01T12:00:00`); d.setMonth(d.getMonth() + 1); m = d.toISOString().slice(0, 7); }
        const pm = M.porMes(lista, meses.slice(-36));
        el._faixas = meses.slice(-36).map(m => { const f = mesInteiro(m); return { de: S.vf.de > f.de ? S.vf.de : f.de, ate: S.vf.ate && S.vf.ate < f.ate ? S.vf.ate : f.ate }; });
        el.innerHTML = colunas({ largura: w, altura: alt, categorias: meses.slice(-36).map(m => ({ rotulo: M.nomeMes(m), dica: M.nomeMes(m, true) })), series: series.map(c => ({ id: c.id, nome: c.nome, valores: pm.map(x => x[c.id]) })) });
      } else {
        const pd = M.porDia(lista, de, ate);
        el._faixas = pd.map(d => ({ de: d.dia, ate: d.dia }));
        el.innerHTML = colunas({ largura: w, altura: alt, rotuloTopo: false, categorias: pd.map(d => ({ rotulo: d.dia.slice(8), dica: dataCurta(d.dia) })), series: series.map(c => ({ id: c.id, nome: c.nome, valores: pd.map(x => x[c.id]) })) });
      }
    } else if (tipo === 'clientes') {
      const meses = M.ultimosMeses(hoje()), cm = M.clientesPorMes(vendas, meses);
      el._faixas = meses.map(mesInteiro);
      el.innerHTML = colunas({ largura: w, altura: alt, formato: v => `${v} clientes`, categorias: meses.map(m => ({ rotulo: M.nomeMes(m), dica: M.nomeMes(m, true) })),
        series: [{ id: 'clube', nome: 'Já eram clientes', valores: cm.map(x => x.voltaram) }, { id: 'loja', nome: 'Novos', valores: cm.map(x => x.novos) }], destaque: meses.length - 1 });
    } else if (tipo === 'receber' && S.receb) {
      const dias = totaisRecebiveis(S.receb, hoje()).dias.slice(0, 30);
      el.innerHTML = colunas({ largura: w, altura: 170, rotuloTopo: false, categorias: dias.map(d => ({ rotulo: dataCurta(d.data), dica: dataCurta(d.data) })),
        series: [{ id: 'clube', nome: 'Pagar.me', valores: dias.map(d => d.pagarme || 0) }, { id: 'ml', nome: 'Mercado Pago', valores: dias.map(d => d.mercadopago || 0) }] });
    }
  }
  const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(es => es.forEach(e => desenhar(e.target))) : null;

  function render(tela, { foco = '' } = {}) {
    atual = tela;
    const area = areas[tela];
    if (!area) return;
    const pagina = h => `<div class="ge-pagina">${h}</div>`;
    if (!ctx.pode()) { area.innerHTML = pagina(U.estado('semAcesso')); return; }
    if (S.erro) {
      U.fecharLado();
      const msg = S.erro?.code === 'permission-denied' ? 'Sem permissão para ler as vendas. Saia e entre de novo com a sua conta.' : 'Não foi possível carregar as vendas agora. Verifique a internet; os dados voltam sozinhos.';
      area.innerHTML = pagina(U.estado('erro', msg)); return;
    }
    if (S.docs === undefined) { if (!area.querySelector('.ge-pagina')) area.innerHTML = pagina(U.estado('carregando', 'Lendo as vendas.')); else area.classList.add('ge-recarregando'); return; }
    area.classList.remove('ge-recarregando');
    const rolagem = window.scrollY;
    const html = tela === 'painel' ? htmlPainel() : tela === 'vendas' ? htmlVendas() : htmlClientes();
    area.innerHTML = pagina(html);
    area.querySelectorAll('[data-g]').forEach(el => { desenhar(el); obs?.observe(el); });
    area.querySelectorAll('[data-periodo]').forEach(b => b.addEventListener('click', () => { S.periodo = b.dataset.periodo; render(tela); }));
    area.querySelector('[data-canal]')?.addEventListener('change', e => { S.canal = e.target.value; render(tela); });
    // "Mais vendidos": cada produto leva às vendas dele no período
    if (tela === 'painel') {
      const p = M.periodo(S.periodo, hoje()), top = M.produtos(base().doPer).slice(0, 5);
      area.querySelectorAll('[data-top] .g-ranking > li').forEach((li, i) => {
        if (!top[i]) return;
        li.dataset.vendas = JSON.stringify({ de: p.de, ate: p.ate, produto: top[i].nome });
        li.setAttribute('role', 'button'); li.classList.add('ge-rk-clicavel'); li.title = 'Ver as vendas deste produto';
      });
    }
    area.querySelectorAll('[data-ir]').forEach(b => b.addEventListener('click', () => ctx.irPara(b.dataset.ir)));
    area.querySelectorAll('[data-ir-fluxo]').forEach(b => b.addEventListener('click', () => (ctx.irFluxo ? ctx.irFluxo(b.dataset.irFluxo) : ctx.irPara('fluxo'))));
    area.querySelectorAll('[data-atalho]').forEach(b => b.addEventListener('click', () => ctx.atalho?.(b.dataset.atalho)));
    area.querySelectorAll('[data-vendas]').forEach(b => b.addEventListener('click', () => abrirVendas(JSON.parse(b.dataset.vendas))));
    area.querySelectorAll('[data-clientes]').forEach(b => b.addEventListener('click', () => abrirClientes(JSON.parse(b.dataset.clientes))));
    area.querySelectorAll('[data-lancar]').forEach(b => b.addEventListener('click', () => (typeof ctx.lancarVenda === 'function' ? ctx.lancarVenda() : ctx.irPara('direta'))));
    // o que não é botão de verdade (números pequenos, itens do ranking) também abre com Enter ou espaço
    area.querySelectorAll('[role="button"]').forEach(b => b.addEventListener('keydown', e => { if (e.target === b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); b.click(); } }));
    // gráficos de colunas: o toque numa coluna leva ao que formou aquela coluna
    const coluna = (sel, fn) => { const g = area.querySelector(sel); if (g) cliqueColunas(g, i => { const f = g._faixas?.[i]; if (f) fn(f); }); };
    coluna('[data-g="mensal"]', f => abrirVendas(f));
    coluna('[data-g="clientes"]', f => abrirClientes({ compra: [janelaDe(f.de, f.ate)] }));
    coluna('[data-g="vendas"]', f => { S.vf.de = f.de; S.vf.ate = f.ate; S.vlim = 100; render('vendas'); });
    const gr = area.querySelector('[data-g="receber"]');
    if (gr) cliqueColunas(gr, () => ctx.irPara('financeiro'));
    const de = ({ foco: f } = {}) => { render(tela, { foco: f }); };
    if (tela === 'vendas') {
      const def = defVendas();
      U.ligarBarra(area.querySelector('[data-barra="v"]'), def, S.vf, o => { S.vlim = 100; de(o); }, { hoje: hoje() });
      const lista = area.querySelector('#listaVendas');
      U.ligarTabela(lista, {
        ordem: S.vord, aoOrdenar: o => { S.vord = o; de(); },
        aoFiltrar: (campo, valor) => { U.alternar(S.vf, campo, valor); S.vlim = 100; de(); },
        aoAbrir: id => abrirVenda(id), aoMais: () => { S.vlim += 200; de(); },
      });
      area.querySelectorAll('.ge-li-filtro[data-filtro]').forEach(b => b.addEventListener('click', () => { U.alternar(S.vf, b.dataset.filtro, b.dataset.valor); S.vlim = 100; de(); }));
      area.querySelectorAll('[data-ir-lista]').forEach(b => b.addEventListener('click', () => {
        if (b.dataset.irLista && S.vord.col !== b.dataset.irLista) { S.vord = { col: b.dataset.irLista, dir: 'desc' }; de(); }
        rolarAte('vendas', '#listaVendas');
      }));
      area.querySelector('[data-ir-produtos]')?.addEventListener('click', () => rolarAte('vendas', '#produtosVendas'));
    } else if (tela === 'clientes') {
      const def = defClientes();
      const lista = area.querySelector('#listaClientes');
      U.ligarBarra(lista.querySelector('[data-barra="c"]'), def, S.cf, o => { S.clim = 100; de(o); }, { hoje: hoje() });
      U.ligarTabela(lista, {
        ordem: S.cord, aoOrdenar: o => { S.cord = o; de(); },
        aoAbrir: id => abrirCliente(id), aoMais: () => { S.clim += 200; de(); },
      });
    }
    area.querySelectorAll('[data-csv]').forEach(b => b.addEventListener('click', () => baixarCSV(b.dataset.csv)));
    if (foco) U.voltarFoco(area, foco);
    if (tela !== 'painel') window.scrollTo(0, rolagem);
  }

  // usados por Relatórios (mesmos dados ligados, sem ler nada de novo)
  const dados = () => (S.docs === undefined ? null : ligados());

  // redesenha a tela aberta (ex.: quando os números do Caixa mudam)
  const atualizar = () => { if (atual && areas[atual] && !areas[atual].hidden) render(atual); };

  return { conectar, render, dados, abrirVenda, abrirCliente, abrirVendas, abrirClientes, ligacoesDoLancamento, abrirVendasDe, atualizar, estadoDados: () => ({ carregando: S.docs === undefined, erro: S.erro }) };
}
