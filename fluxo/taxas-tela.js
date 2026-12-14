// Aba "Taxas por venda" do Fluxo de caixa (v129). Só monta o HTML; quem liga os cliques é o fluxo.js
// (data-fx-mes, data-fx-abrir e data-fx-tx). Regras e cálculo em fluxo/taxas.js.
import { vendasComTaxas, resumoPorCanal, outrasCobrancas, CANAIS, TIPOS } from './taxas.js';
import { money, dm, mesNome, addMonths, monthOf } from './calculo.js';

const NOME_CANAL = new Map(CANAIS.map(c => [c.id, c.nome]));
const pct = p => (p == null ? '–' : `${(p * 100).toFixed(1).replace('.', ',')}%`);

// filtro: { canal: '' | id do canal, tipo: '' | id da taxa }
export function htmlTaxas({ V, docs, ym, hoje, filtro = {}, esc, cartao, nomeConta = c => c }) {
  const atual = monthOf(hoje);
  const nav = `<div class="ge-filtros"><div class="vd-meses"><button type="button" class="icon-btn" data-fx-mes="${addMonths(ym, -1)}" aria-label="Mês anterior">‹</button><strong>${esc(mesNome(ym))}</strong><button type="button" class="icon-btn" data-fx-mes="${addMonths(ym, 1)}" aria-label="Próximo mês">›</button></div>
    <div class="ge-segmento" role="radiogroup" aria-label="Atalho de mês"><button type="button" role="radio" aria-checked="${ym === atual}" data-fx-mes="${atual}">Este mês</button><button type="button" role="radio" aria-checked="${ym === addMonths(atual, -1)}" data-fx-mes="${addMonths(atual, -1)}">Mês passado</button></div></div>`;
  if (V === undefined) return `${nav}<p class="ge-vazio">Carregando as vendas…</p>`;
  if (!V) return `${nav}<p class="ge-vazio">As vendas não puderam ser lidas agora. Tente de novo em instantes.</p>`;

  const todas = vendasComTaxas({ V, docs, ym }), R = resumoPorCanal(todas), outras = outrasCobrancas({ docs, ym });
  const canal = filtro.canal && NOME_CANAL.has(filtro.canal) ? filtro.canal : '', tipo = TIPOS.some(t => t.id === filtro.tipo) ? filtro.tipo : '';
  const vendas = todas.filter(v => (!canal || v.canal === canal) && (!tipo || v.taxas[tipo] > 0));
  if (tipo) vendas.sort((a, b) => b.taxas[tipo] - a.taxas[tipo]);
  const usados = TIPOS.filter(t => R.total.taxas[t.id] > 0);
  const tx = (c, t, v) => `data-fx-tx="${esc(c)}|${esc(t)}" title="${esc(v)}"`;

  // resumo por canal: cada número filtra a lista de vendas embaixo
  const celTipo = (r, t) => { const v = r.taxas[t.id]; return `<td class="num">${v ? `<button type="button" class="ge-link fx-num-link" ${tx(r.id === 'todos' ? '' : r.id, t.id, `Ver as vendas com ${t.nome.toLowerCase()}`)}>${esc(money(v))}</button>` : '<span class="ge-fraco">–</span>'}</td>`; };
  const linhaR = (r, tot) => `<tr class="${tot ? 'fx-linha-total' : ''}${!tot && r.id === canal ? ' fx-linha-sel' : ''}"><td><button type="button" class="ge-link fx-num-link" ${tx(tot ? '' : r.id, '', tot ? 'Ver todas as vendas' : `Ver só ${r.nome}`)}>${esc(r.nome)}</button></td>
    <td class="num">${r.n}</td><td class="num">${esc(money(r.bruto))}</td>${usados.map(t => celTipo(r, t)).join('')}${r.semDetalhe === r.n ? '<td class="num" colspan="2"><span class="ge-fraco">na próxima coleta</span></td>' : `<td class="num"><b>${esc(money(r.total))}</b></td><td class="num"><b>${pct(r.pct)}</b></td>`}<td class="num">${esc(money(r.liquido))}</td></tr>`;
  const resumo = R.canais.length ? `<div class="ge-tabela-caixa"><table class="ge-tabela fx-tab-taxas"><thead><tr><th>Canal</th><th class="num">Vendas</th><th class="num">Bruto</th>${usados.map(t => `<th class="num" title="${esc(t.dica)}">${esc(t.nome)}</th>`).join('')}<th class="num">Total de taxas</th><th class="num">% do bruto</th><th class="num">Líquido</th></tr></thead>
    <tbody>${R.canais.map(r => linhaR(r)).join('')}${R.canais.length > 1 ? linhaR(R.total, true) : ''}</tbody></table></div>` : '<p class="ge-vazio">Nenhuma venda neste mês.</p>';

  // cada venda: abre o detalhe, com os lançamentos do fluxo onde o dinheiro dela entrou
  const lancBtn = id => { const d = docs.get(id); if (!d) return ''; const sai = d.tipo === 'saida';
    return `<li class="fx-item"><button type="button" class="fx-item-corpo" data-fx-abrir="${esc(id)}"><span class="fx-data">${esc(dm(d.data))}</span><span class="fx-desc">${esc(d.descricao || 'Lançamento')}<small>${esc(nomeConta(d.conta))}${d.status === 'previsto' ? ' · a liberar' : ''}</small></span><span class="fx-v ${sai ? 'fx-sai' : 'fx-ent'}">${sai ? '− ' : '+ '}${esc(money(Math.round((Number(d.valor) || 0) * 100)))}</span></button></li>`; };
  const venda = v => {
    const libs = v.liberacoes.filter(l => l.data);
    const quando = libs.length ? (libs.length === 1 ? `${libs[0].data <= hoje ? 'Creditado' : 'Libera'} em ${dm(libs[0].data)}` : `${libs.length} liberações, de ${dm(libs[0].data)} a ${dm(libs[libs.length - 1].data)}`) : '';
    const det = TIPOS.filter(t => v.taxas[t.id]).map(t => `<li><span>${esc(t.nome)}</span><b>− ${esc(money(v.taxas[t.id]))}</b></li>`).join('');
    return `<li class="fx-rv"><details class="fx-grupo fx-tx-venda"><summary>
      <span class="fx-data">${esc(dm(v.data))}</span>
      <span class="fx-desc">${esc(v.quem || v.descricao)}<small>${esc(NOME_CANAL.get(v.canal) || '')} · ${esc(v.forma)}${v.quem && v.descricao ? ` · ${esc(v.descricao.length > 60 ? v.descricao.slice(0, 57) + '…' : v.descricao)}` : ''}</small></span>
      <span class="fx-tx-num"><span>${esc(money(v.bruto))}</span><small class="fx-sai">${v.semDetalhe && !v.total ? 'taxas na próxima coleta' : `− ${esc(money(v.total))} (${pct(v.pct)})`}</small></span></summary>
      <div class="fx-tx-det">
        <ul class="fx-tx-conta"><li><span>Valor bruto</span><b>${esc(money(v.bruto))}</b></li>${det}<li class="fx-tx-liq"><span>Líquido${v.conta ? ` em ${esc(nomeConta(v.conta))}` : ''}</span><b>${v.liquido == null ? '–' : esc(money(v.liquido))}</b></li></ul>
        ${v.semDetalhe ? '<p class="ge-nota">O detalhe das taxas desta venda chega na próxima coleta.</p>' : ''}
        ${quando ? `<p class="ge-nota">${esc(quando)}${libs.length > 1 ? `: ${libs.map(l => `${dm(l.data)} ${money(l.c)}`).join(' · ')}` : ''}.${v.ref ? ` ${esc(v.ref[0].toUpperCase() + v.ref.slice(1))}.` : ''}</p>` : ''}
        ${v.lancs.length ? `<p class="ge-nota">No Fluxo de caixa (o dia junta todas as vendas que liberaram nele):</p><ul class="fx-lista">${v.lancs.map(lancBtn).join('')}</ul>` : '<p class="ge-nota">Ainda sem lançamento no Fluxo: entra quando a Pagar.me ou o Mercado Pago liberar o dinheiro.</p>'}
      </div></details></li>`;
  };
  const semDet = todas.filter(v => v.semDetalhe).length;
  const filtroTxt = canal || tipo ? `<p class="ge-nota">Mostrando ${vendas.length} de ${todas.length}${canal ? ` · ${esc(NOME_CANAL.get(canal))}` : ''}${tipo ? ` · com ${esc(TIPOS.find(t => t.id === tipo).nome.toLowerCase())}, da maior para a menor` : ''}. <button type="button" class="ge-link fx-link-texto" data-fx-tx="|">Ver todas</button></p>` : '';
  const lista = vendas.length ? `<ul class="fx-lista fx-tx-lista">${vendas.map(venda).join('')}</ul>` : '<p class="ge-vazio">Nenhuma venda com esse filtro.</p>';

  const totOutras = outras.reduce((s, o) => s + o.c, 0);
  const quadroOutras = outras.length ? cartao('Outras cobranças das plataformas no mês', `<ul class="fx-lista">${outras.map(o => `<li class="fx-item"><button type="button" class="fx-item-corpo" data-fx-abrir="${esc(o.id)}"><span class="fx-data">${esc(dm(o.data))}</span><span class="fx-desc">${esc(o.descricao)}<small>${esc(nomeConta(o.conta))}${o.status === 'previsto' ? ' · previsto' : ''}</small></span><span class="fx-v fx-sai">− ${esc(money(o.c))}</span></button></li>`).join('')}</ul>`,
    { sub: `Total ${esc(money(totOutras))}. Não são de uma venda: tarifa de cada saque, mensalidade do gateway, antecipação do Mercado Pago. Contam pela data em que saíram.` }) : '';

  const T = R.total;
  return `${nav}
    <div class="ge-grade ge-topo">
      <div class="ge-hero"><span>Taxas das vendas de ${esc(mesNome(ym).toLowerCase())}</span><strong>${esc(money(T.total))}</strong><small class="ge-delta">${pct(T.pct)} de ${esc(money(T.bruto))} vendidos em ${T.n} ${T.n === 1 ? 'venda' : 'vendas'}. Líquido ${esc(money(T.liquido))}.</small></div>
      ${totOutras ? `<div class="ge-tile"><span>Outras cobranças</span><strong>${esc(money(totOutras))}</strong><small class="ge-delta neutro">saques, gateway e antecipação</small></div>` : ''}
    </div>
    ${cartao('Por canal', resumo, { sub: 'Toque num canal ou numa taxa para ver as vendas dele. Pelo mês da venda: o dinheiro pode cair depois (o Fluxo e a DRE contam no dia em que cai).' })}
    ${cartao(`Vendas de ${mesNome(ym).toLowerCase()}`, `${filtroTxt}${lista}${semDet ? `<p class="ge-nota">${semDet} ${semDet === 1 ? 'venda ainda está' : 'vendas ainda estão'} sem o detalhe das taxas: ele chega na próxima coleta.</p>` : ''}`, { sub: 'Toque numa venda para ver cada taxa, quando o dinheiro cai e o lançamento no Fluxo.' })}
    ${quadroOutras}`;
}
