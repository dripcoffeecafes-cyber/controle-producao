// Venda direta: lançamento rápido, no celular, de uma venda feita por um sócio (Pix, Itaú, dinheiro).
// Grava na coleção vendasSocios da equipe (equipes/{chave}/vendasSocios). Também mostra os pedidos
// da Produção marcados como Pago, que entram como venda direta sem lançar de novo.
// Valor: quem digita é o sócio. O app nunca sugere nem muda preço.
// Só aparece para quem vê a Gestão (financeiro: true no perfil).

import { CONTAS, CONTA_LOJA, NOME_CONTA, SOCIOS, diretasDe, hojeISO, somarMeses, nomeMes } from './vendas-modelo.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const real = v => brl.format(Number(v) || 0);
const novoId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const dataCurta = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export const COLECAO = 'vendasSocios';

function lerNumero(txt) {
  let s = String(txt ?? '').replace(/[^\d,.-]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
// Campo do formulário pelo nome (funciona também com grupos de opções)
const cp = (form, nome) => form.elements.namedItem(nome);
const paraCampo = n => (n ? String(n).replace('.', ',') : '');

// Última escolha fica no aparelho, para o próximo lançamento sair com um toque
const LS = 'cp_venda_direta_ultima';
const lembrar = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };
const guardar = o => { try { localStorage.setItem(LS, JSON.stringify({ ...lembrar(), ...o })); } catch {} };

const opcoes = (nome, lista, marcado, extra = '') => lista.map(o => {
  const [v, r] = typeof o === 'string' ? [o, o] : [o.id, o.nome];
  return `<label><input type="radio" name="${nome}" value="${esc(v)}"${v === marcado ? ' checked' : ''}${extra}><span>${esc(r)}</span></label>`;
}).join('');

export function criarVendaDireta(ctx) {
  // ctx: { store, pode, toast, quem, empresas: () => [...], abrirPedido: id => void }
  const S = { lanc: undefined, pedidos: [], mes: hojeISO().slice(0, 7), editando: null, erro: null };
  const area = $('#areaDireta');
  const socioPadrao = () => {
    const nome = String(ctx.quem() || '').trim().split(/\s+/)[0].toLowerCase();
    return SOCIOS.find(s => s.toLowerCase() === nome) || lembrar().socio || SOCIOS[0];
  };
  const empresas = () => (ctx.empresas() || []).filter(Boolean);
  const visivel = () => area && !area.hidden;

  function conectar() {
    S.lanc = undefined; S.pedidos = []; S.erro = null;
    const s = ctx.store();
    if (!ctx.pode() || !s?.onColecao) return [];
    const re = () => { if (visivel()) render(); };
    return [
      s.onColecao(COLECAO, d => { S.lanc = d; S.erro = null; re(); }, err => { S.erro = err; S.lanc = []; re(); }),
      s.onPedidos(p => { S.pedidos = p; re(); }),
    ];
  }

  // ---------- formulário ----------
  function htmlForm() {
    const l = S.editando ? (S.lanc || []).find(x => x.id === S.editando) : null;
    const u = lembrar();
    const emp = empresas();
    const empresa = l?.empresa || (emp.includes(u.empresa) ? u.empresa : emp[0] || '');
    return `
      <form class="vd-form ge-cartao" id="formVendaDireta" novalidate>
        <header><div><h3>${l ? 'Editar venda' : 'Lançar venda'}</h3><p>Venda feita por um sócio, fora da loja e do Mercado Livre.</p></div></header>
        ${emp.length > 1 ? `<fieldset><legend>Empresa</legend><div class="segmentado">${opcoes('empresa', emp, empresa)}</div></fieldset>` : `<input type="hidden" name="empresa" value="${esc(empresa)}">`}
        <label>Cliente<input name="cliente" autocomplete="off" placeholder="Nome do cliente ou empresa" value="${esc(l?.cliente || '')}"></label>
        <label>O que vendeu<input name="descricao" autocomplete="off" placeholder="Ex.: 2 cafés 250 g, 50 drips" value="${esc(l?.descricao || '')}"></label>
        <div class="grid2">
          <label>Valor (R$)<input name="valor" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(paraCampo(l?.valor))}"></label>
          <label>Data<input type="date" name="data" value="${esc(l?.data || hojeISO())}"></label>
        </div>
        <fieldset><legend>Onde o dinheiro caiu</legend><div class="segmentado quebra">${opcoes('conta', CONTAS, l?.conta || u.conta || 'sicredi')}</div></fieldset>
        <fieldset><legend>Quem vendeu</legend><div class="segmentado">${opcoes('socio', SOCIOS, l?.socio || socioPadrao())}</div></fieldset>
        <label>Observação<input name="obs" autocomplete="off" placeholder="Opcional" value="${esc(l?.obs || '')}"></label>
        <p class="erro" id="vdErro" role="alert"></p>
        <div class="vd-botoes">
          ${l ? '<button type="button" class="btn btn-perigo" data-vd="excluir">Excluir</button><span class="espaco"></span><button type="button" class="btn" data-vd="cancelar">Cancelar</button>' : ''}
          <button type="submit" class="btn btn-primary">${l ? 'Salvar' : 'Lançar venda'}</button>
        </div>
      </form>`;
  }

  async function salvarForm(form) {
    const erro = $('#vdErro', area);
    const cliente = cp(form, 'cliente').value.trim();
    const descricao = cp(form, 'descricao').value.trim();
    const valor = lerNumero(cp(form, 'valor').value);
    const data = cp(form, 'data').value;
    if (!cliente) { erro.textContent = 'Preencha o nome do cliente.'; cp(form, 'cliente').focus(); return; }
    if (!(valor > 0)) { erro.textContent = 'Preencha o valor da venda.'; cp(form, 'valor').focus(); return; }
    if (!data) { erro.textContent = 'Preencha a data.'; cp(form, 'data').focus(); return; }
    const antes = S.editando ? (S.lanc || []).find(x => x.id === S.editando) : null;
    const d = {
      id: antes?.id || novoId(),
      data, cliente, descricao, valor,
      empresa: cp(form, 'empresa')?.value || '',
      conta: cp(form, 'conta').value, socio: cp(form, 'socio').value,
      obs: cp(form, 'obs').value.trim(),
      criadoEm: antes?.criadoEm || new Date().toISOString(),
      criadoPor: antes?.criadoPor || ctx.quem(),
    };
    guardar({ empresa: d.empresa, conta: d.conta, socio: d.socio });
    try { await ctx.store().salvarDoc(COLECAO, d); }
    catch { erro.textContent = 'Não consegui gravar. Confira a internet e tente de novo.'; return; }
    S.editando = null;
    S.mes = data.slice(0, 7);
    render();
    ctx.toast(antes ? 'Venda salva' : `Venda de ${real(valor)} lançada`, antes ? null : { texto: 'Desfazer', fn: () => ctx.store().excluirDoc(COLECAO, d.id) });
  }

  // ---------- lista do mês ----------
  function htmlLista() {
    if (S.lanc === undefined) return '<p class="ge-vazio">Carregando as vendas...</p>';
    const todas = diretasDe(S.lanc, S.pedidos).filter(v => v.mes === S.mes).reverse();
    const total = todas.reduce((s, v) => s + v.valor, 0);
    const porSocio = SOCIOS.map(s => [s, todas.filter(v => v.socio === s).reduce((t, v) => t + v.valor, 0)]);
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
        <span class="vd-item-topo"><b>${esc(v.cliente?.nome || 'Sem cliente')}</b><b class="num">${esc(real(v.valor))}</b></span>
        <span class="vd-item-sub">${esc(dataCurta(v.data))} · ${esc(v.itens[0].nome)}</span>
        <span class="vd-item-sub">${esc(NOME_CONTA[v.conta] || '')}${v.socio ? ` · ${esc(v.socio)}` : ''}${v.empresa ? ` · ${esc(v.empresa)}` : ''}${v.origem === 'pedido' ? ' · <em>pedido da Produção</em>' : ''}</span>
      </button></li>`).join('');
    return `
      <section class="ge-cartao vd-lista">
        <header><div><h3>Vendas diretas</h3><p>Lançadas aqui e pedidos da Produção marcados como pagos.</p></div>${nav}</header>
        <div class="vd-totais">
          <div><span>Total</span><strong>${esc(real(total))}</strong></div>
          ${porSocio.map(([s, v]) => `<div><span>${esc(s)}</span><strong>${esc(real(v))}</strong></div>`).join('')}
        </div>
        ${porConta.length ? `<p class="vd-contas">${porConta.map(([c, v]) => `${esc(c)}: ${esc(real(v))}`).join(' · ')}</p>` : ''}
        ${S.erro ? '<p class="fin-aviso">Não consegui ler as vendas lançadas. Confira a internet.</p>' : ''}
        ${todas.length ? `<ul class="vd-itens">${linhas}</ul>` : '<p class="ge-vazio">Nenhuma venda direta neste mês.</p>'}
      </section>`;
  }

  function render() {
    if (!area) return;
    const ativo = document.activeElement && area.contains(document.activeElement) ? document.activeElement.name : null;
    area.innerHTML = `<div class="ge-pagina"><div class="ge-grade ge-2-1 vd-grade">${htmlForm()}${htmlLista()}</div></div>`;
    if (ativo) area.querySelector(`[name="${ativo}"]`)?.focus();
  }

  // ---------- eventos ----------
  area?.addEventListener('submit', e => { if (e.target.id === 'formVendaDireta') { e.preventDefault(); salvarForm(e.target); } });
  area?.addEventListener('click', async e => {
    const mes = e.target.closest('[data-vd-mes]');
    if (mes && mes.dataset.vdMes) { S.mes = mes.dataset.vdMes; render(); return; }
    const acao = e.target.closest('[data-vd]')?.dataset.vd;
    if (acao === 'cancelar') { S.editando = null; render(); return; }
    if (acao === 'excluir') {
      const l = (S.lanc || []).find(x => x.id === S.editando); if (!l) return;
      if (!confirm(`Excluir a venda de ${real(l.valor)} para ${l.cliente}?`)) return;
      await ctx.store().excluirDoc(COLECAO, l.id);
      S.editando = null; render();
      ctx.toast('Venda excluída', { texto: 'Desfazer', fn: () => ctx.store().salvarDoc(COLECAO, l) });
      return;
    }
    const abrir = e.target.closest('[data-vd-abrir]')?.dataset.vdAbrir;
    if (abrir?.startsWith('vd-')) { S.editando = abrir.slice(3); render(); area.querySelector('#formVendaDireta')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }
    else if (abrir?.startsWith('pd-')) ctx.abrirRecebimento(abrir.slice(3));
  });

  return { conectar, render };
}

const NOMES_MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
function nomeMesLongo(mes) {
  const [a, m] = mes.split('-').map(Number);
  return `${NOMES_MES[m - 1]}${a !== new Date().getFullYear() ? ` de ${a}` : ''}`;
}

// ---------- Pedido pago: onde o dinheiro caiu e quem vendeu ----------
// Abre a janela #dlgRecebimento e devolve { empresa, contaRecebimento, vendidoPor } ou null (cancelou).
export function perguntarRecebimento(pedido, { empresas = [], quem = '' } = {}) {
  const dlg = $('#dlgRecebimento');
  const form = $('#formRecebimento');
  const u = lembrar();
  const nome = String(quem || '').trim().split(/\s+/)[0].toLowerCase();
  const socio = pedido.vendidoPor || SOCIOS.find(s => s.toLowerCase() === nome) || u.socio || SOCIOS[0];
  const emp = empresas.filter(Boolean);
  const empresa = pedido.empresa || (emp.includes(u.empresa) ? u.empresa : emp[0] || '');
  $('#recebResumo').textContent = `${real(pedido.valor)} de ${pedido.cliente || 'cliente sem nome'}`;
  $('#recebEmpresa').innerHTML = opcoes('empresa', emp, empresa);
  $('#recebEmpresaCampo').hidden = emp.length < 2;
  $('#recebConta').innerHTML = opcoes('conta', [...CONTAS, CONTA_LOJA], pedido.contaRecebimento || u.conta || 'sicredi');
  $('#recebSocio').innerHTML = opcoes('socio', SOCIOS, socio);
  return new Promise(resolve => {
    let resposta = null;
    const fim = () => { dlg.removeEventListener('close', fim); form.removeEventListener('submit', ok); resolve(resposta); };
    const ok = e => {
      e.preventDefault();
      resposta = { empresa: cp(form, 'empresa')?.value || empresa, contaRecebimento: cp(form, 'conta').value, vendidoPor: cp(form, 'socio').value };
      guardar({ empresa: resposta.empresa, conta: resposta.contaRecebimento === 'loja' ? u.conta : resposta.contaRecebimento, socio: resposta.vendidoPor });
      dlg.close();
    };
    dlg.addEventListener('close', fim);
    form.addEventListener('submit', ok);
    dlg.showModal();
  });
}
