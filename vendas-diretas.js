// Venda direta: as vendas feitas fora da loja e do Mercado Livre (Pix, Itaú, dinheiro), mês a mês. Ficam na coleção
// vendasDiretas da equipe (equipes/{chave}/vendasDiretas). A Produção é um controle à parte: seus pedidos não aparecem aqui.
// Lançar e editar usam a tela única de lançamento do fluxo de caixa
// (fluxo.js): a venda e a entrada no fluxo são gravadas juntas, contadas uma vez.
// Valor: quem lança digita. O app nunca sugere nem muda preço. Nada é separado por sócio: só a conta onde o dinheiro caiu.
// Só aparece para quem vê a Gestão (financeiro: true no perfil).

import { CONTAS, NOME_CONTA, diretasDe, hojeISO, somarMeses, nomeMes } from './vendas-modelo.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const real = v => brl.format(Number(v) || 0);
const dataCurta = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export const COLECAO = 'vendasDiretas';

export function criarVendaDireta(ctx) {
  // ctx: { store, pode, toast, quem, empresas: () => [...], lancarVenda: () => void, editarVenda: id => void }
  const S = { lanc: undefined, mes: hojeISO().slice(0, 7), erro: null };
  const area = $('#areaDireta');
  const visivel = () => area && !area.hidden;

  function conectar() {
    S.lanc = undefined; S.erro = null;
    const s = ctx.store();
    if (!ctx.pode() || !s?.onColecao) return [];
    const re = () => { if (visivel()) render(); };
    return [
      s.onColecao(COLECAO, d => { S.lanc = d; S.erro = null; re(); }, err => { S.erro = err; S.lanc = []; re(); }),
    ];
  }

  // ---------- lançar: a tela única de lançamento (a mesma do fluxo de caixa) ----------
  // Lançar ou editar uma venda abre o formulário do fluxo: grava a venda aqui e a entrada no fluxo de uma vez.
  function htmlLancar() {
    return `
      <section class="ge-cartao vd-lancar">
        <header><div><h3>Lançar venda</h3><p>Venda feita fora da loja e do Mercado Livre: Pix, Itaú ou dinheiro. Entra em Vendas e no Fluxo de caixa de uma vez, contada uma vez só.</p></div></header>
        <button type="button" class="btn btn-primary" data-vd="lancar">+ Lançar venda</button>
      </section>`;
  }

  // ---------- lista do mês ----------
  function htmlLista() {
    if (S.lanc === undefined) return '<p class="ge-vazio">Carregando as vendas...</p>';
    const todas = diretasDe(S.lanc).filter(v => v.mes === S.mes).reverse();
    const total = todas.reduce((s, v) => s + v.valor, 0);
    const porConta = CONTAS.map(c => [c.nome, todas.filter(v => v.conta === c.id).reduce((t, v) => t + v.valor, 0)]).filter(x => x[1] > 0);
    const meses = [S.mes === hojeISO().slice(0, 7) ? null : somarMeses(S.mes, 1), S.mes, somarMeses(S.mes, -1)];
    const nav = `
      <div class="vd-meses">
        <button type="button" class="icon-btn" data-vd-mes="${meses[2]}" aria-label="Mês anterior">‹</button>
        <strong>${esc(nomeMesLongo(S.mes))}</strong>
        <button type="button" class="icon-btn" data-vd-mes="${meses[0] || ''}" aria-label="Próximo mês"${meses[0] ? '' : ' disabled'}>›</button>
      </div>`;
    const linhas = todas.map(v => `
      <li><button type="button" class="vd-item" data-vd-abrir="${esc(v.id)}">
        <span class="vd-item-topo"><b>${esc(v.nomeInformado || v.cliente?.nome || 'Sem cliente')}</b><b class="num">${esc(real(v.valor))}</b></span>
        <span class="vd-item-sub">${esc(dataCurta(v.data))} · ${esc(v.itens[0].nome)}</span>
        <span class="vd-item-sub">${esc(NOME_CONTA[v.conta] || '')}${v.empresa ? ` · ${esc(v.empresa)}` : ''}</span>
      </button></li>`).join('');
    return `
      <section class="ge-cartao vd-lista">
        <header><div><h3>Vendas diretas</h3><p>Vendas feitas fora da loja e do Mercado Livre.</p></div>${nav}</header>
        <div class="vd-totais">
          <div><span>Total</span><strong>${esc(real(total))}</strong></div>
        </div>
        ${porConta.length ? `<p class="vd-contas">${porConta.map(([c, v]) => `${esc(c)}: ${esc(real(v))}`).join(' · ')}</p>` : ''}
        ${S.erro ? '<p class="fin-aviso">Não consegui ler as vendas lançadas. Confira a internet.</p>' : ''}
        ${todas.length ? `<ul class="vd-itens">${linhas}</ul>` : '<p class="ge-vazio">Nenhuma venda direta neste mês.</p>'}
      </section>`;
  }

  function render() {
    if (!area) return;
    const ativo = document.activeElement && area.contains(document.activeElement) ? document.activeElement.name : null;
    area.innerHTML = `<div class="ge-pagina"><div class="ge-grade ge-2-1 vd-grade">${htmlLista()}${htmlLancar()}</div></div>`;
    if (ativo) area.querySelector(`[name="${ativo}"]`)?.focus();
  }

  // ---------- eventos ----------
  area?.addEventListener('click', e => {
    const mes = e.target.closest('[data-vd-mes]');
    if (mes && mes.dataset.vdMes) { S.mes = mes.dataset.vdMes; render(); return; }
    if (e.target.closest('[data-vd="lancar"]')) { ctx.lancarVenda?.(); return; }
    const abrir = e.target.closest('[data-vd-abrir]')?.dataset.vdAbrir;
    if (abrir?.startsWith('vd-')) ctx.editarVenda?.(abrir.slice(3));
  });

  return { conectar, render };
}

const NOMES_MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
function nomeMesLongo(mes) {
  const [a, m] = mes.split('-').map(Number);
  return `${NOMES_MES[m - 1]}${a !== new Date().getFullYear() ? ` de ${a}` : ''}`;
}
