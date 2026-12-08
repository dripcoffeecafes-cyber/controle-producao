// Peças de tela de ERP usadas por Vendas, Clientes e Relatórios: tabela de dados (cabeçalho fixo, ordenar,
// números à direita em pt-BR, linha selecionável, "Mostrar mais"), barra de filtros combináveis com etiquetas
// e "Limpar tudo", painel lateral de detalhes, estados de carregando / vazio / erro e exportação em CSV.
// Só monta tela: não lê nem grava nada.

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const semAcento = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const moeda = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const numero = v => (Number(v) || 0).toLocaleString('pt-BR');
export const dataBR = iso => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const mesBR = ym => (ym && /^\d{4}-\d{2}/.test(ym) ? `${MESES[Number(ym.slice(5, 7)) - 1]}/${ym.slice(0, 4)}` : '');

// ---------- formato de cada tipo de coluna ----------
export function formatar(tipo, v) {
  if (v == null || v === '') return '';
  if (tipo === 'moeda') return moeda(v);
  if (tipo === 'numero') return numero(v);
  if (tipo === 'data') return dataBR(v);
  if (tipo === 'mes') return mesBR(v);
  if (tipo === 'lista') return Array.isArray(v) ? v.join(', ') : String(v);
  if (tipo === 'sim') return v ? 'Sim' : 'Não';
  return String(v);
}
export const ehNum = tipo => tipo === 'moeda' || tipo === 'numero';

// ---------- estados de tela ----------
export function estado(tipo, texto = '', acao = '') {
  const t = {
    carregando: ['Carregando…', texto || 'Lendo os dados.'],
    vazio: ['Nada encontrado', texto || 'Nenhum item com esses filtros.'],
    erro: ['Não deu para ler os dados', texto || 'Confira a internet e tente de novo.'],
    semAcesso: ['Sem acesso', texto || 'Esta área aparece só para os sócios.'],
  }[tipo] || ['', texto];
  return `<div class="ge-estado ge-estado-${tipo}" role="${tipo === 'erro' ? 'alert' : 'status'}">${tipo === 'carregando' ? '<span class="ge-giro" aria-hidden="true"></span>' : ''}<b>${esc(t[0])}</b><span>${esc(t[1])}</span>${acao}</div>`;
}

// ---------- ordem das linhas (a mesma na tela, no CSV e na impressão) ----------
export function ordenar(colunas, linhas, ordem) {
  const c = ordem?.col && colunas.find(x => x.id === ordem.col);
  if (!c) return linhas;
  const dir = ordem.dir === 'asc' ? 1 : -1;
  return [...linhas].sort((a, b) => {
    const va = c.valor(a), vb = c.valor(b);
    if (va == null || va === '') return 1; if (vb == null || vb === '') return -1;
    return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'pt-BR', { numeric: true })) * dir;
  });
}

// ---------- tabela de dados ----------
// colunas: [{ id, nome, tipo, valor: linha => bruto, html?: linha => html, filtro?: linha => { campo, valor } | null, titulo? }]
// opções: { chave: linha => id, ordem: { col, dir }, limite, selecionada, vazio, totais: { colId: valor }, classe }
export function tabela(colunas, linhas, op = {}) {
  const { chave = l => l.id, ordem = null, limite = 0, selecionada = '', vazio = '', totais = null, classe = '', clicavel = true } = op;
  const lista = ordenar(colunas, linhas, ordem);
  if (!lista.length) return estado('vazio', vazio);
  const mostra = limite ? lista.slice(0, limite) : lista;
  const cab = colunas.map(c => {
    const ativo = ordem?.col === c.id, seta = ativo ? (ordem.dir === 'asc' ? '▲' : '▼') : '';
    return `<th scope="col" class="${ehNum(c.tipo) ? 'num' : ''}" aria-sort="${ativo ? (ordem.dir === 'asc' ? 'ascending' : 'descending') : 'none'}"><button type="button" class="ge-ordenar" data-ordenar="${esc(c.id)}" title="Ordenar por ${esc(c.nome)}">${esc(c.nome)}<i aria-hidden="true">${seta}</i></button></th>`;
  }).join('');
  const celula = (c, l) => {
    const bruto = c.valor(l), txt = c.html ? c.html(l) : esc(formatar(c.tipo, bruto));
    const f = c.filtro ? c.filtro(l) : null;
    const corpo = f && f.valor != null && f.valor !== '' ? `<button type="button" class="ge-cel-filtro" data-filtro="${esc(f.campo)}" data-valor="${esc(f.valor)}" title="Filtrar por ${esc(f.rotulo || formatar(c.tipo, bruto))}">${txt}</button>` : txt;
    return `<td class="${ehNum(c.tipo) ? 'num' : ''}">${corpo}</td>`;
  };
  const corpo = mostra.map(l => { const id = chave(l); return `<tr${clicavel ? ` data-linha="${esc(id)}" tabindex="0"` : ''}${id === selecionada ? ' aria-selected="true"' : ''}>${colunas.map(c => celula(c, l)).join('')}</tr>`; }).join('');
  const rodape = totais ? `<tfoot><tr>${colunas.map((c, i) => `<td class="${ehNum(c.tipo) ? 'num' : ''}">${i === 0 && !(c.id in totais) ? 'Total' : c.id in totais ? esc(formatar(c.tipo, totais[c.id])) : ''}</td>`).join('')}</tr></tfoot>` : '';
  const mais = limite && lista.length > limite ? `<div class="ge-mais"><span>Mostrando ${numero(limite)} de ${numero(lista.length)}</span><button type="button" class="btn" data-mais>Mostrar mais</button></div>` : '';
  return `<div class="ge-dados-caixa"><table class="ge-dados ${classe}"><thead><tr>${cab}</tr></thead><tbody>${corpo}</tbody>${rodape}</table></div>${mais}`;
}

// ---------- filtros combináveis ----------
// def: [{ campo, rotulo, tipo: 'busca' | 'periodo' | 'opcoes' | 'faixa', de: linha => valor (opcoes: string ou lista; faixa: número; busca: texto), opcoes?: [{ v, t }] }]
// F (estado): { busca: '', de: '', ate: '', [campo]: [valores], [campo + 'Min'] / [campo + 'Max']: número em texto }
export function filtroVazio(def) {
  const F = {};
  for (const d of def) {
    if (d.tipo === 'busca') F[d.campo] = '';
    else if (d.tipo === 'periodo') { F.de = ''; F.ate = ''; }
    else if (d.tipo === 'faixa') { F[d.campo + 'Min'] = ''; F[d.campo + 'Max'] = ''; }
    else F[d.campo] = [];
  }
  return F;
}
export function aplicar(linhas, def, F) {
  const testes = [];
  for (const d of def) {
    if (d.tipo === 'busca' && F[d.campo]) {
      const termos = semAcento(F[d.campo]).split(' ').filter(Boolean);
      testes.push(l => { const t = semAcento(d.de(l)); return termos.every(x => t.includes(x)); });
    } else if (d.tipo === 'periodo' && (F.de || F.ate)) {
      testes.push(l => { const v = d.de(l) || ''; return (!F.de || v >= F.de) && (!F.ate || v.slice(0, 10) <= F.ate); });
    } else if (d.tipo === 'faixa') {
      const mi = numeroDe(F[d.campo + 'Min']), ma = numeroDe(F[d.campo + 'Max']);
      if (mi != null || ma != null) testes.push(l => { const v = Number(d.de(l)) || 0; return (mi == null || v >= mi) && (ma == null || v <= ma); });
    } else if (d.tipo === 'opcoes' && (F[d.campo] || []).length) {
      const quer = new Set(F[d.campo]);
      testes.push(l => { const v = d.de(l); return Array.isArray(v) ? v.some(x => quer.has(String(x))) : quer.has(String(v ?? '')); });
    }
  }
  return testes.length ? linhas.filter(l => testes.every(t => t(l))) : linhas;
}
export function numeroDe(t) {
  if (t == null || String(t).trim() === '') return null;
  const s = String(t).replace(/[^\d,.-]/g, '');
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  return Number.isFinite(n) ? n : null;
}
export function alternar(F, campo, valor) {
  const atual = F[campo] || [];
  F[campo] = atual.includes(valor) ? atual.filter(x => x !== valor) : [...atual, valor];
}
export function quantosAtivos(def, F) { return chips(def, F, true); }
function chips(def, F, contar = false) {
  const out = [];
  for (const d of def) {
    if (d.tipo === 'busca' && F[d.campo]) out.push([`${d.rotulo}: "${F[d.campo]}"`, `${d.campo}|`]);
    else if (d.tipo === 'periodo' && (F.de || F.ate)) out.push([`${d.rotulo}: ${F.de ? dataBR(F.de) : 'início'} a ${F.ate ? dataBR(F.ate) : 'hoje'}`, 'periodo|']);
    else if (d.tipo === 'faixa' && (F[d.campo + 'Min'] || F[d.campo + 'Max'])) out.push([`${d.rotulo}: ${[F[d.campo + 'Min'] ? `de ${F[d.campo + 'Min']}` : '', F[d.campo + 'Max'] ? `até ${F[d.campo + 'Max']}` : ''].filter(Boolean).join(' ')}`, `${d.campo}|faixa`]);
    else if (d.tipo === 'opcoes') for (const v of F[d.campo] || []) { const o = (d.opcoes || []).find(x => x.v === v); out.push([`${d.rotulo}: ${o ? o.t : v}`, `${d.campo}|${v}`]); }
  }
  if (contar) return out.length;
  return out;
}
export function tirarChip(F, chave) {
  const [campo, valor] = chave.split('|');
  if (campo === 'periodo') { F.de = ''; F.ate = ''; }
  else if (valor === 'faixa') { F[campo + 'Min'] = ''; F[campo + 'Max'] = ''; }
  else if (Array.isArray(F[campo])) F[campo] = F[campo].filter(x => x !== valor);
  else F[campo] = '';
}
// atalhos de período: [{ id, t, de: hoje => [de, ate] }]
export const ATALHOS = [
  { id: 'mes', t: 'Este mês', faixa: h => [h.slice(0, 8) + '01', h] },
  { id: 'mesant', t: 'Mês passado', faixa: h => { const d = new Date(`${h.slice(0, 8)}01T12:00:00`); d.setMonth(d.getMonth() - 1); const de = d.toISOString().slice(0, 10); const f = new Date(`${h.slice(0, 8)}01T12:00:00`); f.setDate(0); return [de, f.toISOString().slice(0, 10)]; } },
  { id: '90d', t: '90 dias', faixa: h => { const d = new Date(`${h}T12:00:00`); d.setDate(d.getDate() - 89); return [d.toISOString().slice(0, 10), h]; } },
  { id: 'ano', t: 'Este ano', faixa: h => [h.slice(0, 4) + '-01-01', h] },
  { id: '12m', t: '12 meses', faixa: h => { const d = new Date(`${h.slice(0, 8)}01T12:00:00`); d.setMonth(d.getMonth() - 11); return [d.toISOString().slice(0, 10), h]; } },
  { id: 'tudo', t: 'Tudo', faixa: () => ['', ''] },
];
export function atalhoAtivo(F, hoje) { return (ATALHOS.find(a => { const [de, ate] = a.faixa(hoje); return de === F.de && ate === F.ate; }) || {}).id || ''; }

// barra: período (atalhos + datas), busca, uma lista por campo de opções, faixas; depois as etiquetas ativas
export function barraFiltros(def, F, { hoje = '', prefixo = 'f', extra = '' } = {}) {
  const partes = [];
  for (const d of def) {
    if (d.semLista) continue;
    if (d.tipo === 'busca') partes.push(`<label class="ge-f ge-f-busca"><span class="sr">${esc(d.rotulo)}</span><input type="search" data-f-busca="${esc(d.campo)}" value="${esc(F[d.campo])}" placeholder="${esc(d.dica || 'Buscar')}" autocomplete="off"></label>`);
    else if (d.tipo === 'periodo') {
      const at = atalhoAtivo(F, hoje);
      partes.push(`<div class="ge-f ge-f-periodo"><select data-f-atalho aria-label="Período"><option value="">${at ? '' : 'Período: personalizado'}</option>${ATALHOS.map(a => `<option value="${a.id}"${a.id === at ? ' selected' : ''}>${esc(a.t)}</option>`).join('')}</select>
        <input type="date" data-f-data="de" value="${esc(F.de)}" aria-label="De"><span aria-hidden="true">a</span><input type="date" data-f-data="ate" value="${esc(F.ate)}" aria-label="Até"></div>`);
    } else if (d.tipo === 'opcoes') {
      const marcados = F[d.campo] || [];
      partes.push(`<label class="ge-f"><span class="sr">${esc(d.rotulo)}</span><select data-f-opcao="${esc(d.campo)}"><option value="">${esc(d.rotulo)}${marcados.length ? ` (${marcados.length})` : ''}</option>${(d.opcoes || []).map(o => `<option value="${esc(o.v)}">${marcados.includes(o.v) ? '✓ ' : ''}${esc(o.t)}</option>`).join('')}</select></label>`);
    } else if (d.tipo === 'faixa') {
      partes.push(`<div class="ge-f ge-f-faixa"><span>${esc(d.rotulo)}</span><input inputmode="decimal" data-f-faixa="${esc(d.campo)}Min" value="${esc(F[d.campo + 'Min'])}" placeholder="de" aria-label="${esc(d.rotulo)} mínimo"><input inputmode="decimal" data-f-faixa="${esc(d.campo)}Max" value="${esc(F[d.campo + 'Max'])}" placeholder="até" aria-label="${esc(d.rotulo)} máximo"></div>`);
    }
  }
  const ativos = chips(def, F);
  return `<div class="ge-barra" data-barra="${esc(prefixo)}"><div class="ge-barra-campos">${partes.join('')}${extra}</div>
    ${ativos.length ? `<div class="ge-chips" aria-label="Filtros ativos">${ativos.map(([t, k]) => `<button type="button" class="ge-chip" data-chip="${esc(k)}" title="Tirar este filtro">${esc(t)}<i aria-hidden="true">×</i></button>`).join('')}<button type="button" class="ge-link" data-limpar>Limpar tudo</button></div>` : ''}</div>`;
}

// liga a barra: muda F e chama aoMudar(). Texto e valores esperam a pessoa parar de digitar.
export function ligarBarra(raiz, def, F, aoMudar, { hoje = '' } = {}) {
  if (!raiz) return;
  let t = null;
  const depois = fn => { clearTimeout(t); t = setTimeout(fn, 350); };
  raiz.querySelectorAll('[data-f-busca]').forEach(el => el.addEventListener('input', () => { F[el.dataset.fBusca] = el.value; depois(() => aoMudar({ foco: `[data-f-busca="${el.dataset.fBusca}"]` })); }));
  raiz.querySelectorAll('[data-f-faixa]').forEach(el => el.addEventListener('input', () => { F[el.dataset.fFaixa] = el.value.trim(); depois(() => aoMudar({ foco: `[data-f-faixa="${el.dataset.fFaixa}"]` })); }));
  raiz.querySelectorAll('[data-f-data]').forEach(el => el.addEventListener('change', () => { F[el.dataset.fData] = el.value; aoMudar(); }));
  raiz.querySelector('[data-f-atalho]')?.addEventListener('change', e => { const a = ATALHOS.find(x => x.id === e.target.value); if (!a) return; [F.de, F.ate] = a.faixa(hoje); aoMudar(); });
  raiz.querySelectorAll('[data-f-opcao]').forEach(el => el.addEventListener('change', () => { if (el.value) alternar(F, el.dataset.fOpcao, el.value); aoMudar(); }));
  raiz.querySelectorAll('[data-chip]').forEach(el => el.addEventListener('click', () => { tirarChip(F, el.dataset.chip); aoMudar(); }));
  raiz.querySelector('[data-limpar]')?.addEventListener('click', () => { const v = filtroVazio(def); for (const k of Object.keys(F)) delete F[k]; Object.assign(F, v); aoMudar(); });
}
// devolve o foco ao campo em que a pessoa digitava (a tela é redesenhada)
export function voltarFoco(raiz, seletor) {
  const el = seletor && raiz?.querySelector(seletor);
  if (el) { el.focus(); const n = el.value.length; try { el.setSelectionRange(n, n); } catch {} }
}

// liga a tabela: ordenar, clicar em célula que filtra, abrir linha, mostrar mais
export function ligarTabela(raiz, { ordem, aoOrdenar, aoFiltrar, aoAbrir, aoMais }) {
  if (!raiz) return;
  raiz.querySelectorAll('[data-ordenar]').forEach(b => b.addEventListener('click', () => {
    const col = b.dataset.ordenar;
    aoOrdenar(ordem?.col === col ? { col, dir: ordem.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: 'desc' });
  }));
  raiz.querySelectorAll('[data-filtro]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); aoFiltrar?.(b.dataset.filtro, b.dataset.valor); }));
  raiz.querySelectorAll('tr[data-linha]').forEach(tr => {
    tr.addEventListener('click', () => aoAbrir?.(tr.dataset.linha));
    tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aoAbrir?.(tr.dataset.linha); } });
  });
  raiz.querySelector('[data-mais]')?.addEventListener('click', () => aoMais?.());
}

// ---------- painel lateral (detalhes sem sair da tela nem perder os filtros) ----------
let lado = null, aoFecharLado = null, voltarDoLado = null, avisarLado = null, pedirVoltar = null;
// app avisa a navegação quando o painel abre ou fecha, e a seta do painel passa pelo voltar do app
export function aoMudarLado(fn, voltarApp) { avisarLado = fn; pedirVoltar = voltarApp || null; }
// voltar dentro do painel: volta ao detalhe anterior (ex.: venda -> cliente) ou fecha
export function voltarLado() { if (voltarDoLado) voltarDoLado(); else fecharLado(); }
export function abrirLado(titulo, html, { subtitulo = '', aoFechar = null, largo = false, voltar = null } = {}) {
  if (!lado) {
    lado = document.createElement('div');
    lado.className = 'ge-lado-fundo';
    lado.hidden = true;
    lado.innerHTML = '<aside class="ge-lado" role="dialog" aria-modal="true" aria-labelledby="geLadoTitulo"><header class="ge-lado-topo"><button type="button" class="icon-btn ge-lado-voltar" aria-label="Voltar"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button><div><h2 id="geLadoTitulo"></h2><p class="ge-lado-sub"></p></div><button type="button" class="icon-btn ge-lado-x" aria-label="Fechar">×</button></header><div class="ge-lado-corpo"></div></aside>';
    document.body.appendChild(lado);
    lado.addEventListener('click', e => { if (e.target === lado) fecharLado(); });
    lado.querySelector('.ge-lado-x').addEventListener('click', () => fecharLado());
    lado.querySelector('.ge-lado-voltar').addEventListener('click', () => (pedirVoltar ? pedirVoltar() : voltarLado()));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && lado && !lado.hidden) fecharLado(); });
  }
  aoFecharLado = aoFechar;
  voltarDoLado = voltar;
  lado.querySelector('.ge-lado').classList.toggle('ge-lado-largo', !!largo);
  lado.querySelector('#geLadoTitulo').textContent = titulo;
  const sub = lado.querySelector('.ge-lado-sub'); sub.textContent = subtitulo; sub.hidden = !subtitulo;
  const corpo = lado.querySelector('.ge-lado-corpo');
  corpo.innerHTML = html;
  corpo.scrollTop = 0;
  const abria = lado.hidden;
  lado.hidden = false;
  document.body.classList.add('ge-com-lado');
  if (abria) lado.querySelector('.ge-lado-x').focus({ preventScroll: true });
  if (abria) avisarLado?.(true);
  return corpo;
}
export function fecharLado() {
  if (!lado || lado.hidden) return;
  lado.hidden = true;
  document.body.classList.remove('ge-com-lado');
  voltarDoLado = null;
  const f = aoFecharLado; aoFecharLado = null; f?.();
  avisarLado?.(false);
}
export const ladoAberto = () => !!lado && !lado.hidden;

// ---------- CSV (Excel em português: ponto e vírgula, vírgula nos decimais) ----------
export function csv(colunas, linhas) {
  const cel = v => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const val = (c, l) => {
    const v = c.valor(l);
    if (ehNum(c.tipo)) return v == null || v === '' ? '' : (Number(v) || 0).toFixed(c.tipo === 'moeda' ? 2 : (Number.isInteger(Number(v)) ? 0 : 2)).replace('.', ',');
    return formatar(c.tipo, v);
  };
  return '﻿' + [colunas.map(c => cel(c.nome)).join(';'), ...linhas.map(l => colunas.map(c => cel(val(c, l))).join(';'))].join('\r\n');
}
export function baixar(nome, texto, tipo = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([texto], { type: tipo }));
  const a = document.createElement('a'); a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
