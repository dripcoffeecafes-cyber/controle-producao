// Financeiro (Etapa 1 do app de gestão): o que ainda vai cair na conta, por dia e por fonte.
// Quem grava os números é o coletor (repositório privado gestao-coletor), a cada 2 horas de dia, só leitura
// no Pagar.me e no Mercado Pago. O app só lê o documento financeiro/recebiveis.
// Só aparece para quem tem financeiro: true em membros/{uid} (o administrador liga em Ajustes > Equipe).

import { colunas, legenda, ligarDicas, cliqueColunas } from './graficos.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const FONTES = {
  pagarme: 'Pagar.me',
  mercadopago: 'Mercado Pago',
};

const real = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const realCurto = v => {
  const n = Number(v) || 0;
  return n >= 100000 ? `R$ ${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil` : real(n);
};
function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function somarDias(iso, n) {
  const [a, m, d] = iso.split('-').map(Number);
  const x = new Date(a, m - 1, d + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
function diaLegivel(iso) {
  const hoje = hojeISO();
  if (iso === hoje) return 'Hoje';
  if (iso === somarDias(hoje, 1)) return 'Amanhã';
  const [a, m, d] = iso.split('-').map(Number);
  return `${SEMANA[new Date(a, m - 1, d).getDay()]}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}
function haQuanto(isoHora) {
  const t = new Date(isoHora);
  if (isNaN(t)) return '';
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 2) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  return `em ${t.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${t.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}
const velho = isoHora => (Date.now() - new Date(isoHora)) > 5 * 3600 * 1000; // de dia o coletor roda a cada 2 horas

// Soma dos próximos N dias a partir de hoje (a coleta pode ter sido ontem: dias passados não contam)
export function totais(dados, hoje = hojeISO()) {
  const dias = (dados?.dias || []).filter(d => d.data >= hoje);
  const ate = n => dias.filter(d => d.data <= somarDias(hoje, n - 1)).reduce((s, d) => s + (d.total || 0), 0);
  return { dias, sete: ate(7), trinta: ate(30), tudo: dias.reduce((s, d) => s + (d.total || 0), 0) };
}

export function criarFinanceiro(ctx) {
  // ctx: { store: () => store, pode: () => boolean }
  const F = { dados: undefined, erro: null };
  const area = $('#areaFinanceiro');

  function conectar() {
    F.dados = undefined; F.erro = null;
    const s = ctx.store();
    if (!ctx.pode() || !s?.onFinanceiro) return [];
    return [s.onFinanceiro(
      d => { F.dados = d; F.erro = null; if (!area.hidden) render(); },
      err => { F.erro = err; if (!area.hidden) render(); })];
  }

  function render() {
    if (!ctx.pode()) {
      area.innerHTML = `<div class="ge-pagina"><div class="ge-vazio-grande"><h2>Sem acesso</h2><p>Os Recebíveis aparecem só para os sócios.</p></div></div>`;
      return;
    }
    if (F.erro) {
      const msg = F.erro?.code === 'permission-denied'
        ? 'Sem permissão para ler os Recebíveis. Saia e entre de novo com a sua conta.'
        : 'Não foi possível carregar os Recebíveis agora. Verifique a internet.';
      area.innerHTML = `<div class="ge-pagina"><div class="ge-vazio-grande"><h2>Recebíveis</h2><p>${esc(msg)}</p></div></div>`;
      return;
    }
    if (F.dados === undefined) {
      area.innerHTML = `<div class="ge-pagina"><p class="ge-carregando">Carregando…</p></div>`;
      return;
    }
    if (!F.dados) {
      area.innerHTML = `<div class="ge-pagina"><div class="ge-vazio-grande"><h2>Ainda sem números</h2><p>Os recebíveis aparecem aqui depois da primeira coleta do Pagar.me e do Mercado Pago.</p></div></div>`;
      return;
    }
    const d = F.dados;
    const t = totais(d);
    const nomes = Object.keys(FONTES).filter(n => d.fontes?.[n]);
    const saldo = nomes.reduce((s, n) => s + (d.fontes[n]?.saldo?.disponivel || 0), 0);
    const temSaldo = nomes.some(n => d.fontes[n]?.saldo);
    const avisos = nomes.map(n => {
      const f = d.fontes[n];
      if (!f.ok) return `${FONTES[n] || n} não respondeu na última coleta${f.dadosDe ? `; números da coleta ${haQuanto(f.dadosDe)}` : ''}.`;
      if (f.dadosDe && velho(f.dadosDe)) return `${FONTES[n] || n}: números da coleta ${haQuanto(f.dadosDe)}.`;
      return '';
    }).filter(Boolean);
    const cor = { pagarme: 'clube', mercadopago: 'ml' };
    // cada valor do dia abre os lançamentos do fluxo de caixa daquele dia e daquela conta (e de lá, as vendas)
    const celula = (x, n) => (x[n] ? (ctx.abrirDia ? `<td class="num"><button type="button" class="ge-link" data-fin-dia="${esc(x.data)}|${esc(n)}" title="Ver os lançamentos deste dia no fluxo">${esc(real(x[n]))}</button></td>` : `<td class="num">${esc(real(x[n]))}</td>`) : '<td class="num"><span class="ge-fraco">–</span></td>');
    const linhas = t.dias.map(x => `<tr data-dia="${esc(x.data)}"><td>${esc(diaLegivel(x.data))}</td>${nomes.map(n => celula(x, n)).join('')}<td class="num"><b>${esc(real(x.total))}</b></td></tr>`);

    area.innerHTML = `<div class="ge-pagina">
      ${avisos.length ? `<p class="fin-aviso">${avisos.map(esc).join(' ')}</p>` : ''}
      <div class="ge-grade ge-topo">
        <button type="button" class="ge-hero ge-clicavel" data-marcar="30" title="Ver os dias dos próximos 30 dias"><span>A receber nos próximos 30 dias</span><strong>${esc(real(t.trinta))}</strong><small class="ge-delta">líquido, já sem as taxas</small></button>
        <button type="button" class="ge-tile ge-clicavel" data-marcar="7" title="Ver os dias dos próximos 7 dias"><span>Próximos 7 dias</span><strong>${esc(realCurto(t.sete))}</strong></button>
        <button type="button" class="ge-tile ge-clicavel" data-marcar="60" title="Ver todos os dias"><span>Até 60 dias</span><strong>${esc(realCurto(t.tudo))}</strong></button>
        <button type="button" class="ge-tile ge-clicavel" data-ir-fonte title="Ver por fonte"><span>Disponível para sacar</span><strong>${temSaldo ? esc(realCurto(saldo)) : '–'}</strong><small class="ge-delta neutro">${temSaldo ? 'saldo do Pagar.me' : 'a fonte não informa'}</small></button>
      </div>
      ${t.dias.length ? `<section class="ge-cartao"><header><div><h3>Quando o dinheiro cai</h3><p>Por dia, nos próximos 60 dias. Toque num dia para achá-lo na tabela.</p></div></header><div class="ge-g fin-g"></div>${legenda(nomes.map(n => ({ id: cor[n], nome: FONTES[n] })))}</section>` : ''}
      <div class="ge-grade ge-2-1">
        <section class="ge-cartao" id="finDias"><header><div><h3>Dia a dia</h3><p>Pela data em que cai na conta. Toque num valor para ver os lançamentos e as vendas dele.</p></div></header>
          ${t.dias.length ? `<div class="ge-tabela-caixa"><table class="ge-tabela fin-dias"><thead><tr><th>Dia</th>${nomes.map(n => `<th class="num">${esc(FONTES[n])}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>${linhas.join('')}</tbody></table></div>` : '<p class="ge-vazio">Nada a receber nos próximos 60 dias.</p>'}
        </section>
        <section class="ge-cartao" id="finFontes"><header><div><h3>Por fonte</h3><p>A receber em até 60 dias</p></div></header>
          <ul class="ge-lista-canais">${nomes.map(n => `<li><i class="g-chave g-s-${cor[n]}"></i><span>${esc(FONTES[n])}</span><b>${d.fontes[n].aReceber != null ? esc(real(d.fontes[n].aReceber)) : '–'}</b></li>`).join('')}</ul>
        </section>
      </div>
      <p class="ge-rodape">Atualizado ${esc(haQuanto(d.atualizadoEm))}. Só leitura: o app não mexe em nada nas contas.</p>
    </div>`;
    const g = area.querySelector('.fin-g');
    if (g) { ligarDicas(); desenhar(g, t.dias); obs?.observe(g); cliqueColunas(g, i => { const x = t.dias[i]; if (x) marcar(d => d === x.data); }); }
    area.querySelectorAll('[data-marcar]').forEach(b => b.addEventListener('click', () => { const n = Number(b.dataset.marcar), ate = somarDias(hojeISO(), n - 1); marcar(d => d <= ate); }));
    area.querySelectorAll('[data-fin-dia]').forEach(b => b.addEventListener('click', () => { const [dia, fonte] = b.dataset.finDia.split('|'); ctx.abrirDia(dia, fonte, FONTES[fonte] || fonte); }));
    area.querySelector('[data-ir-fonte]')?.addEventListener('click', () => area.querySelector('#finFontes')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  // marca na tabela "Dia a dia" os dias que formam o número tocado e rola até o primeiro
  function marcar(teste) {
    const trs = [...area.querySelectorAll('#finDias tr[data-dia]')];
    let primeiro = null;
    for (const tr of trs) {
      if (teste(tr.dataset.dia)) { tr.setAttribute('aria-selected', 'true'); primeiro ||= tr; } else tr.removeAttribute('aria-selected');
    }
    (primeiro || area.querySelector('#finDias'))?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function desenhar(el, dias = totais(F.dados).dias) {
    const w = Math.floor(el.clientWidth);
    if (!w) return;
    const ds = dias.slice(0, 60);
    const dm = iso => `${iso.slice(8)}/${iso.slice(5, 7)}`;
    el.innerHTML = colunas({ largura: w, altura: w < 520 ? 190 : 230, rotuloTopo: false,
      categorias: ds.map(x => ({ rotulo: dm(x.data), dica: diaLegivel(x.data) })),
      series: [{ id: 'clube', nome: 'Pagar.me', valores: ds.map(x => x.pagarme || 0) }, { id: 'ml', nome: 'Mercado Pago', valores: ds.map(x => x.mercadopago || 0) }] });
  }
  const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(es => es.forEach(e => F.dados && desenhar(e.target))) : null;

  return { conectar, render };
}
