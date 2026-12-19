import { criarStoreLocal, criarStoreFirebase, pedidosLocais, limparPedidosLocais } from './store.js';
import { criarAcesso, mensagemErro } from './acesso.js';
import { criarCustos } from './custos.js';
import { criarNotas } from './notas.js';
import { criarExtracao } from './extracao.js';
import { criarFinanceiro } from './financeiro.js';
import { criarPainel } from './painel.js';
import { criarRelatorios } from './relatorios.js';
import { criarAssinaturas } from './assinaturas.js';
import { criarVendaDireta } from './vendas-diretas.js';
import { criarFluxo } from './fluxo.js';
import { criarDre } from './dre.js';
import { criarAtendimento } from './atendimento.js';
import { criarMarketing } from './marketing.js';
import { criarKitsPainel } from './kits-painel.js';
import { criarDashProducao } from './producao-dash.js';
import { criarNavegacao } from './navegacao.js';
import { ladoAberto, voltarLado, aoMudarLado, abrirLado, esc as escUi, dataBR } from './gestao-ui.js';

// ---------------- Utilidades ----------------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dinheiro = v => brl.format(Number(v) || 0);
const brlCompacto = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const dinheiroCurto = v => (Math.abs(v) >= 1000 ? brlCompacto.format(v) : brl.format(v).replace(',00', ''));
const novoId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function diasAte(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const alvo = new Date(y, m - 1, d);
  const h = new Date(); h.setHours(0, 0, 0, 0);
  return Math.round((alvo - h) / 86400000);
}
function dataCurta(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}${y !== String(new Date().getFullYear()) ? '/' + y.slice(2) : ''}`;
}
function lerNumero(txt) {
  if (txt == null) return 0;
  let s = String(txt).replace(/[^\d,.-]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
function numeroParaCampo(n) {
  return n ? String(n).replace('.', ',') : '';
}
function linkWhats(contato) {
  const d = String(contato || '').replace(/\D/g, '');
  if (d.length < 10) return null;
  return `https://wa.me/${d.length <= 11 ? '55' + d : d}`;
}

const ETAPAS = {
  fila: 'A produzir', producao: 'Em produção', pronto: 'Pronto', entregue: 'Entregue', cancelado: 'Cancelado',
};
const PROXIMA = { fila: ['producao', 'Iniciar produção'], producao: ['pronto', 'Marcar pronto'], pronto: ['entregue', 'Marcar entregue'] };
const PRIORIDADES = { 1: 'Urgente', 2: 'Alta', 3: 'Normal', 4: 'Baixa' };
const ATIVOS = ['fila', 'producao', 'pronto'];

// ---------------- Estado ----------------
const estado = {
  store: null,
  pedidos: [],
  config: { empresas: [] },
  view: 'fila',
  empresa: '',
  pagamento: '',
  origem: '',
  busca: '',
  editando: null,
};

// ---------------- Ordenação e filtros ----------------
// Fila única: primeiro a data de entrega (confirmada ou prevista; sem data vai para o fim),
// depois a prioridade (Urgente > Alta > Normal > Baixa), depois a ordem de cadastro.
function ordenarFila(a, b) {
  const da = a.prazo || '9999-99-99', dbb = b.prazo || '9999-99-99';
  if (da !== dbb) return da < dbb ? -1 : 1;
  const pa = a.prioridade || 3, pb = b.prioridade || 3;
  if (pa !== pb) return pa - pb;
  return (a.criadoEm || '') < (b.criadoEm || '') ? -1 : 1;
}

// Finalizado = produzido, entregue e pago. Até lá o pedido continua na fila.
// Pedido que veio da loja de kits do site (criado pelo coletor; v143)
const doSite = p => p.origem === 'site';
const NOMES_PAG_SITE = { pago: 'pago no site', estornado: 'estornado no site', aguardando: 'esperando o pagamento', analise: 'em análise no Mercado Pago' };
function chipSite(p) {
  if (!doSite(p)) return '';
  const s = p.site || {};
  const estornado = s.pagSituacao === 'estornado';
  return `<span class="chip site${estornado ? ' estornado' : ''}" title="Pedido da loja de kits do site">Site${estornado ? ' · estornado' : ''}</span>`;
}
function textoSite(p) {
  const s = p.site || {};
  const quando = s.criadoEm ? new Date(s.criadoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
  const pag = !s.pagMetodo ? 'fechado pelo WhatsApp' : `${s.pagMetodo === 'pix' ? 'Pix' : 'cartão'} ${NOMES_PAG_SITE[s.pagSituacao] || s.pagSituacao || ''}`;
  return `Pedido do site dos kits${quando ? ` em ${quando}` : ''} · ${pag}${s.atendido ? ' · atendido no painel dos kits' : ''}. CPF, e-mail e endereço para a nota ficam no painel dos kits (área Kits).`;
}

const finalizado = p => p.status === 'entregue' && p.pagamento === 'pago';
const naFila = p => p.status !== 'cancelado' && !finalizado(p);

function emAberto(p) {
  return p.status !== 'cancelado' && p.pagamento !== 'pago' && (Number(p.valor) || 0) > (Number(p.valorPago) || 0);
}
function aReceber(p) {
  if (p.status === 'cancelado' || p.pagamento === 'pago') return 0;
  return Math.max(0, (Number(p.valor) || 0) - (p.pagamento === 'parcial' ? Number(p.valorPago) || 0 : 0));
}
function atrasado(p) {
  return ATIVOS.includes(p.status) && p.prazo && p.prazoTipo !== 'prevista' && diasAte(p.prazo) < 0;
}

function filtrados() {
  const q = estado.busca.trim().toLowerCase();
  return estado.pedidos.filter(p => {
    if (estado.pagamento === 'aberto' && !emAberto(p)) return false;
    if (estado.pagamento === 'pago' && p.pagamento !== 'pago') return false;
    if (estado.origem === 'site' && !doSite(p)) return false;
    if (estado.origem === 'equipe' && doSite(p)) return false;
    if (q) {
      const alvo = `${p.cliente} ${p.descricao} ${p.ref} ${p.obs} ${p.contato}`.toLowerCase();
      if (!alvo.includes(q)) return false;
    }
    return true;
  });
}

// ---------------- Render ----------------
// Painel do topo da Produção (números, entregas dos próximos 14 dias, etapas)
let dashProducao;
function renderResumo() {
  dashProducao ||= criarDashProducao($('#dashProducao'), { hoje: hojeISO, aReceber, atrasado }, { dinheiro, dinheiroCurto });
  dashProducao(estado.pedidos);
}

function chipPrazo(p) {
  if (p.status === 'entregue') return p.entregueEm ? `<span class="chip">Entregue ${dataCurta(p.entregueEm)}</span>` : '';
  if (!p.prazo) return ATIVOS.includes(p.status) ? `<span class="chip prevista">Sem data</span>` : '';
  const d = diasAte(p.prazo);
  if (p.prazoTipo === 'prevista') {
    if (!ATIVOS.includes(p.status)) return `<span class="chip prevista">Previsto ${dataCurta(p.prazo)}</span>`;
    if (d < 0) return `<span class="chip prevista vencida">Previsão passou (${dataCurta(p.prazo)})</span>`;
    if (d === 0) return `<span class="chip prevista">Previsto para hoje</span>`;
    if (d === 1) return `<span class="chip prevista">Previsto para amanhã</span>`;
    return `<span class="chip prevista">Previsto ${dataCurta(p.prazo)}, em ${d} dias</span>`;
  }
  if (!ATIVOS.includes(p.status)) return `<span class="chip">Entrega ${dataCurta(p.prazo)}</span>`;
  if (d < 0) return `<span class="chip atrasado">Atrasado ${-d} ${-d === 1 ? 'dia' : 'dias'}</span>`;
  if (d === 0) return `<span class="chip hoje">Entregar hoje</span>`;
  if (d === 1) return `<span class="chip hoje">Entregar amanhã</span>`;
  return `<span class="chip">Entrega ${dataCurta(p.prazo)}, em ${d} dias</span>`;
}

function textoValor(p) {
  const v = Number(p.valor) || 0;
  if (!v) return '';
  const falta = p.pagamento === 'parcial' ? ` <span class="falta">falta ${dinheiro(aReceber(p))}</span>` : '';
  return `<span class="valor">${dinheiro(v)}${falta}</span>`;
}

const produzido = p => p.status === 'pronto' || p.status === 'entregue';
const ICONE_CHECK = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle class="anel" cx="12" cy="12" r="9"/><path class="tique" d="m7.5 12.3 3 3 6-6.3"/></svg>';
function marcador(tipo, texto, ativo) {
  return `<button class="marcador m-${tipo}" data-acao="marcar" data-tipo="${tipo}" aria-pressed="${ativo}">${ICONE_CHECK}<span>${texto}</span></button>`;
}

function cartao(p, posicao) {
  const prio = p.prioridade || 3;
  const proxima = PROXIMA[p.status];
  const whats = linkWhats(p.contato);
  const etapaChip = p.status === 'producao' || p.status === 'cancelado' ? `<span class="chip etapa-${p.status}">${ETAPAS[p.status]}</span>` : '';
  const prioChip = prio <= 2 ? `<span class="chip prio-${prio}">${PRIORIDADES[prio]}</span>` : '';
  // pedidos antigos tinham quantidade separada: mostra junto da descrição
  const descricao = p.quantidade && !String(p.descricao || '').includes(p.quantidade) ? `${p.quantidade} un. — ${p.descricao}` : p.descricao;
  return `
  <article class="comanda p${prio} ${posicao ? '' : 'sem-pos'} ${p.status === 'cancelado' ? 'cancelado' : ''}" data-id="${esc(p.id)}">
    ${posicao ? `<div class="pos" aria-label="Posição ${posicao} na fila"><b>${posicao}</b><small>na fila</small></div>` : ''}
    <div class="corpo">
      <div class="abrir" role="button" tabindex="0" data-acao="editar" aria-label="Abrir pedido de ${esc(p.cliente)}">
        <div class="cab">
          <span class="cliente">${esc(p.cliente)}</span>
          ${textoValor(p)}
        </div>
        <p class="descricao">${esc(descricao)}</p>
        <div class="chips">${chipSite(p)}${etapaChip}${prioChip}${chipPrazo(p)}</div>
      </div>
      ${p.status !== 'cancelado' ? `
      <div class="marcadores" role="group" aria-label="Situação do pedido">
        ${marcador('produzido', 'Produzido', produzido(p))}
        ${marcador('entregue', 'Entregue', p.status === 'entregue')}
        ${marcador('pago', 'Pago', p.pagamento === 'pago')}
      </div>
      ${whats ? `<a class="link-whats" href="${whats}" target="_blank" rel="noopener">Chamar no WhatsApp</a>` : ''}` : ''}
    </div>
  </article>`;
}

function renderLista() {
  const lista = $('#lista');
  const itens = filtrados();
  let html = '';

  if (estado.view === 'fila') {
    const fila = itens.filter(naFila).sort(ordenarFila);
    html = fila.map((p, i) => cartao(p, i + 1)).join('');
    if (!fila.length) html = vazio('Nada na fila', estado.pedidos.length ? 'Todos os pedidos deste filtro já foram finalizados.' : 'Cadastre o primeiro pedido para começar a fila de produção.');
  } else if (estado.view === 'finalizados') {
    const fin = itens.filter(finalizado)
      .sort((a, b) => (b.entregueEm || '').localeCompare(a.entregueEm || ''));
    html = fin.length ? fin.map(p => cartao(p)).join('') : vazio('Nenhum pedido finalizado', 'Um pedido vem para cá quando estiver entregue e pago.');
  } else {
    const todos = [...itens].sort((a, b) => (b.criadoEm || '').localeCompare(a.criadoEm || ''));
    html = todos.length ? todos.map(p => cartao(p)).join('') : vazio('Nenhum pedido encontrado', 'Ajuste a busca ou os filtros.');
  }
  lista.innerHTML = html;
}

function vazio(titulo, texto) {
  return `<div class="vazio"><h2>${titulo}</h2><p>${texto}</p>
    <button class="btn btn-primary" data-acao="novo">Cadastrar pedido</button></div>`;
}

function render() { renderResumo(); renderLista(); }

// ---------------- Custos (precificação) ----------------
// Custos (refeita em 08/12/2026): só sócios; lê vendas e assinaturas do painel e o fluxo (compras de café, impostos e
// taxas); grava fluxo/banco/custos e o resumo que o projetado do fluxo usa (fluxo/banco/config/clube)
const custos = criarCustos({
  store: () => estado.store, pode: () => podeFinanceiro(),
  painel: () => painel.dados(), fluxo: () => fluxo.dados(), carregarFluxo: () => fluxo.garantirDados(),
  abrirVenda: id => painel.abrirVenda(id), abrirLancamento: id => fluxo.abrirForm(id),
  gravarConfig: (id, d) => fluxo.gravarConfig(id, d),
  toast: (...a) => toast(...a),
  quem: () => quem(),
});

// ---------------- Notas (anotações e pendências) ----------------
const notas = criarNotas({
  store: () => estado.store,
  toast: (...a) => toast(...a),
  quem: () => quem(),
});

// ---------------- Extração (balança Timemore por Bluetooth) ----------------
const extracao = criarExtracao({
  store: () => estado.store,
  toast: (...a) => toast(...a),
  quem: () => quem(),
});

// ---------------- Financeiro (recebíveis) ----------------
// Só com a conta e com financeiro: true no perfil (o administrador liga em Ajustes > Equipe).
function podeFinanceiro() { return estado.modo === 'conta' && estado.perfil?.financeiro === true; }
const financeiro = criarFinanceiro({ store: () => estado.store, pode: podeFinanceiro,
  // um valor do dia abre os lançamentos do fluxo daquele dia e daquela conta (Pagar.me ou Mercado Pago)
  abrirDia: (dia, fonte, nome) => {
    const conta = fonte === 'pagarme' ? 'pagarme' : 'mercado-pago';
    abrirLancamentosLado(nome, dataBR(dia), fluxo.lancamentosOnde(d => d.data === dia && d.conta === conta && d.tipo !== 'transferencia'),
      'Aqui o valor é o líquido (já sem as taxas); no fluxo a liberação entra pelo valor bruto e as taxas saem em lançamento próprio. Toque num lançamento para abrir e, de lá, ver as vendas.');
  } });
// painel ao lado com uma lista de lançamentos do fluxo; tocar abre o lançamento (e dele, a venda)
function abrirLancamentosLado(titulo, sub, linhas, nota = '') {
  const real = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const html = linhas == null ? '<p class="ge-carregando">Carregando o fluxo de caixa…</p>'
    : linhas.length ? `<ul class="ge-lista-canais ge-lista-clique">${linhas.map(l => `<li><button type="button" class="ge-li-filtro" data-lado-lanc="${escUi(l.id)}"><span>${escUi(l.descricao)}<small class="ge-sub">${escUi(l.conta)} · ${l.status === 'previsto' ? 'previsto' : 'já aconteceu'}${l.vendas > 1 ? ` · junta ${l.vendas} vendas` : ''}</small></span><b class="${l.tipo === 'saida' ? 'fx-neg' : ''}">${l.tipo === 'saida' ? '− ' : ''}${escUi(real(l.valor))}</b></button></li>`).join('')}</ul>`
      : '<p class="ge-vazio">Nenhum lançamento no fluxo de caixa neste dia. A coleta cria a liberação no fluxo; se acabou de vender, ela aparece na próxima leitura.</p>';
  const corpo = abrirLado(titulo, `${html}${nota ? `<p class="ge-nota">${escUi(nota)}</p>` : ''}`, { subtitulo: sub });
  corpo.querySelectorAll('[data-lado-lanc]').forEach(b => b.addEventListener('click', () => fluxo.abrirForm(b.dataset.ladoLanc)));
}
// Painéis de gestão (Painel, Vendas, Clientes): mesma regra do Financeiro
// Sistema único: cada número leva ao que o gerou, e a venda se lança numa tela só (a do Fluxo de caixa), que grava a venda
// e a entrada no fluxo juntas.
function abrirPedidoPorId(id) { const p = acharPedido(id); if (!p) { toast('Não achei esse pedido.'); return; } irPara('producao'); abrirForm(p); }
const editarVenda = id => fluxo.editarVenda(String(id).replace(/^vd-/, ''));
const painel = criarPainel({ store: () => estado.store, pode: podeFinanceiro, irPara: a => irPara(a), toast: (...a) => toast(...a), quem: () => quem(),
  abrirAssinatura: (id, op) => assinaturas.abrir(id, op),
  lancarVenda: () => fluxo.lancarVenda(), editarVenda, caixa: () => fluxo.caixa(), conferencia: () => fluxo.conferencia(),
  // venda -> lançamentos do fluxo que a trazem; número do Caixa -> a aba do Fluxo que o forma
  lancamentosDaVenda: marcas => fluxo.lancamentosDaVenda(marcas), abrirLancamento: id => fluxo.abrirForm(id), irFluxo: aba => irFluxo(aba),
  atalhos: () => atalhosDoPainel(), atalho: id => abrirAtalho(id),
  aoDados: () => { if (estado.area === 'relatorios') relatorios.render(); if (estado.area === 'assinaturas') assinaturas.render(); if (estado.area === 'marketing') marketing.render(); if (estado.area === 'custos') custos.redesenhar(); } });
// Assinaturas: gestão do Clube com os mesmos dados ligados do painel (assinaturas da Betalabs, só leitura)
const assinaturas = criarAssinaturas({
  pode: podeFinanceiro, dados: () => painel.dados(), estadoDados: () => painel.estadoDados(),
  abrirCliente: (id, op) => painel.abrirCliente(id, op), abrirVenda: (id, op) => painel.abrirVenda(id, op),
  abrirVendas: o => painel.abrirVendas(o),
  fluxoDocs: () => fluxo.lancamentos(),
});
// Relatórios: monta relatórios com os mesmos dados de Vendas e Clientes (mesma regra do Financeiro)
const relatorios = criarRelatorios({
  store: () => estado.store, pode: podeFinanceiro, toast: (...a) => toast(...a), quem: () => quem(),
  dados: () => painel.dados(), estadoDados: () => painel.estadoDados(),
  abrirVenda: id => painel.abrirVenda(id), abrirCliente: id => painel.abrirCliente(id),
});
// Venda direta: lançamento rápido de venda feita fora da loja e do Mercado Livre (mesma regra do Financeiro)
const vendaDireta = criarVendaDireta({
  store: () => estado.store, pode: podeFinanceiro, toast: (...a) => toast(...a), quem: () => quem(),
  empresas: () => estado.config.empresas,
  lancarVenda: () => fluxo.lancarVenda(), editarVenda: id => fluxo.editarVenda(id),
  // nomes dos clientes (Clientes) para sugerir ao digitar; o campo continua livre
  nomesClientes: () => (painel.dados()?.clientes || []).map(c => c.nome).sort((a, b) => a.localeCompare(b, 'pt-BR')),
});
// Fluxo de caixa: saldo das contas, o que entra e sai, e o resultado do mês (mesma regra do Financeiro)
const fluxo = criarFluxo({ store: () => estado.store, pode: podeFinanceiro, toast: (...a) => toast(...a), quem: () => quem(),
  empresas: () => estado.config.empresas,
  // clientes do cadastro da Betalabs, para sugerir ao lançar a venda (o nome parecido aparece enquanto digita)
  clientesParaVenda: () => (painel.dados()?.clientes || []).filter(c => c.cadastro && c.idBetalabs).map(c => ({ id: String(c.idBetalabs), nome: c.nome })),
  abrirPedido: id => abrirPedidoPorId(id),
  // lançamento -> a venda, as vendas ou a assinatura que ele traz (achadas pelo Painel, que tem as vendas ligadas)
  ligacoes: d => painel.ligacoesDoLancamento(d), abrirVenda: id => painel.abrirVenda(id),
  abrirVendasDe: (ids, rotulo) => painel.abrirVendasDe(ids, rotulo), abrirAssinatura: sid => assinaturas.abrir(sid),
  // o Painel mostra o caixa: redesenha quando o fluxo muda
  aoMudar: () => { if (estado.area === 'painel') painel.atualizar(); if (estado.area === 'assinaturas') assinaturas.render(); if (estado.area === 'dre') dre.render(); if (estado.area === 'custos') custos.redesenhar(); },
});
// DRE gerencial: resultado mês a mês, lido dos lançamentos do fluxo (cada número abre os lançamentos)
const dre = criarDre({ pode: podeFinanceiro, dados: () => fluxo.dados(), abrirLancamento: id => fluxo.abrirForm(id),
  gravarConfig: (id, d) => fluxo.gravarConfig(id, d), quem: () => quem(), toast: (...a) => toast(...a),
  carregar: () => fluxo.garantirDados(),
  irFluxo: (aba, ym) => irFluxo(aba === 'pendentes' ? 'pend' : aba, ym) });
function irFluxo(aba, ym) { fluxo.irAba(aba, ym); if (estado.area === 'fluxo') fluxo.render(); else irPara('fluxo'); window.scrollTo?.({ top: 0 }); }
// Atendimento: números do robô (financeiro/atendimento) e as conversas do painel do robô (mesma regra do Financeiro)
const atendimento = criarAtendimento({ store: () => estado.store, pode: podeFinanceiro, toast: (...a) => toast(...a),
  tokenLogin: () => estado.acesso?.tokenLogin?.() || Promise.resolve(''),
  aoDados: () => { if (estado.area === 'painel') painel.atualizar(); } });
// Marketing: Blooming Club e Drip Coffee Label separados, com os mesmos dados ligados do painel (só leitura)
const marketing = criarMarketing({ pode: podeFinanceiro, dados: () => painel.dados(), estadoDados: () => painel.estadoDados(),
  abrirCliente: id => painel.abrirCliente(id), abrirAssinatura: sid => assinaturas.abrir(sid),
  abrirVendasDe: (ids, rotulo) => painel.abrirVendasDe(ids, rotulo), toast: (...a) => toast(...a) });
// Kits: o Painel dos kits da loja de presentes num quadro (o projeto Kits confere se a pessoa é membro ativo)
const kitsPainel = criarKitsPainel({ pode: () => estado.modo === 'conta', voltar: () => nav.voltarTopo(),
  tokenLogin: () => estado.acesso?.tokenLogin?.() || Promise.resolve('') });
// Acesso rápido no topo do Painel: o que mais se usa, em um toque (Adriano, 12/12/2026). Cada atalho leva direto à ação.
function atalhosDoPainel() {
  const at = atendimento.rapido();
  let cx = null; try { cx = fluxo.caixa(); } catch { cx = null; }
  const abertos = (estado.pedidos || []).filter(p => !['entregue', 'cancelado'].includes(p.status)).length;
  const atr = Number(cx?.atrasados) || 0;
  return [
    { id: 'conversas', nome: 'Conversas do WhatsApp', destaque: true,
      valor: at ? `${at.agora} com a equipe` : null,
      alerta: !!at && (at.agora > 0 || at.erros > 0 || at.falhou || at.modo === 'desligado'),
      nota: at ? `${at.hoje} ${at.hoje === 1 ? 'conversa' : 'conversas'} hoje${at.erros ? ` · ${at.erros} ${at.erros === 1 ? 'erro' : 'erros'}` : ''}${at.modo === 'desligado' ? ' · robô desligado' : ''}` : 'Abrir o painel do robô' },
    { id: 'importar', nome: 'Importar extrato ou fatura', nota: 'Sicredi toda segunda; faturas quando fecham' },
    { id: 'atrasados', nome: 'Atrasados no fluxo', valor: cx ? String(atr) : null, alerta: atr > 0, nota: cx ? (atr ? 'previstos com a data passada' : 'nada atrasado') : 'Abrir o Fluxo de caixa' },
    { id: 'assinaturas', nome: 'Assinaturas', nota: 'Clube: ativas e cobranças do mês em aberto' },
    { id: 'producao', nome: 'Produção', valor: String(abertos), nota: abertos === 1 ? 'pedido em andamento' : 'pedidos em andamento' },
    { id: 'atendimento', nome: 'Números do atendimento', nota: 'Robô: conversas, passagens e erros' },
  ];
}
function abrirAtalho(id) {
  if (id === 'conversas') return atendimento.abrir();
  if (id === 'assinaturas') return irPara('assinaturas');
  if (id === 'importar') { fluxo.irAba('importar'); return irPara('fluxo'); }
  if (id === 'atrasados') { fluxo.irAba('agenda'); return irPara('fluxo'); }
  if (id === 'producao') return irPara('producao');
  if (id === 'atendimento') return irPara('atendimento');
}
const GESTAO = ['painel', 'vendas', 'clientes', 'assinaturas', 'relatorios', 'financeiro', 'fluxo', 'dre', 'custos', 'direta', 'atendimento', 'marketing'];
function mostrarFinanceiro() {
  $$('[data-gestao]').forEach(el => { el.hidden = !podeFinanceiro(); });
  $('#blocoFinanceiro').hidden = !podeFinanceiro();
  document.body.classList.toggle('com-gestao', podeFinanceiro());
  if (GESTAO.includes(estado.area) && !podeFinanceiro()) irPara('producao', { modo: 'raiz' });
}

// ---------------- Áreas do app (cabeçalho): Produção, Custos, Notas ----------------
// No celular, o que não está na barra de baixo abre pela folha Mais
const AREAS = ['painel', 'vendas', 'clientes', 'assinaturas', 'relatorios', 'financeiro', 'fluxo', 'dre', 'direta', 'atendimento', 'marketing', 'producao', 'painelkits', 'custos', 'notas', 'extracao'];
// Título e frase de cada área (aparecem no computador, acima do conteúdo)
const TITULOS = {
  producao: ['Produção', 'Os pedidos da equipe, do pedido à entrega.'],
  custos: ['Custos', 'Quanto custa cada produto e cada assinatura do Clube, e quanto sobra.'],
  notas: ['Notas', 'Pendências para não esquecer e anotações de como cada coisa foi feita.'],
  extracao: ['Extração', 'Receitas guiadas em tela cheia para gravar: com a balança Timemore ou só pelo método.'],
  financeiro: ['Recebíveis', 'O que ainda vai cair na conta, dia a dia, pelo Pagar.me e pelo Mercado Pago.'],
  painel: ['Painel', 'Como a empresa está: vendas, clientes e o que vai cair na conta.'],
  vendas: ['Vendas', 'Todas as vendas num lugar só, com filtros que se combinam.'],
  clientes: ['Clientes', 'O cadastro completo dos clientes da Betalabs, com o histórico e quanto cada um compra.'],
  assinaturas: ['Assinaturas', 'O Clube num lugar só: ativas, cancelamentos, receita por mês, cobranças e retenção.'],
  relatorios: ['Relatórios', 'Monte o seu relatório: colunas, filtros e agrupamento. Baixe em CSV ou imprima.'],
  fluxo: ['Fluxo de caixa', 'Saldo das contas, o que vai entrar e sair, e o resultado do mês.'],
  dre: ['DRE', 'Resultado do mês a mês: receita, custos, despesas, lucro e margens.'],
  direta: ['Venda direta', 'Lance uma venda feita fora da loja: Pix, Itaú ou dinheiro.'],
  atendimento: ['Atendimento', 'O robô do WhatsApp e do Instagram: conversas, passagens para a equipe e erros.'],
  marketing: ['Marketing', 'Com quem falar hoje: Blooming Club e Drip Coffee Label, cada um no seu lado.'],
  painelkits: ['Kits', 'O Painel dos kits da loja de presentes, o mesmo do endereço direto.'],
};
// modo: 'raiz' = barra de baixo ou abertura do app; 'mais' = folha Mais do celular; '' = de dentro de outra tela (empilha)
function irPara(area, { modo = '' } = {}) {
  if (!AREAS.includes(area) || (GESTAO.includes(area) && !podeFinanceiro())) area = 'producao';
  const mudou = estado.area !== area;
  nav.antesDeIr(area, modo);
  estado.area = area;
  document.body.dataset.area = area;
  try { localStorage.setItem('cp_area2', area); localStorage.setItem('cp_area2_em', String(Date.now())); } catch {}
  $$('.areas button[data-area]').forEach(b => {
    if (b.dataset.area === area) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  // celular: "Mais" fica marcado quando a tela aberta não está na barra de baixo
  const bm = $('#botaoMais');
  if (bm) { if (!naBarra(area)) bm.setAttribute('aria-current', 'page'); else bm.removeAttribute('aria-current'); }
  const producao = area === 'producao';
  $('#tituloArea').textContent = TITULOS[area][0];
  $('#subtituloArea').textContent = TITULOS[area][1];
  $('#topoProducao').hidden = !producao;
  $('#dashProducao').hidden = !producao;
  $('#lista').hidden = !producao;
  $('#novoPedido').hidden = !producao;
  $('#novaNota').hidden = area !== 'notas';
  $('#areaCustos').hidden = area !== 'custos';
  $('#areaNotas').hidden = area !== 'notas';
  $('#areaExtracao').hidden = area !== 'extracao';
  $('#areaFinanceiro').hidden = area !== 'financeiro';
  $('#areaPainel').hidden = area !== 'painel';
  $('#areaVendas').hidden = area !== 'vendas';
  $('#areaClientes').hidden = area !== 'clientes';
  $('#areaRelatorios').hidden = area !== 'relatorios';
  $('#areaAssinaturas').hidden = area !== 'assinaturas';
  $('#areaDireta').hidden = area !== 'direta';
  $('#areaFluxo').hidden = area !== 'fluxo';
  $('#areaDre').hidden = area !== 'dre';
  $('#areaAtendimento').hidden = area !== 'atendimento';
  $('#areaMarketing').hidden = area !== 'marketing';
  $('#areaPainelKits').hidden = area !== 'painelkits';
  if (area === 'custos') custos.render();
  if (area === 'notas') notas.render();
  if (area === 'financeiro') financeiro.render();
  if (area === 'painel' || area === 'vendas' || area === 'clientes') painel.render(area);
  if (area === 'relatorios') relatorios.render();
  if (area === 'assinaturas') assinaturas.render();
  if (area === 'direta') vendaDireta.render();
  if (area === 'fluxo') fluxo.render();
  if (area === 'dre') dre.render();
  if (area === 'atendimento') atendimento.render();
  if (area === 'marketing') marketing.render();
  if (area === 'painelkits') kitsPainel.render();
  if (area === 'extracao') extracao.render(); else extracao.esconder();
  if (mudou) { window.scrollTo({ top: 0 }); if (modo !== 'raiz') animarTela('vai'); }
  else if (modo === 'raiz') window.scrollTo({ top: 0, behavior: 'smooth' }); // tocar de novo no item da barra sobe ao topo
  nav.depoisDeIr(area, modo);
}
// barra de baixo (celular) e menu lateral (computador): telas principais
$$('.areas button[data-area]').forEach(b => b.addEventListener('click', () => irPara(b.dataset.area, { modo: 'raiz' })));

// ---------------- Navegação no celular ----------------
// Barra de baixo: sócios veem Painel, Vendas, Fluxo de caixa, Produção e Mais; sem a gestão, Produção, Kits, Notas,
// Extração e Mais. O resto abre pela folha Mais, por cima da tela em que se estava (com a seta de voltar).
const BARRA_GESTAO = ['painel', 'vendas', 'fluxo', 'producao'];
const BARRA_EQUIPE = ['producao', 'painelkits', 'notas', 'extracao'];
function naBarra(area) { return (podeFinanceiro() ? BARRA_GESTAO : BARRA_EQUIPE).includes(area); }
const inicioApp = () => (podeFinanceiro() ? 'painel' : 'producao');
const ehCelular = () => matchMedia('(max-width: 1023px)').matches;
// celular: a barra de baixo fica fora do topo. Dentro dele (o topo gruda no alto da tela), o iPhone às vezes
// deixava de desenhar a barra ao trocar de tela (ex.: Vendas) até a pessoa rolar. No computador ela volta ao menu lateral.
const barraAreas = $('.areas'), antesDaBarra = barraAreas.previousElementSibling;
function lugarDaBarra() {
  if (ehCelular()) { if (barraAreas.parentElement !== $('#app')) $('.topo').after(barraAreas); }
  else if (barraAreas.previousElementSibling !== antesDaBarra) antesDaBarra.after(barraAreas);
}
lugarDaBarra();
matchMedia('(max-width: 1023px)').addEventListener('change', lugarDaBarra);
// sub-telas que entram no voltar: as abas do Fluxo de caixa (lidas e trocadas pelos próprios botões da tela)
const abaFluxo = v => $(`#areaFluxo [role="radio"][data-fx-aba="${v}"]`);
const SUBTELAS = {
  fluxo: {
    padrao: 'hoje',
    ler: () => $('#areaFluxo [role="radio"][data-fx-aba][aria-checked="true"]')?.dataset.fxAba ?? null,
    ir: v => abaFluxo(v)?.click(),
    nome: v => abaFluxo(v)?.firstChild?.textContent.trim() || '',
  },
};
// janela aberta (folha) ou painel de detalhes: o voltar fecha primeiro o que está por cima
const janelasAbertas = () => $$('dialog[open]');
function fecharCamada() {
  const d = janelasAbertas().pop();
  if (d) { d.close(); return true; }
  if (ladoAberto()) { voltarLado(); return true; }
  return false;
}
let animTimer;
function animarTela(sentido) {
  if (!ehCelular()) return;
  document.body.classList.remove('nav-vai', 'nav-volta');
  void document.body.offsetWidth;
  document.body.classList.add(sentido === 'volta' ? 'nav-volta' : 'nav-vai');
  clearTimeout(animTimer);
  animTimer = setTimeout(() => document.body.classList.remove('nav-vai', 'nav-volta'), 260);
}
// topo do celular: seta de voltar, o caminho (grupo ou tela de cima) e o título
function cabecalhoNav({ area, sub, nomeSub, seta }) {
  if (!area || !TITULOS[area]) return;
  $('#navVoltar').hidden = !seta;
  const cam = $('#caminhoArea');
  const grupo = GESTAO.includes(area) ? 'Gestão' : podeFinanceiro() ? 'Operação' : '';
  cam.textContent = sub ? TITULOS[area][0] : grupo;
  cam.hidden = !cam.textContent;
  // no computador o título fica o da área (o menu lateral já mostra onde está)
  $('#tituloArea').textContent = sub && nomeSub && ehCelular() ? nomeSub : TITULOS[area][0];
}
const nav = criarNavegacao({
  irPara: area => irPara(area),
  areaAtual: () => estado.area,
  inicio: inicioApp,
  sub: SUBTELAS,
  fecharCamada,
  temCamada: () => janelasAbertas().length > 0 || ladoAberto(),
  aoMudar: cabecalhoNav,
  animar: animarTela,
});
$('#navVoltar').addEventListener('click', () => nav.voltarTopo());
// janela aberta entra no voltar do aparelho; ao fechar, confere de novo
{
  const abrir = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function (...a) { const r = abrir.apply(this, a); nav.armar(); return r; };
  document.addEventListener('close', e => { if (e.target instanceof HTMLDialogElement) nav.mudou(); }, true);
  aoMudarLado(() => nav.mudou(), () => nav.voltarTopo());
}
// folha Mais (celular): as outras telas, em grupos; a que está aberta fica marcada
{
  const dlg = $('#dlgMais');
  $('#botaoMais')?.addEventListener('click', () => {
    $$('[data-ir-cel]', dlg).forEach(b => { if (b.dataset.irCel === estado.area) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    dlg.showModal();
  });
  $$('[data-ir-cel]', dlg).forEach(b => b.addEventListener('click', () => { dlg.close(); irPara(b.dataset.irCel, { modo: 'mais' }); }));
  $('[data-mais-ajustes]', dlg)?.addEventListener('click', () => { dlg.close(); $('#abrirAjustes').click(); });
  dlg.querySelector('[data-fechar]')?.addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
}

// ---------------- Toast ----------------
let toastTimer;
function toast(msg, acao) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${acao ? `<button>${esc(acao.texto)}</button>` : ''}`;
  t.hidden = false;
  if (acao) t.querySelector('button').onclick = () => { acao.fn(); t.hidden = true; };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, acao ? 6000 : 2800);
}

// ---------------- Ações ----------------
// Nome que vai para o histórico: o da conta; no modo de teste (sem Firebase), o nome digitado em Ajustes
function quem() {
  if (estado.perfil) return estado.perfil.nome || estado.perfil.email || 'Equipe';
  try { return localStorage.getItem('cp_nome') || 'Equipe'; } catch { return 'Equipe'; }
}
const ehAdmin = () => estado.perfil?.papel === 'admin';
function erroPermissao() {
  return 'Sem permissão. Saia e entre de novo, ou fale com a administração.';
}

async function salvar(p, msg, desfazer) {
  p.atualizadoEm = new Date().toISOString();
  p.atualizadoPor = quem();
  await estado.store.salvarPedido(p);
  if (msg) toast(msg, desfazer ? { texto: 'Desfazer', fn: () => estado.store.salvarPedido(desfazer) } : null);
}

function acharPedido(id) { return estado.pedidos.find(p => p.id === id); }

async function avancar(id) {
  const p = acharPedido(id); if (!p || !PROXIMA[p.status]) return;
  const antes = { ...p };
  const novo = { ...p, status: PROXIMA[p.status][0] };
  if (novo.status === 'entregue' && !novo.entregueEm) novo.entregueEm = hojeISO();
  await salvar(novo, finalizado(novo) ? 'Pedido finalizado' : `Movido para ${ETAPAS[novo.status].toLowerCase()}`, antes);
}

// A Produção é um controle à parte (dono, 08/12/2026): marcar Pago aqui não pergunta onde o dinheiro caiu e não
// vira venda nem lançamento no fluxo de caixa.
async function marcarPago(id) {
  const p = acharPedido(id); if (!p) return;
  const antes = { ...p };
  const novo = { ...p, pagamento: 'pago', valorPago: Number(p.valor) || 0, pagoEm: hojeISO() };
  await salvar(novo, finalizado(novo) ? 'Pedido finalizado' : 'Marcado como pago', antes);
}

// Liga/desliga Produzido, Entregue e Pago direto no cartão
async function alternar(id, tipo) {
  const p = acharPedido(id); if (!p) return;
  const antes = { ...p };
  const novo = { ...p };
  let msg;
  if (tipo === 'produzido') {
    if (produzido(p)) { novo.status = 'producao'; novo.entregueEm = ''; msg = 'Voltou para produção'; }
    else { novo.status = 'pronto'; msg = 'Marcado como produzido'; }
  } else if (tipo === 'entregue') {
    if (p.status === 'entregue') { novo.status = 'pronto'; novo.entregueEm = ''; msg = 'Entrega desmarcada'; }
    else { novo.status = 'entregue'; novo.entregueEm = hojeISO(); msg = 'Marcado como entregue'; }
  } else if (tipo === 'pago') {
    if (p.pagamento === 'pago') { novo.pagamento = 'nao'; novo.valorPago = 0; novo.pagoEm = ''; msg = 'Pagamento desmarcado'; }
    else {
      Object.assign(novo, { pagamento: 'pago', valorPago: Number(p.valor) || 0, pagoEm: hojeISO() }); msg = 'Marcado como pago';
    }
  } else return;
  if (finalizado(novo) && !finalizado(p)) msg = 'Pedido finalizado';
  if (!finalizado(novo) && finalizado(p)) msg += ', voltou para a fila';
  await salvar(novo, msg, antes);
}

// ---------------- Formulário ----------------
const dlg = $('#dlgPedido');
const form = $('#formPedido');

function abrirForm(p) {
  estado.editando = p ? p.id : null;
  form.reset();
  $('#formErro').textContent = '';
  $('#formTitulo').textContent = p ? 'Editar pedido' : 'Novo pedido';
  $('#excluirPedido').hidden = !p;

  const d = p || { status: 'fila', prioridade: 3, pagamento: 'nao', prazoTipo: 'confirmada' };
  form.cliente.value = d.cliente || '';
  form.ref.value = d.ref || '';
  form.contato.value = formatarTelefone(d.contato || '');
  form.descricao.value = d.descricao || '';
  // pedidos antigos: leva a quantidade para a descrição ao editar
  if (d.quantidade && !String(d.descricao || '').includes(d.quantidade)) form.descricao.value = `${d.quantidade} un. — ${d.descricao || ''}`;
  form.valor.value = numeroParaCampo(d.valor);
  form.prazo.value = d.prazo || '';
  form.status.value = d.status || 'fila';
  form.entregueEm.value = d.entregueEm || '';
  form.valorPago.value = numeroParaCampo(d.valorPago);
  form.obs.value = d.obs || '';
  $(`input[name=prioridade][value="${d.prioridade || 3}"]`, form).checked = true;
  $(`input[name=pagamento][value="${d.pagamento || 'nao'}"]`, form).checked = true;
  $(`input[name=prazoTipo][value="${d.prazoTipo === 'prevista' ? 'prevista' : 'confirmada'}"]`, form).checked = true;
  atualizarCamposCondicionais();

  $('#formMeta').textContent = [p && doSite(p) ? textoSite(p) : '', p?.atualizadoEm
    ? `Atualizado por ${p.atualizadoPor || '—'} em ${new Date(p.atualizadoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`
    : ''].filter(Boolean).join('\n');
  dlg.showModal();
  if (!p) form.cliente.focus();
}

function atualizarCamposCondicionais() {
  $('#campoEntregue').hidden = form.status.value !== 'entregue';
  $('#campoValorPago').hidden = form.pagamento.value !== 'parcial';
  $('#campoPrazoTipo').hidden = !form.prazo.value;
}

// Máscara de telefone: (11) 99999-9999 ou (11) 3333-4444. Números com "+" ficam livres (internacional).
function formatarTelefone(v) {
  if (/^\s*\+/.test(v)) return v;
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}
form.contato.addEventListener('input', e => {
  const el = e.target;
  const apagando = e.inputType && e.inputType.startsWith('delete');
  const novo = formatarTelefone(el.value);
  // ao apagar, não recoloca o símbolo que a pessoa acabou de remover
  if (apagando && novo.length > el.value.length) return;
  el.value = novo;
});

form.addEventListener('change', e => {
  if (e.target.name === 'status') {
    if (form.status.value === 'entregue' && !form.entregueEm.value) form.entregueEm.value = hojeISO();
  }
  atualizarCamposCondicionais();
});

form.addEventListener('submit', async e => {
  e.preventDefault();
  const cliente = form.cliente.value.trim();
  const descricao = form.descricao.value.trim();
  if (!cliente || !descricao) {
    $('#formErro').textContent = !cliente ? 'Preencha o nome do cliente.' : 'Descreva o que deve ser produzido.';
    (!cliente ? form.cliente : form.descricao).focus();
    return;
  }
  const existente = estado.editando ? acharPedido(estado.editando) : null;
  const valor = lerNumero(form.valor.value);
  const pagamento = form.pagamento.value;
  const p = {
    ...(existente || {}),
    id: existente?.id || novoId(),
    cliente,
    ref: form.ref.value.trim(),
    contato: form.contato.value.trim(),
    descricao,
    quantidade: '',
    valor,
    prioridade: Number(form.prioridade.value) || 3,
    prazo: form.prazo.value,
    prazoTipo: form.prazo.value ? form.prazoTipo.value : '',
    status: form.status.value,
    entregueEm: form.status.value === 'entregue' ? (form.entregueEm.value || hojeISO()) : '',
    pagamento,
    valorPago: pagamento === 'pago' ? valor : pagamento === 'parcial' ? lerNumero(form.valorPago.value) : 0,
    obs: form.obs.value.trim(),
    criadoEm: existente?.criadoEm || new Date().toISOString(),
    criadoPor: existente?.criadoPor || quem(),
  };
  if (pagamento === 'pago' && existente?.pagamento !== 'pago') {
    p.pagoEm = hojeISO();
  }
  dlg.close();
  await salvar(p, existente ? 'Pedido salvo' : 'Pedido cadastrado');
});

$('#excluirPedido').addEventListener('click', async () => {
  const p = acharPedido(estado.editando); if (!p) return;
  if (!confirm(`Excluir o pedido de ${p.cliente}? Para guardar o histórico, prefira mudar a etapa para "Cancelado".`)) return;
  dlg.close();
  await estado.store.excluirPedido(p.id);
  toast('Pedido excluído', { texto: 'Desfazer', fn: () => estado.store.salvarPedido(p) });
});

// fechar sheets
$$('[data-fechar]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
$$('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));

// ---------------- Lista: cliques ----------------
document.addEventListener('click', e => {
  const alvo = e.target.closest('[data-acao]');
  if (!alvo) return;
  const acao = alvo.dataset.acao;
  if (acao === 'novo') return abrirForm();
  const id = alvo.closest('[data-id]')?.dataset.id;
  if (acao === 'editar') abrirForm(acharPedido(id));
  if (acao === 'avancar') avancar(id);
  if (acao === 'pago') marcarPago(id);
  if (acao === 'marcar') alternar(id, alvo.dataset.tipo);
});

$('#novoPedido').addEventListener('click', () => abrirForm());
document.addEventListener('keydown', e => {
  const alvo = e.target.closest?.('.abrir');
  if (alvo && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); alvo.click(); }
});

$$('.abas button').forEach(b => b.addEventListener('click', () => {
  estado.view = b.dataset.view;
  $$('.abas button').forEach(x => x.setAttribute('aria-selected', x === b));
  renderLista();
  window.scrollTo({ top: 0 });
}));
$('#busca').addEventListener('input', e => { estado.busca = e.target.value; renderLista(); });
$('#filtroPagamento').addEventListener('change', e => { estado.pagamento = e.target.value; renderLista(); });
$('#filtroOrigem').addEventListener('change', e => { estado.origem = e.target.value; renderLista(); });

// ---------------- Ajustes ----------------
$('#abrirAjustes').addEventListener('click', () => {
  const fb = estado.store.modo === 'firebase';
  const conta = estado.modo === 'conta';
  $('#infoConexao').textContent = fb
    ? 'Sincronizado com a nuvem (Firebase). Alterações aparecem na hora para toda a equipe, e o app funciona sem internet.'
    : 'Modo de teste: os pedidos ficam só neste aparelho. Exporte a planilha de vez em quando como cópia de segurança.';

  // Sua conta: mostra quem está conectado
  $('#blocoConta').hidden = !estado.acesso;
  $('#infoConta').innerHTML = conta
    ? `Conectado como <strong>${esc(estado.perfil.nome || estado.perfil.email)}</strong> (${esc(estado.perfil.email)}).`
    : 'Você não está conectado com uma conta.';
  $('#sairConta').hidden = !conta;
  $('#entrarComConta').hidden = conta;
  $('#blocoNome').hidden = conta; // com login, o nome vem da conta

  try { $('#formNome').nome.value = localStorage.getItem('cp_nome') || ''; } catch {}
  $('#migrarLocal').hidden = !(fb && pedidosLocais().length);
  abrirEquipe();
  $('#dlgAjustes').showModal();
});
$('#dlgAjustes').addEventListener('close', () => { pararEquipe?.(); pararEquipe = null; });

$('#sairConta').addEventListener('click', async () => {
  if (!confirm('Sair da sua conta neste aparelho?')) return;
  $('#dlgAjustes').close();
  atendimento.esquecer();
  kitsPainel.esquecer();
  await estado.acesso.sair(); // a tela de entrada aparece em seguida
});
$('#entrarComConta').addEventListener('click', () => {
  $('#dlgAjustes').close();
  mostrarTelaEntrar();
});

// ---------------- Ajustes > Equipe (só administrador) ----------------
let pararEquipe = null;
function abrirEquipe() {
  const mostrar = estado.modo === 'conta' && ehAdmin();
  $('#blocoEquipe').hidden = !mostrar;
  if (!mostrar) return;
  pararEquipe?.();
  pararEquipe = estado.acesso.onMembros(
    lista => { estado.equipe = lista; renderEquipe(); },
    err => { $('#listaEquipe').innerHTML = `<li class="vazio-equipe">${esc(mensagemErro(err))}</li>`; });
}

function renderEquipe() {
  const eu = estado.usuario?.uid;
  const ordem = p => (p.uid === eu ? 0 : p.papel === 'admin' ? 1 : p.ativo ? 2 : 3);
  const lista = [...(estado.equipe || [])].sort((a, b) =>
    ordem(a) - ordem(b) || (a.nome || a.email || '').localeCompare(b.nome || b.email || '', 'pt-BR'));
  $('#listaEquipe').innerHTML = lista.length ? lista.map(p => `
    <li class="${p.ativo ? '' : 'inativo'}" data-uid="${esc(p.uid)}">
      <div class="pessoa">
        <b>${esc(p.nome || p.email)}${p.robo ? '<span class="selo">Robô</span>' : ''}${p.papel === 'admin' ? '<span class="selo admin">Administrador</span>' : ''}${p.financeiro ? '<span class="selo">Gestão</span>' : ''}${p.ativo ? '' : '<span class="selo bloqueado">Bloqueado</span>'}</b>
        <small>${esc(p.email)}</small>
      </div>
      <div class="acoes-pessoa">${p.robo ? (p.ativo ? '<button class="btn-link perigo" type="button" data-equipe="bloquear">Bloquear</button>' : '<button class="btn-link" type="button" data-equipe="liberar">Liberar</button>') : `${p.ativo ? `<button class="btn-link" type="button" data-equipe="financeiro">${p.financeiro ? 'Tirar da Gestão' : 'Dar acesso à Gestão'}</button>` : ''}${p.uid === eu ? '<span class="selo">Você</span>'
        : p.ativo
          ? '<button class="btn-link" type="button" data-equipe="senha">Reenviar e-mail</button><button class="btn-link perigo" type="button" data-equipe="bloquear">Bloquear</button>'
          : '<button class="btn-link" type="button" data-equipe="liberar">Liberar</button>'}`}
      </div>
    </li>`).join('') : '<li class="vazio-equipe">Ninguém cadastrado ainda.</li>';
}

$('#listaEquipe').addEventListener('click', async e => {
  const b = e.target.closest('[data-equipe]'); if (!b) return;
  const p = (estado.equipe || []).find(x => x.uid === b.closest('[data-uid]').dataset.uid); if (!p) return;
  const nome = p.nome || p.email;
  try {
    if (b.dataset.equipe === 'senha') {
      b.disabled = true;
      await estado.acesso.reenviarSenha(p.email);
      toast(`E-mail para criar a senha reenviado para ${nome}`);
    } else if (b.dataset.equipe === 'bloquear') {
      if (!confirm(`Bloquear ${nome}? A pessoa deixa de entrar com a conta.`)) return;
      await estado.acesso.bloquear(p.uid, quem());
      toast(`${nome} bloqueado(a)`);
    } else if (b.dataset.equipe === 'financeiro') {
      const dar = !p.financeiro;
      if (dar && !confirm(`Dar a ${nome} acesso à Gestão? A pessoa passa a ver vendas, clientes e quanto a empresa tem a receber.`)) return;
      b.disabled = true;
      await estado.acesso.definirFinanceiro(p.uid, dar, quem());
      if (p.uid === estado.usuario?.uid) { estado.perfil = { ...estado.perfil, financeiro: dar }; conectarDados(); }
      toast(dar ? `${nome} agora vê a Gestão` : `${nome} não vê mais a Gestão`);
    } else if (b.dataset.equipe === 'liberar') {
      await estado.acesso.liberar(p.uid, estado.chave, quem());
      toast(`${nome} liberado(a)`);
    }
  } catch (err) {
    toast(mensagemErro(err));
  } finally { b.disabled = false; }
});

$('#formPessoa').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const nome = f.nome.value.trim();
  const email = f.email.value.trim().toLowerCase();
  const erro = $('#pessoaErro');
  erro.textContent = '';
  if (!nome) { erro.textContent = 'Digite o nome da pessoa.'; f.nome.focus(); return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { erro.textContent = 'Digite um e-mail válido.'; f.email.focus(); return; }
  const existente = (estado.equipe || []).find(p => (p.email || '').toLowerCase() === email);
  if (existente) {
    erro.textContent = existente.ativo
      ? 'Essa pessoa já está na equipe. Se ela não recebeu o e-mail, use "Reenviar e-mail" na lista.'
      : 'Essa pessoa está bloqueada. Use "Liberar" na lista para devolver o acesso.';
    return;
  }
  const botao = f.querySelector('button[type=submit]');
  botao.disabled = true; botao.textContent = 'Adicionando…';
  try {
    await estado.acesso.adicionarPessoa({ nome, email, chave: estado.chave, quem: quem() });
    f.reset();
    toast(`${nome} adicionado(a). O e-mail para criar a senha foi enviado.`);
  } catch (err) {
    erro.textContent = mensagemErro(err);
  } finally {
    botao.disabled = false; botao.textContent = 'Adicionar e enviar e-mail';
  }
});


$('#exportarCsv').addEventListener('click', () => {
  const cols = [
    ['Cliente', 'cliente'], ['Nº pedido', 'ref'], ['Contato', 'contato'],
    ['Descrição', 'descricao'], ['Valor', 'valor'], ['Pagamento', 'pagamento'],
    ['Valor recebido', 'valorPago'], ['Etapa', 'status'], ['Prioridade', 'prioridade'], ['Data de entrega', 'prazo'], ['Tipo da data', 'prazoTipo'],
    ['Entregue em', 'entregueEm'], ['Observações', 'obs'], ['Criado em', 'criadoEm'], ['Criado por', 'criadoPor'],
    ['Atualizado em', 'atualizadoEm'], ['Atualizado por', 'atualizadoPor'],
  ];
  const pag = { nao: 'Não pago', parcial: 'Sinal pago', pago: 'Pago' };
  const fmt = (k, v) => {
    if (k === 'status') return ETAPAS[v] || v;
    if (k === 'prioridade') return PRIORIDADES[v] || v;
    if (k === 'pagamento') return pag[v] || v;
    if (k === 'prazoTipo') return v === 'prevista' ? 'Prevista' : v ? 'Confirmada' : '';
    if (k === 'valor' || k === 'valorPago') return String(Number(v) || 0).replace('.', ',');
    return v ?? '';
  };
  const linhas = [cols.map(c => c[0])].concat(
    [...estado.pedidos].sort((a, b) => (a.criadoEm || '').localeCompare(b.criadoEm || ''))
      .map(p => cols.map(([, k]) => fmt(k, p[k]))));
  const csv = '﻿' + linhas.map(l => l.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `pedidos-${hojeISO()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

$('#migrarLocal').addEventListener('click', async () => {
  const locais = pedidosLocais();
  if (!locais.length) return;
  if (!confirm(`Enviar ${locais.length} pedido(s) cadastrados no modo de teste para a nuvem?`)) return;
  for (const p of locais) await estado.store.salvarPedido(p);
  limparPedidosLocais();
  $('#migrarLocal').hidden = true;
  toast(`${locais.length} pedido(s) enviados para a nuvem`);
});

$('#formNome').addEventListener('submit', e => {
  e.preventDefault();
  try { localStorage.setItem('cp_nome', e.target.nome.value.trim()); } catch {}
  toast('Nome salvo');
});

$('#abrirFinanceiro').addEventListener('click', () => { $('#dlgAjustes').close(); irPara('financeiro'); });
$('#abrirDreLinhas').addEventListener('click', () => { $('#dlgAjustes').close(); irPara('dre'); dre.abrirLinhas(); });
$('#abrirVendas').addEventListener('click', () => { $('#dlgAjustes').close(); irPara('vendas'); });
$('#abrirClientes').addEventListener('click', () => { $('#dlgAjustes').close(); irPara('clientes'); });

// ---------------- Instalação (PWA) ----------------
// Funciona no celular e no computador (Chrome e Edge mostram o pedido de instalação).
let promptInstalar = null;
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const computador = matchMedia('(min-width: 1024px) and (hover: hover)').matches;
const botoesInstalar = () => [$('#instalarApp'), $('#ajustesInstalar')];
async function instalar() {
  if (!promptInstalar) return;
  promptInstalar.prompt();
  await promptInstalar.userChoice;
  promptInstalar = null;
  botoesInstalar().forEach(b => { b.hidden = true; });
}
botoesInstalar().forEach(b => b.addEventListener('click', instalar));
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  promptInstalar = e;
  if (!standalone) botoesInstalar().forEach(b => { b.hidden = false; });
  mostrarAvisoInstalar(computador
    ? 'Instale o app no computador para abrir em janela própria, com ícone na área de trabalho.'
    : 'Instale o app na tela inicial para abrir mais rápido.', 'Instalar');
});
window.addEventListener('appinstalled', () => {
  promptInstalar = null;
  botoesInstalar().forEach(b => { b.hidden = true; });
  $('#avisoInstalar').hidden = true;
  toast('App instalado');
});
function mostrarAvisoInstalar(texto, botao) {
  if (standalone) return;
  try { if (localStorage.getItem('cp_instalar_dispensado')) return; } catch {}
  const el = $('#avisoInstalar');
  el.innerHTML = `<span>${texto}</span>${botao ? `<button class="btn">${botao}</button>` : `<button class="btn-link">Ok</button>`}`;
  el.hidden = false;
  el.querySelector('button').onclick = async () => {
    await instalar();
    try { localStorage.setItem('cp_instalar_dispensado', '1'); } catch {}
    el.hidden = true;
  };
}
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
if (ios && !standalone) {
  mostrarAvisoInstalar('Para instalar: toque em Compartilhar e depois em "Adicionar à Tela de Início".');
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ---------------- Inicialização ----------------
let desinscrever = [];
function conectarDados() {
  desinscrever.forEach(f => f && f());
  desinscrever = [
    estado.store.onPedidos(lista => { estado.pedidos = lista; render(); },
      err => toast(err?.code === 'permission-denied' ? erroPermissao() : 'Erro ao carregar pedidos')),
    estado.store.onConfig(cfg => { estado.config = cfg; render(); }),
    ...custos.conectar(),
    ...notas.conectar(),
    ...extracao.conectar(),
    ...financeiro.conectar(),
    ...atendimento.conectar(),
    ...painel.conectar().filter(Boolean),
    ...relatorios.conectar().filter(Boolean),
    ...vendaDireta.conectar().filter(Boolean),
    ...fluxo.conectar().filter(Boolean),
  ];
  mostrarFinanceiro();
}

// Telas: carregando, entrar (login), sem acesso, ou o app
const TELAS = { carregando: '#telaCarregando', entrar: '#telaEntrar', semAcesso: '#telaSemAcesso', app: '#app' };
function mostrarTela(nome) {
  Object.entries(TELAS).forEach(([k, sel]) => { $(sel).hidden = k !== nome; });
}

function mostrarApp() {
  mostrarTela('app');
  // sistema novo: quem é sócio começa pelo Painel; depois, volta para a última área aberta
  // Se o app foi aberto há pouco (até 30 min, ex.: voltou do WhatsApp), continua na última tela; depois disso,
  // abre sempre na tela inicial, para não "abrir em qualquer lugar".
  let area = inicioApp();
  try {
    const em = Number(localStorage.getItem('cp_area2_em')) || 0;
    if (Date.now() - em < 30 * 60 * 1000) area = localStorage.getItem('cp_area2') || area;
  } catch {}
  irPara(area, { modo: 'raiz' });
}

function mostrarTelaEntrar(aviso) {
  const f = $('#formEntrar');
  $('#entrarErro').textContent = '';
  $('#entrarAviso').hidden = !aviso;
  $('#entrarAviso').textContent = aviso || '';
  mostrarTela('entrar');
  if (!f.email.value) setTimeout(() => f.email.focus(), 50);
}

async function abrirComChave(chave, modo) {
  const cfg = window.FIREBASE_CONFIG;
  estado.chave = chave;
  estado.modo = modo;
  try {
    estado.store = await criarStoreFirebase(cfg, chave);
  } catch (err) {
    console.error(err);
    estado.store = criarStoreLocal();
    $('#avisoLocal').hidden = false;
    $('#avisoLocal').textContent = 'Não foi possível conectar à nuvem agora. Verifique a internet e abra o app de novo.';
    mostrarApp(); conectarDados();
    return;
  }
  estado.store._onErro = err => toast(err?.code === 'permission-denied' ? erroPermissao() : 'Erro ao salvar na nuvem');
  mostrarApp();
  conectarDados();
}

// Entrar com e-mail e senha
$('#formEntrar').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const erro = $('#entrarErro');
  erro.textContent = ''; $('#entrarAviso').hidden = true;
  if (!f.email.value.trim()) { erro.textContent = 'Digite o seu e-mail.'; f.email.focus(); return; }
  if (!f.senha.value) { erro.textContent = 'Digite a sua senha.'; f.senha.focus(); return; }
  if (!estado.acesso) { erro.textContent = 'Sem conexão com a internet. Tente de novo quando a conexão voltar.'; return; }
  const botao = $('#botaoEntrar');
  botao.disabled = true; botao.textContent = 'Entrando…';
  try {
    await estado.acesso.entrar(f.email.value, f.senha.value);
    f.senha.value = ''; // o resto acontece quando o Firebase confirma a conta (onUsuario)
  } catch (err) {
    erro.textContent = mensagemErro(err);
  } finally {
    botao.disabled = false; botao.textContent = 'Entrar';
  }
});

$('#entrarGoogle').addEventListener('click', async () => {
  const erro = $('#entrarErro');
  erro.textContent = ''; $('#entrarAviso').hidden = true;
  if (!estado.acesso) { erro.textContent = 'Sem conexão com a internet. Tente de novo quando a conexão voltar.'; return; }
  const botao = $('#entrarGoogle');
  botao.disabled = true;
  try {
    // no app instalado no iPhone a janela do Google não abre: vai e volta pela página do Google
    const redirecionar = ios && standalone;
    if (redirecionar) botao.querySelector('span').textContent = 'Abrindo o Google…';
    await estado.acesso.entrarComGoogle({ redirecionar }); // o resto acontece em onUsuario
  } catch (err) {
    if (err?.code !== 'auth/cancelled-popup-request') erro.textContent = mensagemErro(err);
  } finally {
    botao.disabled = false;
  }
});

$('#esqueciSenha').addEventListener('click', async () => {
  const f = $('#formEntrar');
  const erro = $('#entrarErro');
  erro.textContent = ''; $('#entrarAviso').hidden = true;
  const email = f.email.value.trim();
  if (!email) { erro.textContent = 'Digite o seu e-mail no campo acima e toque de novo em "Esqueci minha senha".'; f.email.focus(); return; }
  if (!estado.acesso) { erro.textContent = 'Sem conexão com a internet. Tente de novo quando a conexão voltar.'; return; }
  try {
    await estado.acesso.esqueciSenha(email);
    $('#entrarAviso').textContent = `Se ${email} tiver conta, chega um e-mail com o link para criar uma senha nova. Olhe também a caixa de spam.`;
    $('#entrarAviso').hidden = false;
  } catch (err) {
    erro.textContent = mensagemErro(err);
  }
});

$('#sairSemAcesso').addEventListener('click', () => estado.acesso?.sair());

async function iniciar() {
  const cfg = window.FIREBASE_CONFIG;

  if (!cfg || !cfg.apiKey) {
    estado.store = criarStoreLocal();
    $('#avisoLocal').hidden = false;
    mostrarApp();
    conectarDados();
    return;
  }

  try {
    estado.acesso = await criarAcesso(cfg);
  } catch (err) {
    // sem internet na primeira abertura
    console.error(err);
    mostrarTelaEntrar('Sem conexão com a internet agora. Verifique a conexão e abra o app de novo.');
    return;
  }

  // voltou da página do Google (app instalado no iPhone): mostra o erro, se houve
  estado.acesso.resultadoGoogle().then(err => {
    if (err && err.code !== 'auth/redirect-cancelled-by-user') { $('#entrarErro').textContent = mensagemErro(err); }
  });

  estado.acesso.onUsuario(async u => {
    const antes = estado.usuario;
    estado.usuario = u;
    if (u) {
      let perfil;
      try {
        perfil = await estado.acesso.meuPerfil(u.uid);
      } catch {
        mostrarTelaEntrar('Não foi possível conferir a sua conta agora. Verifique a internet e tente de novo.');
        return;
      }
      if (!perfil || !perfil.ativo || !perfil.chave) {
        $('#semAcessoEmail').textContent = u.email;
        mostrarTela('semAcesso');
        return;
      }
      estado.perfil = perfil;
      if (!estado.store) abrirComChave(perfil.chave, 'conta');
    } else {
      estado.perfil = null;
      // saiu da conta com o app aberto: recomeça limpo
      if (antes && estado.store) { location.reload(); return; }
      if (estado.store) return;
      mostrarTelaEntrar();
    }
  });
}

// atualiza "em X dias" quando o dia vira com o app aberto
setInterval(() => { if (!$('#app').hidden) render(); }, 60 * 60 * 1000);

iniciar();
