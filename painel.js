// Painéis de gestão: Painel (visão geral), Vendas e Clientes.
// Lê vendas/* e financeiro/recebiveis (gravados de hora em hora pelo coletor gestao-coletor).
// Só aparece para quem tem financeiro: true no perfil. Só leitura das APIs: o único dado gravado aqui é o
// cadastro de clientes feito à mão (fluxo/banco/clientes), que fica só no app.
import * as M from './vendas-modelo.js';
import { colunas, ranking, segmentada, legenda, ligarDicas, real, realInteiro, realCompacto } from './graficos.js';
import { totais as totaisRecebiveis } from './financeiro.js';
import * as U from './gestao-ui.js';
import * as C from './clientes-modelo.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = x => `${x >= 0 ? '+' : '−'}${Math.abs(Math.round(x * 100))}%`;
const dataCurta = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function criarPainel(ctx) {
  // ctx: { store: () => store, pode: () => boolean, irPara: area => void, hoje?: () => 'AAAA-MM-DD', toast?: texto => void, quem?: () => nome }
  const S = { docs: undefined, receb: undefined, erro: null, periodo: 'mes', canal: '', lanc: [], pedidos: [], cad: [], versao: 0,
    vf: null, vord: { col: 'data', dir: 'desc' }, vlim: 100, vsel: '',
    cf: { busca: '', de: '', ate: '', tipo: [], fonte: [], canal: [], totalMin: '', totalMax: '', pedidosMin: '', pedidosMax: '' }, cord: { col: 'total', dir: 'desc' }, clim: 100, csel: '' };
  const hoje = () => (ctx.hoje ? ctx.hoje() : M.hojeISO());
  // filtros de Vendas: começa no mês atual
  S.vf = { busca: '', de: hoje().slice(0, 8) + '01', ate: hoje(), canal: [], origem: [], fonte: [], forma: [], situacao: [], valorMin: '', valorMax: '', cliente: [], produto: [] };
  const areas = { painel: document.querySelector('#areaPainel'), vendas: document.querySelector('#areaVendas'), clientes: document.querySelector('#areaClientes') };
  let atual = null;
  ligarDicas();

  function conectar() {
    S.docs = undefined; S.receb = undefined; S.erro = null; S.lanc = []; S.pedidos = []; S.cad = []; S.versao++;
    const s = ctx.store();
    if (!ctx.pode() || !s?.onVendas) return [];
    const re = () => { S.versao++; if (atual && !areas[atual].hidden) render(atual); ctx.aoDados?.(); };
    return [
      s.onVendas(d => { S.docs = d; S.erro = null; re(); }, err => { S.erro = err; re(); }),
      s.onFinanceiro ? s.onFinanceiro(d => { S.receb = d; re(); }, () => { S.receb = null; re(); }) : null,
      // vendas diretas: lançamentos da tela Venda direta e pedidos pagos da Produção
      s.onColecao ? s.onColecao('vendasDiretas', d => { S.lanc = d; re(); }, () => { S.lanc = []; re(); }) : null,
      s.onPedidos ? s.onPedidos(d => { S.pedidos = d; re(); }) : null,
      // cadastro de clientes feito à mão no app (fica só no app)
      s.onFluxo ? s.onFluxo('clientes', mapa => { S.cad = [...mapa].map(([id, d]) => ({ ...d, id })); re(); }, () => { S.cad = []; re(); }) : null,
    ];
  }

  // ---------- pedaços ----------
  const filtros = (comCanal = false, comVenda = false) => `
    <div class="ge-filtros" role="toolbar" aria-label="Filtros">
      <div class="ge-segmento" role="radiogroup" aria-label="Período">
        ${M.PERIODOS.map(p => `<button type="button" role="radio" aria-checked="${S.periodo === p.id}" data-periodo="${p.id}">${esc(p.nome)}</button>`).join('')}
      </div>
      ${comCanal ? `<select data-canal aria-label="Canal"><option value="">Todos os canais</option>${M.CANAIS.map(c => `<option value="${c.id}"${S.canal === c.id ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select>` : ''}
      ${comVenda ? '<button type="button" class="btn btn-primary ge-acao-venda" data-ir="direta">+ Lançar venda</button>' : ''}
    </div>`;

  const delta = (agora, antes, rotulo) => {
    const v = M.variacao(agora, antes);
    if (v == null) return '<small class="ge-delta neutro">sem período anterior para comparar</small>';
    return `<small class="ge-delta ${v >= 0 ? 'sobe' : 'desce'}"><span aria-hidden="true">${v >= 0 ? '▲' : '▼'}</span> ${pct(v)} <span>vs. ${esc(rotulo)}</span></small>`;
  };
  const tile = (rot, val, extra = '') => `<div class="ge-tile"><span>${esc(rot)}</span><strong>${val}</strong>${extra}</div>`;
  const cartao = (titulo, corpo, { sub = '', acao = '', classe = '' } = {}) => `
    <section class="ge-cartao ${classe}"><header><div><h3>${esc(titulo)}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${acao}</header>${corpo}</section>`;
  const tabela = (cab, linhas, { classe = '' } = {}) => `
    <div class="ge-tabela-caixa"><table class="ge-tabela ${classe}"><thead><tr>${cab.map((c, i) => `<th${i ? ' class="num"' : ''}>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${linhas.join('')}</tbody></table></div>`;
  const ver = (rot, area) => `<button type="button" class="ge-link" data-ir="${area}">${esc(rot)} →</button>`;

  function base() {
    const vendas = M.vendasDe(S.docs || {}, M.diretasDe(S.lanc, S.pedidos));
    const p = M.periodo(S.periodo, hoje());
    return { vendas, p, doPer: M.noPeriodo(vendas, p.de, p.ate), antes: M.noPeriodo(vendas, p.comp.de, p.comp.ate) };
  }
  const desde = vendas => { const m = M.primeiroMes(vendas); return m ? `Dados desde ${M.nomeMes(m, true)}.` : ''; };

  // ---------- Painel ----------
  function htmlPainel() {
    const { vendas, p, doPer, antes } = base();
    const r = M.resumo(doPer), rc = M.resumo(antes);
    const meses = M.ultimosMeses(hoje());
    const pm = M.porMes(vendas, meses);
    const t = S.receb ? totaisRecebiveis(S.receb, hoje()) : null;
    const cl = M.clientes(vendas, p.de, p.ate);
    const top = M.produtos(doPer).slice(0, 5);
    const canais = M.CANAIS.map(c => ({ ...c, valor: r.porCanal[c.id].valor }));
    return `
      ${filtros(false, true)}
      <div class="ge-grade ge-topo">
        <div class="ge-hero"><span>Faturamento · ${esc(p.rotulo)}</span><strong>${esc(real(r.valor))}</strong>${delta(r.valor, rc.valor, p.rotuloComp)}</div>
        ${tile('Pedidos', r.pedidos.toLocaleString('pt-BR'), delta(r.pedidos, rc.pedidos, p.rotuloComp))}
        ${tile('Ticket médio', esc(realInteiro(r.ticket)), delta(r.ticket, rc.ticket, p.rotuloComp))}
        ${tile('A receber em 30 dias', t ? esc(realCompacto(t.trinta)) : '–', `<small class="ge-delta neutro">${t ? `${esc(realCompacto(t.sete))} nos próximos 7 dias` : 'aguardando a coleta'}</small>`)}
      </div>
      <div class="ge-grade ge-2-1">
        ${cartao('Faturamento mês a mês', `<div class="ge-g" data-g="mensal"></div>${legenda(M.CANAIS)}`, { sub: `Últimos 12 meses, por canal. ${desde(vendas)}`, acao: ver('Vendas', 'vendas') })}
        ${cartao('Por canal', `${segmentada(canais)}
          <ul class="ge-lista-canais">${canais.map(c => `<li><i class="g-chave g-s-${c.id}"></i><span>${esc(c.nome)}</span><b>${esc(realInteiro(c.valor))}</b></li>`).join('')}</ul>`, { sub: esc(p.rotulo) })}
      </div>
      <div class="ge-grade ge-3">
        ${cartao('Mais vendidos', top.length ? ranking(top.map(x => ({ nome: x.nome, valor: x.valor, canal: x.canais[0], detalhe: `${x.qtd.toLocaleString('pt-BR')} un.` }))) : '<p class="ge-vazio">Sem vendas no período.</p>', { sub: esc(p.rotulo), acao: ver('Todos', 'vendas') })}
        ${cartao('Clientes da loja', `
          <div class="ge-mini"><div><strong>${cl.ativos}</strong><span>compraram</span></div><div><strong>${cl.novos}</strong><span>novos</span></div><div><strong>${cl.voltaram}</strong><span>voltaram</span></div></div>
          <p class="ge-nota">${Math.round(cl.recompra * 100)}% dos ${cl.total} clientes da loja já compraram mais de uma vez.</p>`, { sub: esc(p.rotulo), acao: ver('Clientes', 'clientes') })}
        ${cartao('A receber', t ? `<div class="ge-g" data-g="receber"></div><p class="ge-nota">Valores líquidos, pela data em que caem na conta.</p>` : '<p class="ge-vazio">Aguardando a primeira coleta.</p>', { sub: 'Próximos 30 dias', acao: ver('Detalhes', 'financeiro') })}
      </div>
      <p class="ge-rodape">Atualizado ${esc(atualizado())}. Vendas pagas: loja e Clube pelo Pagar.me, juntos com os pedidos da Betalabs sem contar duas vezes; Mercado Livre e outros pelo Mercado Pago, já sem estornos e sem as compras da empresa; vendas diretas lançadas na tela Venda direta.</p>`;
  }

  // ---------- dados ligados: vendas + clientes (cadastro feito à mão + quem vem das vendas) ----------
  let cacheLig = null;
  function ligados() {
    const chave = `${S.versao}`;
    if (cacheLig && cacheLig.chave === chave) return cacheLig;
    const vendas = M.vendasDe(S.docs || {}, M.diretasDe(S.lanc, S.pedidos));
    const U = C.unificar(vendas, S.cad || []);
    cacheLig = { chave, vendas, ...U };
    return cacheLig;
  }
  const nomeForma = v => M.FORMAS[v.forma] || 'Outras';
  const origemDe = v => (v.manual ? 'manual' : 'api');
  const ORIGENS = [{ v: 'api', t: 'Automática (API)' }, { v: 'manual', t: 'Lançada à mão' }];
  const distintos = (lista, f) => [...new Set(lista.map(f).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')).map(x => ({ v: x, t: x }));
  const resumoItens = v => (v.itens || []).map(i => `${i.qtd > 1 ? `${i.qtd}× ` : ''}${i.nome}`).join(', ');

  // ---------- Vendas ----------
  function defVendas() {
    const { vendas, porId, deVenda } = ligados();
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
    ];
  }
  function colunasVendas() {
    const { deVenda, porId } = ligados();
    return [
      { id: 'data', nome: 'Data', tipo: 'data', valor: v => v.data },
      { id: 'cliente', nome: 'Cliente', tipo: 'texto', valor: v => v.cliente?.nome || '', html: v => (v.cliente ? esc(porId.get(deVenda.get(v.id))?.nome || v.cliente.nome) : '<span class="ge-fraco">não informado</span>'), filtro: v => (deVenda.get(v.id) ? { campo: 'cliente', valor: deVenda.get(v.id), rotulo: v.cliente?.nome } : null) },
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
    const def = defVendas(), { vendas } = ligados();
    const lista = U.aplicar(vendas, def, S.vf);
    const j = janelaAntes(S.vf);
    const antes = j ? U.aplicar(vendas, def, { ...S.vf, ...j }) : null;
    return { def, lista, antes, vendas };
  }
  const deltaDe = (agora, antes) => (antes == null ? '<small class="ge-delta neutro">escolha um período para comparar</small>' : delta(agora, antes, 'o mesmo tanto de dias antes'));

  function htmlVendas() {
    const { def, lista, antes } = vendasFiltradas();
    const r = M.resumo(lista), rc = antes ? M.resumo(antes) : null;
    const prods = M.produtos(lista);
    const fm = M.formas(lista);
    const rot = S.vf.de || S.vf.ate ? `${S.vf.de ? U.dataBR(S.vf.de) : 'início'} a ${U.dataBR(S.vf.ate || hoje())}` : 'todo o período';
    const linhaClique = (campo, valor, conteudo, ativo) => `<li><button type="button" class="ge-li-filtro${ativo ? ' ativo' : ''}" data-filtro="${esc(campo)}" data-valor="${esc(valor)}">${conteudo}</button></li>`;
    return `
      ${U.barraFiltros(def, S.vf, { hoje: hoje(), prefixo: 'v', extra: '<button type="button" class="btn btn-primary ge-acao-venda" data-ir="direta">+ Lançar venda</button>' })}
      <div class="ge-grade ge-topo">
        <button type="button" class="ge-hero ge-clicavel" data-ir-lista title="Ver as vendas na lista"><span>Faturamento · ${esc(rot)}</span><strong>${esc(real(r.valor))}</strong>${deltaDe(r.valor, rc?.valor)}</button>
        ${tile('Pedidos', r.pedidos.toLocaleString('pt-BR'), deltaDe(r.pedidos, rc?.pedidos))}
        ${tile('Ticket médio', esc(realInteiro(r.ticket)), deltaDe(r.ticket, rc?.ticket))}
        ${tile('Produtos vendidos', prods.reduce((s, x) => s + x.qtd, 0).toLocaleString('pt-BR'), `<small class="ge-delta neutro">${prods.length} produtos diferentes</small>`)}
      </div>
      ${cartao(graficoPorMes() ? 'Faturamento por mês' : 'Faturamento por dia', `<div class="ge-g" data-g="vendas"></div>${legenda(M.CANAIS.filter(c => lista.some(v => v.canal === c.id)))}`, { sub: esc(rot) })}
      <div class="ge-grade ge-2-1">
        ${cartao('Por canal', `<ul class="ge-lista-canais ge-lista-clique">${M.CANAIS.filter(c => r.porCanal[c.id].pedidos).map(c => { const x = r.porCanal[c.id]; return linhaClique('canal', c.id, `<i class="g-chave g-s-${c.id}"></i><span>${esc(c.nome)}</span><small>${x.pedidos} ped. · ticket ${esc(realInteiro(x.ticket))}</small><b>${esc(realInteiro(x.valor))}</b>`, (S.vf.canal || []).includes(c.id)); }).join('') || '<li class="ge-vazio">Sem vendas.</li>'}</ul>`, { sub: 'Toque num canal para filtrar.' })}
        ${cartao('Formas de pagamento', fm.length ? `<ul class="ge-lista-canais ge-lista-clique">${fm.map(f => linhaClique('forma', f.nome, `<span>${esc(f.nome)}</span><b>${esc(realInteiro(f.valor))}</b>`, (S.vf.forma || []).includes(f.nome))).join('')}</ul>` : '<p class="ge-vazio">Sem vendas.</p>', { sub: 'Toque para filtrar.' })}
      </div>
      <section class="ge-cartao" id="listaVendas">
        <header><div><h3>Vendas</h3><p>${lista.length.toLocaleString('pt-BR')} ${lista.length === 1 ? 'venda' : 'vendas'} · ${esc(real(r.valor))}. Toque numa venda para ver os detalhes; toque no cliente, canal, origem ou pagamento para filtrar.</p></div>
        <div class="ge-acoes-cartao"><button type="button" class="btn" data-csv="vendas">Baixar CSV</button></div></header>
        ${U.tabela(colunasVendas(), lista, { ordem: S.vord, limite: S.vlim, selecionada: S.vsel, vazio: 'Nenhuma venda com esses filtros. Tire um filtro ou aumente o período.', totais: lista.length ? { valor: r.valor } : null })}
      </section>
      ${cartao('Produtos', prods.length ? `<ul class="ge-lista-canais ge-lista-clique">${prods.slice(0, 15).map(x => linhaClique('produto', x.nome, `<span>${esc(x.nome)}</span><small>${x.qtd.toLocaleString('pt-BR')} un.</small><b>${esc(realInteiro(x.valor))}</b>`, (S.vf.produto || []).includes(x.nome))).join('')}</ul>` : '<p class="ge-vazio">Sem vendas.</p>', { sub: `Do maior faturamento para o menor${prods.length > 15 ? ' (15 primeiros)' : ''}. Toque para filtrar.` })}
      <p class="ge-rodape">Atualizado ${esc(atualizado())}. ${desde(ligados().vendas)} Vendas pagas: loja e Clube pelo Pagar.me (com a Betalabs, sem contar duas vezes), Mercado Livre pelo Mercado Pago, vendas diretas e pedidos pagos da Produção. Só leitura: nada é alterado na Betalabs, no Pagar.me ou no Mercado Pago.</p>`;
  }
  const graficoPorMes = () => { const de = S.vf.de || ligados().vendas[0]?.data || hoje(); const ate = S.vf.ate || hoje(); return (new Date(`${ate}T12:00:00`) - new Date(`${de}T12:00:00`)) / 864e5 > 62; };

  // detalhes de uma venda (painel lateral)
  function abrirVenda(id, { voltar = null } = {}) {
    const { vendas, deVenda, porId } = ligados();
    const v = vendas.find(x => x.id === id);
    if (!v) return;
    S.vsel = id;
    const cli = porId.get(deVenda.get(v.id));
    const campos = [
      ['Data', U.dataBR(v.data)], ['Canal', M.NOME_CANAL[v.canal]], ['Origem', v.manual ? 'Lançada à mão' : 'Automática (API)'], ['Fonte', v.fonte || ''],
      ['Pagamento', nomeForma(v)], ['Situação', v.situacao || ''], ['Nº na fonte', v.ref || v.betalabs || v.id.replace(/^[a-z]+-/, '')], ...(v.betalabs && v.fonte !== 'Betalabs' ? [['Pedido na Betalabs', v.betalabs]] : []),
    ];
    const html = `
      ${voltar ? '<button type="button" class="ge-link ge-voltar" data-voltar>← Voltar</button>' : ''}
      <div class="ge-lado-total"><span>Valor</span><strong>${esc(real(v.valor))}</strong>${v.liquido != null && v.liquido !== v.valor ? `<small>${esc(real(v.liquido))} caiu na conta, sem as taxas</small>` : ''}</div>
      <dl class="ge-ficha">${campos.filter(([, x]) => x).map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
      <h3 class="ge-lado-h">Cliente</h3>
      ${cli ? `<p class="ge-lado-cli"><b>${esc(cli.nome)}</b><small>${cli.pedidos} ${cli.pedidos === 1 ? 'pedido' : 'pedidos'} · ${esc(real(cli.total))} no total</small></p>
        <div class="vd-botoes"><button type="button" class="btn" data-lado-cli="${esc(cli.id)}">Ver cliente</button><button type="button" class="btn" data-lado-filtrar="${esc(cli.id)}">Só vendas deste cliente</button></div>` : `<p class="ge-vazio">${v.canal === 'ml' || v.canal === 'outros' ? 'O Mercado Pago não informa o cliente.' : 'Venda sem cliente informado.'}</p>`}
      <h3 class="ge-lado-h">Itens</h3>
      ${U.tabela([{ id: 'nome', nome: 'Item', tipo: 'texto', valor: i => i.nome }, { id: 'qtd', nome: 'Qtd.', tipo: 'numero', valor: i => i.qtd }, { id: 'valor', nome: 'Valor', tipo: 'moeda', valor: i => i.valor }], (v.itens || []).map((i, k) => ({ ...i, id: String(k) })), { clicavel: false })}
      ${v.obs ? `<p class="ge-nota">${esc(v.obs)}</p>` : ''}
      <p class="ge-nota">${v.manual ? 'Lançada no app. Para mudar, abra a tela Venda direta ou o pedido na Produção.' : 'Vem da fonte por leitura automática: o app não altera nada lá.'}</p>`;
    const corpo = U.abrirLado(v.itens?.[0]?.nome || 'Venda', html, { subtitulo: `${U.dataBR(v.data)} · ${M.NOME_CANAL[v.canal]}`, aoFechar: () => { S.vsel = ''; marcarSelecao(); } });
    marcarSelecao();
    corpo.querySelector('[data-voltar]')?.addEventListener('click', voltar);
    corpo.querySelector('[data-lado-cli]')?.addEventListener('click', e => abrirCliente(e.currentTarget.dataset.ladoCli, { voltar: () => abrirVenda(id, { voltar }) }));
    corpo.querySelector('[data-lado-filtrar]')?.addEventListener('click', e => { filtrarVendasDoCliente(e.currentTarget.dataset.ladoFiltrar); });
  }
  function marcarSelecao() {
    const a = areas[atual];
    a?.querySelectorAll('tr[data-linha]').forEach(tr => { if (tr.dataset.linha === (atual === 'vendas' ? S.vsel : S.csel)) tr.setAttribute('aria-selected', 'true'); else tr.removeAttribute('aria-selected'); });
  }
  function filtrarVendasDoCliente(cid) {
    U.fecharLado();
    S.vf.cliente = [cid]; S.vf.de = ''; S.vf.ate = ''; S.vlim = 100;
    ctx.irPara('vendas');
    setTimeout(() => areas.vendas.querySelector('#listaVendas')?.scrollIntoView({ block: 'start' }), 30);
  }

  // ---------- Clientes ----------
  const tagsCliente = c => [c.clube ? 'clube' : '', c.pedidos > 1 ? 'recompra' : '', c.pedidos === 0 ? 'semcompra' : '', c.cadastro ? 'cadastro' : 'semcadastro'].filter(Boolean);
  function defClientes() {
    const { clientes } = ligados();
    return [
      { campo: 'busca', rotulo: 'Busca', tipo: 'busca', dica: 'Nome, empresa, cidade, telefone', de: c => [c.nome, c.cadastro?.empresa, c.cadastro?.cidade, c.cadastro?.uf, c.cadastro?.telefone, c.cadastro?.email, c.cadastro?.obs].join(' ') },
      { campo: 'periodo', rotulo: 'Última compra', tipo: 'periodo', de: c => c.ultima },
      { campo: 'tipo', rotulo: 'Situação', tipo: 'opcoes', de: tagsCliente, opcoes: [{ v: 'clube', t: 'Assinante do Clube' }, { v: 'recompra', t: 'Comprou mais de uma vez' }, { v: 'semcompra', t: 'Sem compras' }, { v: 'cadastro', t: 'Com cadastro' }, { v: 'semcadastro', t: 'Sem cadastro' }] },
      { campo: 'fonte', rotulo: 'Origem', tipo: 'opcoes', de: c => [...c.fontes], opcoes: distintos(clientes.flatMap(c => [...c.fontes]), x => x) },
      { campo: 'canal', rotulo: 'Canal', tipo: 'opcoes', de: c => [...c.canais], opcoes: M.CANAIS.map(c => ({ v: c.id, t: c.nome })) },
      { campo: 'total', rotulo: 'Total R$', tipo: 'faixa', de: c => c.total },
      { campo: 'pedidos', rotulo: 'Pedidos', tipo: 'faixa', de: c => c.pedidos },
    ];
  }
  function colunasClientes() {
    return [
      { id: 'nome', nome: 'Cliente', tipo: 'texto', valor: c => c.nome, html: c => `${esc(c.nome)}${c.clube ? ' <span class="ge-selo">Clube</span>' : ''}${c.cadastro?.empresa ? `<small class="ge-sub">${esc(c.cadastro.empresa)}</small>` : ''}` },
      { id: 'fontes', nome: 'Origem', tipo: 'texto', valor: c => [...c.fontes].join(', '), html: c => [...c.fontes].map(f => `<span class="ge-badge ${f === 'Cadastro' || f === 'Venda direta' || f === 'Pedido da Produção' ? 'ge-badge-manual' : 'ge-badge-api'}">${esc(f)}</span>`).join(' ') },
      { id: 'cidade', nome: 'Cidade', tipo: 'texto', valor: c => [c.cadastro?.cidade, c.cadastro?.uf].filter(Boolean).join(' / ') },
      { id: 'pedidos', nome: 'Pedidos', tipo: 'numero', valor: c => c.pedidos },
      { id: 'total', nome: 'Total comprado', tipo: 'moeda', valor: c => c.total },
      { id: 'ticket', nome: 'Ticket médio', tipo: 'moeda', valor: c => (c.pedidos ? c.ticket : null) },
      { id: 'ultima', nome: 'Última compra', tipo: 'data', valor: c => c.ultima },
    ];
  }
  function htmlClientes() {
    const { vendas, p } = base();
    const cl = M.clientes(vendas, p.de, p.ate);
    const def = defClientes(), { clientes } = ligados();
    const lista = U.aplicar(clientes, def, S.cf);
    const soma = lista.reduce((s, c) => s + c.total, 0), ped = lista.reduce((s, c) => s + c.pedidos, 0);
    return `
      ${filtros()}
      <div class="ge-grade ge-topo">
        <div class="ge-hero"><span>Clientes que compraram · ${esc(p.rotulo)}</span><strong>${cl.ativos.toLocaleString('pt-BR')}</strong><small class="ge-delta neutro">${cl.novos} novos e ${cl.voltaram} que já eram clientes</small></div>
        ${tile('Clientes', clientes.length.toLocaleString('pt-BR'), `<small class="ge-delta neutro">${clientes.filter(c => c.cadastro).length} com cadastro</small>`)}
        ${tile('Compraram mais de uma vez', `${Math.round(cl.recompra * 100)}%`, '<small class="ge-delta neutro">dos clientes identificados</small>')}
        ${tile('Novos no período', cl.novos.toLocaleString('pt-BR'), '<small class="ge-delta neutro">primeira compra</small>')}
      </div>
      <section class="ge-cartao" id="listaClientes">
        <header><div><h3>Controle de clientes</h3><p>${lista.length.toLocaleString('pt-BR')} ${lista.length === 1 ? 'cliente' : 'clientes'} · ${ped.toLocaleString('pt-BR')} pedidos · ${esc(real(soma))}. Toque num cliente para ver o perfil e o histórico.</p></div>
        <div class="ge-acoes-cartao"><button type="button" class="btn" data-csv="clientes">Baixar CSV</button><button type="button" class="btn btn-primary" data-novo-cliente>+ Cliente</button></div></header>
        ${U.barraFiltros(def, S.cf, { hoje: hoje(), prefixo: 'c' })}
        ${U.tabela(colunasClientes(), lista, { ordem: S.cord, limite: S.clim, selecionada: S.csel, vazio: clientes.length ? 'Nenhum cliente com esses filtros.' : 'Nenhum cliente ainda. Toque em + Cliente para cadastrar.' })}
      </section>
      ${cartao('Novos e que voltaram, mês a mês', `<div class="ge-g" data-g="clientes"></div>${legenda([{ id: 'clube', nome: 'Já eram clientes' }, { id: 'loja', nome: 'Novos' }])}`, { sub: `Últimos 12 meses. No começo da série, "novo" inclui quem já era cliente antes de ${esc(M.nomeMes(M.primeiroMes(vendas) || M.ultimosMeses(hoje())[0], true))}.` })}
      <p class="ge-rodape">Atualizado ${esc(atualizado())}. O mesmo cliente que vem da loja, da Betalabs, das vendas diretas e do cadastro é ligado pelo nome; quando o nome vem escrito diferente, use "É a mesma pessoa" no perfil. O Mercado Livre não informa o cliente. O cadastro fica só no app; nada é enviado para a Betalabs, o Pagar.me ou o Mercado Pago.</p>`;
  }

  // perfil do cliente (painel lateral)
  function abrirCliente(id, { voltar = null } = {}) {
    const { porId, clientes } = ligados();
    const c = porId.get(id);
    if (!c) return;
    S.csel = id;
    const d = c.cadastro || {};
    const ficha = [['Tipo', d.tipo === 'pj' ? 'Empresa' : d.tipo === 'pf' ? 'Pessoa' : ''], ['Empresa', d.empresa], ['CPF ou CNPJ', d.documento], ['Telefone', d.telefone], ['E-mail', d.email], ['Cidade', [d.cidade, d.uf].filter(Boolean).join(' / ')], ['Observações', d.obs]].filter(([, x]) => x);
    const outros = clientes.filter(x => x.id !== c.id).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const html = `
      ${voltar ? '<button type="button" class="ge-link ge-voltar" data-voltar>← Voltar</button>' : ''}
      <div class="ge-mini ge-mini-4"><div><strong>${esc(realInteiro(c.total))}</strong><span>total comprado</span></div><div><strong>${c.pedidos}</strong><span>${c.pedidos === 1 ? 'pedido' : 'pedidos'}</span></div><div><strong>${c.pedidos ? esc(realInteiro(c.ticket)) : '–'}</strong><span>ticket médio</span></div><div><strong>${c.ultima ? esc(U.dataBR(c.ultima)) : '–'}</strong><span>última compra</span></div></div>
      <h3 class="ge-lado-h">Cadastro</h3>
      ${ficha.length ? `<dl class="ge-ficha">${ficha.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>` : '<p class="ge-vazio">Sem cadastro no app: os dados vêm só das vendas.</p>'}
      <div class="vd-botoes"><button type="button" class="btn" data-editar>${c.cadastro ? 'Editar cadastro' : 'Completar cadastro'}</button>${c.pedidos ? '<button type="button" class="btn" data-ver-vendas>Ver na lista de vendas</button>' : ''}</div>
      <h3 class="ge-lado-h">Histórico de compras</h3>
      ${U.tabela([
        { id: 'data', nome: 'Data', tipo: 'data', valor: v => v.data },
        { id: 'itens', nome: 'Itens', tipo: 'texto', valor: resumoItens, html: v => `<span class="ge-corta">${esc(resumoItens(v))}</span>` },
        { id: 'canal', nome: 'Canal', tipo: 'texto', valor: v => M.NOME_CANAL[v.canal], html: v => `<i class="g-chave g-s-${esc(v.canal)}"></i>${esc(M.NOME_CANAL[v.canal])}` },
        { id: 'valor', nome: 'Valor', tipo: 'moeda', valor: v => v.valor },
      ], c.vendas, { vazio: 'Ainda sem compras.', totais: c.vendas.length ? { valor: c.total } : null })}
      <h3 class="ge-lado-h">É a mesma pessoa?</h3>
      <p class="ge-nota ge-nota-topo">Se este cliente aparece duas vezes (nome escrito diferente), escolha o outro para juntar. O histórico passa a ser um só; nada é apagado.</p>
      <div class="ge-juntar"><input list="geOutrosClientes" data-juntar-nome placeholder="Nome do outro cliente" autocomplete="off"><datalist id="geOutrosClientes">${outros.slice(0, 2000).map(o => `<option value="${esc(o.nome)}">${o.pedidos} ped. · ${esc(realInteiro(o.total))}</option>`).join('')}</datalist><button type="button" class="btn" data-juntar>Juntar</button></div>
      <p class="erro" data-juntar-erro role="alert"></p>
      <p class="ge-nota">${c.idsFonte.length} ${c.idsFonte.length === 1 ? 'identificação' : 'identificações'} ligadas a este cliente${c.fontes.size ? ` (${esc([...c.fontes].join(', '))})` : ''}.</p>`;
    const corpo = U.abrirLado(c.nome, html, { subtitulo: c.primeira ? `Cliente desde ${U.dataBR(c.primeira)}` : 'Sem compras ainda', largo: true, aoFechar: () => { S.csel = ''; marcarSelecao(); } });
    marcarSelecao();
    corpo.querySelector('[data-voltar]')?.addEventListener('click', voltar);
    corpo.querySelector('[data-editar]')?.addEventListener('click', () => abrirCadastro(c));
    corpo.querySelector('[data-ver-vendas]')?.addEventListener('click', () => filtrarVendasDoCliente(c.id));
    U.ligarTabela(corpo, { aoAbrir: vid => abrirVenda(vid, { voltar: () => abrirCliente(id, { voltar }) }) });
    corpo.querySelector('[data-juntar]')?.addEventListener('click', async () => {
      const err = corpo.querySelector('[data-juntar-erro]'), nome = corpo.querySelector('[data-juntar-nome]').value.trim();
      const achados = outros.filter(o => o.nome === nome);
      if (!achados.length) { err.textContent = 'Escolha um nome da lista.'; return; }
      if (achados.length > 1) { err.textContent = 'Há mais de um cliente com esse nome; eles já estão juntos pelo nome.'; return; }
      try {
        const gravar = C.ligar(c, achados[0], { novoId });
        await ctx.store().gravarFluxo('clientes', gravar.map(({ id: cid, ...dados }) => ({ id: cid, dados })));
        ctx.toast?.(`Juntado: ${achados[0].nome} agora é ${c.nome}`);
        const novo = `cad:${gravar[0].id}`;
        setTimeout(() => abrirCliente(ligados().porId.has(novo) ? novo : id), 50);
      } catch (e) { err.textContent = erroGravar(e); }
    });
  }
  const novoId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const erroGravar = e => (e?.code === 'permission-denied' ? 'Sem permissão para gravar o cadastro.' : 'Não consegui gravar. Confira a internet e tente de novo.');

  // cadastro rápido (novo ou editar)
  function abrirCadastro(c = null) {
    const d = c?.cadastro || { nome: c?.nome || '' };
    const campo = (nome, rot, extra = '', tipo = 'text') => `<label class="ge-campo"><span>${esc(rot)}</span><input type="${tipo}" name="${nome}" value="${esc(d[nome] || '')}" ${extra}><small class="erro" data-erro="${nome}"></small></label>`;
    const html = `<form class="ge-form" novalidate>
      ${campo('nome', 'Nome *', 'required autocomplete="off"')}
      <div class="ge-form-2"><label class="ge-campo"><span>Tipo</span><select name="tipo"><option value="pf"${d.tipo !== 'pj' ? ' selected' : ''}>Pessoa</option><option value="pj"${d.tipo === 'pj' ? ' selected' : ''}>Empresa</option></select></label>${campo('documento', 'CPF ou CNPJ', 'inputmode="numeric" autocomplete="off"')}</div>
      ${campo('empresa', 'Empresa', 'autocomplete="off"')}
      <div class="ge-form-2">${campo('telefone', 'Telefone (com DDD)', 'inputmode="tel" autocomplete="off"', 'tel')}${campo('email', 'E-mail', 'autocomplete="off"', 'email')}</div>
      <div class="ge-form-2 ge-form-cidade">${campo('cidade', 'Cidade', 'autocomplete="off"')}${campo('uf', 'UF', 'maxlength="2" autocomplete="off"')}</div>
      <label class="ge-campo"><span>Observações</span><textarea name="obs" rows="3">${esc(d.obs || '')}</textarea></label>
      <p class="erro" data-erro="geral" role="alert"></p>
      <div class="vd-botoes"><span class="espaco"></span><button type="button" class="btn" data-cancelar>Cancelar</button><button type="submit" class="btn btn-primary">Salvar</button></div>
    </form>`;
    const corpo = U.abrirLado(c?.cadastro ? 'Editar cliente' : 'Novo cliente', html, { subtitulo: 'Fica só no app; nada vai para a loja ou para as APIs.' });
    const f = corpo.querySelector('form');
    const cp = n => f.elements.namedItem(n);
    cp('nome').focus();
    corpo.querySelector('[data-cancelar]').addEventListener('click', () => (c ? abrirCliente(c.id) : U.fecharLado()));
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const dados = Object.fromEntries(['nome', 'tipo', 'documento', 'empresa', 'telefone', 'email', 'cidade', 'uf', 'obs'].map(k => [k, String(cp(k)?.value || '').trim()]));
      dados.uf = dados.uf.toUpperCase();
      corpo.querySelectorAll('[data-erro]').forEach(el => { el.textContent = ''; });
      const erros = C.validarCliente(dados);
      if (Object.keys(erros).length) { for (const [k, t] of Object.entries(erros)) { const el = corpo.querySelector(`[data-erro="${k}"]`); if (el) el.textContent = t; } f.querySelector(`[name="${Object.keys(erros)[0]}"]`)?.focus(); return; }
      const agora = new Date().toISOString();
      const doc = c?.cadastro
        ? { ...c.cadastro, ...dados, alteradoEm: agora, alteradoPor: ctx.quem?.() || '' }
        : { id: novoId(), ...dados, ligados: c ? [...c.idsFonte] : [], criadoEm: agora, criadoPor: ctx.quem?.() || '' };
      try {
        const { id: cid, ...resto } = doc;
        await ctx.store().gravarFluxo('clientes', [{ id: cid, dados: resto }]);
        ctx.toast?.(c?.cadastro ? 'Cadastro atualizado' : 'Cliente salvo');
        setTimeout(() => abrirCliente(`cad:${cid}`), 50);
      } catch (er) { corpo.querySelector('[data-erro="geral"]').textContent = erroGravar(er); }
    });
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
    if (tipo === 'mensal') {
      const meses = M.ultimosMeses(hoje()), pm = M.porMes(vendas, meses);
      el.innerHTML = colunas({ largura: w, altura: alt, categorias: meses.map(m => ({ rotulo: M.nomeMes(m), dica: M.nomeMes(m, true) })),
        series: M.CANAIS.map(c => ({ id: c.id, nome: c.nome, valores: pm.map(x => x[c.id]) })), destaque: meses.length - 1 });
    } else if (tipo === 'vendas') {
      const { lista } = vendasFiltradas();
      const series = M.CANAIS.filter(c => lista.some(v => v.canal === c.id));
      const de = S.vf.de || lista.map(v => v.data).sort()[0] || hoje(), ate = S.vf.ate || hoje();
      if (graficoPorMes()) {
        const meses = []; for (let m = de.slice(0, 7); m <= ate.slice(0, 7); ) { meses.push(m); const d = new Date(`${m}-01T12:00:00`); d.setMonth(d.getMonth() + 1); m = d.toISOString().slice(0, 7); }
        const pm = M.porMes(lista, meses.slice(-36));
        el.innerHTML = colunas({ largura: w, altura: alt, categorias: meses.slice(-36).map(m => ({ rotulo: M.nomeMes(m), dica: M.nomeMes(m, true) })), series: series.map(c => ({ id: c.id, nome: c.nome, valores: pm.map(x => x[c.id]) })) });
      } else {
        const pd = M.porDia(lista, de, ate);
        el.innerHTML = colunas({ largura: w, altura: alt, rotuloTopo: false, categorias: pd.map(d => ({ rotulo: d.dia.slice(8), dica: dataCurta(d.dia) })), series: series.map(c => ({ id: c.id, nome: c.nome, valores: pd.map(x => x[c.id]) })) });
      }
    } else if (tipo === 'clientes') {
      const meses = M.ultimosMeses(hoje()), cm = M.clientesPorMes(vendas, meses);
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
    area.querySelectorAll('[data-ir]').forEach(b => b.addEventListener('click', () => ctx.irPara(b.dataset.ir)));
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
      area.querySelector('[data-ir-lista]')?.addEventListener('click', () => lista?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } else if (tela === 'clientes') {
      const def = defClientes();
      const lista = area.querySelector('#listaClientes');
      U.ligarBarra(lista.querySelector('[data-barra="c"]'), def, S.cf, o => { S.clim = 100; de(o); }, { hoje: hoje() });
      U.ligarTabela(lista, {
        ordem: S.cord, aoOrdenar: o => { S.cord = o; de(); },
        aoAbrir: id => abrirCliente(id), aoMais: () => { S.clim += 200; de(); },
      });
      area.querySelector('[data-novo-cliente]')?.addEventListener('click', () => abrirCadastro());
    }
    area.querySelectorAll('[data-csv]').forEach(b => b.addEventListener('click', () => baixarCSV(b.dataset.csv)));
    if (foco) U.voltarFoco(area, foco);
    if (tela !== 'painel') window.scrollTo(0, rolagem);
  }

  // usados por Relatórios (mesmos dados ligados, sem ler nada de novo)
  const dados = () => (S.docs === undefined ? null : ligados());

  return { conectar, render, dados, abrirVenda, abrirCliente, estadoDados: () => ({ carregando: S.docs === undefined, erro: S.erro }) };
}
