// Tela Custos (refeita do zero em 08/12/2026, pedido do Adriano: "Vamos redesenhar e refazer a tela de custos do app
// que veio na integração e não uso, vamos recriar do zero com nossas necessidades"). Só para os sócios (Gestão).
// Abas: Visão geral, Assinaturas (configuração de cada plano do Clube), Produtos (fichas técnicas), Insumos, Taxas e
// Vendas (custo e sobra de cada venda). As contas estão em custos/modelo.js; aqui é só a tela e a gravação.
// Preço é decisão do Adriano e fica na tabela: a tela nunca sugere nem muda preço, só mostra a margem sobre o preço
// que já existe. A Betalabs é só leitura. O Orçar kit continua igual (usa o custo da aba Produtos).
import * as M from './custos/modelo.js';
import * as PR from './custos/produtos.js';
import { esc, abrirLado, fecharLado, estado, tabela, ligarTabela } from './gestao-ui.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const r$ = v => (v < 0 ? '−' : '') + BRL.format(Math.abs(Number(v) || 0));
const pct = x => (x == null || !Number.isFinite(x) ? '—' : `${(x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const rUn = v => { const n = Number(v) || 0; return `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 4 : 2 })}`; };
const nBR = (v, c = 2) => (v === '' || v == null ? '' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: c }));
const mesCurto = ym => `${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(String(ym).slice(5, 7)) - 1] || ''}/${String(ym).slice(2, 4)}`;
const lerNum = t => { const s = String(t ?? '').trim().replace(/\s/g, ''); if (!s) return ''; const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s); return Number.isFinite(n) ? n : ''; };
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dm = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');
const ABAS = [['geral', 'Visão geral'], ['assinaturas', 'Assinaturas'], ['produtos', 'Produtos'], ['kits', 'Kits de presente'], ['drip', 'Drip personalizado'], ['insumos', 'Insumos'], ['taxas', 'Taxas'], ['vendas', 'Vendas']];
// páginas públicas de onde a tela lê a tabela da Drip e os kits prontos (sem internet, vale a cópia em custos/produtos.js)
const SITE_DRIP = 'https://driplabel.bloomingclub.com.br/';
const LOJA_KITS = 'https://kits.bloomingclub.com.br/loja.js';

export function criarCustos(ctx) {
  // ctx: { pode, store, painel: () => painel.dados(), fluxo: () => fluxo.dados(), carregarFluxo, gravarConfig(id, dados), toast, quem, hoje? }
  const area = () => $('#areaCustos');
  const hoje = () => (ctx.hoje ? ctx.hoje() : hojeISO());
  const S = { docs: undefined, erro: null, aba: 'geral', migrando: false, antigos: null, busca: '', vord: { col: 'data', dir: 'desc' }, dias: 30,
    itens: null, mat: 'kraft-classico', tabela: null, lendoSite: false, kits: null, lendoKits: false };
  const visivel = () => !!area() && !area().hidden;

  // ---------- dados ----------
  let memo = null;
  function calc() {
    const P = ctx.painel?.() || null, F = ctx.fluxo?.() || null;
    const chave = [S.docs, P, F, hoje(), S.itens];
    if (memo && memo.chave.every((x, i) => x === chave[i])) return memo.v;
    const D = M.ler(S.docs || new Map());
    const compras = F ? M.comprasDeCafe(F.lancamentos, D.compras, { hoje: hoje() }) : [];
    const cafe = M.cafePorKg(compras);
    const auto = F ? M.automaticos({ lancamentos: F.lancamentos, categorias: F.categorias, hoje: hoje() }) : {};
    const T = M.taxasEfetivas(D.taxas, auto);
    const extra = { cafeKg: cafe.porKg, impostoAuto: auto.impostoPct, T, agora: '' };
    const subs = P?.assinaturas || [];
    const planos = M.planosAtivos(subs);
    const planoDaAssinatura = new Map(subs.filter(a => a.plano).map(a => [String(a.id), a.plano]));
    const itens = S.itens || [];
    const v = { D, P, F, compras, cafe, auto, extra, subs, planos, planoDaAssinatura, itens };
    memo = { chave, v };
    return v;
  }
  const gravar = async (ops, msg) => {
    try { await ctx.store().gravarFluxo('custos', ops); if (msg) ctx.toast?.(msg); return true; }
    catch (e) { ctx.toast?.(e?.code === 'permission-denied' ? 'Sem permissão para gravar os custos.' : 'Não deu para salvar. Confira a internet.'); return false; }
  };

  // resumo que o projetado do fluxo lê (fluxo/banco/config/clube): grava quando muda
  let tSync = 0, ultimoSync = '';
  function sincronizar(C) {
    if (!C.F || !C.P || !S.docs?.size || !ctx.gravarConfig) return;
    const r = M.paraProjetado(C.D, C.planos, C.extra);
    const atual = C.F.config?.get('clube') || null, sem = x => JSON.stringify({ ...(x || {}), atualizadoEm: '', por: '' });
    if (atual && sem(atual) === sem(r)) return;
    if (ultimoSync === sem(r)) return;
    clearTimeout(tSync);
    tSync = setTimeout(async () => {
      ultimoSync = sem(r);
      try { await ctx.gravarConfig('clube', { ...r, atualizadoEm: new Date().toISOString(), por: ctx.quem?.() || '' }); } catch { ultimoSync = ''; }
    }, 1500);
  }

  // custo que o Orçar kit usa: o dos cafés sai das fichas (custoCalc) e cada caixa leva a montagem padrão (custoMontagem)
  let tCat = 0;
  function sincronizarCatalogo(C) {
    if (!S.itens?.length || !S.docs?.size || !ctx.pode()) return;
    const mudar = PR.custosParaCatalogo(S.itens, C.D, C.extra);
    if (!mudar.length) return;
    clearTimeout(tCat);
    tCat = setTimeout(() => { for (const d of PR.custosParaCatalogo(S.itens, calc().D, calc().extra)) ctx.store().salvarDoc('itens', d).catch?.(() => {}); }, 2000);
  }

  // ---------- primeira vez: traz os insumos e as fichas da tela antiga ----------
  async function migrarSePreciso() {
    if (S.migrando || S.docs === undefined || S.docs.size || !ctx.pode()) return;
    S.migrando = true;
    try {
      const antigos = window.__PREVIA?.custosAntigo || await lerAntigos();
      await gravar(M.migrar(antigos, { agora: new Date().toISOString() }), 'Custos montados com os insumos da tela antiga. Confira.');
    } finally { S.migrando = false; }
  }
  function lerAntigos() {
    const st = ctx.store();
    if (!st.onColecao) return Promise.resolve({});
    return new Promise(res => {
      const R = {}, fins = [];
      const feito = () => { if ('insumos' in R && 'produtos' in R) { fins.forEach(f => f && f()); res(R); } };
      fins.push(st.onColecao('custos_insumos', l => { R.insumos = l || []; feito(); }, () => { R.insumos = []; feito(); }));
      fins.push(st.onColecao('custos_produtos', l => { R.produtos = l || []; feito(); }, () => { R.produtos = []; feito(); }));
      setTimeout(() => { R.insumos ??= []; R.produtos ??= []; feito(); }, 8000);
    });
  }

  // ---------- pedaços ----------
  const cartao = (titulo, corpo, { sub = '', acao = '' } = {}) => `<section class="ge-cartao"><header><div><h3>${esc(titulo)}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${acao}</header>${corpo}</section>`;
  const tile = (rot, val, sub = '', attr = '') => `<${attr ? 'button type="button"' : 'div'} class="ge-tile${attr ? ' ge-clicavel' : ''}" ${attr}><span>${esc(rot)}</span><strong>${val}</strong>${sub ? `<small class="ge-delta neutro">${sub}</small>` : ''}</${attr ? 'button' : 'div'}>`;
  const badge = (t, cls = '') => `<span class="ge-badge ${cls}">${esc(t)}</span>`;
  const tab = (cols, linhas, cab = true) => `<div class="ge-tabela-caixa"><table class="ge-tabela cu-tabela">${cab ? `<thead><tr>${cols.map(c => `<th class="${c.num ? 'num' : ''}">${esc(c.t)}</th>`).join('')}</tr></thead>` : ''}<tbody>${linhas.join('')}</tbody></table></div>`;
  const nomeRef = (ref, D) => { const [t, id] = String(ref).split(/:(.*)/s); return t === 'i' ? D.insumos.get(id)?.nome : D.fichas.get(id)?.nome; };

  // ---------- abas ----------
  function vGeral(C) {
    const { D, planos, extra, cafe, auto } = C;
    const linhas = planos.filter(p => p.ativas).map(p => {
      const cfg = M.configDoPlano(p, D), c = M.custoConfig(cfg, D, extra);
      const valor = p.valores.length ? p.valores.reduce((s, x) => s + x, 0) / p.valores.length : p.valor || 0;
      let taxa = 0, imposto = 0;
      for (const [f, n] of Object.entries(p.formas)) { const T = M.taxasDaVenda(valor, f, extra.T); taxa += T.taxa * n; imposto += T.imposto * n; }
      taxa /= p.ativas || 1; imposto /= p.ativas || 1;
      const sobra = valor - c.total - taxa - imposto;
      return { p, cfg, c, valor, taxa, imposto, sobra };
    });
    const tot = linhas.reduce((a, l) => ({ n: a.n + l.p.ativas, rec: a.rec + l.valor * l.p.ativas, custo: a.custo + l.c.total * l.p.ativas, tx: a.tx + (l.taxa + l.imposto) * l.p.ativas }), { n: 0, rec: 0, custo: 0, tx: 0 });
    const sobra = tot.rec - tot.custo - tot.tx, sug = linhas.filter(l => l.cfg.sugerida).length;
    const cafeIns = M.bases(D).cafe;
    return `<div class="ge-grade ge-topo">
        <div class="ge-hero"><span>Sobra do Clube por mês</span><strong>${r$(sobra)}</strong><small class="ge-delta neutro">${pct(tot.rec ? sobra / tot.rec : null)} da receita de ${r$(tot.rec)}, depois de custo, taxas e imposto</small></div>
        ${tile('Custo do Clube por mês', r$(tot.custo), `${tot.n} assinaturas ativas`, 'data-cu-ir="assinaturas"')}
        ${tile('Café por kg', cafeIns ? r$(M.custoDeCompra(cafeIns, extra)) : '—', cafeIns?.origem === 'fluxo' && cafe.porKg ? `das compras de café (${nBR(cafe.kg, 1)} kg)` : 'informado à mão', 'data-cu-ir="insumos"')}
        ${tile('Taxas e imposto por mês', r$(tot.tx), `cartão ${nBR(extra.T.cartaoPct, 2)}%, Pix ${nBR(extra.T.pixPct, 2)}%, imposto ${nBR(extra.T.impostoPct, 1)}%${Object.values(extra.T.fonte).includes('auto') ? ', do que foi cobrado no fluxo' : ''}`, 'data-cu-ir="taxas"')}
      </div>
      ${M.num(D.taxas.fretePadrao) == null ? '<p class="ge-nota cu-aviso">Falta o frete padrão por envio: as assinaturas estão sem frete no custo e no projetado. Informe em Assinaturas, junto da box de envio padrão.</p>' : ''}
      ${sug ? `<p class="ge-nota cu-aviso">${sug} ${sug === 1 ? 'plano usa' : 'planos usam'} a configuração sugerida pelo nome do plano. Confira em Assinaturas e salve.</p>` : ''}
      ${cartao('Assinaturas do Clube', linhas.length ? tab([{ t: 'Plano' }, { t: 'Ativas', num: 1 }, { t: 'Valor', num: 1 }, { t: 'Custo', num: 1 }, { t: 'Taxas + imposto', num: 1 }, { t: 'Sobra', num: 1 }, { t: 'Margem', num: 1 }],
        linhas.map(l => `<tr class="ge-clicavel" data-cu-plano="${esc(l.p.id)}" tabindex="0"><td>${esc(l.p.nome)}${l.cfg.sugerida ? ` ${badge('sugerida', 'ge-badge-manual')}` : ''}<small class="cu-sub">${esc(l.p.descricao || '')}</small></td><td class="num">${l.p.ativas}</td><td class="num">${r$(l.valor)}</td><td class="num">${r$(l.c.total)}</td><td class="num">${r$(l.taxa + l.imposto)}</td><td class="num ${l.sobra < 0 ? 'fx-neg' : ''}">${r$(l.sobra)}</td><td class="num">${pct(l.valor ? l.sobra / l.valor : null)}</td></tr>`))
        : estado('vazio', 'Sem assinaturas ativas lidas da Betalabs ainda.'), { sub: 'Por envio, com o valor que a Betalabs cobra hoje. Toque num plano para ver ou mudar a configuração.' })}`;
  }

  function vAssinaturas(C) {
    const { D, planos, extra } = C, B = M.bases(D), un = f => (f ? M.custoFicha(f, D, extra).total : null);
    const qtd = (n, um, varios) => `${nBR(n, 0)} ${n === 1 ? um : varios}`;
    const lista = planos.map(p => {
      const cfg = M.configDoPlano(p, D), c = M.custoConfig(cfg, D, extra);
      const partes = [cfg.semBox ? 'sem box' : 'box padrão', cfg.cafes ? qtd(cfg.cafes, 'pacote de 250 g', 'pacotes de 250 g') : '', cfg.drips ? qtd(cfg.drips, 'caixa de drip', 'caixas de drip') : '',
        cfg.extras?.length ? qtd(cfg.extras.length, 'item a mais', 'itens a mais') : ''].filter(Boolean).join(' + ');
      return `<li><button type="button" class="cu-item ge-clicavel" data-cu-plano="${esc(p.id)}">
        <span class="cu-item-tit"><b>${esc(p.nome)}</b>${cfg.sugerida ? badge('sugerida', 'ge-badge-manual') : badge('salva', 'ge-badge-api')}<em>${p.ativas} ativa${p.ativas === 1 ? '' : 's'}${p.pausadas ? ` · ${p.pausadas} pausada${p.pausadas === 1 ? '' : 's'}` : ''}</em></span>
        <span class="cu-item-sub">${esc(partes)}${c.frete ? ` · frete ${r$(c.frete)}` : ''}${c.variavel ? ` · a mais nas box que variam ${r$(c.variavel)}` : ''}</span>
        <span class="cu-item-val"><b>${r$(c.total)}</b><small>${nBR(c.cafeG, 0)} g de café</small></span></button></li>`;
    });
    const base = (f, nome, sub) => f ? `<li><button type="button" class="cu-item ge-clicavel" data-cu-ficha="${esc(f.id)}">
        <span class="cu-item-tit"><b>${esc(nome)}</b></span><span class="cu-item-sub">${esc(sub)}</span><span class="cu-item-val"><b>${r$(un(f))}</b><small>Editar</small></span></button></li>` : '';
    const bases = [base(B.box, 'Box de envio padrão', 'A mesma para todos os planos: mudou aqui, todas as box mudam.'),
      base(B.cafe250, 'Pacote de café 250 g', `Café a ${B.cafe ? r$(M.custoDeCompra(B.cafe, extra)) : '—'} o kg + embalagem: mudou o café, todos os planos mudam.`),
      base(B.drip, 'Caixa de Drip 100 g', '10 sachês de 10 g + caixa.')].filter(Boolean).join('');
    const fp = M.num(D.taxas.fretePadrao);
    const frete = `<form class="ge-form cu-form cu-frete" data-cu-form-frete>
        <label class="ge-campo"><span>Frete padrão por envio (R$)</span><span class="cu-suf"><input inputmode="decimal" name="frete" value="${esc(nBR(fp ?? '', 2))}" placeholder="Ex.: 15,00" aria-label="Frete padrão por envio"><i>R$</i></span></label>
        <p class="ge-nota${fp == null ? ' cu-aviso' : ''}">${fp == null ? 'Em branco: as assinaturas ficam sem frete no custo e no projetado do fluxo.' : 'Um valor só, somado em todos os planos.'}</p>
        <div class="vd-botoes"><span class="espaco"></span><button type="submit" class="btn btn-primary">Salvar frete</button></div></form>`;
    return cartao('O que todos os planos usam', (bases ? `<ul class="cu-lista">${bases}</ul>` : estado('vazio', 'Sem as fichas da box e do pacote. Crie em Produtos.')) + frete,
      { sub: 'Cada assinatura é a box padrão + o café que ela leva + o frete padrão. Mude a box, o café ou o frete uma vez e todos os planos acompanham.' })
      + cartao('Configuração de cada assinatura', lista.length ? `<ul class="cu-lista">${lista.join('')}</ul>` : estado('vazio', 'Sem planos ativos lidos da Betalabs.'),
      { sub: 'Uma por plano da Betalabs: quantos pacotes e drips leva, itens a mais só dele e um valor médio a mais para as box que variam. O fluxo usa esse custo no projetado do Clube.' });
  }

  function vProdutos(C) {
    const { D, extra, P } = C, vendasPorNome = new Map();
    for (const v of P?.vendas || []) for (const it of v.itens || []) { const k = M.sa(it.nome), x = vendasPorNome.get(k) || { qtd: 0, valor: 0 }; x.qtd += Number(it.qtd) || 1; x.valor += Number(it.valor) || 0; vendasPorNome.set(k, x); }
    const fichas = [...D.fichas.values()].filter(f => !S.busca || M.sa(f.nome).includes(M.sa(S.busca))).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const linha = f => {
      const c = M.custoFicha(f, D, extra), cafeR = c.porGrupo['Café'] || 0;
      let q = 0, val = 0; for (const n of f.vendidoComo || []) { const x = vendasPorNome.get(M.sa(n)); if (x) { q += x.qtd; val += x.valor; } }
      const preco = q ? val / q : null;
      const itens = (f.linhas || []).map(l => { const [t, r] = String(l.ref).split(/:(.*)/s), x = t === 'i' ? D.insumos.get(r) : D.fichas.get(r); return x ? `${nBR(l.qtd, 3)}${t === 'i' && x.unidade !== 'un' ? ` ${(M.UNIDADES[x.unidade] || M.UNIDADES.un).uso}` : '×'} ${x.nome}` : ''; }).filter(Boolean).join(' · ');
      return `<tr class="ge-clicavel" data-cu-ficha="${esc(f.id)}" tabindex="0"><td>${esc(f.nome)}<small class="cu-sub">${esc(itens || 'sem itens')}${(f.vendidoComo || []).length ? ` · vendido como ${esc(f.vendidoComo.join(', '))}` : ''}</small></td>
        <td class="num">${cafeR ? r$(cafeR) : '—'}</td><td class="num">${r$(c.total - cafeR)}</td><td class="num"><b>${r$(c.total)}</b>${c.faltam.length ? ` ${badge('item apagado', 'ge-badge-manual')}` : ''}</td><td class="num">${preco != null ? r$(preco) : '—'}</td><td class="num">${preco ? pct((preco - c.total) / preco) : '—'}</td></tr>`;
    };
    const ordemTipo = ['Café', 'Drip', 'Box', 'Kit', 'Embalagem', 'Outro'], porTipo = ordemTipo.map(t => [t, fichas.filter(f => (ordemTipo.includes(f.tipo) ? f.tipo : 'Outro') === t)]).filter(([, l]) => l.length);
    const nomeTipo = { Café: 'Pacotes de café', Drip: 'Drips', Box: 'Box', Kit: 'Kits', Embalagem: 'Embalagens', Outro: 'Outros' };
    const corpoP = porTipo.map(([t, l]) => `<h4 class="cu-grupo">${esc(nomeTipo[t])}</h4>${tab([{ t: 'Produto' }, { t: 'Café', num: 1 }, { t: 'Embalagem e o resto', num: 1 }, { t: 'Custo', num: 1 }, { t: 'Preço médio vendido', num: 1 }, { t: 'Margem bruta', num: 1 }], l.map(linha))}`).join('');
    return vCatalogo(C) + cartao('Fichas técnicas', `<div class="ge-filtros"><input type="search" class="cu-busca" data-cu-busca placeholder="Buscar produto" value="${esc(S.busca)}" aria-label="Buscar produto"></div>
      ${corpoP || estado('vazio', 'Nenhuma ficha ainda.')}`,
      { sub: 'Quanto custa cada produto, item a item: toque num produto para ver e mudar a composição, incluir itens ou duplicar. Preço médio = o que foi vendido com esse nome (Betalabs, Pagar.me, Mercado Livre); o preço continua o da sua tabela.', acao: '<button type="button" class="btn btn-primary" data-cu-nova-ficha>+ Produto</button>' });
  }

  // catálogo do Orçar kit (cafés e revenda): custo pela ficha do tipo ou o digitado no catálogo, preço da tabela
  const FONTE = { ficha: 'ficha ligada', tipo: 'ficha do tipo', catalogo: 'digitado no catálogo' };
  function vCatalogo(C) {
    if (S.itens == null) return cartao('Catálogo: cafés e revenda', estado('carregando'));
    const L = PR.catalogoComCusto(C.itens, C.D, C.extra).filter(l => !S.busca || M.sa(l.item.nome).includes(M.sa(S.busca)));
    const semCusto = L.filter(l => l.custo == null).length;
    const nomeCat = { Cafés: 'Cafés e drips', Acessórios: 'Revenda: acessórios', Xícaras: 'Revenda: xícaras', Caixas: 'Caixas dos kits' };
    const ordem = ['Cafés', 'Acessórios', 'Xícaras', 'Caixas'];
    const corpo = ordem.map(cat => [cat, L.filter(l => l.categoria === cat)]).filter(([, l]) => l.length).map(([cat, l]) => `<h4 class="cu-grupo">${esc(nomeCat[cat] || cat)}</h4>${tab([{ t: 'Produto' }, { t: 'Custo', num: 1 }, { t: 'Preço da tabela', num: 1 }, { t: 'Margem bruta', num: 1 }],
      l.map(x => `<tr class="ge-clicavel" data-cu-item="${esc(x.item.id)}" tabindex="0"><td>${esc(x.item.nome)}<small class="cu-sub">${x.custo == null ? 'Falta o custo: toque para informar' : x.fonte === 'catalogo' ? 'Custo digitado no catálogo' : `Pela ficha ${esc(x.ficha?.nome || '')}${x.fonte === 'tipo' ? ' (pelo tipo do produto)' : ''}`}</small></td>
        <td class="num">${x.custo == null ? badge('falta', 'ge-badge-manual') : r$(x.custo)}</td><td class="num">${x.preco ? r$(x.preco) : '—'}</td><td class="num">${x.margem == null ? '—' : pct(x.margem)}</td></tr>`))}`).join('');
    return cartao('Catálogo: cafés e revenda', `${semCusto ? `<p class="ge-nota cu-aviso">${semCusto} ${semCusto === 1 ? 'produto está' : 'produtos estão'} sem custo. Toque para informar o custo de compra; o Orçar kit usa o mesmo valor.</p>` : ''}
      ${corpo || estado('vazio', 'Nenhum produto no catálogo do Orçar kit.')}`,
      { sub: 'Os mesmos produtos do Orçar kit. Café e drip usam a ficha do tipo (o café e a embalagem de Insumos): produto novo entra sozinho. Revenda usa o custo de compra digitado. Preço é o da sua tabela; a margem é antes de taxas e imposto.' });
  }
  function editarItem(id) {
    const C = calc(), it = C.itens.find(i => i.id === id); if (!it) return;
    const c = PR.custoDoItem(it, C.D, C.extra);
    if (c.ficha) { editarFicha(c.ficha.id); return; }
    const corpo = abrirLado(it.nome, `<form class="ge-form cu-form" data-f>
      <p class="ge-nota">${esc(PR.custoDoItem(it, C.D, C.extra).categoria)} · preço da tabela ${num0(it.preco) ? r$(it.preco) : 'sem preço'} (muda em Produtos do Orçar kit)</p>
      <label class="ge-campo"><span>Custo de compra por unidade (R$)</span><input inputmode="decimal" name="custo" value="${esc(nBR(it.custo ?? '', 2))}" placeholder="Ex.: 32,00"></label>
      <p class="ge-nota">É o mesmo custo do cadastro do produto no Orçar kit: mudou aqui, muda lá. Não vai para a página do cliente.</p>
      <div data-m></div>
      <div class="vd-botoes"><span class="espaco"></span><button type="submit" class="btn btn-primary">Salvar custo</button></div></form>`, { subtitulo: 'Custo do produto' });
    const fm = $('[data-f]', corpo);
    const m = () => { const v = lerNum(fm.elements.custo.value), p = num0(it.preco); $('[data-m]', corpo).innerHTML = v !== '' && p ? `<p class="ge-nota cu-margem">Preço ${r$(p)} − custo ${r$(v)} = <b>${r$(p - v)}</b> (${pct((p - v) / p)}) antes de taxas e imposto.</p>` : ''; };
    fm.addEventListener('input', m); m();
    fm.addEventListener('submit', async e => {
      e.preventDefault();
      const v = lerNum(fm.elements.custo.value);
      try { await ctx.store().salvarDoc('itens', { ...it, custo: v, atualizadoEm: new Date().toISOString(), atualizadoPor: ctx.quem?.() || '' }); ctx.toast?.('Custo salvo.'); fecharLado(); }
      catch { ctx.toast?.('Não deu para salvar. Confira a internet.'); }
    });
  }
  const num0 = v => Number(v) || 0;

  // ---------- kits de presente ----------
  function lerKitsDaPagina() {
    if (S.lendoKits || S.kits) return;
    S.lendoKits = true;
    fetch(LOJA_KITS, { cache: 'no-cache' }).then(r => (r.ok ? r.text() : '')).then(t => { const k = PR.kitsDoLoja(t); if (k) { S.kits = k; memo = null; if (visivel()) render(); } }).catch(() => {});
  }
  function vKits(C) {
    lerKitsDaPagina();
    const B = PR.fichaPorPapel(C.D, 'kit'), cm = B ? M.custoFicha(B, C.D, C.extra) : null;
    const mont = B ? `<ul class="cu-lista"><li><button type="button" class="cu-item ge-clicavel" data-cu-ficha="${esc(B.id)}"><span class="cu-item-tit"><b>${esc(B.nome)}</b></span>
      <span class="cu-item-sub">${esc((B.linhas || []).map(l => nomeRef(l.ref, C.D)).filter(Boolean).join(', ') || 'sem itens')}${cm.semCusto.length ? ` · sem custo: ${esc(cm.semCusto.join(', '))}` : ''}</span><span class="cu-item-val"><b>${r$(cm.total)}</b><small>Editar</small></span></button></li></ul>`
      : estado('vazio', 'Sem a ficha da montagem padrão.');
    if (S.itens == null) return cartao('Kits de presente', estado('carregando'));
    const ks = PR.kitsProntos(S.kits || PR.KITS_PRONTOS, C.itens, C.D, C.extra);
    const linhas = ks.map(k => `<tr class="ge-clicavel" data-cu-kit="${esc(k.id)}" tabindex="0"><td>${esc(k.nome)}<small class="cu-sub">${esc([k.caixa?.nome, ...k.linhas.map(l => `${l.qtd > 1 ? `${l.qtd}× ` : ''}${l.nome}`)].filter(Boolean).join(' · '))}</small>${k.fora.length ? ` ${badge('item fora do catálogo', 'ge-badge-manual')}` : ''}${k.faltam.length ? ` ${badge(`falta custo de ${k.faltam.length}`, 'ge-badge-manual')}` : ''}</td>
      <td class="num">${r$(k.custo)}</td><td class="num">${r$(k.preco)}</td><td class="num">${r$(k.taxa + k.imposto)}</td><td class="num ${k.sobra < 0 ? 'fx-neg' : ''}">${k.completo ? r$(k.sobra) : '—'}</td><td class="num">${k.completo ? pct(k.margem) : '—'}</td></tr>`);
    return cartao('Montagem padrão do kit de presente', mont, { sub: 'O que vai em todo kit além dos produtos e da caixa (papel de seda, card, fita…). A mesma para todos: mudou aqui, todos os kits mudam, inclusive no Orçar kit.' })
      + cartao('Kits prontos da página', tab([{ t: 'Kit' }, { t: 'Custo', num: 1 }, { t: 'Preço', num: 1 }, { t: 'Taxas + imposto', num: 1 }, { t: 'Sobra', num: 1 }, { t: 'Margem', num: 1 }], linhas),
        { sub: `Os kits prontos de kits.bloomingclub.com.br${S.kits ? ', lidos da página agora' : ''}. Custo = produtos + caixa + montagem padrão. Preço = soma da tabela com a regra do kit (a mesma do Orçar kit). Taxas no cartão. Toque num kit para ver item a item.` })
      + cartao('Kit que o cliente monta', `<p class="ge-nota">O Orçar kit mostra o custo, a sobra e a margem de cada orçamento com os mesmos custos daqui (cafés pela ficha, revenda pelo custo de compra, caixa com a montagem padrão).</p>${ctx.irPara ? '<div class="vd-botoes"><span class="espaco"></span><button type="button" class="btn" data-cu-orcar>Abrir o Orçar kit</button></div>' : ''}`);
  }
  function verKit(id) {
    const C = calc(), k = PR.kitsProntos(S.kits || PR.KITS_PRONTOS, C.itens, C.D, C.extra).find(x => x.id === id); if (!k) return;
    const ln = (nome, qtd, preco, custo, sub = '') => `<tr><td>${esc(nome)}${sub ? `<small class="cu-sub">${esc(sub)}</small>` : ''}</td><td class="num">${nBR(qtd, 0)}</td><td class="num">${preco != null ? r$(preco * qtd) : '—'}</td><td class="num">${custo == null ? badge('falta', 'ge-badge-manual') : r$(custo * qtd)}</td></tr>`;
    const R = k.regra, corpo = [
      ...(k.caixa ? [ln(k.caixa.nome, 1, k.caixa.preco, k.caixa.custo, 'Caixa')] : []),
      ...k.linhas.map(l => ln(l.nome, l.qtd, l.preco, l.unit, l.fonte === 'catalogo' ? 'custo de compra' : l.fonte ? 'pela ficha' : '')),
      ...(k.montagem ? [ln(k.montagem.nome, 1, null, k.montagem.custo, 'a mesma em todos os kits')] : [])];
    const regra = R.acrescimo ? `Cafés somam ${r$(R.cafes)}, abaixo de ${r$(120)}: a regra do kit soma ${r$(R.preco - R.base)} (${r$(R.base)} → ${r$(R.preco)}).` : R.taxa ? `Taxa de montagem de ${r$(R.taxa)}.` : `Cafés somam ${r$(R.cafes)}: vale a soma da tabela.`;
    abrirLado(k.nome, `${k.fora.length ? '<p class="ge-nota cu-aviso">Um item deste kit não está mais no catálogo do Orçar kit; o kit sai da página até ser trocado.</p>' : ''}
      ${tab([{ t: 'Item' }, { t: 'Qtd.', num: 1 }, { t: 'Preço', num: 1 }, { t: 'Custo', num: 1 }], corpo)}
      <p class="ge-nota">${esc(regra)}</p>
      <p class="ge-nota cu-margem">Preço ${r$(k.preco)} − custo ${r$(k.custo)} − cartão e imposto ${r$(k.taxa + k.imposto)} = <b>${r$(k.sobra)}</b>${k.preco ? ` (${pct(k.margem)})` : ''}${k.completo ? '' : '. Falta o custo de algum item, a sobra está maior do que é.'}</p>`, { subtitulo: 'Kit pronto' });
  }

  // ---------- drip personalizado ----------
  function lerTabelaDoSite() {
    if (S.lendoSite || S.tabela) return;
    S.lendoSite = true;
    const txt = u => fetch(u, { cache: 'no-cache' }).then(r => (r.ok ? r.text() : '')).catch(() => '');
    Promise.all([txt(`${SITE_DRIP}catalogo/modelos.json`), txt(SITE_DRIP)]).then(([m, i]) => {
      let modelos = null; try { modelos = m ? JSON.parse(m) : null; } catch { modelos = null; }
      const t = PR.tabelaDoSite({ modelos, inicio: i });
      if (t.lida) { S.tabela = t; memo = null; if (visivel()) render(); }
    });
  }
  function vDrip(C) {
    lerTabelaDoSite();
    const tabela = S.tabela || PR.TABELA_DRIP, G = PR.margensDrip(C.D, C.extra, tabela);
    const base = (f, nome, sub, val, aviso) => `<li><button type="button" class="cu-item ge-clicavel" ${f ? `data-cu-ficha="${esc(f.id)}"` : 'disabled'}><span class="cu-item-tit"><b>${esc(nome)}</b>${aviso ? badge(aviso, 'ge-badge-manual') : ''}</span><span class="cu-item-sub">${esc(sub)}</span><span class="cu-item-val"><b>${val}</b><small>Editar</small></span></button></li>`;
    const mats = PR.MATERIAIS.map(m => { const x = G.materiais[m.id]; return base(x.ficha, m.nome, x.ficha ? (x.ficha.linhas || []).map(l => `${nBR(l.qtd, 3)}${String(l.ref).startsWith('i:') && C.D.insumos.get(String(l.ref).slice(2))?.unidade === 'kg' ? ' g' : '×'} ${nomeRef(l.ref, C.D) || ''}`).join(' · ') : 'sem ficha', x.custo == null ? '—' : `${r$(x.custo)} <small>por sachê</small>`, x.semCusto.length ? 'falta custo' : ''); }).join('');
    const ped = base(G.pedido.ficha, PR.NOME_PEDIDO_DRIP, G.pedido.vazio ? 'Sem itens ainda: inclua a caixa e o que vai em cada pedido.' : `${(G.pedido.ficha.linhas || []).map(l => nomeRef(l.ref, C.D)).filter(Boolean).join(', ')} (uma caixa a cada ${PR.SACHES_POR_CAIXA} sachês)`, `${r$(G.pedido.custo)} <small>por pedido de até ${PR.SACHES_POR_CAIXA}</small>`, G.pedido.vazio ? 'sem itens' : (G.pedido.semCusto.length ? 'falta custo' : ''));
    const seg = `<div class="ge-segmento" role="radiogroup" aria-label="Material">${PR.MATERIAIS.map(m => `<button type="button" role="radio" aria-checked="${m.id === S.mat}" data-cu-mat="${m.id}">${esc(m.nome)}</button>`).join('')}</div>`;
    const tabelaLinha = l => { const fx = l.faixas; return tab([{ t: 'Sachês' }, { t: 'Preço por sachê', num: 1 }, { t: 'Custo por sachê', num: 1 }, { t: 'Taxas + imposto', num: 1 }, { t: 'Sobra por sachê', num: 1 }, { t: 'Margem', num: 1 }],
      fx.map((f, i) => `<tr><td>${fx[i + 1] ? `${f.q} a ${fx[i + 1].q - 1}` : `${f.q} ou mais`}</td><td class="num">${r$(f.preco)}</td><td class="num">${f.custo == null ? '—' : r$(f.custo)}</td><td class="num">${f.taxas == null ? '—' : r$(f.taxas)}</td><td class="num ${f.sobra < 0 ? 'fx-neg' : ''}">${f.sobra == null ? '—' : r$(f.sobra)}</td><td class="num">${f.margem == null ? '—' : pct(f.margem)}</td></tr>`)); };
    const doMat = G.linhas.filter(l => l.material.id === S.mat);
    const N = G.natal;
    const avisos = [...new Set([...PR.MATERIAIS.flatMap(m => G.materiais[m.id].semCusto), ...G.pedido.semCusto])];
    return `${avisos.length || G.pedido.vazio ? `<p class="ge-nota cu-aviso">${[avisos.length ? `Falta o custo de ${esc(avisos.length > 1 ? `${avisos.slice(0, -1).join(', ')} e ${avisos.at(-1)}` : avisos[0])} (em Insumos)` : '', G.pedido.vazio ? 'a embalagem do pedido de drip está sem itens' : ''].filter(Boolean).join('; ')}: a sobra aparece maior do que é.</p>` : ''}
      ${cartao('Base de cada drip', `<ul class="cu-lista">${mats}${ped}</ul>`, { sub: 'Um sachê impresso de cada material (café 10 g, filtro, sachê e impressão) e a embalagem de cada pedido. Mudou o café, o sachê ou a impressão, todas as faixas mudam.' })}
      ${cartao('Margem em cada faixa da tabela', `<div class="ge-filtros">${seg}</div>${doMat.map(l => `<h4 class="cu-grupo">${esc(l.rot)}</h4>${tabelaLinha(l)}`).join('')}`,
        { sub: `Preço da sua tabela no site da Drip (${S.tabela ? 'lida do site agora' : `cópia de ${esc(PR.TABELA_DRIP.copia)}`}). Custo por sachê na menor quantidade da faixa, com a embalagem do pedido dividida pelos sachês. Taxas no cartão.` })}
      ${cartao('Kit de Natal', `<div class="ge-grade">${tile('Preço do kit', N.preco == null ? '—' : r$(N.preco), `${N.saches} sachês na tabela da arte pronta premium`)}${tile('Custo', N.custo == null ? '—' : r$(N.custo), '12 kraft premium + 8 branco premium + embalagem')}${tile('Sobra', N.sobra == null ? '—' : r$(N.sobra), N.margem == null ? '' : `${pct(N.margem)} depois de cartão e imposto`)}</div>`)}`;
  }

  function vInsumos(C) {
    const { D, extra, compras, cafe } = C;
    const grupos = M.GRUPOS.map(g => [g, [...D.insumos.values()].filter(i => (i.grupo || 'Outro') === g).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))]).filter(([, l]) => l.length);
    const corpo = grupos.map(([g, l]) => `<h4 class="cu-grupo">${esc(g)}</h4>${tab([{ t: 'Insumo' }, { t: 'Custo', num: 1 }, { t: 'Perda', num: 1 }], l.map(i => {
      const u = M.UNIDADES[i.unidade] || M.UNIDADES.un;
      return `<tr class="ge-clicavel" data-cu-insumo="${esc(i.id)}" tabindex="0"><td>${esc(i.nome)}${i.origem === 'fluxo' ? ` ${badge('compras do fluxo', 'ge-badge-api')}` : ''}<small class="cu-sub">${i.obs ? esc(i.obs) : ''}</small></td><td class="num">${r$(M.custoDeCompra(i, extra))} / ${esc(u.nome)}</td><td class="num">${nBR(i.perda || 0, 1)}%</td></tr>`;
    }), false)}`).join('');
    const comp = compras.length ? tab([{ t: 'Data' }, { t: 'Compra' }, { t: 'Valor', num: 1 }, { t: 'kg', num: 1 }], compras.map(c => `<tr><td>${dm(c.data)}</td><td>${esc(c.descricao)}</td><td class="num">${r$(c.valor)}</td>
      <td class="num"><input class="cu-kg" inputmode="decimal" data-cu-kg="${esc(c.id)}" value="${esc(nBR(c.kg ?? '', 3))}" placeholder="kg" aria-label="kg desta compra"></td></tr>`)) : '<p class="ge-vazio">Nenhuma compra de café (categoria Café) nos últimos 6 meses do fluxo.</p>';
    return `${cartao('Insumos', corpo || estado('vazio', 'Nenhum insumo ainda.'), { sub: 'O que compramos, com o custo por unidade de compra (kg, litro, unidade). Toque para mudar.', acao: '<button type="button" class="btn btn-primary" data-cu-novo-insumo>+ Insumo</button>' })}
      ${cartao('Café pelas compras do fluxo', `<p class="ge-nota">${cafe.porKg ? `<b>${r$(cafe.porKg)} por kg</b>: ${r$(cafe.valor)} em ${nBR(cafe.kg, 1)} kg (${cafe.usadas} compra${cafe.usadas === 1 ? '' : 's'}).` : 'Ainda sem kg nas compras para calcular.'}${cafe.semKg ? ` ${cafe.semKg} compra${cafe.semKg === 1 ? '' : 's'} sem kg fica${cafe.semKg === 1 ? '' : 'm'} de fora: escreva o kg na linha.` : ''}</p>${comp}`,
        { sub: 'Lançamentos realizados da categoria Café nos últimos 6 meses. O kg vem da descrição (ex.: "45 kg"); dá para corrigir aqui. O insumo marcado "compras do fluxo" usa esse valor.' })}`;
  }

  function vTaxas(C) {
    const T = C.D.taxas || {}, a = C.auto || {}, E = C.extra.T, meses = (a.meses || []).map(m => mesCurto(m)).join(', ');
    const campo = (k, rot, ph = '', suf = '') => `<label class="ge-campo"><span>${esc(rot)}</span><span class="cu-suf"><input inputmode="decimal" data-cu-taxa="${k}" value="${esc(nBR(T[k] ?? '', 4))}" placeholder="${esc(ph)}">${suf ? `<i>${suf}</i>` : ''}</span></label>`;
    const usado = f => E.fonte[f] === 'manual' ? 'digitado aqui' : E.fonte[f] === 'auto' ? 'automático, do fluxo' : 'padrão, sem dado no fluxo';
    const forma = (f, rot) => {
      const t = a.taxas?.[f], auto = M.AUTO_TAXA.includes(f);
      const ph = auto && t?.pct != null ? `${nBR(t.pct, 2)} (automático)` : '';
      const nota = auto
        ? (t?.pct != null ? `Automático: ${r$(t.taxas)} de taxas ÷ ${r$(t.base)} recebidos em ${esc(meses)} = <b>${nBR(t.pct, 2)}%</b> por venda, com o valor fixo já dentro.`
          : `Ainda sem taxa ${t?.base ? '' : 'nem recebimento '}desta forma no fluxo em ${esc(meses)}: vale ${nBR(M.TAXA_PADRAO[`${f}Pct`] ?? 0, 2)}%${M.TAXA_PADRAO[`${f}R`] ? ` + ${r$(M.TAXA_PADRAO[`${f}R`])}` : ''}.`)
        : 'Digitado aqui (só a Uniprime paga boleto).';
      return `<fieldset><legend>${esc(rot)} <small>· ${usado(f)}: ${nBR(E[`${f}Pct`], 2)}%${E[`${f}R`] ? ` + ${r$(E[`${f}R`])}` : ''}</small></legend><div class="cu-2">${campo(`${f}Pct`, '% por venda', ph, '%')}${campo(`${f}R`, 'R$ fixo por venda', '', 'R$')}</div><p class="ge-nota">${nota}</p></fieldset>`;
    };
    return cartao('Taxas e imposto', `<form class="ge-form cu-form" data-cu-form-taxas>
        <p class="ge-nota">Cartão, Pix, Mercado Livre e imposto saem sozinhos do que foi cobrado de verdade nos últimos 3 meses fechados do fluxo. Deixe em branco para usar o automático; digite só se quiser fixar um valor.</p>
        <fieldset><legend>Imposto sobre a venda <small>· ${usado('imposto')}: ${nBR(E.impostoPct, 1)}%</small></legend>${campo('impostoPct', 'Imposto (% da receita)', a.impostoPct != null ? `${nBR(a.impostoPct, 1)} (automático)` : '', '%')}
          <p class="ge-nota">Automático: impostos pagos ÷ receita recebida em ${esc(meses)}${a.impostoPct != null ? ` = ${r$(a.impostos)} ÷ ${r$(a.receita)} = <b>${nBR(a.impostoPct, 1)}%</b>` : ' (sem dado ainda)'}.</p></fieldset>
        ${M.FORMAS_TAXA.map(([f, rot]) => forma(f, rot)).join('')}
        <div class="vd-botoes"><span class="espaco"></span><button type="submit" class="btn btn-primary">Salvar taxas</button></div></form>`,
      { sub: 'Usadas na sobra de cada assinatura e de cada venda e no projetado do fluxo. Não mexem em preço.' });
  }

  function vVendas(C) {
    const { D, P, extra, planoDaAssinatura } = C;
    const de = (() => { const d = new Date(`${hoje()}T12:00:00`); d.setDate(d.getDate() - S.dias); return d.toISOString().slice(0, 10); })();
    const vendas = (P?.vendas || []).filter(v => v.data >= de && v.data <= hoje());
    const linhas = vendas.map(v => ({ v, c: M.custoDaVenda(v, D, { planoDaAssinatura, extra, catalogo: C.itens }) }));
    const cols = [
      { id: 'data', nome: 'Data', tipo: 'data', valor: l => l.v.data },
      { id: 'itens', nome: 'Itens', tipo: 'texto', valor: l => (l.v.itens || []).map(i => `${i.qtd > 1 ? `${i.qtd}× ` : ''}${i.nome}`).join(', '), html: l => `<span class="ge-corta">${esc((l.v.itens || []).map(i => `${i.qtd > 1 ? `${i.qtd}× ` : ''}${i.nome}`).join(', '))}</span>${l.c.completo ? '' : ` ${badge('sem ficha', 'ge-badge-manual')}`}` },
      { id: 'valor', nome: 'Valor', tipo: 'moeda', valor: l => l.v.valor },
      { id: 'custo', nome: 'Custo', tipo: 'moeda', valor: l => l.c.custo },
      { id: 'taxas', nome: 'Taxas + imposto', tipo: 'moeda', valor: l => l.c.taxa + l.c.imposto },
      { id: 'sobra', nome: 'Sobra', tipo: 'moeda', valor: l => l.c.sobra },
      { id: 'margem', nome: 'Margem', tipo: 'texto', valor: l => l.c.margem, html: l => esc(pct(l.c.margem)) },
    ];
    const sem = new Map(); for (const l of linhas) for (const n of l.c.sem) sem.set(n, (sem.get(n) || 0) + 1);
    const tot = linhas.reduce((a, l) => ({ v: a.v + (l.v.valor || 0), s: a.s + l.c.sobra }), { v: 0, s: 0 });
    return `${cartao(`Custo e sobra das vendas`, `<div class="ge-filtros"><div class="ge-segmento" role="radiogroup" aria-label="Período">${[[7, '7 dias'], [30, '30 dias'], [90, '90 dias']].map(([d, t]) => `<button type="button" role="radio" aria-checked="${d === S.dias}" data-cu-dias="${d}">${t}</button>`).join('')}</div>
        <span class="ge-nota">${linhas.length} vendas, ${r$(tot.v)}, sobra ${r$(tot.s)} (${pct(tot.v ? tot.s / tot.v : null)})</span></div>
      <div data-cu-vtab>${tabela(cols, linhas, { chave: l => l.v.id, ordem: S.vord, limite: 200, clicavel: false, vazio: 'Sem vendas no período.' })}</div>`,
      { sub: 'Custo pela ficha de cada item (ou pela configuração da assinatura), taxas pela forma de pagamento. "pelo tipo": produto sem ficha própria que usa a ficha do tipo (café 250 g, drip) ou o custo de compra do catálogo.' })}
      ${sem.size ? cartao('Itens vendidos sem ficha', `<ul class="cu-sem">${[...sem].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([n, q]) => `<li><span>${esc(n)}</span><em>${q} venda${q === 1 ? '' : 's'}</em><button type="button" class="ge-link" data-cu-ligar="${esc(n)}">Ligar a um produto</button></li>`).join('')}</ul>`, { sub: 'A sobra dessas vendas não conta o custo do item. Ligue o nome vendido a uma ficha.' }) : ''}`;
  }

  // ---------- render ----------
  function render() {
    const el = area(); if (!el) return;
    if (!ctx.pode()) { el.innerHTML = estado('semAcesso'); return; }
    ctx.carregarFluxo?.();
    if (S.docs === undefined) { el.innerHTML = estado(S.erro ? 'erro' : 'carregando'); return; }
    if (!S.docs.size) { el.innerHTML = estado('carregando', 'Montando os custos com os insumos da tela antiga.'); migrarSePreciso(); return; }
    const C = calc();
    const tAuto = ctx.pode() && !S.taxasAuto ? M.taxasParaAutomatico(C.D.taxas) : null;
    if (tAuto) { S.taxasAuto = true; gravar([{ id: 'taxas', dados: tAuto }], ''); }
    const bNome = ctx.pode() && !S.boxNome ? M.renomearBox(C.D) : null;
    if (bNome) { S.boxNome = true; gravar([bNome], ''); }
    const bProd = ctx.pode() && !S.basesProd ? PR.basesQueFaltam(C.D, { agora: new Date().toISOString() }) : [];
    if (bProd.length) { S.basesProd = true; gravar(bProd, ''); }
    sincronizar(C);
    sincronizarCatalogo(C);
    const corpo = { geral: vGeral, assinaturas: vAssinaturas, produtos: vProdutos, kits: vKits, drip: vDrip, insumos: vInsumos, taxas: vTaxas, vendas: vVendas }[S.aba](C);
    const y = window.scrollY;
    el.innerHTML = `<div class="ge-pagina cu-pagina">
      <div class="ge-segmento cu-abas" role="tablist" aria-label="Custos">${ABAS.map(([id, t]) => `<button type="button" role="tab" aria-selected="${id === S.aba}" aria-checked="${id === S.aba}" data-cu-aba="${id}">${esc(t)}</button>`).join('')}</div>
      ${!C.F ? '<p class="ge-nota">Lendo o fluxo de caixa (compras de café, taxas e impostos)…</p>' : ''}
      ${corpo}</div>`;
    window.scrollTo({ top: y });
    ligar(el, C);
  }

  function ligar(el, C) {
    $$('[data-cu-aba]', el).forEach(b => b.addEventListener('click', () => { S.aba = b.dataset.cuAba; render(); window.scrollTo({ top: 0 }); }));
    $$('[data-cu-ir]', el).forEach(b => b.addEventListener('click', () => { S.aba = b.dataset.cuIr; render(); window.scrollTo({ top: 0 }); }));
    const abrirCom = (sel, fn) => $$(sel, el).forEach(b => { const go = () => fn(b); b.addEventListener('click', go); b.addEventListener('keydown', e => { if (e.key === 'Enter' && b.tagName !== 'BUTTON') go(); }); });
    abrirCom('[data-cu-plano]', b => editarConfig(b.dataset.cuPlano));
    abrirCom('[data-cu-ficha]', b => editarFicha(b.dataset.cuFicha));
    abrirCom('[data-cu-insumo]', b => editarInsumo(b.dataset.cuInsumo));
    abrirCom('[data-cu-item]', b => editarItem(b.dataset.cuItem));
    abrirCom('[data-cu-kit]', b => verKit(b.dataset.cuKit));
    $$('[data-cu-mat]', el).forEach(b => b.addEventListener('click', () => { S.mat = b.dataset.cuMat; render(); }));
    $('[data-cu-orcar]', el)?.addEventListener('click', () => ctx.irPara?.('orcar'));
    $('[data-cu-nova-ficha]', el)?.addEventListener('click', () => editarFicha(''));
    $('[data-cu-novo-insumo]', el)?.addEventListener('click', () => editarInsumo(''));
    $('[data-cu-busca]', el)?.addEventListener('input', e => { S.busca = e.target.value; const p = e.target.selectionStart; render(); const i = $('[data-cu-busca]', area()); i?.focus(); i?.setSelectionRange(p, p); });
    $$('[data-cu-dias]', el).forEach(b => b.addEventListener('click', () => { S.dias = Number(b.dataset.cuDias); render(); }));
    $$('[data-cu-ligar]', el).forEach(b => b.addEventListener('click', () => ligarNome(b.dataset.cuLigar)));
    const vt = $('[data-cu-vtab]', el);
    if (vt) ligarTabela(vt, { ordem: S.vord, aoOrdenar: o => { S.vord = o; render(); }, aoFiltrar: () => {}, aoAbrir: () => {}, aoMais: () => {} });
    $$('[data-cu-kg]', el).forEach(i => i.addEventListener('change', async () => {
      const v = lerNum(i.value), compras = { ...(C.D.compras || {}) };
      if (v === '') delete compras[i.dataset.cuKg]; else compras[i.dataset.cuKg] = v;
      await gravar([{ id: 'compras', dados: compras }], 'kg da compra salvo.');
    }));
    $('[data-cu-form-frete]', el)?.addEventListener('submit', async e => {
      e.preventDefault();
      const T = { ...(C.D.taxas || {}), fretePadrao: lerNum(e.target.elements.frete.value) };
      await gravar([{ id: 'taxas', dados: { ...T, atualizadoEm: new Date().toISOString(), por: ctx.quem?.() || '' } }], 'Frete padrão salvo: todos os planos usam esse valor.');
    });
    $('[data-cu-form-taxas]', el)?.addEventListener('submit', async e => {
      e.preventDefault();
      const T = { ...(C.D.taxas || {}) };
      $$('[data-cu-taxa]', e.target).forEach(i => { T[i.dataset.cuTaxa] = lerNum(i.value); });
      await gravar([{ id: 'taxas', dados: { ...T, atualizadoEm: new Date().toISOString(), por: ctx.quem?.() || '' } }], 'Taxas salvas.');
    });
  }

  // ---------- editor de linhas (ficha e configuração) ----------
  function opcoesRef(D, atual, semFicha = '') {
    const ins = M.GRUPOS.map(g => [g, [...D.insumos.values()].filter(i => (i.grupo || 'Outro') === g).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))]).filter(([, l]) => l.length);
    const fic = [...D.fichas.values()].filter(f => f.id !== semFicha).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const op = (v, t) => `<option value="${esc(v)}"${v === atual ? ' selected' : ''}>${esc(t)}</option>`;
    return `<option value="">Escolha…</option>${fic.length ? `<optgroup label="Produtos (fichas)">${fic.map(f => op(`p:${f.id}`, f.nome)).join('')}</optgroup>` : ''}${ins.map(([g, l]) => `<optgroup label="${esc(g)}">${l.map(i => op(`i:${i.id}`, i.nome)).join('')}</optgroup>`).join('')}`;
  }
  const usoDe = (ref, D) => { const [t, id] = String(ref).split(/:(.*)/s); return t === 'i' ? (M.UNIDADES[D.insumos.get(id)?.unidade] || M.UNIDADES.un).uso : 'un'; };
  function linhaHtml(l, D, semFicha) {
    return `<li class="cu-linha"><select data-l-ref aria-label="Item">${opcoesRef(D, l.ref, semFicha)}</select><span class="cu-suf"><input data-l-qtd inputmode="decimal" value="${esc(nBR(l.qtd ?? 1, 3))}" aria-label="Quantidade"><i data-l-uso>${esc(usoDe(l.ref, D))}</i></span><output data-l-val></output><button type="button" class="icon-btn" data-l-tira aria-label="Tirar linha">×</button></li>`;
  }
  // botões e formulário do item novo, abaixo das linhas
  const botoesLinhas = () => `<div class="cu-botoes-linhas"><button type="button" class="btn" data-l-mais>+ Item</button><button type="button" class="btn" data-l-novo>+ Item novo</button></div>
    <div class="cu-novo" data-novo hidden><p class="ge-nota">Um item que ainda não existe (uma etiqueta nova, um brinde, uma fita…). Ele vai também para Insumos.</p>
      <label class="ge-campo"><span>Nome do item</span><input data-n-nome></label>
      <div class="cu-2"><label class="ge-campo"><span>Grupo</span><select data-n-grupo>${M.GRUPOS.map(g => `<option${g === 'Material' ? ' selected' : ''}>${g}</option>`).join('')}</select></label>
        <label class="ge-campo"><span>Comprado por</span><select data-n-un>${Object.entries(M.UNIDADES).map(([k, u]) => `<option value="${k}"${k === 'un' ? ' selected' : ''}>${esc(u.nome)}</option>`).join('')}</select></label></div>
      <label class="ge-campo"><span>Custo por unidade de compra (R$)</span><input data-n-custo inputmode="decimal" placeholder="Ex.: 0,35"></label>
      <div class="vd-botoes"><span class="espaco"></span><button type="button" class="btn btn-primary" data-n-criar>Criar e incluir</button></div></div>`;

  // composição do custo, item a item (da etiqueta ao café), com o peso de cada grupo
  function composicaoHtml(linhas, D, extra, { frete = 0, variavel = 0, titulo = 'Custo' } = {}) {
    const det = M.detalhe(linhas, D, extra), c = M.custoLinhas(linhas, D, extra);
    frete = Number(frete) || 0; variavel = Number(variavel) || 0;
    const total = c.total + frete + variavel;
    if (!det.length && !frete && !variavel) return '<p class="ge-nota">Inclua itens para ver o custo.</p>';
    const p = v => (total ? pct(v / total) : '—');
    const grupos = Object.entries(c.porGrupo).filter(([, v]) => v);
    if (frete) grupos.push(['Frete do envio', frete]);
    if (variavel) grupos.push(['A mais nas box que variam', variavel]);
    grupos.sort((a, b) => b[1] - a[1]);
    const linhasT = det.map(x => `<tr class="${x.ficha ? 'cu-det-ficha' : ''}"><td style="padding-left:${6 + x.nivel * 16}px">${x.nivel ? '↳ ' : ''}${esc(x.nome)}${x.ficha ? '' : `<small class="cu-sub">${esc(x.grupo)}</small>`}</td>
      <td class="num">${nBR(x.qtd, 3)} ${esc(x.uso)}</td><td class="num">${rUn(x.unit)}${x.ficha ? '' : `/${esc(x.uso)}`}</td><td class="num">${x.ficha ? `<i>${r$(x.valor)}</i>` : r$(x.valor)}</td><td class="num">${x.ficha ? '' : p(x.valor)}</td></tr>`);
    if (frete) linhasT.push(`<tr><td>Frete do envio<small class="cu-sub">Frete</small></td><td class="num">1</td><td class="num">${r$(frete)}</td><td class="num">${r$(frete)}</td><td class="num">${p(frete)}</td></tr>`);
    if (variavel) linhasT.push(`<tr><td>A mais nas box que variam<small class="cu-sub">média</small></td><td class="num">1</td><td class="num">${r$(variavel)}</td><td class="num">${r$(variavel)}</td><td class="num">${p(variavel)}</td></tr>`);
    return `<div class="cu-comp"><div class="cu-total"><b>${esc(titulo)}: ${r$(total)}</b><span>${nBR(c.cafeG, 0)} g de café${c.faltam.length ? ' · tem item apagado nas linhas' : ''}</span></div>
      <ul class="cu-grupos">${grupos.map(([g, v]) => `<li><span>${esc(g)}</span><b>${r$(v)}</b><em>${p(v)}</em><i style="width:${total ? Math.max(2, Math.round(v / total * 100)) : 0}%"></i></li>`).join('')}</ul>
      <details class="cu-det" open><summary>Item a item, da etiqueta ao café</summary><div class="ge-tabela-caixa"><table class="ge-tabela cu-tabela"><thead><tr><th>Item</th><th class="num">Qtd.</th><th class="num">Custo unit.</th><th class="num">Valor</th><th class="num">%</th></tr></thead><tbody>${linhasT.join('')}</tbody></table></div>
      <p class="ge-nota">Itens com ↳ estão dentro de outro produto; o valor já conta a quantidade de cima. O custo unitário do café já tem a perda.</p></details></div>`;
  }

  function ligarLinhas(corpo, D, semFicha, aoMudar) {
    const ul = $('[data-linhas]', corpo);
    const linhas = () => $$('.cu-linha', ul).map(li => ({ ref: $('[data-l-ref]', li).value, qtd: lerNum($('[data-l-qtd]', li).value) || 0 })).filter(l => l.ref);
    const atualizar = () => {
      const C = calc();
      $$('.cu-linha', ul).forEach(li => {
        const ref = $('[data-l-ref]', li).value, q = lerNum($('[data-l-qtd]', li).value) || 0;
        $('[data-l-uso]', li).textContent = ref ? usoDe(ref, D) : '';
        const un = ref ? M.custoLinhas([{ ref, qtd: 1 }], D, C.extra).total : 0;
        $('[data-l-val]', li).innerHTML = ref ? `${r$(un * q)}<small>${rUn(un)}/${esc(usoDe(ref, D))}</small>` : '';
      });
      aoMudar?.(linhas());
    };
    ul.addEventListener('input', atualizar); ul.addEventListener('change', atualizar);
    ul.addEventListener('click', e => { const b = e.target.closest('[data-l-tira]'); if (b) { b.closest('li').remove(); atualizar(); } });
    $('[data-l-mais]', corpo).addEventListener('click', () => { ul.insertAdjacentHTML('beforeend', linhaHtml({ ref: '', qtd: 1 }, D, semFicha)); atualizar(); $('.cu-linha:last-child select', ul).focus(); });
    // item novo (insumo) criado aqui mesmo e já incluído
    const nv = $('[data-novo]', corpo);
    $('[data-l-novo]', corpo)?.addEventListener('click', () => { nv.hidden = !nv.hidden; if (!nv.hidden) $('[data-n-nome]', nv).focus(); });
    nv?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('[data-n-criar]', nv).click(); } });
    $('[data-n-criar]', nv)?.addEventListener('click', async () => {
      const nome = $('[data-n-nome]', nv).value.trim(), custo = lerNum($('[data-n-custo]', nv).value);
      if (!nome || custo === '') { ctx.toast?.('Escreva o nome e o custo do item.'); return; }
      const id = M.novoId('i'), dados = { nome, grupo: $('[data-n-grupo]', nv).value, unidade: $('[data-n-un]', nv).value, custo, perda: 0, origem: 'manual', obs: '', criadoEm: new Date().toISOString(), por: ctx.quem?.() || '' };
      if (!await gravar([{ id: `i-${id}`, dados }], `${nome} criado e incluído.`)) return;
      D.insumos.set(id, { id, ...dados });
      $$('.cu-linha', ul).forEach(li => { const sel = $('[data-l-ref]', li), v = sel.value; sel.innerHTML = opcoesRef(D, v, semFicha); });
      ul.insertAdjacentHTML('beforeend', linhaHtml({ ref: `i:${id}`, qtd: 1 }, D, semFicha));
      $('[data-n-nome]', nv).value = ''; $('[data-n-custo]', nv).value = ''; nv.hidden = true;
      atualizar(); $('.cu-linha:last-child [data-l-qtd]', ul).select();
    });
    atualizar();
    return linhas;
  }

  // ---------- configuração de uma assinatura ----------
  function editarConfig(planoId) {
    const C = calc(), p = C.planos.find(x => x.id === planoId); if (!p) return;
    const D = C.D, cfg = M.configDoPlano(p, D), B = M.bases(D);
    const un = f => (f ? M.custoFicha(f, D, C.extra).total : 0);
    const itensBox = B.box ? (B.box.linhas || []).map(l => { const [t, r] = String(l.ref).split(/:(.*)/s), x = t === 'i' ? D.insumos.get(r) : D.fichas.get(r); return x?.nome || ''; }).filter(Boolean).join(', ') : '';
    const corpo = abrirLado(p.nome, `<form class="ge-form cu-form" data-f>
      ${cfg.sugerida ? '<p class="ge-nota cu-aviso">Sugerida pelo nome e pela descrição do plano. Confira e salve.</p>' : ''}
      <p class="ge-nota">${esc(p.descricao || '')} · ${p.ativas} ativa${p.ativas === 1 ? '' : 's'} · valor na Betalabs ${r$(p.valor || 0)} (só leitura)</p>
      <fieldset><legend>Box de envio padrão</legend>
        ${B.box ? `<label class="cu-check"><input type="checkbox" name="box"${cfg.semBox ? '' : ' checked'}> Leva a box padrão (${r$(un(B.box))})</label>
        <p class="ge-nota">A mesma para todos os planos: ${esc(itensBox || 'sem itens')}. <button type="button" class="ge-link" data-editar-box>Editar a box padrão</button>: todos os planos mudam juntos.</p>`
        : '<p class="ge-nota cu-aviso">Sem ficha da box padrão. Crie em Produtos um produto do tipo Box.</p>'}</fieldset>
      <fieldset><legend>Café que este plano leva</legend><div class="cu-2">
        <label class="ge-campo"><span>Pacotes de 250 g${B.cafe250 ? ` (${r$(un(B.cafe250))} cada)` : ''}</span><input inputmode="numeric" name="cafes" value="${esc(nBR(cfg.cafes || '', 0))}" placeholder="0"${B.cafe250 ? '' : ' disabled'}></label>
        <label class="ge-campo"><span>Caixas de Drip 100 g${B.drip ? ` (${r$(un(B.drip))} cada)` : ''}</span><input inputmode="numeric" name="drips" value="${esc(nBR(cfg.drips || '', 0))}" placeholder="0"${B.drip ? '' : ' disabled'}></label></div>
        <p class="ge-nota">O custo do pacote e da caixa vem das fichas em Produtos (e o café, do custo do kg em Insumos): mudou ali, todos os planos mudam juntos.</p></fieldset>
      <fieldset><legend>Itens a mais só deste plano (opcional)</legend><ul class="cu-linhas" data-linhas>${(cfg.extras || []).map(l => linhaHtml(l, D)).join('')}</ul>
        ${botoesLinhas()}</fieldset>
      <label class="ge-campo"><span>A mais nas box que variam (R$ médio)</span><input inputmode="decimal" name="variavel" value="${esc(nBR(cfg.variavel, 2))}" placeholder="0"></label>
      <p class="ge-nota">Frete: o padrão de todos os planos, ${M.num(D.taxas.fretePadrao) != null ? r$(M.num(D.taxas.fretePadrao)) : 'ainda em branco'} (muda em Assinaturas, junto da box de envio padrão).</p>
      <label class="ge-campo"><span>Observação</span><input name="obs" value="${esc(cfg.obs || '')}"></label>
      <div data-total></div>
      <div class="vd-botoes">${!cfg.sugerida ? '<button type="button" class="btn" data-sugestao>Voltar à sugestão</button>' : ''}<span class="espaco"></span><button type="submit" class="btn btn-primary">Salvar</button></div></form>`, { subtitulo: 'Configuração da assinatura' });
    const f = $('[data-f]', corpo);
    const inteiro = v => { const n = lerNum(v); return n === '' ? 0 : Math.max(0, Math.round(n)); };
    const montar = extras => M.montarConfig({ modelo: 'padrao', semBox: B.box ? !f.elements.box.checked : true, cafes: inteiro(f.elements.cafes.value), drips: inteiro(f.elements.drips.value), extras,
      variavel: lerNum(f.elements.variavel.value) }, D);
    const total = extras => {
      const m = montar(extras), c = M.custoConfig(m, D, C.extra), valor = p.valor || 0;
      $('[data-total]', corpo).innerHTML = composicaoHtml(m.linhas, D, C.extra, { frete: c.frete, variavel: c.variavel, titulo: 'Custo por envio' })
        + (valor ? `<p class="ge-nota cu-margem">Valor na Betalabs ${r$(valor)} − custo ${r$(c.total)} = <b>${r$(valor - c.total)}</b> (${pct((valor - c.total) / valor)}) antes de taxas e imposto.</p>` : '');
    };
    const linhas = ligarLinhas(corpo, D, '', total);
    f.addEventListener('input', () => total(linhas()));
    f.addEventListener('change', () => total(linhas()));
    $('[data-editar-box]', corpo)?.addEventListener('click', () => editarFicha(B.box.id));
    $('[data-sugestao]', corpo)?.addEventListener('click', async () => { if (await gravar([{ id: `a-${p.id}`, dados: null }], 'Voltou à configuração sugerida.')) fecharLado(); });
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const m = montar(linhas());
      const dados = { planoId: p.id, planoNome: p.nome, modelo: 'padrao', semBox: m.semBox, cafes: m.cafes, drips: m.drips, extras: m.extras, variavel: lerNum(f.elements.variavel.value), obs: f.elements.obs.value.trim(), atualizadoEm: new Date().toISOString(), por: ctx.quem?.() || '' };
      if (await gravar([{ id: `a-${p.id}`, dados }], 'Configuração salva.')) fecharLado();
    });
  }

  // ---------- ficha técnica ----------
  function editarFicha(id, { vendidoNovo = '', copiaDe = null } = {}) {
    const C = calc(), D = C.D;
    const f = D.fichas.get(id) || (copiaDe ? { id: M.novoId('f'), nome: `${copiaDe.nome} (cópia)`, tipo: copiaDe.tipo || 'Outro', linhas: (copiaDe.linhas || []).map(l => ({ ...l })), vendidoComo: [], obs: copiaDe.obs || '' }
      : { id: M.novoId('f'), nome: '', tipo: 'Outro', linhas: [], vendidoComo: [] });
    const vend = [...new Set([...(f.vendidoComo || []), vendidoNovo].filter(Boolean))];
    const nomesVendidos = [...new Set((C.P?.vendas || []).flatMap(v => (v.itens || []).map(i => i.nome)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const corpo = abrirLado(id ? f.nome : copiaDe ? 'Cópia do produto' : 'Novo produto', `<form class="ge-form cu-form" data-f>
      <div class="cu-2"><label class="ge-campo"><span>Nome</span><input name="nome" required value="${esc(f.nome)}"></label>
        <label class="ge-campo"><span>Tipo</span><select name="tipo">${M.TIPOS_FICHA.map(t => `<option${t === f.tipo ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>
      <fieldset><legend>O que vai no produto</legend><p class="ge-nota">Cada item com a quantidade usada em uma unidade do produto. Pode ser um insumo (café em g, etiqueta em un) ou outro produto inteiro (ex.: a box leva 2 Café 250g).</p><ul class="cu-linhas" data-linhas>${(f.linhas || []).map(l => linhaHtml(l, D, f.id)).join('')}</ul>${botoesLinhas()}</fieldset>
      <fieldset><legend>Vendido como</legend><p class="ge-nota">Nomes com que esse produto aparece nas vendas (Betalabs, Pagar.me, Mercado Livre). Um por linha.</p>
        <textarea name="vend" rows="3" list="cuNomes">${esc(vend.join('\n'))}</textarea>
        <label class="ge-campo"><span>Acrescentar um nome vendido</span><input list="cuNomes" data-add-vend placeholder="Comece a digitar"></label><datalist id="cuNomes">${nomesVendidos.map(n => `<option value="${esc(n)}">`).join('')}</datalist></fieldset>
      <label class="ge-campo"><span>Observação</span><input name="obs" value="${esc(f.obs || '')}"></label>
      <div data-total></div>
      <div class="vd-botoes">${id ? '<button type="button" class="btn" data-apagar>Apagar</button><button type="button" class="btn" data-duplicar>Duplicar</button>' : ''}<span class="espaco"></span><button type="submit" class="btn btn-primary">Salvar</button></div></form>`, { subtitulo: 'Ficha técnica' });
    const fm = $('[data-f]', corpo);
    const linhas = ligarLinhas(corpo, D, f.id, ls => { $('[data-total]', corpo).innerHTML = composicaoHtml(ls, D, C.extra, { titulo: 'Custo de uma unidade' }); });
    $('[data-duplicar]', corpo)?.addEventListener('click', () => editarFicha('', { copiaDe: { ...f, linhas: linhas() } }));
    $('[data-add-vend]', corpo).addEventListener('change', e => { const v = e.target.value.trim(); if (v) { fm.elements.vend.value = [...fm.elements.vend.value.split('\n').map(x => x.trim()).filter(Boolean), v].join('\n'); e.target.value = ''; } });
    $('[data-apagar]', corpo)?.addEventListener('click', async () => {
      const usa = [...D.fichas.values()].filter(x => (x.linhas || []).some(l => l.ref === `p:${f.id}`)).map(x => x.nome).concat([...D.configs.values()].filter(x => (x.linhas || []).some(l => l.ref === `p:${f.id}`)).map(x => x.planoNome));
      if (usa.length) { ctx.toast?.(`Usado em: ${usa.join(', ')}. Tire de lá antes.`); return; }
      if (!confirm(`Apagar o produto "${f.nome}"?`)) return;
      if (await gravar([{ id: `p-${f.id}`, dados: null }], 'Produto apagado.')) fecharLado();
    });
    fm.addEventListener('submit', async e => {
      e.preventDefault();
      const dados = { ...f, nome: fm.elements.nome.value.trim(), tipo: fm.elements.tipo.value, linhas: linhas(), vendidoComo: [...new Set(fm.elements.vend.value.split('\n').map(x => x.trim()).filter(Boolean))], obs: fm.elements.obs.value.trim(), atualizadoEm: new Date().toISOString(), por: ctx.quem?.() || '' };
      delete dados.id;
      if (await gravar([{ id: `p-${f.id}`, dados }], 'Produto salvo.')) fecharLado();
    });
  }
  // nome vendido sem ficha: escolher uma ficha ou criar
  function ligarNome(nome) {
    const D = calc().D, fichas = [...D.fichas.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const corpo = abrirLado('Ligar a um produto', `<p class="ge-nota">"${esc(nome)}" aparece nas vendas sem ficha. Escolha o produto que é, ou crie um.</p>
      <ul class="cu-escolha">${fichas.map(f => `<li><button type="button" class="btn" data-e="${esc(f.id)}">${esc(f.nome)}</button></li>`).join('')}</ul>
      <div class="vd-botoes"><span class="espaco"></span><button type="button" class="btn btn-primary" data-novo>Criar produto novo</button></div>`);
    $$('[data-e]', corpo).forEach(b => b.addEventListener('click', async () => {
      const f = D.fichas.get(b.dataset.e), dados = { ...f, vendidoComo: [...new Set([...(f.vendidoComo || []), nome])] }; delete dados.id;
      if (await gravar([{ id: `p-${f.id}`, dados }], `Ligado a ${f.nome}.`)) fecharLado();
    }));
    $('[data-novo]', corpo).addEventListener('click', () => editarFicha('', { vendidoNovo: nome }));
  }

  // ---------- insumo ----------
  function editarInsumo(id) {
    const C = calc(), D = C.D, i = D.insumos.get(id) || { id: M.novoId('i'), nome: '', grupo: 'Embalagem', unidade: 'un', custo: '', perda: 0, origem: 'manual' };
    const corpo = abrirLado(id ? i.nome : 'Novo insumo', `<form class="ge-form cu-form" data-f>
      <label class="ge-campo"><span>Nome</span><input name="nome" required value="${esc(i.nome)}"></label>
      <div class="cu-2"><label class="ge-campo"><span>Grupo</span><select name="grupo">${M.GRUPOS.map(g => `<option${g === i.grupo ? ' selected' : ''}>${g}</option>`).join('')}</select></label>
        <label class="ge-campo"><span>Comprado por</span><select name="unidade">${Object.entries(M.UNIDADES).map(([k, u]) => `<option value="${k}"${k === i.unidade ? ' selected' : ''}>${esc(u.nome)} (usa em ${esc(u.uso)})</option>`).join('')}</select></label></div>
      <div class="cu-2"><label class="ge-campo"><span>Custo por unidade de compra (R$)</span><input inputmode="decimal" name="custo" value="${esc(nBR(i.custo, 4))}"></label>
        <label class="ge-campo"><span>Perda (%)</span><input inputmode="decimal" name="perda" value="${esc(nBR(i.perda || 0, 2))}"></label></div>
      <label class="cu-check" data-so-cafe><input type="checkbox" name="fluxo"${i.origem === 'fluxo' ? ' checked' : ''}> Usar o R$ por kg das compras de café do fluxo${C.cafe.porKg ? ` (hoje ${r$(C.cafe.porKg)})` : ' (ainda sem kg nas compras)'}; o custo acima fica de reserva</label>
      <label class="cu-check" data-so-cafe><input type="checkbox" name="principal"${i.principal ? ' checked' : ''}> Café principal (usado nas sugestões das assinaturas)</label>
      <label class="ge-campo"><span>Observação (fornecedor, embalagem…)</span><input name="obs" value="${esc(i.obs || '')}"></label>
      <div class="vd-botoes">${id ? '<button type="button" class="btn" data-apagar>Apagar</button>' : ''}<span class="espaco"></span><button type="submit" class="btn btn-primary">Salvar</button></div></form>`, { subtitulo: 'Insumo' });
    const fm = $('[data-f]', corpo);
    const cafe = () => $$('[data-so-cafe]', corpo).forEach(x => { x.hidden = !(fm.elements.grupo.value === 'Café' && fm.elements.unidade.value === 'kg'); });
    fm.elements.grupo.addEventListener('change', cafe); fm.elements.unidade.addEventListener('change', cafe); cafe();
    $('[data-apagar]', corpo)?.addEventListener('click', async () => {
      const usa = [...D.fichas.values()].filter(x => (x.linhas || []).some(l => l.ref === `i:${i.id}`)).map(x => x.nome).concat([...D.configs.values()].filter(x => (x.linhas || []).some(l => l.ref === `i:${i.id}`)).map(x => x.planoNome));
      if (usa.length) { ctx.toast?.(`Usado em: ${usa.join(', ')}. Tire de lá antes.`); return; }
      if (!confirm(`Apagar o insumo "${i.nome}"?`)) return;
      if (await gravar([{ id: `i-${i.id}`, dados: null }], 'Insumo apagado.')) fecharLado();
    });
    fm.addEventListener('submit', async e => {
      e.preventDefault();
      const ehCafe = fm.elements.grupo.value === 'Café' && fm.elements.unidade.value === 'kg';
      const dados = { ...i, nome: fm.elements.nome.value.trim(), grupo: fm.elements.grupo.value, unidade: fm.elements.unidade.value, custo: lerNum(fm.elements.custo.value), perda: lerNum(fm.elements.perda.value) || 0,
        origem: ehCafe && fm.elements.fluxo.checked ? 'fluxo' : 'manual', principal: ehCafe && fm.elements.principal.checked, obs: fm.elements.obs.value.trim(), atualizadoEm: new Date().toISOString(), por: ctx.quem?.() || '' };
      delete dados.id;
      const ops = [{ id: `i-${i.id}`, dados }];
      if (dados.principal) for (const o of D.insumos.values()) if (o.id !== i.id && o.principal) { const x = { ...o, principal: false }; delete x.id; ops.push({ id: `i-${o.id}`, dados: x }); }
      if (await gravar(ops, 'Insumo salvo.')) fecharLado();
    });
  }

  // ---------- ligação ----------
  function conectar() {
    S.docs = undefined; S.erro = null; memo = null;
    const st = ctx.store();
    if (!ctx.pode() || !st?.onFluxo) return [];
    S.itens = null;
    const fins = [st.onFluxo('custos', m => { S.docs = m; memo = null; if (visivel()) render(); }, err => { S.erro = err; S.docs = undefined; if (visivel()) render(); })];
    // produtos do Orçar kit (cafés, revenda e caixas): os mesmos do catálogo
    if (st.onColecao) fins.push(st.onColecao('itens', l => { S.itens = l || []; memo = null; if (visivel()) render(); }, () => { S.itens = []; if (visivel()) render(); }));
    return fins;
  }
  return { render, conectar, redesenhar: () => { memo = null; if (visivel()) render(); } };
}
