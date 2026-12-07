// Assinaturas: a gestão do Clube numa tela só. Situação de cada assinatura, receita recorrente, novas e
// cancelamentos por mês, churn, retenção por safra, planos, formas de pagamento, próximas cobranças, falhas de
// cobrança e motivos de cancelamento, com a lista filtrável e a ficha de cada assinatura.
// Usa os mesmos dados já ligados do painel (painel.dados(): assinaturas e pedidos da Betalabs, vendas do Clube já
// juntadas com o Pagar.me). Só leitura: nada é gravado aqui e nada é alterado na Betalabs. Valores dos planos só
// aparecem como estão na Betalabs; o app não mexe em preço nenhum.
import * as M from './vendas-modelo.js';
import * as U from './gestao-ui.js';
import * as A from './assinaturas-modelo.js';
import { colunas, legenda, segmentada, real, realInteiro, realCompacto } from './graficos.js';

const { esc } = U;
const pctTxt = x => (x == null ? '–' : `${(x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const mesesTxt = x => (x == null ? '–' : `${x.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${x >= 1 && x < 2 ? 'mês' : 'meses'}`);
const SITUACOES = [
  { v: 'atraso', t: 'Em atraso' }, { v: 'falha', t: 'Com falha de cobrança (90 dias)' }, { v: 'pediu', t: 'Pediu cancelamento' },
  { v: 'cobra7', t: 'Cobrança nos próximos 7 dias' }, { v: 'pausa', t: 'Já pausou alguma vez' },
];

export function criarAssinaturas(ctx) {
  // ctx: { pode: () => boolean, dados: () => { assinaturas, vendas, porId } | null, estadoDados: () => { carregando, erro },
  //        abrirCliente: (id, op) => void, abrirVenda: id => void, hoje?: () => 'AAAA-MM-DD' }
  const hoje = () => (ctx.hoje ? ctx.hoje() : M.hojeISO());
  const area = document.querySelector('#areaAssinaturas');
  const S = { F: null, ord: { col: 'inicio', dir: 'desc' }, lim: 100, sel: '' };
  const def = lista => {
    const ops = campo => A.distribuicao(lista.map(a => ({ ...a, viva: true })), campo).map(x => ({ v: x.nome, t: x.nome }));
    return [
      { campo: 'busca', rotulo: 'Busca', tipo: 'busca', dica: 'Cliente, plano ou nº da assinatura', de: a => [a.cliente?.nome, a.nomePlano, a.id, a.cancelamento?.motivo].join(' ') },
      { campo: 'status', rotulo: 'Status', tipo: 'opcoes', de: a => a.status || '', opcoes: A.ORDEM_STATUS.map(s => ({ v: s, t: A.nomeStatus(s) })) },
      { campo: 'situacao', rotulo: 'Situação', tipo: 'opcoes', de: situacoes, opcoes: SITUACOES },
      { campo: 'plano', rotulo: 'Plano', tipo: 'opcoes', de: a => a.nomePlano, opcoes: ops('nomePlano') },
      { campo: 'pagamento', rotulo: 'Pagamento', tipo: 'opcoes', de: a => a.pagamentoNome, opcoes: ops('pagamentoNome') },
      { campo: 'canal', rotulo: 'Origem', tipo: 'opcoes', de: a => a.canalNome, opcoes: ops('canalNome') },
      { campo: 'safra', rotulo: 'Começou em', tipo: 'opcoes', semLista: true, de: a => (a.inicio || '').slice(0, 7), opcoes: (S.F?.safra || []).map(m => ({ v: m, t: M.nomeMes(m, true) })) },
      { campo: 'motivo', rotulo: 'Motivo', tipo: 'opcoes', semLista: true, de: motivoDe, opcoes: (S.F?.motivo || []).map(m => ({ v: m, t: m })) },
      { campo: 'valor', rotulo: 'Valor/mês R$', tipo: 'faixa', de: a => a.valorMes || 0 },
    ];
  };
  const motivoDe = a => (a.fimEm || a.pediuCancelamento ? (String(a.cancelamento?.motivo || '').trim() || 'Sem motivo informado') : '');
  function situacoes(a) {
    const h = hoje(), em7 = new Date(`${h}T12:00:00Z`); em7.setUTCDate(em7.getUTCDate() + 7);
    const desde = new Date(`${h}T12:00:00Z`); desde.setUTCDate(desde.getUTCDate() - 90);
    const ate7 = em7.toISOString().slice(0, 10), d90 = desde.toISOString().slice(0, 10);
    return [
      a.status === 'overdue' ? 'atraso' : '',
      a.falhas.some(f => f.data >= d90) ? 'falha' : '',
      a.pediuCancelamento && a.viva ? 'pediu' : '',
      a.proxima && a.proxima.data <= ate7 ? 'cobra7' : '',
      (a.pausas || []).length ? 'pausa' : '',
    ].filter(Boolean);
  }

  // ---------- dados ----------
  let cache = null;
  function base() {
    const D = ctx.dados();
    if (!D) return null;
    const chave = `${D.chave}|${hoje()}`;
    if (cache?.chave === chave) return cache;
    const lista = D.assinaturas || [];
    const meses = A.mesesAte(hoje(), 12);
    cache = { chave, D, lista, meses, pm: A.porMes(lista, meses), r: A.resumo(lista, hoje()), vm: M.porMes(D.vendas || [], meses) };
    return cache;
  }

  // ---------- pedaços ----------
  const tile = (rot, val, extra = '', alvo = '') => alvo
    ? `<button type="button" class="ge-tile ge-clicavel" data-situacao="${esc(alvo)}" title="Ver na lista"><span>${esc(rot)}</span><strong>${val}</strong>${extra}</button>`
    : `<div class="ge-tile"><span>${esc(rot)}</span><strong>${val}</strong>${extra}</div>`;
  const nota = t => `<small class="ge-delta neutro">${t}</small>`;
  const cartao = (titulo, corpo, { sub = '', acao = '', classe = '', id = '' } = {}) => `
    <section class="ge-cartao ${classe}"${id ? ` id="${id}"` : ''}><header><div><h3>${esc(titulo)}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${acao}</header>${corpo}</section>`;
  const selo = s => `<span class="ge-st ge-st-${esc(s || 'nada')}">${esc(A.nomeStatus(s))}</span>`;
  const clique = (campo, valor, conteudo) => `<li><button type="button" class="ge-li-filtro${(S.F[campo] || []).includes(valor) ? ' ativo' : ''}" data-filtro="${esc(campo)}" data-valor="${esc(valor)}">${conteudo}</button></li>`;
  const mini = (linhas, vazio) => (linhas.length ? `<div class="ge-tabela-caixa"><table class="ge-tabela ge-tabela-clique"><tbody>${linhas.join('')}</tbody></table></div>` : `<p class="ge-vazio">${esc(vazio)}</p>`);

  function colunasLista() {
    return [
      { id: 'cliente', nome: 'Cliente', tipo: 'texto', valor: a => a.cliente?.nome || 'Sem cliente' },
      { id: 'status', nome: 'Status', tipo: 'texto', valor: a => A.nomeStatus(a.status), html: a => selo(a.status), filtro: a => ({ campo: 'status', valor: a.status || '' }) },
      { id: 'plano', nome: 'Plano', tipo: 'texto', valor: a => a.nomePlano, filtro: a => ({ campo: 'plano', valor: a.nomePlano }) },
      { id: 'pagamento', nome: 'Pagamento', tipo: 'texto', valor: a => a.pagamentoNome, filtro: a => ({ campo: 'pagamento', valor: a.pagamentoNome }) },
      { id: 'valor', nome: 'Valor/mês', tipo: 'moeda', valor: a => a.valorMes },
      { id: 'inicio', nome: 'Começou', tipo: 'data', valor: a => a.inicio },
      { id: 'meses', nome: 'Meses', tipo: 'numero', valor: a => (a.meses == null ? null : Math.round(a.meses * 10) / 10) },
      { id: 'pagos', nome: 'Ciclos pagos', tipo: 'numero', valor: a => a.pagos },
      { id: 'recebido', nome: 'Recebido', tipo: 'moeda', valor: a => a.recebido },
      { id: 'proxima', nome: 'Próxima cobrança', tipo: 'data', valor: a => a.proxima?.data || '' },
      { id: 'fim', nome: 'Terminou', tipo: 'data', valor: a => a.fimEm },
    ];
  }

  function html() {
    const B = base();
    const { lista, meses, pm, r } = B;
    const h = hoje();
    if (!lista.length) return `${U.estado('vazio', 'Nenhuma assinatura lida da Betalabs ainda. Elas aparecem aqui depois da próxima coleta.')}`;
    const def0 = def(lista);
    const filtrada = U.aplicar(lista, def0, S.F);
    const mesAtual = pm.at(-1), mesAnt = pm.at(-2);
    const plano = A.distribuicao(lista, 'nomePlano'), pag = A.distribuicao(lista, 'pagamentoNome'), orig = A.distribuicao(lista, 'canalNome');
    const prox = A.proximas(lista, h, 30), fal = A.falhas(lista, h, 90), mot = A.motivos(lista), saf = A.safras(lista, h, 12);
    const totalProx = prox.reduce((s, p) => s + (p.valor || 0), 0);
    const partes = A.ORDEM_STATUS.filter(s => r.porStatus[s]).map(s => ({ id: `st-${s}`, nome: A.nomeStatus(s), valor: r.porStatus[s] }));
    const qtdTxt = n => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'assinatura' : 'assinaturas'}`;
    const linhaSub = (a, extra) => `<tr data-sub="${esc(a.id)}" tabindex="0"><td>${esc(a.cliente?.nome || 'Sem cliente')}<small class="ge-sub">${esc(a.nomePlano)}</small></td>${extra}</tr>`;
    return `
      <div class="ge-grade ge-topo">
        <div class="ge-hero"><span>Receita recorrente por mês</span><strong>${esc(real(r.mrr))}</strong><small class="ge-delta neutro">soma do valor do plano das ${r.porStatus.active + r.porStatus.overdue} assinaturas ativas e em atraso, já com desconto${r.semValor ? `; ${r.semValor} sem valor na Betalabs` : ''}</small></div>
        ${tile('Assinaturas ativas', r.ativas.toLocaleString('pt-BR'), nota(`${r.vivas} vivas contando pausadas e em atraso`), '')}
        ${tile('Ticket médio', esc(realInteiro(r.ticket)), nota('por assinatura cobrada, por mês'))}
        ${tile(`Cancelamento em ${M.nomeMes(mesAtual.mes)}`, pctTxt(mesAtual.churn), nota(`${mesAtual.canceladas} canceladas · ${mesAnt ? `${pctTxt(mesAnt.churn)} em ${esc(M.nomeMes(mesAnt.mes))}` : ''}`))}
        ${tile('Em atraso', (r.porStatus.overdue || 0).toLocaleString('pt-BR'), nota(`${fal.length} ${fal.length === 1 ? 'falha' : 'falhas'} de cobrança em 90 dias`), 'atraso')}
        ${tile('Pediram cancelamento', r.pediram.toLocaleString('pt-BR'), nota('ainda vivas, com pedido aberto'), 'pediu')}
      </div>
      ${cartao('Situação de todas as assinaturas', `${segmentada(partes, { formato: v => qtdTxt(v) })}
        <ul class="ge-lista-canais ge-lista-clique ge-lista-st">${A.ORDEM_STATUS.filter(s => r.porStatus[s]).map(s => clique('status', s, `<i class="g-chave g-s-st-${s}"></i><span>${esc(A.nomeStatus(s))}</span><b>${r.porStatus[s].toLocaleString('pt-BR')}</b>`)).join('')}</ul>`,
        { sub: `${qtdTxt(r.total)} na Betalabs. Toque num status para filtrar a lista.` })}
      <div class="ge-grade ge-2-1">
        ${cartao('Novas e canceladas, mês a mês', `<div class="ge-g" data-g="movimento"></div>${legenda([{ id: 'clube', nome: 'Novas' }, { id: 'st-inactive', nome: 'Canceladas' }])}`, { sub: 'Últimos 12 meses. Cancelada conta no mês em que terminou.' })}
        ${cartao('Tempo de vida', `<div class="ge-mini ge-mini-2"><div><strong>${esc(mesesTxt(r.vidaEncerradas))}</strong><span>média de quem já cancelou</span></div><div><strong>${esc(mesesTxt(r.vidaVivas))}</strong><span>média de quem está com a assinatura</span></div></div>
          <p class="ge-nota">Churn médio dos últimos 3 meses: <b>${esc(pctTxt(media(pm.slice(-3).map(x => x.churn))))}</b> ao mês.</p>`, { sub: 'Do começo até o fim (ou até hoje).' })}
      </div>
      <div class="ge-grade ge-2-1">
        ${cartao('Assinaturas vivas no fim de cada mês', `<div class="ge-g" data-g="vivas"></div>`, { sub: 'Ativas, pausadas e em atraso. O mês atual conta até hoje.' })}
        ${cartao('Recebido do Clube', `<div class="ge-g" data-g="recebido"></div>`, { sub: 'Vendas pagas do Clube por mês (Pagar.me com a Betalabs, sem contar duas vezes).' })}
      </div>
      <div class="ge-grade ge-3">
        ${cartao('Por plano', plano.length ? `<ul class="ge-lista-canais ge-lista-clique">${plano.map(x => clique('plano', x.nome, `<span>${esc(x.nome)}</span><small>${x.qtd} viva${x.qtd === 1 ? '' : 's'}</small><b>${esc(realInteiro(x.valor))}</b>`)).join('')}</ul>` : '<p class="ge-vazio">Sem assinaturas vivas.</p>', { sub: 'Vivas e receita por mês. Toque para filtrar.' })}
        ${cartao('Por forma de pagamento', pag.length ? `<ul class="ge-lista-canais ge-lista-clique">${pag.map(x => clique('pagamento', x.nome, `<span>${esc(x.nome)}</span><small>${x.qtd} viva${x.qtd === 1 ? '' : 's'}</small><b>${esc(realInteiro(x.valor))}</b>`)).join('')}</ul>` : '<p class="ge-vazio">Sem assinaturas vivas.</p>', { sub: 'Toque para filtrar.' })}
        ${cartao('Por origem', orig.length ? `<ul class="ge-lista-canais ge-lista-clique">${orig.map(x => clique('canal', x.nome, `<span>${esc(x.nome)}</span><small>${x.qtd} viva${x.qtd === 1 ? '' : 's'}</small><b>${esc(realInteiro(x.valor))}</b>`)).join('')}</ul>` : '<p class="ge-vazio">Sem assinaturas vivas.</p>', { sub: 'Onde a assinatura foi feita. Toque para filtrar.' })}
      </div>
      <div class="ge-grade ge-2">
        ${cartao('Próximas cobranças', mini(prox.slice(0, 12).map(p => linhaSub(p.a, `<td class="num">${esc(U.dataBR(p.data))}${p.estimada ? '<small class="ge-sub">pelo dia do plano</small>' : ''}</td><td class="num">${p.valor != null ? esc(realInteiro(p.valor)) : '–'}</td>`)), 'Nenhuma cobrança nos próximos 30 dias.'),
          { sub: `Próximos 30 dias: ${prox.length} ${prox.length === 1 ? 'cobrança' : 'cobranças'}, cerca de ${esc(realInteiro(totalProx))}.${prox.length > 12 ? ' As 12 primeiras; o resto está na lista.' : ''}`, acao: prox.length ? '<button type="button" class="ge-link" data-situacao="cobra7">Ver as dos próximos 7 dias →</button>' : '' })}
        ${cartao('Falhas de cobrança', mini(fal.slice(0, 12).map(f => linhaSub(f.a, `<td>${esc(f.motivo)}</td><td class="num">${esc(U.dataBR(f.data))}</td><td class="num">${f.valor ? esc(realInteiro(f.valor)) : '–'}</td>`)), 'Nenhuma falha de cobrança nos últimos 90 dias.'),
          { sub: 'Últimos 90 dias: cobrança vencida sem pagamento ou pedido do ciclo negado ou estornado.', acao: fal.length ? '<button type="button" class="ge-link" data-situacao="falha">Ver na lista →</button>' : '' })}
      </div>
      <div class="ge-grade ge-2-1">
        ${cartao('Retenção por safra', saf.length ? tabelaSafras(saf) : '<p class="ge-vazio">Sem assinaturas novas nos últimos 12 meses.</p>', { sub: 'De quem começou em cada mês, quantos % ainda estavam com a assinatura depois de 1, 2, 3, 6 e 12 meses. Toque no mês para ver essas assinaturas.' })}
        ${cartao('Motivos de cancelamento', mot.length ? `<ul class="ge-lista-canais ge-lista-clique">${mot.map(x => clique('motivo', x.nome, `<span>${esc(x.nome)}</span><b>${x.qtd}</b>`)).join('')}</ul>` : '<p class="ge-vazio">Nenhum cancelamento.</p>', { sub: 'Canceladas e pedidos de cancelamento, pelo motivo que a Betalabs guardou. Toque para filtrar.' })}
      </div>
      <section class="ge-cartao" id="listaAssinaturas">
        <header><div><h3>Assinaturas</h3><p>${qtdTxt(filtrada.length)}${filtrada.length !== lista.length ? ` de ${lista.length}` : ''}. Toque numa assinatura para ver tudo dela; toque no status, plano ou pagamento para filtrar.</p></div>
        <div class="ge-acoes-cartao"><button type="button" class="btn" data-csv>Baixar CSV</button></div></header>
        ${U.barraFiltros(def0, S.F, { hoje: h, prefixo: 'a' })}
        ${U.tabela(colunasLista(), filtrada, { ordem: S.ord, limite: S.lim, selecionada: S.sel, vazio: 'Nenhuma assinatura com esses filtros.', totais: filtrada.length ? { valor: filtrada.filter(a => a.status === 'active' || a.status === 'overdue').reduce((s, a) => s + (a.valorMes || 0), 0), recebido: filtrada.reduce((s, a) => s + a.recebido, 0) } : null })}
      </section>
      <p class="ge-rodape">Atualizado ${esc(atualizado(B.D))}. Assinaturas, planos, cobranças e pedidos de cancelamento lidos da Betalabs (só leitura: nada é alterado lá). O valor por mês é o valor do plano na Betalabs menos o desconto da assinatura; o app não muda preço nenhum. A próxima cobrança vem do financeiro da Betalabs; quando ele não traz, é estimada pelo dia de cobrança do plano.</p>`;
  }
  const media = xs => { const v = xs.filter(x => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  function tabelaSafras(saf) {
    const cor = x => (x == null ? '' : ` style="background:color-mix(in srgb, var(--serie-1) ${Math.round(x * 38)}%, transparent)"`);
    return `<div class="ge-tabela-caixa"><table class="ge-tabela ge-safras"><thead><tr><th>Começou</th><th class="num">Novas</th>${A.MARCOS.map(k => `<th class="num">${k} ${k === 1 ? 'mês' : 'meses'}</th>`).join('')}<th class="num">Hoje</th></tr></thead><tbody>
      ${saf.slice().reverse().map(s => `<tr><td><button type="button" class="ge-link" data-filtro-safra="${esc(s.mes)}">${esc(M.nomeMes(s.mes, true))}</button></td><td class="num">${s.comecaram}</td>${A.MARCOS.map(k => `<td class="num"${cor(s.ret[k])}>${s.ret[k] == null ? '' : esc(pctTxt(s.ret[k]))}</td>`).join('')}<td class="num">${s.hoje}</td></tr>`).join('')}
    </tbody></table></div>`;
  }
  function atualizado(D) {
    const t = D?.assinaturasEm || D?.cadastroEm;
    if (!t) return 'na última coleta';
    const d = new Date(t);
    return Number.isNaN(d.getTime()) ? 'na última coleta' : `em ${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  }

  // ---------- gráficos ----------
  function desenhar(el) {
    const w = Math.floor(el.clientWidth);
    const B = base();
    if (!w || !B) return;
    const { meses, pm, vm } = B, alt = w < 520 ? 200 : 230;
    const cats = meses.map(m => ({ rotulo: M.nomeMes(m), dica: M.nomeMes(m, true) }));
    if (el.dataset.g === 'movimento') {
      // lado a lado: novas e canceladas não se somam
      el.innerHTML = colunas({ largura: w, altura: alt, inteiros: true, rotuloTopo: false, ladoALado: true, formato: v => `${v}`, categorias: cats,
        series: [{ id: 'clube', nome: 'Novas', valores: pm.map(x => x.novas) }, { id: 'st-inactive', nome: 'Canceladas', valores: pm.map(x => x.canceladas) }] });
    } else if (el.dataset.g === 'vivas') {
      el.innerHTML = colunas({ largura: w, altura: alt, inteiros: true, formato: v => `${v} vivas`, categorias: cats, destaque: meses.length - 1,
        series: [{ id: 'clube', nome: 'Vivas', valores: pm.map(x => x.noFim) }] });
    } else if (el.dataset.g === 'recebido') {
      el.innerHTML = colunas({ largura: w, altura: alt, categorias: cats, destaque: meses.length - 1, formato: realCompacto,
        series: [{ id: 'clube', nome: 'Clube', valores: vm.map(x => x.clube || 0) }] });
    }
  }
  const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(es => es.forEach(e => desenhar(e.target))) : null;

  // ---------- ficha da assinatura (painel lateral) ----------
  function abrir(id, { voltar = null } = {}) {
    const B = base();
    const a = B?.lista.find(x => String(x.id) === String(id));
    if (!a) return;
    S.sel = String(a.id);
    const h = hoje();
    const cliId = a.cliente?.id != null ? `bl:${a.cliente.id}` : '';
    const temCliente = cliId && B.D.porId?.has(cliId);
    const linhas = (cab, ls, vazio) => (ls.length ? `<div class="ge-tabela-caixa"><table class="ge-tabela"><thead><tr>${cab.map((c, i) => `<th${i ? ' class="num"' : ''}>${esc(c)}</th>`).join('')}</tr></thead><tbody>${ls.join('')}</tbody></table></div>` : `<p class="ge-vazio">${esc(vazio)}</p>`);
    const dl = pares => `<dl class="ge-ficha">${pares.filter(([, v]) => v != null && v !== '').map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
    const corpo = `
      ${voltar ? '<button type="button" class="ge-link ge-voltar" data-voltar>← Voltar</button>' : ''}
      <div class="ge-mini ge-mini-4"><div><strong>${a.valorMes != null ? esc(realInteiro(a.valorMes)) : '–'}</strong><span>por mês</span></div><div><strong>${a.pagos}</strong><span>ciclos pagos</span></div><div><strong>${esc(realInteiro(a.recebido))}</strong><span>recebido</span></div><div><strong>${esc(mesesTxt(a.meses))}</strong><span>de vida</span></div></div>
      ${dl([
        ['Status', selo(a.status)],
        ['Cliente', esc(a.cliente?.nome || 'Sem cliente')],
        ['Plano', esc(a.nomePlano)],
        ['Valor do plano', a.valorPlano != null ? esc(real(a.valorPlano)) : 'não informado na Betalabs'],
        ['Desconto', a.desconto ? esc(real(a.desconto)) : ''],
        ['Frete', a.frete ? esc(real(a.frete)) : ''],
        ['Pagamento', esc(a.pagamentoNome)],
        ['Origem', esc(a.canalNome)],
        ['Começou', esc(U.dataBR(a.inicio))],
        ['Terminou', esc(U.dataBR(a.fimEm))],
        ['Em atraso desde', a.atrasadaDesde && a.viva ? esc(U.dataBR(a.atrasadaDesde)) : ''],
        ['Ciclo atual', a.cicloAtual != null ? `${a.cicloAtual}${a.ciclos ? ` de ${a.ciclos}` : ''}` : ''],
        ['Renova sozinha', a.renovaSozinha == null ? '' : a.renovaSozinha ? 'Sim' : 'Não'],
        ['Próxima cobrança', a.proxima ? `${esc(U.dataBR(a.proxima.data))}${a.proxima.valor != null ? ` · ${esc(real(a.proxima.valor))}` : ''}${a.proxima.estimada ? ' (pelo dia do plano)' : ''}` : ''],
        ['Nº na Betalabs', esc(a.id)],
      ])}
      ${a.cancelamento ? `<h3 class="ge-lado-h">Pedido de cancelamento</h3>${dl([['Motivo', esc(a.cancelamento.motivo || 'Sem motivo informado')], ['Data', esc(U.dataBR(a.cancelamento.data))], ['Situação', esc(a.cancelamento.situacao || '')]])}` : ''}
      ${a.falhas.length ? `<h3 class="ge-lado-h">Falhas de cobrança</h3>${linhas(['O que houve', 'Data', 'Valor'], a.falhas.map(f => `<tr><td>${esc(f.motivo)}</td><td class="num">${esc(U.dataBR(f.data))}</td><td class="num">${f.valor ? esc(realInteiro(f.valor)) : '–'}</td></tr>`), '')}` : ''}
      <h3 class="ge-lado-h">Cobranças</h3>
      ${linhas(['Vencimento', 'Pago em', 'Valor'], (a.cobrancas || []).slice().sort((x, y) => String(y.vencimento).localeCompare(String(x.vencimento))).map(c => `<tr><td>${esc(U.dataBR(c.vencimento))}${!c.pago && c.vencimento < h ? ' <span class="ge-st ge-st-overdue">vencida</span>' : ''}</td><td class="num">${c.pago ? esc(U.dataBR(c.pagoEm) || 'pago') : 'em aberto'}</td><td class="num">${c.valor != null ? esc(real(c.valor)) : '–'}</td></tr>`), 'A Betalabs não trouxe cobranças desta assinatura.')}
      <h3 class="ge-lado-h">Pedidos dos ciclos</h3>
      ${linhas(['Data', 'Situação', 'Valor'], a.pedidos.slice().reverse().map(p => `<tr><td>${esc(U.dataBR(p.data))}</td><td class="num">${esc(p.status || '')}</td><td class="num">${esc(real(p.total))}</td></tr>`), 'Nenhum pedido desta assinatura nos meses lidos.')}
      ${(a.pausas || []).length ? `<h3 class="ge-lado-h">Pausas</h3>${linhas(['Quando', 'Ciclos', 'Motivo'], a.pausas.map(p => `<tr><td>${esc(U.dataBR(p.inicio))}</td><td class="num">${p.ciclos ?? ''}</td><td class="num">${esc(p.motivo || '')}</td></tr>`), '')}` : ''}
      ${(a.historico || []).length ? `<h3 class="ge-lado-h">Mudanças de status</h3>${linhas(['Data', 'Status'], a.historico.slice().reverse().map(x => `<tr><td>${esc(U.dataBR(x.data))}</td><td class="num">${esc(A.STATUS[x.status] || x.nome || x.status || '')}</td></tr>`), '')}` : ''}
      ${temCliente && ctx.abrirCliente ? '<div class="vd-botoes"><button type="button" class="btn" data-ver-cliente>Ver cliente</button></div>' : ''}
      <p class="ge-nota">Só leitura: para mudar a assinatura, use a Betalabs.</p>`;
    const el = U.abrirLado(a.cliente?.nome || `Assinatura ${a.id}`, corpo, { subtitulo: `${A.nomeStatus(a.status)} · ${a.nomePlano}`, largo: true, aoFechar: () => { S.sel = ''; } });
    el.querySelector('[data-voltar]')?.addEventListener('click', () => voltar());
    el.querySelector('[data-ver-cliente]')?.addEventListener('click', () => ctx.abrirCliente(cliId, { voltar: () => abrir(a.id, { voltar }) }));
  }

  // ---------- tela ----------
  function render({ foco = '' } = {}) {
    if (!area || area.hidden) return;
    const pagina = h => `<div class="ge-pagina">${h}</div>`;
    if (!ctx.pode()) { area.innerHTML = pagina(U.estado('semAcesso')); return; }
    const est = ctx.estadoDados();
    if (est.erro) { area.innerHTML = pagina(U.estado('erro', 'Não foi possível carregar as assinaturas agora. Verifique a internet; os dados voltam sozinhos.')); return; }
    if (est.carregando || !ctx.dados()) { if (!area.querySelector('.ge-pagina')) area.innerHTML = pagina(U.estado('carregando', 'Lendo as assinaturas.')); return; }
    const lista = base().lista;
    if (!S.F) S.F = U.filtroVazio(def(lista));
    const rolagem = window.scrollY;
    area.innerHTML = pagina(html());
    area.querySelectorAll('[data-g]').forEach(el => { desenhar(el); obs?.observe(el); });
    const de = ({ foco: f } = {}) => render({ foco: f });
    const irLista = () => area.querySelector('#listaAssinaturas')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const listaEl = area.querySelector('#listaAssinaturas');
    U.ligarBarra(listaEl?.querySelector('[data-barra="a"]'), def(lista), S.F, o => { S.lim = 100; de(o); }, { hoje: hoje() });
    U.ligarTabela(listaEl, {
      ordem: S.ord, aoOrdenar: o => { S.ord = o; de(); },
      aoFiltrar: (campo, valor) => { U.alternar(S.F, campo, valor); S.lim = 100; de(); },
      aoAbrir: id => abrir(id), aoMais: () => { S.lim += 200; de(); },
    });
    const filtrarERolar = (campo, valor) => { if (!(S.F[campo] || []).includes(valor)) U.alternar(S.F, campo, valor); S.lim = 100; de(); irLista(); };
    area.querySelectorAll('.ge-li-filtro[data-filtro]').forEach(b => b.addEventListener('click', () => { U.alternar(S.F, b.dataset.filtro, b.dataset.valor); S.lim = 100; de(); }));
    area.querySelectorAll('[data-situacao]').forEach(b => b.addEventListener('click', () => filtrarERolar('situacao', b.dataset.situacao)));
    area.querySelectorAll('[data-filtro-safra]').forEach(b => b.addEventListener('click', () => { S.F.safra = [b.dataset.filtroSafra]; S.lim = 100; de(); irLista(); }));
    area.querySelectorAll('tr[data-sub]').forEach(tr => {
      tr.addEventListener('click', () => abrir(tr.dataset.sub));
      tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(tr.dataset.sub); } });
    });
    area.querySelector('[data-csv]')?.addEventListener('click', () => {
      const cols = [...colunasLista(), { id: 'motivo', nome: 'Motivo do cancelamento', tipo: 'texto', valor: motivoDe }, { id: 'origem', nome: 'Origem', tipo: 'texto', valor: a => a.canalNome }, { id: 'nr', nome: 'Nº na Betalabs', tipo: 'texto', valor: a => a.id }];
      U.baixar(`assinaturas-${hoje()}.csv`, U.csv(cols, U.ordenar(cols, U.aplicar(lista, def(lista), S.F), S.ord)));
    });
    if (foco) U.voltarFoco(area, foco);
    window.scrollTo(0, rolagem);
  }

  return { render, abrir };
}
