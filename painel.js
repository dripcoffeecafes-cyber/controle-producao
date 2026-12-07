// Painéis de gestão: Painel (visão geral), Vendas e Clientes.
// Lê vendas/* e financeiro/recebiveis (gravados de hora em hora pelo coletor gestao-coletor).
// Só aparece para quem tem financeiro: true no perfil. Só leitura.
import * as M from './vendas-modelo.js';
import { colunas, ranking, segmentada, legenda, ligarDicas, real, realInteiro, realCompacto } from './graficos.js';
import { totais as totaisRecebiveis } from './financeiro.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = x => `${x >= 0 ? '+' : '−'}${Math.abs(Math.round(x * 100))}%`;
const dataCurta = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function criarPainel(ctx) {
  // ctx: { store: () => store, pode: () => boolean, irPara: area => void, hoje?: () => 'AAAA-MM-DD' }
  const S = { docs: undefined, receb: undefined, erro: null, periodo: 'mes', canal: '', lanc: [], pedidos: [] };
  const hoje = () => (ctx.hoje ? ctx.hoje() : M.hojeISO());
  const areas = { painel: document.querySelector('#areaPainel'), vendas: document.querySelector('#areaVendas'), clientes: document.querySelector('#areaClientes') };
  let atual = null;
  ligarDicas();

  function conectar() {
    S.docs = undefined; S.receb = undefined; S.erro = null; S.lanc = []; S.pedidos = [];
    const s = ctx.store();
    if (!ctx.pode() || !s?.onVendas) return [];
    const re = () => { if (atual && !areas[atual].hidden) render(atual); };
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

  // ---------- Vendas ----------
  function htmlVendas() {
    const { vendas, p, doPer, antes } = base();
    const filtra = l => (S.canal ? l.filter(v => v.canal === S.canal) : l);
    const per = filtra(doPer), ant = filtra(antes);
    const r = M.resumo(per), rc = M.resumo(ant);
    const prods = M.produtos(per);
    const fm = M.formas(per);
    const liq = M.CANAIS.map(c => r.porCanal[c.id].liquido).filter(x => x != null);
    return `
      ${filtros(true, true)}
      <div class="ge-grade ge-topo">
        <div class="ge-hero"><span>Faturamento · ${esc(p.rotulo)}${S.canal ? ` · ${esc(M.NOME_CANAL[S.canal])}` : ''}</span><strong>${esc(real(r.valor))}</strong>${delta(r.valor, rc.valor, p.rotuloComp)}</div>
        ${tile('Pedidos', r.pedidos.toLocaleString('pt-BR'), delta(r.pedidos, rc.pedidos, p.rotuloComp))}
        ${tile('Ticket médio', esc(realInteiro(r.ticket)), delta(r.ticket, rc.ticket, p.rotuloComp))}
        ${tile('Produtos vendidos', prods.reduce((s, x) => s + x.qtd, 0).toLocaleString('pt-BR'), `<small class="ge-delta neutro">${prods.length} produtos diferentes</small>`)}
      </div>
      ${cartao(S.periodo === '12m' || S.periodo === '3m' ? 'Faturamento por mês' : 'Faturamento por dia', `<div class="ge-g" data-g="vendas"></div>${legenda(S.canal ? M.CANAIS.filter(c => c.id === S.canal) : M.CANAIS)}`, { sub: esc(p.rotulo) })}
      <div class="ge-grade ge-2-1">
        ${cartao('Por canal', tabela(['Canal', 'Faturado', 'Pedidos', 'Ticket médio', 'Líquido'], M.CANAIS.filter(c => !S.canal || c.id === S.canal).map(c => {
          const x = r.porCanal[c.id];
          return `<tr><td><i class="g-chave g-s-${c.id}"></i>${esc(c.nome)}</td><td class="num">${esc(realInteiro(x.valor))}</td><td class="num">${x.pedidos}</td><td class="num">${esc(realInteiro(x.ticket))}</td><td class="num">${x.liquido != null ? esc(realInteiro(x.liquido)) : '<span class="ge-fraco">–</span>'}</td></tr>`;
        })), { sub: liq.length ? 'Líquido = o que caiu na conta, já sem as taxas (só o Mercado Pago informa).' : '' })}
        ${cartao('Formas de pagamento', fm.length ? `<ul class="ge-lista-canais">${fm.map(f => `<li><span>${esc(f.nome)}</span><b>${esc(realInteiro(f.valor))}</b></li>`).join('')}</ul>` : '<p class="ge-vazio">Sem vendas no período.</p>', { sub: esc(p.rotulo) })}
      </div>
      ${cartao('Produtos', prods.length ? tabela(['Produto', 'Quantidade', 'Faturado', 'Canal'], prods.slice(0, 30).map(x => `<tr><td>${esc(x.nome)}</td><td class="num">${x.qtd.toLocaleString('pt-BR')}</td><td class="num">${esc(realInteiro(x.valor))}</td><td class="num">${x.canais.map(c => `<i class="g-chave g-s-${c}" title="${esc(M.NOME_CANAL[c])}"></i>`).join('')}</td></tr>`)) : '<p class="ge-vazio">Sem vendas no período.</p>', { sub: `${esc(p.rotulo)}, do maior faturamento para o menor${prods.length > 30 ? ' (30 primeiros)' : ''}` })}
      <p class="ge-rodape">Atualizado ${esc(atualizado())}. ${desde(vendas)} Só leitura.</p>`;
  }

  // ---------- Clientes ----------
  function htmlClientes() {
    const { vendas, p } = base();
    const cl = M.clientes(vendas, p.de, p.ate);
    const meses = M.ultimosMeses(hoje());
    return `
      ${filtros()}
      <div class="ge-grade ge-topo">
        <div class="ge-hero"><span>Clientes que compraram · ${esc(p.rotulo)}</span><strong>${cl.ativos.toLocaleString('pt-BR')}</strong><small class="ge-delta neutro">${cl.novos} novos e ${cl.voltaram} que já eram clientes</small></div>
        ${tile('Clientes identificados', cl.total.toLocaleString('pt-BR'), `<small class="ge-delta neutro">${esc(desde(vendas))}</small>`)}
        ${tile('Compraram mais de uma vez', `${Math.round(cl.recompra * 100)}%`, '<small class="ge-delta neutro">dos clientes identificados</small>')}
        ${tile('Novos no período', cl.novos.toLocaleString('pt-BR'), '<small class="ge-delta neutro">primeira compra</small>')}
      </div>
      ${cartao('Novos e que voltaram, mês a mês', `<div class="ge-g" data-g="clientes"></div>${legenda([{ id: 'clube', nome: 'Já eram clientes' }, { id: 'loja', nome: 'Novos' }])}`, { sub: `Últimos 12 meses. No começo da série, "novo" inclui quem já era cliente antes de ${esc(M.nomeMes(M.primeiroMes(vendas) || meses[0], true))}.` })}
      ${cartao('Quem mais comprou', tabela(['Cliente', 'Pedidos', 'Total', 'Última compra'], cl.ranking.slice(0, 20).map(c => `<tr><td>${esc(c.nome)}${c.clube ? ' <span class="ge-selo">Clube</span>' : ''}</td><td class="num">${c.pedidos}</td><td class="num">${esc(realInteiro(c.valor))}</td><td class="num">${dataCurta(c.ultima)}</td></tr>`)), { sub: 'Desde o início dos dados. A loja do site e as vendas diretas identificam o cliente; Mercado Livre não informa.' })}
      <p class="ge-rodape">Atualizado ${esc(atualizado())}. Só leitura.</p>`;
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
    const { vendas, p, doPer } = base();
    const tipo = el.dataset.g;
    const alt = w < 520 ? 200 : 240;
    if (tipo === 'mensal') {
      const meses = M.ultimosMeses(hoje()), pm = M.porMes(vendas, meses);
      el.innerHTML = colunas({ largura: w, altura: alt, categorias: meses.map(m => ({ rotulo: M.nomeMes(m), dica: M.nomeMes(m, true) })),
        series: M.CANAIS.map(c => ({ id: c.id, nome: c.nome, valores: pm.map(x => x[c.id]) })), destaque: meses.length - 1 });
    } else if (tipo === 'vendas') {
      const filtra = l => (S.canal ? l.filter(v => v.canal === S.canal) : l);
      const series = M.CANAIS.filter(c => !S.canal || c.id === S.canal);
      if (S.periodo === '12m' || S.periodo === '3m') {
        const meses = M.ultimosMeses(hoje(), S.periodo === '12m' ? 12 : 3), pm = M.porMes(filtra(vendas), meses);
        el.innerHTML = colunas({ largura: w, altura: alt, categorias: meses.map(m => ({ rotulo: M.nomeMes(m), dica: M.nomeMes(m, true) })), series: series.map(c => ({ id: c.id, nome: c.nome, valores: pm.map(x => x[c.id]) })), destaque: meses.length - 1 });
      } else {
        const pd = M.porDia(filtra(doPer), p.de, p.ate);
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

  function render(tela) {
    atual = tela;
    const area = areas[tela];
    if (!area) return;
    if (!ctx.pode()) { area.innerHTML = `<div class="ge-pagina"><div class="ge-vazio-grande"><h2>Sem acesso</h2><p>Esta área aparece só para os sócios.</p></div></div>`; return; }
    if (S.erro) {
      const msg = S.erro?.code === 'permission-denied' ? 'Sem permissão para ler as vendas. Saia e entre de novo com a sua conta.' : 'Não foi possível carregar as vendas agora. Verifique a internet.';
      area.innerHTML = `<div class="ge-pagina"><div class="ge-vazio-grande"><h2>Ops</h2><p>${esc(msg)}</p></div></div>`; return;
    }
    if (S.docs === undefined) { if (!area.querySelector('.ge-pagina')) area.innerHTML = `<div class="ge-pagina"><p class="ge-carregando">Carregando…</p></div>`; else area.classList.add('ge-recarregando'); return; }
    area.classList.remove('ge-recarregando');
    const html = tela === 'painel' ? htmlPainel() : tela === 'vendas' ? htmlVendas() : htmlClientes();
    area.innerHTML = `<div class="ge-pagina">${html}</div>`;
    area.querySelectorAll('[data-g]').forEach(el => { desenhar(el); obs?.observe(el); });
    area.querySelectorAll('[data-periodo]').forEach(b => b.addEventListener('click', () => { S.periodo = b.dataset.periodo; render(tela); }));
    area.querySelector('[data-canal]')?.addEventListener('change', e => { S.canal = e.target.value; render(tela); });
    area.querySelectorAll('[data-ir]').forEach(b => b.addEventListener('click', () => ctx.irPara(b.dataset.ir)));
  }

  return { conectar, render };
}
