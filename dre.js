// Tela DRE gerencial: resultado mês a mês (receita, deduções, custos, despesas, lucro e margens), lido dos
// lançamentos do fluxo de caixa. Cada número abre os lançamentos que o formaram; cada lançamento abre o
// formulário do fluxo. O cálculo está em fluxo/dre.js; aqui é só a tela e o editor das linhas (Ajustes).
import { montarEstado, calcular as calcFluxo, monthOf, addMonths, MES_CURTO, MES_LONGO, mesNome, dm } from './fluxo/calculo.js';
import { montarDre, itensDe, mapaEfetivo, linhasDasCategorias, BLOCOS, LINHAS, LINHA, TOTAIS, MAPA_PADRAO } from './fluxo/dre.js';
import { freteMlPorLancamento } from './fluxo/taxas.js';
import { esc, abrirLado, fecharLado, estado, baixar } from './gestao-ui.js';
import { ligarDicas, realCompacto } from './graficos.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const BRL0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const r$ = c => (c < 0 ? '−' : '') + BRL.format(Math.abs(c) / 100);
const r0 = c => (c < 0 ? '−' : '') + BRL0.format(Math.abs(c) / 100);
const pct = (x, casas = 1) => (x == null || !Number.isFinite(x) ? '—' : `${x < 0 ? '−' : ''}${Math.abs(x * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`);
const mesTab = ym => `${MES_CURTO[Number(ym.slice(5, 7)) - 1]}/${ym.slice(2, 4)}`;
const mesTitulo = ym => { const t = mesNome(ym); return t[0].toUpperCase() + t.slice(1); };
const ler = (k, def) => { try { return localStorage.getItem(k) ?? def; } catch { return def; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem guardar */ } };

export function criarDre(ctx) {
  // ctx: { pode, dados: () => {lancamentos, categorias, contas, config} | null, abrirLancamento(id), gravarConfig(id, dados), quem, toast, irFluxo, hoje? }
  const area = $('#areaDre');
  const hoje = () => (ctx.hoje ? ctx.hoje() : hojeISO());
  const S = {
    soReal: ler('dre-soreal', '') === '1',
    per: ler('dre-periodo', 'ano'), ano: '', de: ler('dre-de', ''), ate: ler('dre-ate', ''),
    mes: '', fechados: new Set(JSON.parse(ler('dre-fechados', '[]') || '[]')),
  };
  let D = null, cats = new Map(), nomesContas = new Map(), obs = null;
  ligarDicas();

  // ---------- dados ----------
  function calcular() {
    const x = ctx.dados?.();
    if (!x) return null;
    const E = montarEstado({ contas: x.contas, categorias: x.categorias, docs: x.lancamentos });
    cats = new Map(E.cats.map(c => [c.id, c]));
    nomesContas = new Map(E.contas.map(c => [c.id, c.nome]));
    const mapa = mapaEfetivo(x.config?.get('dre')?.mapa);
    const mh = monthOf(hoje());
    let de, ate;
    if (S.per === '12m') { ate = mh; de = addMonths(mh, -11); }
    else if (S.per === 'pers' && /^\d{4}-\d{2}$/.test(S.de) && /^\d{4}-\d{2}$/.test(S.ate) && S.de <= S.ate) { de = S.de; ate = S.ate; }
    else { const ano = S.ano || mh.slice(0, 4); de = `${ano}-01`; ate = `${ano}-12`; }
    // frete do envio do Mercado Livre dentro das tarifas de cada liberação vai para Fretes (pelas vendas, v129)
    const R = montarDre(E.lancs, cats, E.contas, { mapa, soReal: S.soReal, hoje: hoje(), de, ate, frete: freteMlPorLancamento(x.lancamentos, x.vendas || {}) });
    R.cats = E.cats; R.mapaSalvo = x.config?.get('dre')?.mapa || {};
    // saldo das contas no fim de cada mês: o mesmo cálculo do Fluxo de caixa (Visão geral, "Saldo no fim")
    try {
      const [y, mo] = ate.split('-').map(Number), fimAte = `${ate}-${String(new Date(y, mo, 0).getDate()).padStart(2, '0')}`;
      const geral = { ...(x.config?.get('geral') || {}), horizonteFim: S.soReal || fimAte < hoje() ? hoje() : fimAte };
      const E2 = montarEstado({ contas: x.contas, categorias: x.categorias, docs: x.lancamentos, config: { geral } });
      if (S.soReal) E2.lancs = E2.lancs.filter(l => l.status === 'realizado');
      R.saldoFim = new Map(calcFluxo(E2, hoje()).mensal.map(q => [q.ym, q.c]));
    } catch { R.saldoFim = new Map(); }
    if (!R.meses.includes(S.mes)) {
      const fechados = R.meses.filter(m => m < mh);
      S.mes = fechados.length ? fechados[fechados.length - 1] : R.meses[R.meses.length - 1] || '';
    }
    return R;
  }
  const anosPossiveis = () => {
    const mh = monthOf(hoje()), ini = D?.inicio || mh, out = [];
    for (let a = Number(ini.slice(0, 4)); a <= Number(mh.slice(0, 4)) + 1; a++) out.push(String(a));
    return out;
  };

  // ---------- pedaços ----------
  const cartao = (titulo, corpo, { sub = '', acao = '', classe = '', id = '' } = {}) => `
    <section class="ge-cartao ${classe}"${id ? ` id="${id}"` : ''}><header><div><h3>${esc(titulo)}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${acao}</header>${corpo}</section>`;
  const seg = (rotulo, attr, opcoes, atual) => `<div class="ge-segmento" role="radiogroup" aria-label="${esc(rotulo)}">${opcoes.map(([v, t]) => `<button type="button" role="radio" aria-checked="${v === atual}" ${attr}="${v}">${esc(t)}</button>`).join('')}</div>`;
  const abre = (chave, ym = '') => `data-dre-abre="${esc(chave)}" data-dre-mes="${esc(ym)}"`;
  const delta = (agora, antes, rot) => {
    if (antes == null) return '<small class="ge-delta neutro">primeiro mês do período</small>';
    const dif = agora - antes;
    if (!dif) return `<small class="ge-delta neutro">igual a ${esc(rot)}</small>`;
    return `<small class="ge-delta ${dif > 0 ? 'sobe' : 'desce'}"><span aria-hidden="true">${dif > 0 ? '▲' : '▼'}</span> ${r0(Math.abs(dif))} <span>vs. ${esc(rot)}</span></small>`;
  };

  function filtros() {
    const anos = anosPossiveis(), ano = S.ano || monthOf(hoje()).slice(0, 4);
    return `<div class="ge-filtros dre-filtros" role="toolbar" aria-label="Período">
      ${seg('Período', 'data-dre-per', [['ano', 'Ano'], ['12m', 'Últimos 12 meses'], ['pers', 'Personalizado']], S.per)}
      ${S.per === 'ano' ? `<select data-dre-ano aria-label="Ano">${anos.map(a => `<option value="${a}"${a === ano ? ' selected' : ''}>${a}</option>`).join('')}</select>` : ''}
      ${S.per === 'pers' ? `<span class="dre-de-ate"><label>De <input type="month" data-dre-de value="${esc(S.de || D?.de || '')}"></label><label>até <input type="month" data-dre-ate value="${esc(S.ate || D?.ate || '')}"></label></span>` : ''}
      <button type="button" class="dre-chip" aria-pressed="${S.soReal}" data-dre-soreal title="Mostra só o que já foi pago e recebido">Só realizado</button>
      <span class="dre-acoes"><button type="button" class="ge-link" data-dre-csv>Baixar CSV</button><button type="button" class="ge-link" data-dre-linhas>Linhas da DRE</button></span>
    </div>`;
  }
  function mesesBarra() {
    return `<div class="dre-meses" role="radiogroup" aria-label="Mês em destaque">${D.meses.map(m => {
      const st = D.estadoMes(m);
      return `<button type="button" role="radio" aria-checked="${m === S.mes}" data-dre-sel="${m}"><b>${esc(mesTab(m))}</b>${st === 'atual' ? '<small>em andamento</small>' : st === 'futuro' ? '<small>previsão</small>' : ''}</button>`;
    }).join('')}</div>`;
  }
  function topo() {
    const m = S.mes, i = D.meses.indexOf(m), ant = i > 0 ? D.meses[i - 1] : '';
    const T = id => D.totais.get(id).mes.get(m) || 0, TA = id => (ant ? D.totais.get(id).mes.get(ant) || 0 : null);
    const st = D.estadoMes(m), rotAnt = ant ? mesTab(ant) : '';
    const r = T('RLQ');
    return `<div class="ge-grade ge-topo">
      <button type="button" class="ge-hero ge-clicavel dre-hero ${r < 0 ? 'dre-neg' : ''}" ${abre('RLQ', m)} title="Ver o que formou o resultado">
        <span>Resultado líquido · ${esc(mesTitulo(m))}${st === 'atual' ? ' (em andamento)' : st === 'futuro' ? ' (previsão)' : ''}</span>
        <strong>${esc(r$(r))}</strong>
        <small class="ge-delta neutro">Margem líquida ${pct(D.margem('RLQ', m))}</small>
        ${delta(r, TA('RLQ'), rotAnt)}
      </button>
      ${[['RL', 'Receita líquida', ''], ['LB', 'Lucro bruto', 'LB'], ['RO', 'Resultado operacional (EBITDA)', 'RO']].map(([id, rot, mg]) => `
      <button type="button" class="ge-tile ge-clicavel" ${abre(id, m)} title="Ver os lançamentos"><span>${esc(rot)}</span><strong class="${T(id) < 0 ? 'fx-neg' : ''}">${esc(r0(T(id)))}</strong>
        ${mg ? `<small class="ge-delta neutro">Margem ${pct(D.margem(mg, m))}</small>` : `<small class="ge-delta neutro">Bruta ${esc(r0(T('RB')))}</small>`}
        ${delta(T(id), TA(id), rotAnt)}</button>`).join('')}
    </div>`;
  }
  function avisos() {
    const nc = D.linhas.get('nc'), out = [];
    if (nc.itens.length) {
      const sem = [...D.avisos.semLinha.keys()].map(id => cats.get(id)?.nome || id);
      const partes = [];
      if (D.avisos.aClassificar) partes.push(`${D.avisos.aClassificar} ${D.avisos.aClassificar === 1 ? 'lançamento ainda está' : 'lançamentos ainda estão'} "A classificar" no fluxo`);
      if (sem.length) partes.push(`${sem.length === 1 ? 'a categoria' : 'as categorias'} ${sem.map(n => `"${esc(n)}"`).join(', ')} ainda não ${sem.length === 1 ? 'tem' : 'têm'} linha na DRE`);
      out.push(`<div class="dre-aviso" role="status"><p><b>${esc(r$(nc.total))} em Não classificado.</b> ${partes.join('; ')}. Esse valor já entra no resultado, mas fica separado até ganhar o lugar certo.</p>
        <div class="dre-aviso-acoes"><button type="button" class="btn" ${abre('nc')}>Ver lançamentos</button>${sem.length ? '<button type="button" class="btn" data-dre-linhas>Escolher a linha</button>' : ''}${D.avisos.aClassificar ? '<button type="button" class="btn" data-dre-pendentes>Classificar no fluxo</button>' : ''}</div></div>`);
    }
    return out.join('');
  }

  // ---------- gráficos (dependem da largura) ----------
  // Cascata do mês: da receita bruta ao resultado líquido, passo a passo
  function cascata(w) {
    const m = S.mes, B = id => D.blocos.get(id).mes.get(m) || 0;
    const passos = [
      { rot: 'Receita bruta', curto: 'Receita', v: B('rb'), total: true, chave: 'rb' },
      { rot: 'Deduções', curto: 'Deduç.', v: B('de'), chave: 'de' },
      { rot: 'CMV', curto: 'CMV', v: B('cmv'), chave: 'cmv' },
      { rot: 'Vendas e marketing', curto: 'Vendas', v: B('dv'), chave: 'dv' },
      { rot: 'Pessoas', curto: 'Pessoas', v: B('dp'), chave: 'dp' },
      { rot: 'Administrativas', curto: 'Adm.', v: B('da'), chave: 'da' },
      { rot: 'Financeiro e outros', curto: 'Outros', v: B('rf') + B('no') + B('nc'), chave: 'RLQ-extra' },
      { rot: 'Resultado líquido', curto: 'Result.', v: D.totais.get('RLQ').mes.get(m) || 0, total: true, chave: 'RLQ' },
    ];
    let acum = 0;
    for (const p of passos) { if (p.total) { p.a = 0; p.b = p.v; acum = p.v; } else { p.a = acum; p.b = acum + p.v; acum = p.b; } }
    const vals = passos.flatMap(p => [p.a, p.b, 0]);
    const max = Math.max(...vals), min = Math.min(...vals);
    const H = w < 520 ? 230 : 260, esq = 8, dir = 8, top = 22, base = 34;
    const ph = H - top - base, pw = w - esq - dir;
    const span = (max - min) || 1, y = v => top + ((max - v) / span) * ph;
    const banda = pw / passos.length, bw = Math.min(46, banda * 0.66), curto = w < 560;
    let s = `<svg class="g-svg dre-cascata" width="${w}" height="${H}" viewBox="0 0 ${w} ${H}" role="img" aria-label="Cascata do resultado de ${esc(mesTitulo(m))}">`;
    s += `<line class="g-grade g-zero" x1="${esq}" x2="${w - dir}" y1="${y(0)}" y2="${y(0)}"/>`;
    passos.forEach((p, i) => {
      const x = esq + banda * i + (banda - bw) / 2, y1 = y(Math.max(p.a, p.b)), y2 = y(Math.min(p.a, p.b)), h = Math.max(1.5, y2 - y1);
      const cls = p.total ? (p.v < 0 ? 'dre-c-neg' : 'dre-c-total') : p.v < 0 ? 'dre-c-sai' : 'dre-c-ent';
      const chave = p.chave === 'RLQ-extra' ? '' : p.chave;
      s += `<g class="g-col dre-c ${chave ? 'ge-clicavel' : ''}" ${chave ? `${abre(chave, m)} tabindex="0" role="button"` : ''} data-tip="${esc(JSON.stringify([[p.rot, r$(p.v), 'titulo']]))}">`;
      s += `<rect class="g-alvo" x="${esq + banda * i}" y="${top}" width="${banda}" height="${ph}"/>`;
      s += `<rect class="${cls}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="3"/>`;
      if (i < passos.length - 1) { const yl = y(p.b); s += `<line class="dre-c-liga" x1="${(x + bw).toFixed(1)}" x2="${(esq + banda * (i + 1) + (banda - bw) / 2).toFixed(1)}" y1="${yl}" y2="${yl}"/>`; }
      const ty = p.v < 0 && !p.total ? y2 + 13 : y1 - 6;
      s += `<text class="g-valor dre-c-val" x="${(x + bw / 2).toFixed(1)}" y="${Math.min(H - base + 12, Math.max(12, ty)).toFixed(1)}" text-anchor="middle">${esc(realCompacto(p.v / 100))}</text>`;
      s += `<text class="g-eixo" x="${(x + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(curto ? p.curto : p.rot.split(' ')[0])}</text></g>`;
    });
    return s + '</svg>';
  }
  // Mês a mês: receita líquida (coluna clara) e resultado líquido (verde/vermelha), com a linha da margem
  function mensal(w) {
    const ms = D.meses, H = w < 520 ? 220 : 250, esq = 50, dir = 10, top = 16, base = 26;
    const rl = ms.map(m => D.totais.get('RL').mes.get(m) || 0), rs = ms.map(m => D.totais.get('RLQ').mes.get(m) || 0);
    const max = Math.max(1, ...rl, ...rs), min = Math.min(0, ...rs);
    const passo = (() => { const b = (max - min) / 4 / 100, p = 10 ** Math.floor(Math.log10(Math.max(1, b))); return ([1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= b) || p * 10) * 100; })();
    const topoV = Math.ceil(max / passo) * passo, baseV = Math.floor(min / passo) * passo;
    const ph = H - top - base, pw = w - esq - dir, y = v => top + ((topoV - v) / (topoV - baseV || 1)) * ph;
    const banda = pw / ms.length, bw = Math.min(18, Math.max(4, banda * 0.3));
    let s = `<svg class="g-svg" width="${w}" height="${H}" viewBox="0 0 ${w} ${H}" role="img" aria-label="Receita líquida e resultado, mês a mês">`;
    for (let v = baseV; v <= topoV + 1; v += passo) s += `<line class="g-grade${v === 0 ? ' g-zero' : ''}" x1="${esq}" x2="${w - dir}" y1="${y(v)}" y2="${y(v)}"/><text class="g-eixo" x="${esq - 8}" y="${y(v) + 4}" text-anchor="end">${esc(realCompacto(v / 100).replace('R$ ', ''))}</text>`;
    const pular = Math.ceil(ms.length / Math.max(1, Math.floor(pw / 46)));
    ms.forEach((m, i) => {
      const cx = esq + banda * i + banda / 2, st = D.estadoMes(m);
      const tip = [[mesTitulo(m) + (st === 'atual' ? ' (em andamento)' : st === 'futuro' ? ' (previsão)' : ''), '', 'titulo'], ['Receita líquida', r$(rl[i]), 'dre-rl'], ['Resultado líquido', r$(rs[i]), rs[i] < 0 ? 'dre-neg' : 'dre-pos'], ['Margem líquida', pct(D.margem('RLQ', m)), '']];
      s += `<g class="g-col dre-m ${m === S.mes ? 'dre-m-sel' : ''} ${st === 'futuro' ? 'dre-m-fut' : ''}" data-dre-sel="${m}" tabindex="0" role="button" aria-label="Destacar ${esc(mesTitulo(m))}" data-tip="${esc(JSON.stringify(tip))}">`;
      s += `<rect class="g-alvo" x="${esq + banda * i}" y="${top}" width="${banda}" height="${ph}"/>`;
      const b1 = y(Math.max(0, rl[i])), b0 = y(0);
      s += `<rect class="dre-b-rl" x="${(cx - bw - 1).toFixed(1)}" y="${b1.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, b0 - b1).toFixed(1)}" rx="3"/>`;
      const r1 = y(Math.max(0, rs[i])), r2 = y(Math.min(0, rs[i]));
      s += `<rect class="${rs[i] < 0 ? 'dre-b-neg' : 'dre-b-pos'}" x="${(cx + 1).toFixed(1)}" y="${r1.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(rs[i] ? 1.5 : 0, r2 - r1).toFixed(1)}" rx="3"/>`;
      if (i % pular === 0 || m === S.mes) s += `<text class="g-eixo ${m === S.mes ? 'g-eixo-forte' : ''}" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(mesTab(m))}</text>`;
      s += '</g>';
    });
    return s + '</svg>';
  }
  function desenhar(el) {
    const w = Math.floor(el.clientWidth); if (!w || !D || !S.mes) return;
    el.innerHTML = el.dataset.dreG === 'cascata' ? cascata(w) : mensal(w);
  }
  // Para onde vai cada R$ 100 de receita bruta no mês
  function destino() {
    const m = S.mes, rb = D.blocos.get('rb').mes.get(m) || 0;
    if (rb <= 0) return '<p class="ge-vazio">Sem receita neste mês.</p>';
    const B = id => -(D.blocos.get(id).mes.get(m) || 0);
    const partes = [
      ['de', 'Impostos, taxas e devoluções', B('de')], ['cmv', 'Custo dos produtos', B('cmv')], ['dv', 'Vendas e marketing', B('dv')],
      ['dp', 'Pessoas', B('dp')], ['da', 'Administrativas', B('da')], ['out', 'Financeiro e outros', B('rf') + B('no') + B('nc')],
    ];
    const res = D.totais.get('RLQ').mes.get(m) || 0;
    const linhas = partes.filter(p => p[2]).map(([id, nome, v]) => `<li class="${id !== 'out' ? 'ge-clicavel' : ''}" ${id !== 'out' ? abre(id, m) + ' tabindex="0" role="button"' : ''}><i class="g-chave dre-k-${id}"></i><span>${esc(nome)}</span><b>${r0(v * 10000 / rb)}</b><small>${pct(v / rb, 0)}</small></li>`);
    linhas.push(`<li class="dre-sobra ge-clicavel" ${abre('RLQ', m)} tabindex="0" role="button"><i class="g-chave dre-k-${res < 0 ? 'neg' : 'res'}"></i><span>${res < 0 ? 'Faltou (prejuízo)' : 'Sobra (resultado)'}</span><b>${r0(res * 10000 / rb)}</b><small>${pct(res / rb, 0)}</small></li>`);
    const barra = partes.filter(p => p[2] > 0).map(([id, nome, v]) => `<i class="dre-k-${id}" style="flex:${(v / rb).toFixed(4)}" title="${esc(nome)}"></i>`).join('') + (res > 0 ? `<i class="dre-k-res" style="flex:${(res / rb).toFixed(4)}" title="Resultado"></i>` : '');
    return `<div class="dre-barra" aria-hidden="true">${barra}</div><ul class="dre-destino">${linhas.join('')}</ul>`;
  }

  // ---------- tabela completa ----------
  function tabela() {
    const ms = D.meses, rl = D.totais.get('RL');
    const cel = (v, chave, ym, cls = '') => `<td class="num ${cls} ${ym === S.mes ? 'dre-sel' : ''} ${v < 0 ? 'fx-neg' : ''}">${v ? `<button type="button" class="dre-cel" ${abre(chave, ym)}>${esc(r0(v))}</button>` : '<span class="ge-fraco">–</span>'}</td>`;
    const av = v => `<td class="num dre-av">${rl.total > 0 && v ? pct(v / rl.total) : ''}</td>`;
    const cab = `<thead><tr><th class="dre-fixa">Conta</th>${ms.map(m => { const st = D.estadoMes(m); return `<th class="num ${m === S.mes ? 'dre-sel' : ''}"><button type="button" class="dre-cab" data-dre-sel="${m}">${esc(mesTab(m))}${st === 'atual' ? '<small>andamento</small>' : st === 'futuro' ? '<small>previsão</small>' : ''}</button></th>`; }).join('')}<th class="num dre-tot">Total</th><th class="num dre-av" title="Quanto cada linha é da receita líquida do período">% RL</th></tr></thead>`;
    const linhas = [];
    const totalDepois = new Map(TOTAIS.map(t => [t.depois, t]));
    for (const b of BLOCOS) {
      const B = D.blocos.get(b.id);
      const ls = LINHAS.filter(l => l.bloco === b.id).map(l => D.linhas.get(l.id)).filter(L => L.itens.length);
      if (b.id === 'rb' || ls.length) {
        const fechado = S.fechados.has(b.id), um = ls.length === 1 && ls[0].nome === b.nome;
        linhas.push(`<tr class="dre-bloco ${b.id === 'fo' ? 'dre-fora-cab' : ''}"><th class="dre-fixa" scope="row">${um ? esc(b.nome) : `<button type="button" class="dre-dobra" aria-expanded="${!fechado}" data-dre-dobra="${b.id}"><span aria-hidden="true">${fechado ? '▸' : '▾'}</span>${esc(b.nome)}</button>`}</th>${ms.map(m => cel(B.mes.get(m) || 0, b.id, m)).join('')}${cel(B.total, b.id, '', 'dre-tot')}${av(B.total)}</tr>`);
        if (!fechado && !um) for (const L of ls) linhas.push(`<tr class="dre-linha"><th class="dre-fixa" scope="row">${esc(L.nome)}</th>${ms.map(m => cel(L.mes.get(m) || 0, L.id, m)).join('')}${cel(L.total, L.id, '', 'dre-tot')}${av(L.total)}</tr>`);
      }
      const t = totalDepois.get(b.id);
      if (t && t.id !== 'RB') {
        const T = D.totais.get(t.id);
        linhas.push(`<tr class="dre-total ${t.id === 'RLQ' ? 'dre-total-forte' : ''} ${t.id === 'CX' ? 'dre-fora' : ''}"><th class="dre-fixa" scope="row">${esc(t.nome)}</th>${ms.map(m => cel(T.mes.get(m) || 0, t.id, m)).join('')}${cel(T.total, t.id, '', 'dre-tot')}${av(T.total)}</tr>`);
        if (t.margem) linhas.push(`<tr class="dre-margem"><th class="dre-fixa" scope="row">${esc(t.margem)}</th>${ms.map(m => `<td class="num ${m === S.mes ? 'dre-sel' : ''}">${pct(D.margem(t.id, m))}</td>`).join('')}<td class="num dre-tot">${pct(D.margem(t.id))}</td><td></td></tr>`);
      }
    }
    if (D.saldoFim?.size) linhas.push(`<tr class="dre-total dre-fora dre-saldo"><th class="dre-fixa" scope="row">Saldo das contas no fim do mês</th>${ms.map(m => { const v = D.saldoFim.get(m); return `<td class="num ${m === S.mes ? 'dre-sel' : ''} ${v < 0 ? 'fx-neg' : ''}">${v == null ? '<span class="ge-fraco">–</span>' : esc(r0(v))}</td>`; }).join('')}<td class="num dre-tot"></td><td></td></tr>`);
    return `<div class="ge-tabela-caixa dre-caixa"><table class="ge-tabela dre-tabela">${cab}<tbody>${linhas.join('')}</tbody></table></div>`;
  }

  // ---------- tela ----------
  function render() {
    if (!area || area.hidden) return;
    if (!ctx.pode?.()) { area.innerHTML = `<div class="ge-pagina">${estado('vazio', 'A DRE é só para quem cuida do financeiro.')}</div>`; return; }
    const x = ctx.dados?.();
    if (x && !x.contas.size) { area.innerHTML = `<div class="ge-pagina"><div class="ge-vazio-grande"><h2>O fluxo de caixa ainda não tem contas</h2><p>A DRE sai dos lançamentos do fluxo de caixa.</p></div></div>`; ctx.carregar?.(); return; }
    D = calcular();
    if (!D) { area.innerHTML = `<div class="ge-pagina">${estado('carregando', 'Lendo os lançamentos do fluxo de caixa.')}</div>`; ctx.carregar?.(); return; }
    const vazio = !D.meses.length || !S.mes;
    const ini = D.inicio ? mesNome(D.inicio) : '';
    area.innerHTML = `<div class="ge-pagina dre">
      ${filtros()}
      ${vazio ? `<div class="ge-vazio-grande"><h2>Sem meses neste período</h2><p>O fluxo de caixa começa em ${esc(ini || 'outro mês')}. Escolha outro ano ou período.</p></div>` : `
      ${mesesBarra()}
      ${topo()}
      ${avisos()}
      <div class="ge-grade ge-2-1">
        ${cartao(`Do faturamento ao resultado · ${mesTitulo(S.mes)}`, '<div class="g-area" data-dre-g="cascata"></div>', { sub: 'Toque numa coluna para ver os lançamentos.' })}
        ${cartao('Para onde vai cada R$ 100 vendidos', destino(), { sub: mesTitulo(S.mes) })}
      </div>
      ${cartao('Mês a mês', `<div class="g-area" data-dre-g="mensal"></div><ul class="g-legenda"><li><i class="g-chave dre-k-rl"></i>Receita líquida</li><li><i class="g-chave dre-k-res"></i>Resultado líquido</li><li><i class="g-chave dre-k-neg"></i>Prejuízo</li></ul>`, { sub: 'Toque num mês para destacá-lo.' })}
      ${cartao('DRE completa', tabela(), { sub: `${esc(mesTab(D.meses[0]))} a ${esc(mesTab(D.meses[D.meses.length - 1]))} · toque em qualquer valor para ver os lançamentos`, acao: '<button type="button" class="ge-link" data-dre-csv>Baixar CSV</button>' })}
      <p class="ge-rodape">Regime de caixa: cada lançamento conta no mês da data dele no fluxo (compra no cartão, no mês da fatura). Entram todos os lançamentos do fluxo${S.soReal ? ' já pagos e recebidos' : ', realizados e previstos (a receber e a pagar)'}. Só as transferências entre contas ficam fora, porque o dinheiro só muda de conta (o pagamento da fatura é uma delas; o gasto já está nas compras do cartão). Aporte, retirada de sócio, empréstimo e cota capital aparecem embaixo do resultado. A Sobra de caixa do mês é tudo o que entrou menos tudo o que saiu, a mesma Sobra do mês do Fluxo, e o Saldo das contas no fim do mês é o mesmo Saldo no fim do Fluxo. Previsto que venceu e não foi pago conta no mês de hoje, como no Fluxo. O Resultado do mês do Fluxo é este Resultado líquido só com o realizado. Margens sobre a receita líquida.</p>`}
    </div>`;
    ligar();
    obs?.disconnect();
    obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(es => es.forEach(e => desenhar(e.target))) : null;
    $$('[data-dre-g]', area).forEach(el => { desenhar(el); obs?.observe(el); });
  }

  // ---------- lista de lançamentos de um número ----------
  function nomeDe(chave) {
    if (LINHA.has(chave)) return LINHA.get(chave).nome;
    const b = BLOCOS.find(x => x.id === chave); if (b) return b.nome;
    const t = TOTAIS.find(x => x.id === chave); return t ? t.nome : chave;
  }
  function abrirLista(chave, ym) {
    if (!D) return;
    const itens = itensDe(D, chave, ym), total = itens.reduce((s, i) => s + i.v, 0);
    const quando = ym ? mesTitulo(ym) : `${mesTab(D.meses[0])} a ${mesTab(D.meses[D.meses.length - 1])}`;
    const porLinha = new Map();
    for (const it of itens) { if (!porLinha.has(it.linha)) porLinha.set(it.linha, []); porLinha.get(it.linha).push(it); }
    const grupos = LINHAS.filter(l => porLinha.has(l.id)).map(l => {
      const ls = porLinha.get(l.id), soma = ls.reduce((s, i) => s + i.v, 0);
      return `<section class="dre-grupo">${porLinha.size > 1 ? `<h4><span>${esc(l.nome)}</span><b class="${soma < 0 ? 'fx-neg' : 'fx-ent'}">${esc(r$(soma))}</b></h4>` : ''}
        <ul class="dre-itens">${ls.map(i => `<li><button type="button" class="dre-item" data-dre-lanc="${esc(i.id)}">
          <span class="dre-item-data">${esc(dm(i.data))}</span>
          <span class="dre-item-desc"><b>${esc(i.descricao || cats.get(i.categoria)?.nome || 'Lançamento')}</b>
            <small>${esc(nomesContas.get(i.conta) || i.conta || 'sem conta')} · ${esc(cats.get(i.categoria)?.nome || i.categoria || 'sem categoria')}${i.status === 'previsto' ? ' · <em>previsto</em>' : ''}${i.dataCompra ? ` · compra ${esc(dm(i.dataCompra))}` : ''}${i.motivo === 'sem-linha' ? ' · categoria sem linha' : ''}</small></span>
          <span class="dre-item-v ${i.v < 0 ? 'fx-neg' : 'fx-ent'}">${esc(r$(i.v))}</span></button></li>`).join('')}</ul></section>`;
    }).join('');
    // taxas de pagamento: leva às vendas que as formaram (Fluxo > Taxas por venda, no mesmo mês)
    const deTaxa = itens.some(i => /^de-tx-|^de-taxas$/.test(i.linha) || i.parte === 'frete-ml');
    const irVendas = deTaxa ? `<p class="ge-nota"><button type="button" class="btn" data-dre-taxas="${esc(ym || D.meses[D.meses.length - 1])}">Ver as vendas e cada taxa</button> Abre Fluxo > Taxas por venda${ym ? ` em ${esc(mesTitulo(ym))}` : ''}: lá a taxa está por venda (mês da venda); aqui está no dia em que o dinheiro caiu.</p>` : '';
    const nota = chave === 'nc' ? '<p class="ge-nota">Lançamentos "A classificar" ganham categoria no Fluxo de caixa (Pendentes). Categoria sem linha ganha linha em "Linhas da DRE".</p>' : '';
    const corpo = abrirLado(nomeDe(chave), `<div class="dre-lado-resumo"><span>${itens.length} ${itens.length === 1 ? 'lançamento' : 'lançamentos'}</span><b class="${total < 0 ? 'fx-neg' : ''}">${esc(r$(total))}</b></div>${nota}${itens.length ? grupos : '<p class="ge-vazio">Nenhum lançamento.</p>'}${irVendas}<p class="ge-nota">Toque num lançamento para abrir no Fluxo de caixa.</p>`, { subtitulo: quando, largo: true });
    $$('[data-dre-lanc]', corpo).forEach(b => b.addEventListener('click', () => ctx.abrirLancamento?.(b.dataset.dreLanc)));
    $$('[data-dre-taxas]', corpo).forEach(b => b.addEventListener('click', () => { fecharLado?.(); ctx.irFluxo?.('taxas', b.dataset.dreTaxas); }));
  }

  // ---------- Ajustes > Linhas da DRE ----------
  function abrirLinhas() {
    const x = ctx.dados?.(); if (!x) return;
    if (!D) D = calcular();
    const salvo = { ...(x.config?.get('dre')?.mapa || {}) };
    const E = montarEstado({ contas: x.contas, categorias: x.categorias, docs: new Map() });
    const desenharLinhas = (mapa) => {
      const lista = linhasDasCategorias(E.cats, mapaEfetivo(mapa));
      const opc = atual => BLOCOS.map(b => `<optgroup label="${esc(b.nome)}">${LINHAS.filter(l => l.bloco === b.id).map(l => `<option value="${l.id}"${l.id === atual ? ' selected' : ''}>${esc(l.nome)}</option>`).join('')}</optgroup>`).join('');
      const grupo = (tit, tipo) => `<h4 class="dre-ed-tit">${esc(tit)}</h4><ul class="dre-ed">${lista.filter(c => c.tipo === tipo).map(c => `<li class="${c.linha === 'nc' ? 'dre-ed-sem' : ''}"><label><span>${esc(c.nome)}${c.padrao && c.linha !== c.padrao ? ' <small>(mudada)</small>' : ''}${c.linha === 'nc' ? ' <small>sem linha</small>' : ''}</span>
        <select data-dre-map="${esc(c.id)}" ${ctx.pode?.() ? '' : 'disabled'}>${opc(c.linha)}</select></label></li>`).join('')}</ul>`;
      return `<p class="ge-nota dre-ed-nota">Cada categoria do fluxo de caixa cai numa linha da DRE. Mude aqui e a DRE se refaz na hora, com os lançamentos de sempre. Categoria nova sem linha vai para "Não classificado" até ganhar uma.</p>
        ${grupo('Entradas', 'entrada')}${grupo('Saídas', 'saida')}
        <div class="dre-ed-botoes"><button type="button" class="btn btn-primary" data-dre-salvar>Salvar</button><button type="button" class="btn" data-dre-padrao>Voltar ao padrão</button></div><p class="ge-nota" data-dre-msg></p>`;
    };
    let mapa = { ...salvo };
    const corpo = abrirLado('Linhas da DRE', desenharLinhas(mapa), { subtitulo: 'Em que linha cada categoria entra', largo: true });
    const ligarEd = () => {
      $$('[data-dre-map]', corpo).forEach(s => s.addEventListener('change', () => { mapa[s.dataset.dreMap] = s.value; $('[data-dre-msg]', corpo).textContent = 'Mudança ainda não salva.'; }));
      $('[data-dre-padrao]', corpo)?.addEventListener('click', () => { mapa = {}; corpo.innerHTML = desenharLinhas(mapa); ligarEd(); $('[data-dre-msg]', corpo).textContent = 'Voltou ao padrão. Toque em Salvar para valer.'; });
      $('[data-dre-salvar]', corpo)?.addEventListener('click', async e => {
        const b = e.currentTarget; b.disabled = true; b.textContent = 'Salvando…';
        // guarda só o que difere do padrão (o padrão pode melhorar depois sem sobrescrever a escolha de ninguém)
        const enx = {}; for (const [k, v] of Object.entries(mapa)) if (MAPA_PADRAO[k] !== v && !(MAPA_PADRAO[k] == null && v === 'nc')) enx[k] = v;
        try { await ctx.gravarConfig('dre', { mapa: enx, atualizadoEm: new Date().toISOString(), por: ctx.quem?.() || '' }); fecharLado(); ctx.toast?.('Linhas da DRE salvas.'); render(); }
        catch (err) { b.disabled = false; b.textContent = 'Salvar'; $('[data-dre-msg]', corpo).textContent = `Não salvou: ${err?.message || err}`; }
      });
    };
    ligarEd();
  }

  // ---------- CSV ----------
  function exportar() {
    if (!D) return;
    const ms = D.meses, n = c => (c / 100).toFixed(2).replace('.', ',');
    const cel = s => (/[;"\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
    const rows = [['Conta', ...ms.map(mesTab), 'Total']];
    const totalDepois = new Map(TOTAIS.map(t => [t.depois, t]));
    for (const b of BLOCOS) {
      const B = D.blocos.get(b.id);
      rows.push([b.nome.toUpperCase(), ...ms.map(m => n(B.mes.get(m) || 0)), n(B.total)]);
      for (const L of LINHAS.filter(l => l.bloco === b.id).map(l => D.linhas.get(l.id)).filter(L => L.itens.length)) rows.push(['  ' + L.nome, ...ms.map(m => n(L.mes.get(m) || 0)), n(L.total)]);
      const t = totalDepois.get(b.id);
      if (t && t.id !== 'RB') {
        const T = D.totais.get(t.id); rows.push(['= ' + t.nome, ...ms.map(m => n(T.mes.get(m) || 0)), n(T.total)]);
        if (t.margem) rows.push([t.margem + ' (%)', ...ms.map(m => { const x = D.margem(t.id, m); return x == null ? '' : (x * 100).toFixed(1).replace('.', ','); }), (() => { const x = D.margem(t.id); return x == null ? '' : (x * 100).toFixed(1).replace('.', ','); })()]);
      }
    }
    baixar(`dre-caixa-${ms[0]}-a-${ms[ms.length - 1]}.csv`, '﻿' + rows.map(r => r.map(cel).join(';')).join('\r\n'));
  }

  // ---------- eventos ----------
  function ligar() {
    $$('[data-dre-per]', area).forEach(b => b.addEventListener('click', () => { S.per = b.dataset.drePer; guardar('dre-periodo', S.per); render(); }));
    $('[data-dre-ano]', area)?.addEventListener('change', e => { S.ano = e.target.value; render(); });
    const deAte = () => { const de = $('[data-dre-de]', area)?.value || '', ate = $('[data-dre-ate]', area)?.value || ''; if (de && ate && de <= ate) { S.de = de; S.ate = ate; guardar('dre-de', de); guardar('dre-ate', ate); render(); } };
    $('[data-dre-de]', area)?.addEventListener('change', deAte); $('[data-dre-ate]', area)?.addEventListener('change', deAte);
    $('[data-dre-soreal]', area)?.addEventListener('click', () => { S.soReal = !S.soReal; guardar('dre-soreal', S.soReal ? '1' : ''); render(); });
    $$('[data-dre-csv]', area).forEach(b => b.addEventListener('click', exportar));
    $$('[data-dre-linhas]', area).forEach(b => b.addEventListener('click', abrirLinhas));
    $$('[data-dre-pendentes]', area).forEach(b => b.addEventListener('click', () => ctx.irFluxo?.('pendentes')));
    $$('[data-dre-dobra]', area).forEach(b => b.addEventListener('click', () => { const id = b.dataset.dreDobra; if (S.fechados.has(id)) S.fechados.delete(id); else S.fechados.add(id); guardar('dre-fechados', JSON.stringify([...S.fechados])); render(); }));
    // clique e teclado: números que abrem a lista e meses que mudam o destaque (inclusive dentro dos gráficos)
    const acao = e => {
      const sel = e.target.closest?.('[data-dre-sel]'); if (sel && area.contains(sel)) { S.mes = sel.dataset.dreSel; const y = window.scrollY; render(); window.scrollTo({ top: y }); return true; }
      const a = e.target.closest?.('[data-dre-abre]'); if (a && area.contains(a) && a.dataset.dreAbre) { abrirLista(a.dataset.dreAbre, a.dataset.dreMes || ''); return true; }
      return false;
    };
    area.onclick = e => { acao(e); };
    area.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role="button"]')) { if (acao(e)) e.preventDefault(); } };
  }

  return { render, abrirLinhas };
}
