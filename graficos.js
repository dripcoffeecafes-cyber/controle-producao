// Gráficos dos painéis de gestão, desenhados em SVG/HTML sem biblioteca externa.
// Regras: um eixo só, linhas de grade finas, barras de no máximo 24px com ponta arredondada,
// 2px de folga entre segmentos, cor por canal (fixa), dica ao passar o dedo/mouse e
// os mesmos números sempre disponíveis numa tabela abaixo (a dica só complementa).

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const real = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const realInteiro = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
export function realCompacto(v) {
  const x = Number(v) || 0;
  if (Math.abs(x) >= 1e6) return `R$ ${(x / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (Math.abs(x) >= 1e4) return `R$ ${(x / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
  if (Math.abs(x) >= 1e3) return `R$ ${(x / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  return realInteiro(x);
}
const tip = linhas => esc(JSON.stringify(linhas));

// Teto "redondo" do eixo e as marcas
function escala(max, marcas = 4, inteiros = false) {
  if (max <= 0) return { topo: 1, passos: [0] };
  if (inteiros) marcas = Math.max(1, Math.min(marcas, Math.ceil(max)));
  const bruto = max / marcas, pot = 10 ** Math.floor(Math.log10(bruto));
  let passo = [1, 2, 2.5, 5, 10].map(m => m * pot).find(p => p >= bruto);
  if (inteiros) passo = Math.max(1, Math.ceil(passo));
  const topo = Math.ceil(max / passo) * passo;
  return { topo, passos: Array.from({ length: Math.round(topo / passo) + 1 }, (_, i) => i * passo) };
}
const eixo = v => (v >= 1e3 ? `${(v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : v.toLocaleString('pt-BR'));

// Barra com só o topo arredondado (4px), base reta na linha do zero
function barra(x, y, w, h, r = 4) {
  if (h <= 0) return '';
  r = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

// Colunas empilhadas: categorias no eixo X, séries empilhadas (ordem fixa), destaque opcional.
// opts: { largura, altura, categorias: [{rotulo, dica}], series: [{id, nome, valores}], destaque: índice, rotuloTopo: bool }
// ladoALado: as séries ficam uma ao lado da outra (para números que não se somam, como novas e canceladas)
export function colunas({ largura = 640, altura = 240, categorias, series, destaque = -1, rotuloTopo = true, formato = realCompacto, inteiros = false, ladoALado = false }) {
  const esq = 52, dir = 8, topo = 22, base = 26;
  const W = Math.max(280, largura), H = altura;
  const pw = W - esq - dir, ph = H - topo - base;
  const totais = categorias.map((_, i) => series.reduce((s, se) => s + (se.valores[i] || 0), 0));
  const maior = ladoALado ? Math.max(0, ...series.flatMap(se => se.valores.map(v => v || 0))) : Math.max(...totais, 0);
  const { topo: max, passos } = escala(maior, 4, inteiros);
  const banda = pw / categorias.length, bw = Math.min(24, Math.max(6, banda * 0.56));
  if (ladoALado) return colunasLado({ W, H, esq, dir, topo, base, pw, ph, max, passos, banda, categorias, series, formato });
  const y = v => topo + ph - (v / max) * ph;
  let s = `<svg class="g-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-hidden="true">`;
  for (const p of passos) s += `<line class="g-grade${p === 0 ? ' g-zero' : ''}" x1="${esq}" x2="${W - dir}" y1="${y(p)}" y2="${y(p)}"/><text class="g-eixo" x="${esq - 8}" y="${y(p) + 4}" text-anchor="end">${esc(eixo(p))}</text>`;
  const pular = Math.ceil(categorias.length / Math.max(1, Math.floor(pw / 44)));
  categorias.forEach((c, i) => {
    const cx = esq + banda * i + banda / 2, x = cx - bw / 2;
    let acum = 0; const linhas = [[c.dica || c.rotulo, formato(totais[i]), 'titulo']];
    let partes = '';
    const visiveis = series.filter(se => (se.valores[i] || 0) > 0);
    visiveis.forEach((se, k) => {
      const v = se.valores[i]; const y0 = y(acum), y1 = y(acum + v); acum += v;
      const ultimo = k === visiveis.length - 1;
      const h = Math.max(0, y0 - y1 - (ultimo ? 0 : 2));
      partes += ultimo ? `<path class="g-s-${se.id}" d="${barra(x, y1, bw, h)}"/>` : `<rect class="g-s-${se.id}" x="${x}" y="${y1 + 2}" width="${bw}" height="${h}"/>`;
      linhas.push([se.nome, formato(v), se.id]);
    });
    s += `<g class="g-col${i === destaque ? ' g-destaque' : ''}${destaque >= 0 && i !== destaque ? ' g-apagada' : ''}" tabindex="0" data-i="${i}" data-tip="${tip(linhas)}">
      <rect class="g-alvo" x="${esq + banda * i}" y="${topo}" width="${banda}" height="${ph + base}"/>${partes}</g>`;
    if (rotuloTopo && i === destaque && totais[i] > 0) s += `<text class="g-valor" x="${cx}" y="${y(totais[i]) - 7}" text-anchor="middle">${esc(formato(totais[i]))}</text>`;
    if (i % pular === 0 || i === categorias.length - 1) s += `<text class="g-eixo${i === destaque ? ' g-eixo-forte' : ''}" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(c.rotulo)}</text>`;
  });
  return s + '</svg>';
}

function colunasLado({ W, H, esq, dir, topo, base, pw, ph, max, passos, banda, categorias, series, formato }) {
  const n = series.length, bw = Math.min(14, Math.max(4, (banda * 0.7 - 2 * (n - 1)) / n));
  const y = v => topo + ph - (v / max) * ph;
  let s = `<svg class="g-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-hidden="true">`;
  for (const p of passos) s += `<line class="g-grade${p === 0 ? ' g-zero' : ''}" x1="${esq}" x2="${W - dir}" y1="${y(p)}" y2="${y(p)}"/><text class="g-eixo" x="${esq - 8}" y="${y(p) + 4}" text-anchor="end">${esc(eixo(p))}</text>`;
  const pular = Math.ceil(categorias.length / Math.max(1, Math.floor(pw / 44)));
  categorias.forEach((c, i) => {
    const cx = esq + banda * i + banda / 2, x0 = cx - (n * bw + (n - 1) * 2) / 2;
    const linhas = [[c.dica || c.rotulo, '', 'titulo']];
    let partes = '';
    series.forEach((se, k) => {
      const v = se.valores[i] || 0;
      linhas.push([se.nome, formato(v), se.id]);
      if (v > 0) partes += `<path class="g-s-${se.id}" d="${barra(x0 + k * (bw + 2), y(v), bw, y(0) - y(v), 3)}"/>`;
    });
    s += `<g class="g-col" tabindex="0" data-i="${i}" data-tip="${tip(linhas)}"><rect class="g-alvo" x="${esq + banda * i}" y="${topo}" width="${banda}" height="${ph + base}"/>${partes}</g>`;
    if (i % pular === 0 || i === categorias.length - 1) s += `<text class="g-eixo" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(c.rotulo)}</text>`;
  });
  return s + '</svg>';
}

// Barras horizontais em HTML (ranking). itens: [{nome, valor, detalhe, canal}]
export function ranking(itens, { formato = realInteiro, serie = 'clube' } = {}) {
  const max = Math.max(1, ...itens.map(i => i.valor));
  return `<ol class="g-ranking">${itens.map(i => `
    <li tabindex="0" data-tip="${tip([[i.nome, formato(i.valor), 'titulo'], ...(i.detalhe ? [['', i.detalhe]] : [])])}">
      <div class="g-rk-linha"><span class="g-rk-nome">${esc(i.nome)}</span><b>${esc(formato(i.valor))}</b></div>
      <div class="g-rk-trilho"><i class="g-s-${esc(i.canal || serie)}" style="width:${Math.max(1.5, (i.valor / max) * 100).toFixed(1)}%"></i></div>
      ${i.detalhe ? `<small>${esc(i.detalhe)}</small>` : ''}
    </li>`).join('')}</ol>`;
}

// Barra segmentada alta (partes de um todo). partes: [{id, nome, valor}]
export function segmentada(partes, { formato = realInteiro } = {}) {
  const total = partes.reduce((s, p) => s + p.valor, 0) || 1;
  const vis = partes.filter(p => p.valor > 0);
  return `<div class="g-seg" role="img" aria-label="${esc(vis.map(p => `${p.nome}: ${formato(p.valor)}`).join('; '))}">${vis.map(p => {
    const pct = p.valor / total;
    return `<div class="g-seg-parte g-s-${esc(p.id)}" style="flex:${pct}" tabindex="0" data-tip="${tip([[p.nome, formato(p.valor), p.id], ['Participação', `${Math.round(pct * 100)}%`]])}">${pct >= 0.1 ? `<span>${Math.round(pct * 100)}%</span>` : ''}</div>`;
  }).join('')}</div>`;
}

// Gráfico de colunas que leva ao que gerou o número: tocar (ou Enter) numa coluna chama fn(índice da coluna).
// Ligar uma vez por elemento (o desenho pode ser refeito por dentro sem ligar de novo).
export function cliqueColunas(el, fn) {
  if (!el || el.dataset.clique) return;
  el.dataset.clique = '1'; el.classList.add('g-clicavel');
  const ir = e => { const g = e.target.closest?.('.g-col[data-i]'); if (g && el.contains(g)) fn(Number(g.dataset.i)); };
  el.addEventListener('click', ir);
  el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ir(e); } });
}

export function legenda(series) {
  return `<ul class="g-legenda">${series.map(s => `<li><i class="g-chave g-s-${esc(s.id)}"></i>${esc(s.nome)}</li>`).join('')}</ul>`;
}

// Dica flutuante única, ligada uma vez ao documento (mouse, toque e teclado)
let dica;
export function ligarDicas(raiz = document) {
  if (dica) return;
  dica = document.createElement('div');
  dica.className = 'g-dica'; dica.hidden = true; dica.setAttribute('role', 'status');
  document.body.appendChild(dica);
  const mostrar = (el, x, y) => {
    let linhas; try { linhas = JSON.parse(el.dataset.tip); } catch { return; }
    dica.replaceChildren();
    for (const [rot, val, id] of linhas) {
      const l = document.createElement('div'); l.className = id === 'titulo' ? 'g-dica-titulo' : 'g-dica-linha';
      if (id && id !== 'titulo') { const k = document.createElement('i'); k.className = `g-chave-linha g-s-${id}`; l.appendChild(k); }
      const v = document.createElement('b'); v.textContent = val ?? '';
      const r = document.createElement('span'); r.textContent = rot ?? '';
      if (id === 'titulo') l.append(r, v); else l.append(v, r);
      dica.appendChild(l);
    }
    dica.hidden = false;
    const w = dica.offsetWidth, h = dica.offsetHeight;
    dica.style.left = `${Math.min(window.innerWidth - w - 8, Math.max(8, x - w / 2))}px`;
    dica.style.top = `${Math.max(8, y - h - 14)}px`;
  };
  const alvo = e => e.target.closest?.('[data-tip]');
  raiz.addEventListener('pointermove', e => { const el = alvo(e); if (el) mostrar(el, e.clientX, e.clientY); else dica.hidden = true; });
  raiz.addEventListener('pointerleave', () => { dica.hidden = true; }, true);
  raiz.addEventListener('focusin', e => { const el = alvo(e); if (!el) return; const r = el.getBoundingClientRect(); mostrar(el, r.left + r.width / 2, r.top); });
  raiz.addEventListener('focusout', () => { dica.hidden = true; });
  window.addEventListener('scroll', () => { dica.hidden = true; }, { passive: true });
}
