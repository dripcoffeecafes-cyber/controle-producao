// Painel no topo da Produção: números do dia, entregas dos próximos 14 dias e etapas.
// Só lê os pedidos que o app já tem (nada é gravado aqui). A lista de comandas continua embaixo.
import { colunas, segmentada, legenda, ligarDicas } from './graficos.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ATIVOS = ['fila', 'producao', 'pronto'];
const DIAS = 14;
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const plural = (n, um, varios) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
const pedidos = n => plural(n, 'pedido', 'pedidos');

function somaDias(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(y, m - 1, d + n);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}
const diaSemana = iso => { const [y, m, d] = iso.split('-').map(Number); return SEMANA[new Date(y, m - 1, d).getDay()]; };
const entre = (a, b) => Math.round((Date.UTC(...b.split('-').map((x, i) => i === 1 ? x - 1 : +x)) - Date.UTC(...a.split('-').map((x, i) => i === 1 ? x - 1 : +x))) / 86400000);

// Números do painel. h: { hoje: 'AAAA-MM-DD', aReceber: p => número, atrasado: p => bool }
export function calcular(lista, h) {
  const ativos = lista.filter(p => ATIVOS.includes(p.status));
  const fila = ativos.filter(p => p.status === 'fila').length;
  const producao = ativos.filter(p => p.status === 'producao').length;
  const prontos = ativos.filter(p => p.status === 'pronto');
  const atrasados = ativos.filter(h.atrasado);
  const doSite = ativos.filter(p => p.status !== 'pronto' && p.origem === 'site').length;   // kits da loja do site (v143)
  const maisAntigo = atrasados.reduce((m, p) => Math.max(m, entre(p.prazo, h.hoje)), 0);
  const abertos = lista.filter(p => h.aReceber(p) > 0);
  const receber = abertos.reduce((s, p) => s + h.aReceber(p), 0);
  const amanha = somaDias(h.hoje, 1);
  const prontosLogo = prontos.filter(p => p.prazo && p.prazo <= amanha).length;

  // entregas dos próximos 14 dias (hoje incluído); o que já passou vai para a primeira coluna
  const dias = Array.from({ length: DIAS }, (_, i) => somaDias(h.hoje, i));
  const fim = dias[DIAS - 1];
  const conta = { atraso: 0, entrega: Array(DIAS).fill(0), prevista: Array(DIAS).fill(0) };
  let semData = 0, depois = 0;
  for (const p of ativos) {
    if (!p.prazo) { semData++; continue; }
    if (p.prazo < h.hoje) { conta.atraso++; continue; }
    if (p.prazo > fim) { depois++; continue; }
    const i = entre(h.hoje, p.prazo);
    conta[p.prazoTipo === 'prevista' ? 'prevista' : 'entrega'][i]++;
  }

  // entregues neste mês
  const mes = h.hoje.slice(0, 7);
  const entreguesMes = lista.filter(p => p.status === 'entregue' && String(p.entregueEm || '').slice(0, 7) === mes);
  const valorMes = entreguesMes.reduce((s, p) => s + (Number(p.valor) || 0), 0);

  return {
    aProduzir: fila + producao, fila, producao, doSite, prontos: prontos.length, prontosLogo,
    atrasados: atrasados.length, maisAntigo, receber, abertos: abertos.length,
    dias, conta, semData, depois, entreguesMes: entreguesMes.length, valorMes,
  };
}

const tile = (rot, val, nota, classe = '') => `<div class="ge-tile ${classe}"><span>${esc(rot)}</span><strong>${val}</strong><small class="ge-delta neutro">${nota}</small></div>`;

// HTML do painel. fmt: { dinheiro, dinheiroCurto }
export function htmlDash(r, fmt) {
  const temGrafico = r.conta.atraso || r.conta.entrega.some(Boolean) || r.conta.prevista.some(Boolean);
  const etapas = [
    { id: 'pd-fila', nome: 'A produzir', valor: r.fila },
    { id: 'pd-producao', nome: 'Em produção', valor: r.producao },
    { id: 'pd-pronto', nome: 'Pronto', valor: r.prontos },
  ];
  const total = r.fila + r.producao + r.prontos;
  const notaGrafico = [
    r.semData ? `${pedidos(r.semData)} sem data` : '',
    r.depois ? `${pedidos(r.depois)} depois de ${r.dias[DIAS - 1].slice(8)}/${r.dias[DIAS - 1].slice(5, 7)}` : '',
  ].filter(Boolean).join(' · ');
  return `
    <div class="ge-grade pd-topo">
      <div class="ge-hero"><span>A produzir</span><strong>${r.aProduzir.toLocaleString('pt-BR')}</strong>
        <small class="ge-delta">${esc(`${r.fila.toLocaleString('pt-BR')} na fila · ${r.producao.toLocaleString('pt-BR')} em produção${r.doSite ? ` · ${r.doSite.toLocaleString('pt-BR')} do site` : ''}`)}</small></div>
      ${tile('Prontos', r.prontos.toLocaleString('pt-BR'), r.prontos ? esc(r.prontosLogo ? `${pedidos(r.prontosLogo)} para entregar até amanhã` : 'para entregar') : 'nenhum esperando entrega')}
      ${tile('Atrasados', r.atrasados.toLocaleString('pt-BR'), r.atrasados ? esc(`o mais antigo, há ${plural(r.maisAntigo, 'dia', 'dias')}`) : 'tudo em dia', r.atrasados ? 'pd-alerta' : '')}
      ${tile('A receber', `<span title="${esc(fmt.dinheiro(r.receber))}">${esc(fmt.dinheiroCurto(r.receber))}</span>`, r.abertos ? esc(`em ${pedidos(r.abertos)}`) : 'nada em aberto')}
    </div>
    <div class="ge-grade ge-2-1">
      <section class="ge-cartao">
        <header><div><h3>Entregas dos próximos 14 dias</h3><p>Pedidos em aberto pela data de entrega</p></div></header>
        ${temGrafico ? `<div class="pd-grafico" data-pd-grafico></div>
          ${legenda([...(r.conta.atraso ? [{ id: 'pd-atraso', nome: 'Já passou da data' }] : []), { id: 'pd-entrega', nome: 'Entrega combinada' }, { id: 'pd-prevista', nome: 'Previsão' }])}`
          : '<p class="ge-vazio">Nenhum pedido em aberto com data nos próximos 14 dias.</p>'}
        ${notaGrafico ? `<p class="ge-nota">${esc(notaGrafico)}</p>` : ''}
      </section>
      <section class="ge-cartao">
        <header><div><h3>Etapas</h3><p>${total ? esc(pedidos(total) + ' em aberto') : 'Nenhum pedido em aberto'}</p></div></header>
        ${total ? segmentada(etapas, { formato: n => pedidos(n) }) : ''}
        <ul class="ge-lista-canais">${etapas.map(e => `<li><i class="g-chave g-s-${e.id}"></i><span>${esc(e.nome)}</span><b>${e.valor.toLocaleString('pt-BR')}</b></li>`).join('')}</ul>
        <div class="pd-mes"><span>Entregues neste mês</span><strong>${r.entreguesMes.toLocaleString('pt-BR')}</strong>
          ${r.valorMes ? `<small>${esc(fmt.dinheiro(r.valorMes))} em pedidos</small>` : ''}</div>
      </section>
    </div>`;
}

// Gráfico de colunas (depende da largura do cartão)
export function desenharEntregas(el, r) {
  const w = Math.floor(el.clientWidth);
  if (!w) return;
  const cats = r.dias.map((d, i) => ({ rotulo: i === 0 ? 'hoje' : d.slice(8), dica: `${i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : diaSemana(d)}, ${d.slice(8)}/${d.slice(5, 7)}` }));
  const series = [
    { id: 'pd-entrega', nome: 'Entrega combinada', valores: [...r.conta.entrega] },
    { id: 'pd-prevista', nome: 'Previsão', valores: [...r.conta.prevista] },
  ];
  if (r.conta.atraso) {
    cats.unshift({ rotulo: 'atras.', dica: 'Já passou da data' });
    series.forEach(s => s.valores.unshift(0));
    series.unshift({ id: 'pd-atraso', nome: 'Já passou da data', valores: [r.conta.atraso, ...Array(DIAS).fill(0)] });
  }
  el.innerHTML = colunas({ largura: w, altura: w < 520 ? 180 : 210, rotuloTopo: false, categorias: cats, series, formato: n => pedidos(n), inteiros: true });
}

// Liga tudo: devolve render(lista) que desenha o painel no elemento dado
export function criarDashProducao(el, h, fmt) {
  ligarDicas();
  let ultimo = null;
  const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(es => es.forEach(e => ultimo && desenharEntregas(e.target, ultimo))) : null;
  return function render(lista) {
    ultimo = calcular(lista, { ...h, hoje: h.hoje() });
    el.innerHTML = htmlDash(ultimo, fmt);
    const g = el.querySelector('[data-pd-grafico]');
    if (g) { desenharEntregas(g, ultimo); obs?.observe(g); }
  };
}
