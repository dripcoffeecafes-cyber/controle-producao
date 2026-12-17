// Marketing (Fase 1; Adriano, 17/12/2026: "Aprovo tudo"): a área que transforma os dados do ERP em ação de marketing,
// com os dois segmentos separados. Blooming Club: saúde do Clube, fila do dia (régua de relacionamento) e clientes da
// loja que podem virar assinantes. Drip Coffee Label: calendário de datas, recompra das empresas e o resumo da Drip.
// Só leitura: usa os dados já ligados do painel (painel.dados()). Nada é gravado no banco nem nas fontes; o botão do
// WhatsApp só abre a conversa com a mensagem escrita, e quem envia é a pessoa. "Feito" fica guardado neste aparelho.
// O sistema não sugere preço, desconto nem cupom.
import * as U from './gestao-ui.js';
import * as K from './marketing-modelo.js';
import { real, realInteiro } from './graficos.js';
import { NOME_CANAL, nomeMes } from './vendas-modelo.js';

const { esc } = U;
const LS_FEITO = 'cp_marketing_feito';
const pct = x => (x == null ? '–' : `${(x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const mesesTxt = x => (x == null ? '–' : `${x.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${x >= 1 && x < 2 ? 'mês' : 'meses'}`);
const qtd = (n, um, varios) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;

export function criarMarketing(ctx) {
  // ctx: { pode, dados: () => painel.dados(), estadoDados, abrirCliente: id => void, abrirAssinatura: sid => void,
  //        abrirVendasDe: (ids, rotulo) => void, toast, hoje?: () => 'AAAA-MM-DD' }
  const area = document.querySelector('#areaMarketing');
  const hoje = () => (ctx.hoje ? ctx.hoje() : new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10));
  const S = { seg: 'clube', momento: '', segmento: 'candidatos', feitos: false, limRfm: 50 };
  try { S.seg = localStorage.getItem('cp_marketing_seg') === 'drip' ? 'drip' : 'clube'; } catch {}

  // ---------- "feito" (neste aparelho) ----------
  const lerFeitos = () => { try { return JSON.parse(localStorage.getItem(LS_FEITO) || '{}') || {}; } catch { return {}; } };
  function marcar(chave) {
    const f = lerFeitos(), lim = K.somaDias(hoje(), -120);
    if (f[chave]) delete f[chave]; else f[chave] = hoje();
    for (const [k, d] of Object.entries(f)) if (d < lim) delete f[k];
    try { localStorage.setItem(LS_FEITO, JSON.stringify(f)); } catch {}
  }

  const cartao = (titulo, corpo, { sub = '', acao = '', id = '' } = {}) => `
    <section class="ge-cartao"${id ? ` id="${id}"` : ''}><header><div><h3>${esc(titulo)}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${acao}</header>${corpo}</section>`;
  const tile = (rot, val, nota = '') => `<div class="ge-tile"><span>${esc(rot)}</span><strong>${val}</strong>${nota ? `<small class="ge-delta neutro">${nota}</small>` : ''}</div>`;
  const acoes = (x, { cliente = '', sid = '' } = {}) => {
    const feito = Boolean(lerFeitos()[x.chave]);
    return `<div class="mk-acoes">
      ${x.whats ? `<a class="btn btn-primary" href="${esc(K.linkWhats(x.whats, x.texto))}" target="_blank" rel="noopener" data-mk-whats="${esc(x.chave)}">WhatsApp</a>` : '<span class="mk-sem">sem telefone na Betalabs</span>'}
      <button type="button" class="btn" data-mk-copiar="${esc(x.texto)}">Copiar mensagem</button>
      ${cliente ? `<button type="button" class="btn" data-mk-cliente="${esc(cliente)}">Cliente</button>` : ''}
      ${sid ? `<button type="button" class="btn" data-mk-assinatura="${esc(sid)}">Assinatura</button>` : ''}
      ${x.chave ? `<button type="button" class="btn${feito ? ' mk-feito' : ''}" data-mk-feito="${esc(x.chave)}" aria-pressed="${feito}">${feito ? '✓ Feito' : 'Feito'}</button>` : ''}
    </div>`;
  };
  const item = (titulo, sub, x, op) => `<li class="mk-item${lerFeitos()[x.chave] ? ' mk-item-feito' : ''}">
      <div class="mk-quem"><b>${esc(titulo)}</b><small>${sub}</small>
      <details class="mk-msg"><summary>Ver mensagem</summary><p>${esc(x.texto)}</p></details></div>${acoes(x, op)}</li>`;

  // ---------- Blooming Club ----------
  function htmlClube(D, h) {
    const lista = D.assinaturas || [];
    const s = K.saudeClube(lista, h);
    const fila = K.filaClube(lista, D.porId || new Map(), h, { perigoso: s.perigoso });
    const feitos = lerFeitos();
    const pendentes = fila.filter(x => !feitos[x.chave]);
    const mostrar = fila.filter(x => (!S.momento || x.momento === S.momento) && (S.feitos || !feitos[x.chave]));
    const porMomento = K.MOMENTOS.map(m => ({ ...m, qtd: pendentes.filter(x => x.momento === m.id).length })).filter(m => m.qtd || S.momento === m.id);
    const maxFaixa = Math.max(1, ...s.faixas.map(f => f.qtd));
    const rfm = K.rfmLoja(D.clientes || [], h);
    const contSeg = Object.fromEntries(K.SEGMENTOS.map(x => [x.id, rfm.filter(r => r.segmento === x.id).length]));
    const candidatos = rfm.filter(r => r.candidato);
    const rfmLista = (S.segmento === 'candidatos' ? candidatos : rfm.filter(r => r.segmento === S.segmento));
    return `
      <div class="ge-grade ge-topo">
        ${tile('Assinaturas ativas', s.ativas.toLocaleString('pt-BR'), qtd(s.pausadas, 'pausada', 'pausadas'))}
        ${tile(`Novas em ${nomeMes(h.slice(0, 7))}`, s.novasMes.toLocaleString('pt-BR'), `${s.canceladasMes} canceladas no mês`)}
        ${tile('Cancelamento ao mês', esc(pct(s.churn3m)), 'média dos últimos 3 meses fechados')}
        ${tile('Tempo médio de vida', esc(mesesTxt(s.vida)), s.saidas ? `ciclos pagos de quem já saiu (${s.saidas})` : 'ninguém saiu ainda')}
        ${tile('LTV (valor do assinante)', s.ltv != null ? esc(realInteiro(s.ltv)) : '–', `ticket ${esc(realInteiro(s.ticket))} × tempo de vida`)}
        ${tile('CAC (custo por assinante)', '–', 'entra com o Meta Ads (Fase 2)')}
      </div>
      ${cartao('Fila do dia', `
        <div class="mk-chips" role="toolbar" aria-label="Momento">
          <button type="button" class="mk-chip" aria-pressed="${!S.momento}" data-mk-momento="">Todos <b>${pendentes.length}</b></button>
          ${porMomento.map(m => `<button type="button" class="mk-chip" aria-pressed="${S.momento === m.id}" data-mk-momento="${m.id}" title="${esc(m.quando)}">${esc(m.nome)} <b>${m.qtd}</b></button>`).join('')}
          <label class="mk-check"><input type="checkbox" data-mk-verfeitos ${S.feitos ? 'checked' : ''}> mostrar os feitos</label>
        </div>
        ${mostrar.length ? `<ul class="mk-lista">${mostrar.map(x => item(x.nome, `${esc(K.NOME_MOMENTO[x.momento])} · ${esc(x.detalhe)}${x.plano ? ` · ${esc(x.plano)}` : ''}`, x, { cliente: x.cliente, sid: x.sid })).join('')}</ul>`
          : `<p class="ge-vazio">${fila.length ? 'Tudo feito por hoje.' : 'Ninguém num momento da régua hoje.'}</p>`}
        <p class="ge-nota">O botão WhatsApp abre a conversa com a mensagem escrita: revise e envie. Nada sai sozinho do sistema. "Feito" fica guardado neste aparelho.</p>`,
        { sub: `${qtd(pendentes.length, 'pessoa para falar', 'pessoas para falar')}. Cada momento da régua de relacionamento, com a mensagem pronta (sem preço nem desconto).` })}
      <div class="ge-grade ge-2-1">
        ${cartao('Em que ciclo as pessoas saem', `<ul class="mk-barras">${s.faixas.map(f => `<li${s.perigoso && f.id === String(s.perigoso) ? ' class="mk-perigo"' : ''}><span>${esc(f.nome)}</span><i style="--w:${Math.round((f.qtd / maxFaixa) * 100)}%"></i><b>${f.qtd}</b></li>`).join('')}</ul>
          <p class="ge-nota">${s.perigoso ? `O <b>${s.perigoso}º ciclo</b> é o mês perigoso: a fila do dia avisa quem está chegando nele, antes da cobrança.` : 'Ainda não há saídas suficientes para achar o mês perigoso.'}</p>`,
          { sub: 'Quantos ciclos pagos quem cancelou chegou a ter.' })}
        ${cartao('LTV por plano', s.porPlano.length ? `<div class="ge-tabela-caixa"><table class="ge-tabela mk-tab"><thead><tr><th>Plano</th><th class="num">Ativas</th><th class="num">Ticket</th><th class="num">Vida</th><th class="num">LTV</th></tr></thead><tbody>
          ${s.porPlano.map(p => `<tr><td>${esc(p.nome)}</td><td class="num">${p.ativas}</td><td class="num">${esc(realInteiro(p.ticket))}</td><td class="num">${esc(mesesTxt(p.vida))}${p.vidaPropria ? '' : '*'}</td><td class="num">${p.ltv != null ? esc(realInteiro(p.ltv)) : '–'}</td></tr>`).join('')}
          </tbody></table></div><p class="ge-nota">* plano com menos de 3 saídas usa o tempo de vida geral. Valores dos planos como estão na Betalabs.</p>` : '<p class="ge-vazio">Sem assinaturas ativas.</p>',
          { sub: 'Quanto cada assinante deixa, em média, enquanto fica.' })}
      </div>
      ${cartao('Clientes da loja que podem virar assinantes', `
        <div class="mk-chips" role="toolbar" aria-label="Grupo">
          <button type="button" class="mk-chip" aria-pressed="${S.segmento === 'candidatos'}" data-mk-seg="candidatos" title="2 ou mais compras e a última há até 180 dias">Melhores para o Clube <b>${candidatos.length}</b></button>
          ${K.SEGMENTOS.map(x => `<button type="button" class="mk-chip" aria-pressed="${S.segmento === x.id}" data-mk-seg="${x.id}" title="${esc(x.dica)}">${esc(x.nome)} <b>${contSeg[x.id]}</b></button>`).join('')}
        </div>
        ${rfmLista.length ? `<ul class="mk-lista">${rfmLista.slice(0, S.limRfm).map(r => item(r.nome, `${esc(K.NOME_SEGMENTO[r.segmento])} · ${qtd(r.pedidos, 'compra', 'compras')} · ${esc(realInteiro(r.valor))} · última há ${r.dias} dias${r.exClube ? ' · já foi do Clube' : ''}${r.cidade ? ` · ${esc(r.cidade)}${r.uf ? `/${esc(r.uf)}` : ''}` : ''}`, { ...r, chave: `convite|${r.id}` }, { cliente: r.id })).join('')}</ul>
          ${rfmLista.length > S.limRfm ? `<p class="ge-nota"><button type="button" class="ge-link" data-mk-mais>Mostrar mais ${Math.min(50, rfmLista.length - S.limRfm)} →</button></p>` : ''}` : '<p class="ge-vazio">Ninguém neste grupo.</p>'}
        <p class="ge-nota">RFM: nota pela última compra (até 60 dias = 5 … mais de um ano = 1) e pelo número de compras da loja (fora do Clube). Quem tem assinatura viva não entra.</p>`,
        { sub: 'Clientes da Betalabs sem assinatura, pelos grupos de compra.', acao: '<div class="ge-acoes-cartao"><button type="button" class="btn" data-mk-csv="rfm">Baixar CSV</button></div>' })}`;
  }

  // ---------- Drip Coffee Label ----------
  function htmlDrip(D, h) {
    const vendas = (D.vendas || []).filter(v => K.marcaDaVenda(v) === 'drip');
    const r = K.resumoDrip(vendas, h);
    const cal = K.calendario(h, vendas);
    const rec = K.recompraDrip(vendas, D.porId || new Map(), h);
    const max = Math.max(1, ...r.porMes.map(m => m.valor));
    const sit = { agora: ['Divulgar agora', 'mk-st-agora'], logo: ['Começa em breve', 'mk-st-logo'], depois: ['Depois', 'mk-st-depois'] };
    return `
      <div class="ge-grade ge-topo">
        ${tile('Vendas da Drip em 12 meses', esc(realInteiro(r.valor)), qtd(r.pedidos, 'pedido', 'pedidos'))}
        ${tile('Clientes com nome', r.clientes.toLocaleString('pt-BR'), 'empresas e pessoas, nos 12 meses')}
        ${tile('Ticket médio', r.pedidos ? esc(realInteiro(r.valor / r.pedidos)) : '–', 'por pedido')}
        ${tile('Para recomprar', rec.length.toLocaleString('pt-BR'), 'faz um ano nos próximos 60 dias')}
        ${tile('Custo por contato', '–', 'entra com o Meta Ads (Fase 2)')}
      </div>
      ${cartao('Calendário de datas', `<ul class="mk-lista">${cal.map(d => `<li class="mk-item">
          <div class="mk-quem"><b>${esc(d.nome)} · ${esc(U.dataBR(d.data))}</b><small><span class="mk-st ${sit[d.situacao][1]}">${sit[d.situacao][0]}</span> divulgar a partir de ${esc(U.dataBR(d.inicio))} · faltam ${d.faltam} dias · ${esc(d.publico)}</small></div>
          <div class="mk-acoes">${d.anoPassado.pedidos ? `<button type="button" class="btn" data-mk-vendas="${esc(d.anoPassado.ids.join(','))}" data-mk-rotulo="${esc(`Drip: ${d.nome} do ano passado`)}">Ano passado: ${qtd(d.anoPassado.pedidos, 'pedido', 'pedidos')} · ${esc(realInteiro(d.anoPassado.valor))}</button>` : '<span class="mk-sem">sem vendas na mesma janela do ano passado</span>'}</div></li>`).join('')}</ul>
        <p class="ge-nota">Personalizado precisa de arte, aprovação e produção: a divulgação abre 45 dias antes (Natal e fim de ano corporativo, 60).</p>`,
        { sub: 'As janelas dos próximos 12 meses e quando começar a divulgar.' })}
      ${cartao('Recompra das empresas', rec.length ? `<ul class="mk-lista">${rec.map(x => item(x.nome, `comprou em ${esc(U.dataBR(x.data))}${x.ocasiao ? ` (${esc(x.ocasiao)})` : ''} · ${esc(realInteiro(x.valor))} · ${x.faltam >= 0 ? `faz um ano em ${x.faltam} dias` : `fez um ano há ${-x.faltam} dias`}${x.itens ? ` · ${esc(x.itens)}` : ''}`, x, { cliente: x.cliente })).join('')}</ul>`
        : '<p class="ge-vazio">Ninguém fazendo um ano de compra nos próximos 60 dias.</p>',
        { sub: 'Quem comprou há quase um ano e ainda não comprou de novo. É a venda mais fácil: o cliente já conhece e já aprovou a arte.' })}
      <div class="ge-grade ge-2-1">
        ${cartao('Drip mês a mês', `<ul class="mk-barras">${r.porMes.map(m => `<li><span>${esc(nomeMes(m.mes, true))}</span><i style="--w:${Math.round((m.valor / max) * 100)}%"></i><b>${esc(realInteiro(m.valor))}</b></li>`).join('')}</ul>`, { sub: 'Valor vendido por mês, últimos 12 meses.' })}
        ${cartao('Por canal', r.canais.length ? `<ul class="ge-lista-canais">${r.canais.map(c => `<li><span>${esc(NOME_CANAL[c.canal] || c.canal)}</span><small>${qtd(c.pedidos, 'pedido', 'pedidos')}</small><b>${esc(realInteiro(c.valor))}</b></li>`).join('')}</ul>` : '<p class="ge-vazio">Sem vendas da Drip nos 12 meses.</p>', { sub: 'Onde a Drip vendeu nos 12 meses.' })}
      </div>
      <p class="ge-rodape">Como separamos a Drip: venda direta lançada na empresa Drip Coffee Label, ou item com "personalizado", "logo" ou "label" no nome. O resto é da Blooming. Vendas do Mercado Livre não trazem o nome do comprador, por isso não entram na recompra.</p>`;
  }

  function render() {
    if (!area || area.hidden) return;
    const pagina = x => `<div class="ge-pagina">${x}</div>`;
    if (!ctx.pode()) { area.innerHTML = pagina(U.estado('semAcesso')); return; }
    const est = ctx.estadoDados();
    if (est.erro) { area.innerHTML = pagina(U.estado('erro', 'Não foi possível carregar os dados agora. Verifique a internet; os dados voltam sozinhos.')); return; }
    const D = ctx.dados();
    if (est.carregando || !D) { if (!area.querySelector('.ge-pagina')) area.innerHTML = pagina(U.estado('carregando', 'Lendo clientes, vendas e assinaturas.')); return; }
    const h = hoje(), rolagem = window.scrollY;
    area.innerHTML = pagina(`
      <div class="ge-filtros" role="toolbar" aria-label="Segmento">
        <div class="ge-segmento" role="radiogroup" aria-label="Segmento">
          <button type="button" role="radio" aria-checked="${S.seg === 'clube'}" data-mk-aba="clube">Blooming Club</button>
          <button type="button" role="radio" aria-checked="${S.seg === 'drip'}" data-mk-aba="drip">Drip Coffee Label</button>
        </div>
      </div>
      ${S.seg === 'drip' ? htmlDrip(D, h) : htmlClube(D, h)}`);
    ligar(D, h);
    window.scrollTo(0, rolagem);
  }

  function ligar(D, h) {
    const todos = sel => area.querySelectorAll(sel);
    todos('[data-mk-aba]').forEach(b => b.addEventListener('click', () => { S.seg = b.dataset.mkAba; try { localStorage.setItem('cp_marketing_seg', S.seg); } catch {} render(); }));
    todos('[data-mk-momento]').forEach(b => b.addEventListener('click', () => { S.momento = b.dataset.mkMomento; render(); }));
    todos('[data-mk-seg]').forEach(b => b.addEventListener('click', () => { S.segmento = b.dataset.mkSeg; S.limRfm = 50; render(); }));
    area.querySelector('[data-mk-verfeitos]')?.addEventListener('change', e => { S.feitos = e.target.checked; render(); });
    area.querySelector('[data-mk-mais]')?.addEventListener('click', () => { S.limRfm += 50; render(); });
    todos('[data-mk-feito]').forEach(b => b.addEventListener('click', () => { marcar(b.dataset.mkFeito); render(); }));
    todos('[data-mk-cliente]').forEach(b => b.addEventListener('click', () => ctx.abrirCliente?.(b.dataset.mkCliente)));
    todos('[data-mk-assinatura]').forEach(b => b.addEventListener('click', () => ctx.abrirAssinatura?.(b.dataset.mkAssinatura)));
    todos('[data-mk-vendas]').forEach(b => b.addEventListener('click', () => ctx.abrirVendasDe?.(b.dataset.mkVendas.split(',').filter(Boolean), b.dataset.mkRotulo)));
    todos('[data-mk-copiar]').forEach(b => b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.mkCopiar); ctx.toast?.('Mensagem copiada.'); } catch { ctx.toast?.('Não deu para copiar neste aparelho.'); }
    }));
    area.querySelector('[data-mk-csv="rfm"]')?.addEventListener('click', () => {
      const cols = [
        { id: 'nome', nome: 'Cliente', tipo: 'texto', valor: r => r.nome }, { id: 'seg', nome: 'Grupo', tipo: 'texto', valor: r => K.NOME_SEGMENTO[r.segmento] },
        { id: 'cand', nome: 'Melhor para o Clube', tipo: 'texto', valor: r => (r.candidato ? 'sim' : '') }, { id: 'ped', nome: 'Compras', tipo: 'numero', valor: r => r.pedidos },
        { id: 'val', nome: 'Total', tipo: 'moeda', valor: r => r.valor }, { id: 'ult', nome: 'Última compra', tipo: 'data', valor: r => r.ultima },
        { id: 'r', nome: 'Nota R', tipo: 'numero', valor: r => r.r }, { id: 'f', nome: 'Nota F', tipo: 'numero', valor: r => r.f },
        { id: 'whats', nome: 'WhatsApp', tipo: 'texto', valor: r => r.whats }, { id: 'cid', nome: 'Cidade', tipo: 'texto', valor: r => [r.cidade, r.uf].filter(Boolean).join('/') },
      ];
      U.baixar(`marketing-rfm-${h}.csv`, U.csv(cols, K.rfmLoja(D.clientes || [], h)));
    });
  }

  return { render };
}
