// Peças do visual de painel (números grandes, cartões e barras) usadas no topo das telas de operação:
// Leads, Notas, Produtos, Custos e Extração. Só montam HTML com o que cada tela já tem; nada é gravado.
import { segmentada, ranking, legenda, ligarDicas } from './graficos.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = n => (Number(n) || 0).toLocaleString('pt-BR');
export const plural = (n, um, varios) => `${num(n)} ${n === 1 ? um : varios}`;

// Linha de números: o primeiro é o destaque (escuro), os outros ao lado. itens: [{rot, val, nota, alerta}]
export function numeros(itens) {
  ligarDicas();
  const [h, ...resto] = itens;
  return `<div class="ge-grade pd-topo${resto.length === 2 ? ' pd-topo-3' : ''}">
    <div class="ge-hero"><span>${esc(h.rot)}</span><strong>${h.val}</strong>${h.nota ? `<small class="ge-delta">${esc(h.nota)}</small>` : ''}</div>
    ${resto.map(t => `<div class="ge-tile${t.alerta ? ' pd-alerta' : ''}"><span>${esc(t.rot)}</span><strong>${t.val}</strong>${t.nota ? `<small class="ge-delta neutro">${esc(t.nota)}</small>` : ''}</div>`).join('')}
  </div>`;
}

export const cartao = (titulo, sub, corpo) => `<section class="ge-cartao"><header><div><h3>${esc(titulo)}</h3>${sub ? `<p>${esc(sub)}</p>` : ''}</div></header>${corpo}</section>`;

// Partes de um todo, com a lista de valores embaixo. partes: [{id, nome, valor}] (id = classe de cor g-s-*)
export function partes(lista, formato = n => num(n)) {
  const total = lista.reduce((s, p) => s + p.valor, 0);
  return `${total ? segmentada(lista, { formato }) : ''}
    <ul class="ge-lista-canais">${lista.map(p => `<li><i class="g-chave g-s-${esc(p.id)}"></i><span>${esc(p.nome)}</span><b>${esc(formato(p.valor))}</b></li>`).join('')}</ul>`;
}

// Barras horizontais de contagem. itens: [{nome, valor, detalhe}]
export const barras = (itens, formato = n => num(n), serie = 'clube') =>
  itens.length ? ranking(itens, { formato, serie }) : '<p class="ge-vazio">Nada para mostrar ainda.</p>';

export { legenda };

// Bloco do painel: numeros + até dois cartões lado a lado
export const painel = (topo, ...cartoes) => `<div class="pd-painel">${topo}${cartoes.length ? `<div class="ge-grade ${cartoes.length > 1 ? 'pd-2' : ''}">${cartoes.join('')}</div>` : ''}</div>`;
