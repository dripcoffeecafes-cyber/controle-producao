// Custos: ficha técnica em cascata para precificar qualquer produto que a equipe monta.
// Insumos (o que se compra) + Processos (o que se faz) formam Produtos; um produto pode entrar em outro
// (café torrado → drip → box). Mudou o preço de um insumo, tudo acima recalcula na hora.
// Preço de venda por canal: preço = custo ÷ (1 − imposto − cartão − frete − comissão − margem).
// Coleções em equipes/{chave}/: custos_insumos, custos_processos, custos_produtos, custos_canais.
// Tudo aqui é só da equipe: custo nunca vai para o catálogo público nem para a página do cliente.

import * as P from './dash.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const novoId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dinheiro = v => brl.format(Number(v) || 0);
// custo unitário pode ser centavos de centavo (1 g de café): mostra até 4 casas quando precisa
const dinheiroFino = v => {
  const n = Number(v) || 0;
  if (n && Math.abs(n) < 0.1) return 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  return brl.format(n);
};
// impressão por lado: sempre 3 casas, como no estudo (R$ 0,063)
const dinheiro3 = v => 'R$ ' + (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const pct = v => `${(Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const num = v => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
function lerNumero(txt) {
  if (txt == null) return 0;
  let s = String(txt).replace(/[^\d,.-]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}
const paraCampo = n => (n || n === 0) && n !== '' ? String(n).replace('.', ',') : '';

export const UNIDADES = { g: 'grama (g)', ml: 'mililitro (ml)', un: 'unidade (un)' };
// Revenda = produto comprado pronto para ir na box (xícara, coador, acessório): custo fixo por unidade.
// Impressão = custo de imprimir UM LADO de um sachê (tinta/toner + peças e desgaste); unidade "lado".
export const GRUPOS_INSUMO = ['Café', 'Embalagem', 'Material', 'Impressão', 'Frete', 'Revenda', 'Outro'];
export const REVENDA = 'Revenda';
export const IMPRESSAO = 'Impressão';
export const LADOS = { frente: 'Frente', verso: 'Verso' };
// Estudo de custo de impressão e amortização da Drip Coffee Label (21/11/2026): sachê kraft 10 x 12 cm,
// cobertura de 6% a 15% do sachê, rendimentos de tinta/toner e peças cortados pela metade (50% de vida útil)
// para absorver o desgaste das bordas seladas e das limpezas de cabeçote. Valores por lado impresso.
// Aparecem sozinhos na aba Insumos; editar grava no Firebase com o mesmo id; excluir só esconde (apagado: true).
const OBS_ESTUDO = 'Estudo de custo de impressão (21/11/2026): cobertura de 6% a 15% do sachê; rendimentos cortados pela metade (50% de vida útil).';
export const IMPRESSAO_PADRAO = [
  { id: 'imp-base', nome: 'Custo-base padrão (teto)', tinta: null, desgaste: null, preco: 0.10,
    obs: 'Valor para a precificação: cobre arte em preto e colorida na Canon GX4010, com reserva para cabeça de impressão, caixa de manutenção e tinta pigmentada. Kit de 50: R$ 5,00. ' + OBS_ESTUDO },
  { id: 'imp-gx4010-preto', nome: 'Canon MAXIFY GX4010 · preto', tinta: 0.017, desgaste: 0.046,
    obs: 'Tinta GI-16BK. Peças: cabeça QY6-0091-000 e caixa de manutenção MC-G03. Impressão a frio, sem risco de empenar as soldas. ' + OBS_ESTUDO },
  { id: 'imp-gx4010-cor', nome: 'Canon MAXIFY GX4010 · com detalhes coloridos', tinta: 0.042, desgaste: 0.046,
    obs: 'Kit de tintas GI-16. Peças: cabeça QY6-0091-000 e caixa de manutenção MC-G03. Cerca de 63% mais barata que a laser colorida. ' + OBS_ESTUDO },
  { id: 'imp-l6412-preto', nome: 'Brother HL-L6412DW · preto (reserva)', tinta: 0.021, desgaste: 0.050,
    obs: 'Toner TN-3662XL. Laser monocromática de reserva. ' + OBS_ESTUDO },
  { id: 'imp-l8360-preto', nome: 'Brother HL-L8360CDW · preto', tinta: 0.065, desgaste: 0.096,
    obs: 'Toner TN-419BK. Laser colorida (fusor quente). ' + OBS_ESTUDO },
  { id: 'imp-l8360-cor', nome: 'Brother HL-L8360CDW · com detalhes coloridos', tinta: 0.145, desgaste: 0.096,
    obs: 'Kit de toners TN-419. Laser colorida (fusor quente). ' + OBS_ESTUDO },
].map(i => ({ grupo: IMPRESSAO, unidade: 'lado', rende: 1, perda: 0, padrao: true, ...i,
  preco: i.preco ?? Math.round(((i.tinta || 0) + (i.desgaste || 0)) * 10000) / 10000 }));
export const ehImpressaoPadrao = id => IMPRESSAO_PADRAO.some(i => i.id === id);
// junta os padrões do estudo com o que está salvo (o salvo vence; apagado some)
export function mesclarInsumos(salvos) {
  const porId = new Map(salvos.map(i => [i.id, i]));
  const extras = IMPRESSAO_PADRAO.filter(i => !porId.has(i.id));
  return [...salvos, ...extras].filter(i => !i.apagado);
}
// lado impresso do sachê na ficha: componente { tipo: 'insumo', ref, qtd: 1, lado: 'frente' | 'verso' }
export const ehLado = c => !!(c && c.lado && LADOS[c.lado]);
export const TIPOS_PRODUTO = ['Café', 'Drip', 'Box', 'Kit', 'Outro'];
// Box e Kit usam o montador por blocos em vez da ficha livre
export const ehBox = tipo => tipo === 'Box' || tipo === 'Kit';
// Canais padrão (aparecem até a equipe editar; aí passam a vir do Firebase)
export const CANAIS_PADRAO = [
  { id: 'site', nome: 'Site / loja', imposto: 4, cartao: 3.9, frete: 0, comissao: 0, margem: 40 },
  { id: 'assinatura', nome: 'Assinatura', imposto: 4, cartao: 3.9, frete: 0, comissao: 0, margem: 35 },
  { id: 'atacado', nome: 'Atacado / corporativo', imposto: 4, cartao: 0, frete: 0, comissao: 0, margem: 25 },
];

// ---------------- Cálculo (puro, sem tela) ----------------
// insumo: { preco, rende, unidade, perda }  → custo por unidade de uso, já com a perda
export function custoInsumo(i) {
  const rende = Number(i.rende) || 0;
  if (!rende) return 0;
  const perda = Math.min(99, Math.max(0, Number(i.perda) || 0));
  return (Number(i.preco) || 0) / rende / (1 - perda / 100);
}
// processo: { custoHora, minutos, unidades } → custo por unidade produzida
export function custoProcesso(p) {
  const un = Number(p.unidades) || 1;
  return (Number(p.custoHora) || 0) / 60 * (Number(p.minutos) || 0) / un;
}
// produto: { componentes: [{ tipo: 'insumo'|'processo'|'produto', ref, qtd }], perda }
// Devolve o detalhe por componente e o total. "pilha" evita produto dentro dele mesmo.
export function custoProduto(prod, dados, pilha = []) {
  const linhas = [];
  let insumos = 0, processos = 0, subprodutos = 0;
  if (!prod || pilha.includes(prod.id)) return { linhas, insumos, processos, subprodutos, base: 0, total: 0, ciclo: true };
  for (const c of prod.componentes || []) {
    const qtd = Number(c.qtd) || 0;
    let nome = '?', unit = 0, unidade = '', faltando = false, ciclo = false;
    if (c.tipo === 'insumo') {
      const i = dados.insumos.find(x => x.id === c.ref);
      if (i) { nome = i.nome; unit = custoInsumo(i); unidade = i.unidade || 'un'; } else faltando = true;
    } else if (c.tipo === 'processo') {
      const p = dados.processos.find(x => x.id === c.ref);
      if (p) { nome = p.nome; unit = custoProcesso(p); unidade = 'un'; } else faltando = true;
    } else {
      const s = dados.produtos.find(x => x.id === c.ref);
      if (s) {
        nome = s.nome; unidade = 'un';
        const r = custoProduto(s, dados, [...pilha, prod.id]);
        unit = r.total; ciclo = r.ciclo;
      } else faltando = true;
    }
    const sub = unit * qtd;
    if (c.tipo === 'insumo') insumos += sub; else if (c.tipo === 'processo') processos += sub; else subprodutos += sub;
    linhas.push({ ...c, nome, unit, unidade, sub, faltando, ciclo });
  }
  const base = insumos + processos + subprodutos;
  const perda = Math.min(99, Math.max(0, Number(prod.perda) || 0));
  const total = base / (1 - perda / 100);
  return { linhas, insumos, processos, subprodutos, base, perda, total, ciclo: linhas.some(l => l.ciclo) };
}
// canal: { imposto, cartao, frete, comissao, margem } (todos em % do preço de venda)
export const variaveisCanal = c => ['imposto', 'cartao', 'frete', 'comissao'].reduce((s, k) => s + (Number(c[k]) || 0), 0);
export function precoSugerido(custo, canal) {
  const divisor = 1 - (variaveisCanal(canal) + (Number(canal.margem) || 0)) / 100;
  if (divisor <= 0) return null;
  return custo / divisor;
}
// quanto sobra de um preço praticado, depois do custo e das taxas do canal
export function resultadoDoPreco(preco, custo, canal) {
  const p = Number(preco) || 0;
  if (!p) return null;
  const taxas = p * variaveisCanal(canal) / 100;
  const lucro = p - taxas - custo;
  return { taxas, lucro, margem: lucro / p * 100, markup: custo ? p / custo : 0 };
}

export function criarCustos(ctx) {
  // ctx: { store: () => store, toast, quem }
  const D = { insumos: mesclarInsumos([]), insumosSalvos: [], processos: [], produtos: [], canais: [], itens: [], aba: 'produtos', busca: '', canalId: '' };
  const area = $('#areaCustos');
  const lista = $('#custosLista');

  const canais = () => D.canais.length ? D.canais : CANAIS_PADRAO;
  const canalAtual = () => canais().find(c => c.id === D.canalId) || canais()[0];
  const nomeAba = { produtos: 'produto', insumos: 'insumo', processos: 'processo', canais: 'canal' };
  const ordenar = (a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
  const bate = (t) => !D.busca.trim() || String(t).toLowerCase().includes(D.busca.trim().toLowerCase());

  // ---------------- Tela ----------------
  function render() {
    $$('#custosAbas button').forEach(b => b.setAttribute('aria-selected', b.dataset.aba === D.aba));
    const fab = $('#novoCusto');
    fab.querySelector('span').textContent = `Novo ${nomeAba[D.aba]}`;
    $('#custosCanal').hidden = D.aba !== 'produtos';
    renderSeletorCanal();
    const f = { produtos: renderProdutos, insumos: renderInsumos, processos: renderProcessos, canais: renderCanais }[D.aba];
    lista.innerHTML = f();
    renderResumo();
  }

  // Painel do topo: o tamanho da ficha técnica, as fichas com problema e os maiores custos (só custo, nunca preço)
  function renderResumo() {
    const el = $('#custosResumo');
    if (!el) return;
    const fichas = D.produtos.map(p => ({ p, r: custoProduto(p, D) }));
    const comProblema = fichas.filter(({ r }) => r.ciclo || !r.linhas.length || r.linhas.some(l => l.faltando)).length;
    const insumosSemCusto = D.insumos.filter(i => !(custoInsumo(i) > 0)).length;
    const tipos = [...new Set(fichas.map(({ p }) => p.tipo || 'Outro'))];
    const cores = ['pd-producao', 'pd-fila', 'pd-pronto', 'ld-orcamento', 'ld-perdido'];
    el.innerHTML = P.painel(
      P.numeros([
        { rot: 'Fichas de produto', val: P.num(D.produtos.length), nota: !D.produtos.length ? 'nenhuma montada ainda' : comProblema ? `${P.plural(comProblema, 'precisa', 'precisam')} de ajuste` : 'todas completas', alerta: comProblema > 0 },
        { rot: 'Insumos', val: P.num(D.insumos.length), nota: insumosSemCusto ? `${P.num(insumosSemCusto)} sem custo` : 'todos com custo', alerta: insumosSemCusto > 0 },
        { rot: 'Processos', val: P.num(D.processos.length), nota: 'etapas com custo' },
        { rot: 'Canais', val: P.num(canais().length), nota: 'de venda com taxas' },
      ]),
      P.cartao('Fichas por tipo', P.plural(D.produtos.length, 'produto', 'produtos'), !D.produtos.length ? '<p class="ge-vazio">Monte a primeira ficha na aba Produtos.</p>' :
        P.partes(tipos.map((t, i) => ({ id: cores[i % cores.length], nome: t, valor: fichas.filter(({ p }) => (p.tipo || 'Outro') === t).length })))),
      P.cartao('Maiores custos', 'Custo de 1 unidade, pela ficha técnica',
        P.barras(fichas.filter(({ r }) => r.total > 0).sort((a, b) => b.r.total - a.r.total).slice(0, 5)
          .map(({ p, r }) => ({ nome: p.nome || 'Sem nome', valor: r.total, detalhe: p.tipo || '' })), dinheiro)),
    );
  }

  function renderSeletorCanal() {
    const sel = $('#custosCanal');
    const atual = canalAtual();
    sel.innerHTML = canais().map(c => `<option value="${esc(c.id)}" ${c.id === atual.id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('');
  }

  function vazio(titulo, texto, acao) {
    return `<div class="vazio"><h2>${titulo}</h2><p>${texto}</p><button class="btn btn-primary" data-cacao="novo">${acao}</button></div>`;
  }

  function renderProdutos() {
    const itens = D.produtos.filter(p => bate(`${p.nome} ${p.tipo}`)).sort(ordenar);
    if (!D.produtos.length) return vazio('Nenhum produto ainda', 'Cadastre primeiro os insumos e os processos; depois monte a ficha de cada produto (café, drip, box).', 'Cadastrar produto');
    if (!itens.length) return '<div class="vazio"><h2>Nada encontrado</h2><p>Ajuste a busca.</p></div>';
    const canal = canalAtual();
    const grupos = {};
    itens.forEach(p => { (grupos[p.tipo || 'Outro'] ||= []).push(p); });
    return TIPOS_PRODUTO.filter(t => grupos[t]).map(t => `
      <p class="item-cat">${esc(t)}</p>
      <div class="custos-grade">${grupos[t].map(p => cartaoProduto(p, canal)).join('')}</div>`).join('');
  }

  function cartaoProduto(p, canal) {
    const r = custoProduto(p, D);
    const sug = precoSugerido(r.total, canal);
    const res = resultadoDoPreco(p.precoAtual, r.total, canal);
    const problemas = r.linhas.filter(l => l.faltando).length;
    const chips = [];
    if (p.ciclo) chips.push(`<span class="chip chip-site">${esc(p.ciclo)}</span>`);
    if (r.ciclo) chips.push('<span class="chip atrasado">Produto dentro dele mesmo</span>');
    if (problemas) chips.push(`<span class="chip atrasado">${problemas} item apagado</span>`);
    if (!r.linhas.length) chips.push('<span class="chip prevista">Sem componentes</span>');
    if (res) {
      const cls = res.margem >= (Number(canal.margem) || 0) ? 'pago' : res.margem > 0 ? 'hoje' : 'atrasado';
      chips.push(`<span class="chip ${cls}">Hoje ${dinheiro(p.precoAtual)} · margem ${pct(res.margem)}</span>`);
    }
    return `
    <article class="comanda sem-pos custo-card" data-id="${esc(p.id)}">
      <div class="corpo">
        <div class="abrir" role="button" tabindex="0" data-cacao="editar" aria-label="Abrir ${esc(p.nome)}">
          <div class="cab"><span class="cliente">${esc(p.tipo || 'Produto')} · ${r.linhas.length} ${r.linhas.length === 1 ? 'componente' : 'componentes'}</span></div>
          <p class="descricao custo-nome">${esc(p.nome)}</p>
          <div class="custo-numeros">
            <div><span>Custo</span><strong>${dinheiro(r.total)}</strong></div>
            <div><span>Sugerido · ${esc(canal.nome)}</span><strong class="acento">${sug == null ? '—' : dinheiro(sug)}</strong></div>
          </div>
          <div class="chips">${chips.join('')}</div>
        </div>
      </div>
    </article>`;
  }

  // produtos da aba Produtos com custo que ainda não viraram insumo de revenda
  const importaveis = () => D.itens.filter(it => Number(it.custo) > 0 && !D.insumos.some(i => i.origemItem === it.id));

  function renderInsumos() {
    const itens = D.insumos.filter(i => bate(`${i.nome} ${i.grupo}`)).sort(ordenar);
    const botaoImportar = importaveis().length
      ? `<p class="custos-aviso"><button type="button" class="btn btn-sm" data-cacao="importar">Trazer da aba Produtos (${importaveis().length})</button> <span class="muted-inline">produtos com custo cadastrado viram itens de revenda</span></p>`
      : '';
    if (!D.insumos.length) return vazio('Nenhum insumo ainda', 'Insumo é tudo que você compra: café torrado, filtro de drip, envelope, caixa, etiqueta, frete, e os itens de revenda (xícara, acessório) que vão na box.', 'Cadastrar insumo') + botaoImportar;
    if (!itens.length) return '<div class="vazio"><h2>Nada encontrado</h2><p>Ajuste a busca.</p></div>';
    const grupos = {};
    itens.forEach(i => { (grupos[i.grupo || 'Outro'] ||= []).push(i); });
    return botaoImportar + `<div class="item-lista">${GRUPOS_INSUMO.filter(g => grupos[g]).map(g => `
      <p class="item-cat">${esc(g)}</p>
      ${grupos[g].map(i => `
        <button type="button" class="prod-linha custo-linha" data-id="${esc(i.id)}" data-cacao="editar">
          <span class="custo-linha-txt">
            <span class="item-nome">${esc(i.nome)}</span>
            <small>${resumoInsumo(i)}</small>
          </span>
          <span class="custo-unit"><b>${i.grupo === IMPRESSAO ? dinheiro3(custoInsumo(i)) : dinheiroFino(custoInsumo(i))}</b><small>por ${esc(i.unidade || 'un')}</small></span>
        </button>`).join('')}`).join('')}</div>`;
  }

  function resumoInsumo(i) {
    if (i.grupo === REVENDA) return `custo fixo${i.origemItem ? ' · da aba Produtos' : ''}`;
    if (i.grupo === IMPRESSAO) {
      const partes = Number(i.tinta) || Number(i.desgaste) ? `tinta ${dinheiro3(i.tinta)} + desgaste ${dinheiro3(i.desgaste)}` : 'custo fechado';
      return `${partes} · kit de 50 ${dinheiro(custoInsumo(i) * 50)}${i.padrao ? ' · do estudo' : ''}`;
    }
    return `${dinheiro(i.preco)} rende ${num(i.rende)} ${esc(i.unidade || 'un')}${Number(i.perda) ? ` · perda ${pct(i.perda)}` : ''}`;
  }

  async function importarDaAbaProdutos() {
    const lista = importaveis();
    if (!lista.length) return;
    if (!confirm(`Trazer ${lista.length} produto(s) com custo da aba Produtos como itens de revenda? O custo é copiado (se mudar lá, ajuste aqui também).`)) return;
    for (const it of lista) {
      await ctx.store().salvarDoc('custos_insumos', {
        id: novoId(), nome: it.nome, grupo: REVENDA, preco: Number(it.custo) || 0, rende: 1, unidade: 'un', perda: 0,
        obs: '', origemItem: it.id, criadoEm: new Date().toISOString(), criadoPor: ctx.quem(),
        atualizadoEm: new Date().toISOString(), atualizadoPor: ctx.quem(),
      });
    }
    ctx.toast(`${lista.length} item(ns) de revenda cadastrados`);
  }

  function renderProcessos() {
    const itens = D.processos.filter(p => bate(p.nome)).sort(ordenar);
    if (!D.processos.length) return vazio('Nenhum processo ainda', 'Processo é o trabalho da equipe: envasar drips, selar, moer, montar a box. Informe o custo da hora e quanto tempo leva por lote.', 'Cadastrar processo');
    if (!itens.length) return '<div class="vazio"><h2>Nada encontrado</h2><p>Ajuste a busca.</p></div>';
    return `<div class="item-lista">${itens.map(p => `
      <button type="button" class="prod-linha custo-linha" data-id="${esc(p.id)}" data-cacao="editar">
        <span class="custo-linha-txt">
          <span class="item-nome">${esc(p.nome)}</span>
          <small>${dinheiro(p.custoHora)}/h · ${num(p.minutos)} min para ${num(p.unidades || 1)} un</small>
        </span>
        <span class="custo-unit"><b>${dinheiroFino(custoProcesso(p))}</b><small>por un</small></span>
      </button>`).join('')}</div>`;
  }

  function renderCanais() {
    const lista = canais();
    const aviso = D.canais.length ? '' : '<p class="muted custos-aviso">Estes são os canais padrão. Toque num canal para ajustar as taxas e a margem; a partir daí ficam salvos para toda a equipe.</p>';
    return aviso + `<div class="item-lista">${lista.map(c => `
      <button type="button" class="prod-linha custo-linha" data-id="${esc(c.id)}" data-cacao="editar">
        <span class="custo-linha-txt">
          <span class="item-nome">${esc(c.nome)}</span>
          <small>Imposto ${pct(c.imposto)} · cartão ${pct(c.cartao)}${Number(c.frete) ? ` · frete ${pct(c.frete)}` : ''}${Number(c.comissao) ? ` · comissão ${pct(c.comissao)}` : ''}</small>
        </span>
        <span class="custo-unit"><b>${pct(c.margem)}</b><small>margem</small></span>
      </button>`).join('')}</div>
      <p class="muted custos-aviso">A margem é sobre o preço de venda (o que sobra depois do custo e das taxas), não sobre o custo. Preço sugerido = custo ÷ (1 − taxas − margem).</p>`;
  }

  // ---------------- Salvar ----------------
  const colecao = { produtos: 'custos_produtos', insumos: 'custos_insumos', processos: 'custos_processos', canais: 'custos_canais' };
  async function salvar(aba, d, msg) {
    d.atualizadoEm = new Date().toISOString();
    d.atualizadoPor = ctx.quem();
    await ctx.store().salvarDoc(colecao[aba], d);
    if (msg) ctx.toast(msg);
  }
  async function excluir(aba, d) {
    await ctx.store().excluirDoc(colecao[aba], d.id);
    ctx.toast(`${d.nome} excluído`, { texto: 'Desfazer', fn: () => ctx.store().salvarDoc(colecao[aba], d) });
  }
  // Ao editar um canal padrão pela primeira vez, grava todos os padrões (senão os outros sumiriam da lista)
  async function garantirCanais() {
    if (D.canais.length) return;
    for (const c of CANAIS_PADRAO) await ctx.store().salvarDoc('custos_canais', { ...c });
  }

  // ---------------- Formulários simples: insumo, processo, canal ----------------
  const dlgInsumo = $('#dlgInsumo'), fIns = $('#formInsumo');
  const dlgProc = $('#dlgProcesso'), fProc = $('#formProcesso');
  const dlgCanal = $('#dlgCanal'), fCan = $('#formCanal');
  let editando = null;

  fIns.grupo.innerHTML = GRUPOS_INSUMO.map(g => `<option>${g}</option>`).join('');
  fIns.unidade.innerHTML = Object.entries(UNIDADES).map(([v, t]) => `<option value="${v}">${t}</option>`).join('');

  function abrirInsumo(i) {
    editando = i || null;
    fIns.reset();
    $('#insumoTitulo').textContent = i ? 'Editar insumo' : 'Novo insumo';
    $('#excluirInsumo').hidden = !i;
    $('#insumoErro').textContent = '';
    const d = i || { grupo: 'Café', unidade: 'g' };
    fIns.nome.value = d.nome || '';
    fIns.grupo.value = d.grupo || 'Outro';
    fIns.preco.value = paraCampo(d.preco);
    fIns.rende.value = paraCampo(d.rende);
    fIns.unidade.value = d.unidade || 'un';
    fIns.perda.value = paraCampo(d.perda);
    fIns.tinta.value = paraCampo(d.tinta);
    fIns.desgaste.value = paraCampo(d.desgaste);
    fIns.obs.value = d.obs || '';
    modoInsumo();
    dlgInsumo.showModal();
    if (!i) fIns.nome.focus();
  }
  const ehRevenda = () => fIns.grupo.value === REVENDA;
  const ehImpressao = () => fIns.grupo.value === IMPRESSAO;
  // Revenda: só o custo fixo por unidade (rende 1 un, sem perda). Impressão: custo por lado (tinta + desgaste).
  function modoInsumo() {
    const rev = ehRevenda(), imp = ehImpressao();
    $('#insumoCompra').hidden = rev || imp;
    $('#insumoCampoRende').hidden = rev || imp;
    $('#insumoRevenda').hidden = !rev;
    $('#insumoImpressao').hidden = !imp;
    $('#insumoRotuloPreco').textContent = rev ? 'Custo por unidade (R$)' : imp ? 'Custo por lado (R$)' : 'Preço pago (R$)';
    previaInsumo();
  }
  // impressão com tinta e desgaste preenchidos: o custo por lado é a soma
  function somaImpressao() {
    const t = lerNumero(fIns.tinta.value), d = lerNumero(fIns.desgaste.value);
    return t || d ? Math.round((t + d) * 10000) / 10000 : null;
  }
  function previaInsumo() {
    if (ehImpressao()) {
      const soma = somaImpressao();
      if (soma != null && document.activeElement !== fIns.preco) fIns.preco.value = paraCampo(soma);
      const c = soma ?? lerNumero(fIns.preco.value);
      $('#insumoPrevia').innerHTML = c
        ? `Custo por lado: <b>${dinheiro3(c)}</b> · frente e verso <b>${dinheiro3(c * 2)}</b> · kit de 50 sachês (1 lado) <b>${dinheiro(c * 50)}</b>`
        : 'Informe a tinta e o desgaste por lado, ou o custo fechado por lado.';
      return;
    }
    if (ehRevenda()) {
      const c = lerNumero(fIns.preco.value);
      $('#insumoPrevia').innerHTML = c ? `Custo por unidade: <b>${dinheiro(c)}</b> (item comprado pronto, custo fixo)` : 'Informe o custo de 1 unidade.';
      return;
    }
    const i = { preco: lerNumero(fIns.preco.value), rende: lerNumero(fIns.rende.value), perda: lerNumero(fIns.perda.value) };
    const c = custoInsumo(i);
    $('#insumoPrevia').innerHTML = c
      ? `Custo por ${esc(fIns.unidade.value)}: <b>${dinheiroFino(c)}</b>${i.perda ? ` <span class="muted-inline">(já com ${pct(i.perda)} de perda)</span>` : ''}`
      : 'Preencha o preço e o rendimento para ver o custo por unidade.';
  }
  fIns.addEventListener('input', previaInsumo);
  fIns.addEventListener('change', e => { if (e.target.name === 'grupo') modoInsumo(); else previaInsumo(); });
  fIns.addEventListener('submit', async e => {
    e.preventDefault();
    const nome = fIns.nome.value.trim();
    const rev = ehRevenda(), imp = ehImpressao();
    const soma = imp ? somaImpressao() : null;
    const preco = soma ?? lerNumero(fIns.preco.value), rende = rev || imp ? 1 : lerNumero(fIns.rende.value);
    if (!nome) { $('#insumoErro').textContent = 'Dê um nome ao insumo.'; fIns.nome.focus(); return; }
    if (!rende) { $('#insumoErro').textContent = 'Informe quanto rende (ex.: 1000 g, 100 un).'; fIns.rende.focus(); return; }
    const d = {
      ...(editando || {}), id: editando?.id || novoId(), nome, grupo: fIns.grupo.value, preco, rende,
      unidade: rev ? 'un' : imp ? 'lado' : fIns.unidade.value, perda: rev || imp ? 0 : lerNumero(fIns.perda.value), obs: fIns.obs.value.trim(),
      criadoEm: editando?.criadoEm || new Date().toISOString(), criadoPor: editando?.criadoPor || ctx.quem(),
    };
    if (imp) { d.tinta = lerNumero(fIns.tinta.value) || null; d.desgaste = lerNumero(fIns.desgaste.value) || null; }
    else { delete d.tinta; delete d.desgaste; }
    delete d.apagado;
    dlgInsumo.close();
    await salvar('insumos', d, editando ? 'Insumo salvo' : 'Insumo cadastrado');
  });
  $('#excluirInsumo').addEventListener('click', async () => {
    const usado = D.produtos.filter(p => (p.componentes || []).some(c => c.tipo === 'insumo' && c.ref === editando.id));
    if (usado.length && !confirm(`${editando.nome} entra em ${usado.length} produto(s): ${usado.map(p => p.nome).join(', ')}. Excluir mesmo assim?`)) return;
    if (!usado.length && !confirm(`Excluir ${editando.nome}?`)) return;
    dlgInsumo.close();
    // os do estudo não somem de verdade: ficam marcados como apagados (senão voltariam sozinhos)
    if (ehImpressaoPadrao(editando.id)) {
      const d = { ...editando };
      await ctx.store().salvarDoc('custos_insumos', { ...d, apagado: true });
      ctx.toast(`${d.nome} excluído`, { texto: 'Desfazer', fn: () => { const v = { ...d }; delete v.apagado; ctx.store().salvarDoc('custos_insumos', v); } });
      return;
    }
    await excluir('insumos', editando);
  });

  function abrirProcesso(p) {
    editando = p || null;
    fProc.reset();
    $('#processoTitulo').textContent = p ? 'Editar processo' : 'Novo processo';
    $('#excluirProcesso').hidden = !p;
    $('#processoErro').textContent = '';
    const d = p || {};
    fProc.nome.value = d.nome || '';
    fProc.custoHora.value = paraCampo(d.custoHora);
    fProc.minutos.value = paraCampo(d.minutos);
    fProc.unidades.value = paraCampo(d.unidades);
    fProc.obs.value = d.obs || '';
    previaProcesso();
    dlgProc.showModal();
    if (!p) fProc.nome.focus();
  }
  function previaProcesso() {
    const c = custoProcesso({ custoHora: lerNumero(fProc.custoHora.value), minutos: lerNumero(fProc.minutos.value), unidades: lerNumero(fProc.unidades.value) });
    $('#processoPrevia').innerHTML = c ? `Custo por unidade: <b>${dinheiroFino(c)}</b>` : 'Preencha o custo da hora, os minutos e as unidades por lote.';
  }
  fProc.addEventListener('input', previaProcesso);
  fProc.addEventListener('submit', async e => {
    e.preventDefault();
    const nome = fProc.nome.value.trim();
    if (!nome) { $('#processoErro').textContent = 'Dê um nome ao processo.'; fProc.nome.focus(); return; }
    const d = {
      ...(editando || {}), id: editando?.id || novoId(), nome,
      custoHora: lerNumero(fProc.custoHora.value), minutos: lerNumero(fProc.minutos.value), unidades: lerNumero(fProc.unidades.value) || 1,
      obs: fProc.obs.value.trim(),
      criadoEm: editando?.criadoEm || new Date().toISOString(), criadoPor: editando?.criadoPor || ctx.quem(),
    };
    dlgProc.close();
    await salvar('processos', d, editando ? 'Processo salvo' : 'Processo cadastrado');
  });
  $('#excluirProcesso').addEventListener('click', async () => {
    if (!confirm(`Excluir ${editando.nome}?`)) return;
    dlgProc.close();
    await excluir('processos', editando);
  });

  function abrirCanal(c) {
    editando = c || null;
    fCan.reset();
    $('#canalTitulo').textContent = c ? 'Editar canal' : 'Novo canal';
    $('#excluirCanal').hidden = !c || canais().length <= 1;
    $('#canalErro').textContent = '';
    const d = c || { imposto: 4, cartao: 3.9, frete: 0, comissao: 0, margem: 35 };
    fCan.nome.value = d.nome || '';
    ['imposto', 'cartao', 'frete', 'comissao', 'margem'].forEach(k => { fCan[k].value = paraCampo(d[k]); });
    previaCanal();
    dlgCanal.showModal();
    if (!c) fCan.nome.focus();
  }
  function lerCanal() {
    const c = {};
    ['imposto', 'cartao', 'frete', 'comissao', 'margem'].forEach(k => { c[k] = lerNumero(fCan[k].value); });
    return c;
  }
  function previaCanal() {
    const c = lerCanal();
    const sug = precoSugerido(100, c);
    $('#canalPrevia').innerHTML = sug == null
      ? '<span class="erro-inline">Taxas + margem chegam a 100% ou mais: assim não existe preço.</span>'
      : `Exemplo: um produto que custa <b>R$ 100</b> sai por <b>${dinheiro(sug)}</b> neste canal (markup ${num(sug / 100)}×).`;
  }
  fCan.addEventListener('input', previaCanal);
  fCan.addEventListener('submit', async e => {
    e.preventDefault();
    const nome = fCan.nome.value.trim();
    if (!nome) { $('#canalErro').textContent = 'Dê um nome ao canal.'; fCan.nome.focus(); return; }
    const c = lerCanal();
    if (precoSugerido(100, c) == null) { $('#canalErro').textContent = 'Taxas + margem precisam somar menos de 100%.'; return; }
    await garantirCanais();
    const d = { ...(editando || {}), id: editando?.id || novoId(), nome, ...c };
    dlgCanal.close();
    await salvar('canais', d, editando ? 'Canal salvo' : 'Canal cadastrado');
  });
  $('#excluirCanal').addEventListener('click', async () => {
    if (!confirm(`Excluir o canal ${editando.nome}?`)) return;
    await garantirCanais();
    dlgCanal.close();
    await excluir('canais', editando);
  });

  // ---------------- Formulário do produto (ficha técnica) ----------------
  const dlgProd = $('#dlgProdutoCusto'), fProd = $('#formProdutoCusto');
  let rascunho = null; // { componentes: [...] } enquanto edita
  fProd.tipo.innerHTML = TIPOS_PRODUTO.map(t => `<option>${t}</option>`).join('');

  // copia = abrir como novo, já preenchido (Duplicar)
  function abrirProduto(p, copia) {
    editando = copia ? null : (p || null);
    fProd.reset();
    $('#produtoCustoTitulo').textContent = editando ? 'Editar ficha' : 'Nova ficha de produto';
    $('#excluirProdutoCusto').hidden = !editando;
    $('#duplicarProdutoCusto').hidden = !editando;
    $('#produtoCustoErro').textContent = '';
    const d = p || { tipo: 'Café' };
    fProd.nome.value = copia ? `${d.nome || ''} (cópia)` : (d.nome || '');
    fProd.tipo.value = d.tipo || 'Outro';
    fProd.ciclo.value = copia ? '' : (d.ciclo || '');
    fProd.perda.value = paraCampo(d.perda);
    fProd.precoAtual.value = paraCampo(d.precoAtual);
    fProd.obs.value = d.obs || '';
    rascunho = { id: editando ? d.id : '__novo__', componentes: (d.componentes || []).map(c => ({ ...c })) };
    if (!p) impressaoInicial();
    preencherOpcoesComponente();
    modoFicha();
    dlgProd.showModal();
    if (!p) fProd.nome.focus();
    if (copia) { fProd.nome.focus(); fProd.nome.select(); }
  }
  $('#duplicarProdutoCusto').addEventListener('click', () => {
    const base = { ...produtoDoForm(), obs: fProd.obs.value };
    abrirProduto(base, true);
  });

  // Box/Kit: montador por blocos; o resto: ficha livre
  function modoFicha() {
    const box = ehBox(fProd.tipo.value);
    $('#campoCiclo').hidden = !box;
    $('#boxBlocos').hidden = !box;
    $('.comp-add', fProd).hidden = box;
    $('#compLista').hidden = box;
    $('#compRotulo').textContent = box ? 'Monte a box (1 unidade)' : 'Composição de 1 unidade';
    $('#fichaImpressao').hidden = box;
    renderImpressao();
    if (box) renderBox(); else renderComponentes();
  }
  // Impressão do sachê: um insumo do grupo Impressão para a frente e outro para o verso (1 lado cada)
  const ladoDe = lado => rascunho.componentes.find(c => c.lado === lado);
  function renderImpressao() {
    const opcoes = D.insumos.filter(i => i.grupo === IMPRESSAO)
      .sort((a, b) => (b.id === 'imp-base') - (a.id === 'imp-base') || ordenar(a, b));
    Object.keys(LADOS).forEach(lado => {
      const sel = $(`#fichaImpressao [data-lado="${lado}"]`);
      const atual = ladoDe(lado);
      const faltando = atual && !opcoes.some(i => i.id === atual.ref);
      sel.innerHTML = '<option value="">Sem impressão</option>'
        + opcoes.map(i => `<option value="${esc(i.id)}" ${atual?.ref === i.id ? 'selected' : ''}>${esc(i.nome)} · ${esc(dinheiro3(custoInsumo(i)))}</option>`).join('')
        + (faltando ? `<option value="${esc(atual.ref)}" selected>(insumo apagado)</option>` : '');
    });
  }
  $('#fichaImpressao').addEventListener('change', e => {
    const lado = e.target.dataset.lado; if (!lado) return;
    const i = rascunho.componentes.findIndex(c => c.lado === lado);
    if (i >= 0) rascunho.componentes.splice(i, 1);
    if (e.target.value) {
      const novo = { tipo: 'insumo', ref: e.target.value, qtd: 1, lado };
      // frente antes do verso, logo no começo da lista
      const pos = lado === 'frente' ? 0 : rascunho.componentes.filter(c => c.lado === 'frente').length;
      rascunho.componentes.splice(pos, 0, novo);
    }
    if (ehBox(fProd.tipo.value)) renderBox(); else renderComponentes();
  });
  // ficha nova de drip: frente e verso já começam no custo-base do estudo (dá para trocar)
  function impressaoInicial() {
    if (fProd.tipo.value !== 'Drip' || rascunho.componentes.some(ehLado)) return;
    if (!D.insumos.some(i => i.id === 'imp-base')) return;
    rascunho.componentes.unshift({ tipo: 'insumo', ref: 'imp-base', qtd: 1, lado: 'frente' }, { tipo: 'insumo', ref: 'imp-base', qtd: 1, lado: 'verso' });
  }
  fProd.tipo.addEventListener('change', () => { if (!editando) impressaoInicial(); modoFicha(); });

  // Blocos do montador de box. Cada item pode ser produto (ficha), insumo ou processo.
  const BLOCOS_BOX = [
    { id: 'cafes', titulo: 'Cafés', vazio: 'Cadastre a ficha do café (tipo Café) para ele aparecer aqui.', itens: () => D.produtos.filter(p => p.tipo === 'Café' && p.id !== rascunho.id).map(p => ({ tipo: 'produto', ref: p.id })) },
    { id: 'drips', titulo: 'Drips', vazio: 'Cadastre a ficha do drip (tipo Drip) para ele aparecer aqui.', itens: () => D.produtos.filter(p => p.tipo === 'Drip' && p.id !== rascunho.id).map(p => ({ tipo: 'produto', ref: p.id })) },
    { id: 'revenda', titulo: 'Itens de revenda', vazio: 'Cadastre insumos no grupo Revenda (xícara, coador, acessório) ou traga da aba Produtos.', itens: () => D.insumos.filter(i => i.grupo === REVENDA).map(i => ({ tipo: 'insumo', ref: i.id })) },
    { id: 'embalagem', titulo: 'Embalagem e envio', vazio: 'Cadastre insumos nos grupos Embalagem, Material e Frete.', itens: () => D.insumos.filter(i => ['Embalagem', 'Material', 'Frete', 'Outro'].includes(i.grupo || 'Outro')).map(i => ({ tipo: 'insumo', ref: i.id })) },
    { id: 'montagem', titulo: 'Montagem', vazio: 'Cadastre o processo de montar a box.', itens: () => D.processos.map(p => ({ tipo: 'processo', ref: p.id })) },
    { id: 'outros', titulo: 'Outros produtos', vazio: '', itens: () => D.produtos.filter(p => !['Café', 'Drip'].includes(p.tipo) && p.id !== rascunho.id).map(p => ({ tipo: 'produto', ref: p.id })) },
  ];
  // em qual bloco uma linha da composição cai (para o resumo da box)
  function blocoDe(l) {
    if (l.tipo === 'processo') return 'montagem';
    if (l.tipo === 'insumo') return D.insumos.find(i => i.id === l.ref)?.grupo === REVENDA ? 'revenda' : 'embalagem';
    const t = D.produtos.find(p => p.id === l.ref)?.tipo;
    return t === 'Café' ? 'cafes' : t === 'Drip' ? 'drips' : 'outros';
  }
  function infoItem(c) {
    if (c.tipo === 'insumo') { const i = D.insumos.find(x => x.id === c.ref); return i ? { nome: i.nome, unit: custoInsumo(i), unidade: i.unidade || 'un' } : null; }
    if (c.tipo === 'processo') { const p = D.processos.find(x => x.id === c.ref); return p ? { nome: p.nome, unit: custoProcesso(p), unidade: 'un' } : null; }
    const s = D.produtos.find(x => x.id === c.ref); return s ? { nome: s.nome, unit: custoProduto(s, D, [rascunho.id]).total, unidade: 'un' } : null;
  }
  const qtdDe = c => Number(rascunho.componentes.find(x => x.tipo === c.tipo && x.ref === c.ref && !ehLado(x))?.qtd) || 0;

  function renderBox() {
    const html = BLOCOS_BOX.map(b => {
      const itens = b.itens();
      if (!itens.length && !b.vazio) return '';
      // na box, os itens escolhidos vêm primeiro; os sem quantidade ficam esmaecidos
      const linhas = itens.map(c => ({ c, info: infoItem(c), qtd: qtdDe(c) })).filter(x => x.info)
        .sort((a, b) => (b.qtd > 0) - (a.qtd > 0) || a.info.nome.localeCompare(b.info.nome, 'pt-BR'));
      const sub = linhas.reduce((s, x) => s + x.info.unit * x.qtd, 0);
      return `<section class="box-bloco" data-bloco="${b.id}">
        <div class="box-bloco-topo"><h4>${b.titulo}</h4><b class="box-bloco-sub" data-sub>${sub ? dinheiro(sub) : ''}</b></div>
        ${linhas.length ? linhas.map(x => `
          <div class="box-item ${x.qtd > 0 ? 'on' : ''}" data-tipo="${x.c.tipo}" data-ref="${esc(x.c.ref)}">
            <span class="box-item-txt"><span class="box-item-nome">${esc(x.info.nome)}</span><small>${dinheiroFino(x.info.unit)} por ${esc(x.info.unidade)}</small></span>
            <span class="stepper box-stepper">
              <button type="button" data-box="menos" aria-label="Menos" ${x.qtd <= 0 ? 'disabled' : ''}>−</button>
              <input type="text" inputmode="decimal" class="stepper-qtd" value="${x.qtd ? esc(paraCampo(x.qtd)) : '0'}" data-box="qtd" aria-label="Quantidade de ${esc(x.info.nome)}">
              <button type="button" data-box="mais" aria-label="Mais">+</button>
            </span>
            <b class="box-item-sub" data-item-sub>${x.qtd ? dinheiro(x.info.unit * x.qtd) : ''}</b>
          </div>`).join('') : `<p class="box-bloco-vazio">${b.vazio}</p>`}
      </section>`;
    }).join('');
    $('#boxBlocos').innerHTML = html;
    const p = produtoDoForm();
    renderResumoProduto(p, custoProduto(p, D));
  }
  function definirQtd(tipo, ref, qtd) {
    const i = rascunho.componentes.findIndex(x => x.tipo === tipo && x.ref === ref && !ehLado(x));
    if (qtd > 0) { if (i >= 0) rascunho.componentes[i].qtd = qtd; else rascunho.componentes.push({ tipo, ref, qtd }); }
    else if (i >= 0) rascunho.componentes.splice(i, 1);
  }
  // atualiza só os números da linha e do bloco (sem redesenhar, para não perder o foco ao digitar)
  function atualizarLinhaBox(linha) {
    const c = { tipo: linha.dataset.tipo, ref: linha.dataset.ref };
    const info = infoItem(c); const qtd = qtdDe(c);
    linha.classList.toggle('on', qtd > 0);
    linha.querySelector('[data-box="menos"]').disabled = qtd <= 0;
    linha.querySelector('[data-item-sub]').textContent = qtd ? dinheiro(info.unit * qtd) : '';
    const bloco = linha.closest('.box-bloco');
    const sub = [...bloco.querySelectorAll('.box-item')].reduce((s, l) => { const i = infoItem({ tipo: l.dataset.tipo, ref: l.dataset.ref }); return s + (i ? i.unit * qtdDe({ tipo: l.dataset.tipo, ref: l.dataset.ref }) : 0); }, 0);
    bloco.querySelector('[data-sub]').textContent = sub ? dinheiro(sub) : '';
    const p = produtoDoForm();
    renderResumoProduto(p, custoProduto(p, D));
  }
  $('#boxBlocos').addEventListener('click', e => {
    const b = e.target.closest('[data-box]'); if (!b || b.tagName !== 'BUTTON') return;
    const linha = b.closest('.box-item');
    const c = { tipo: linha.dataset.tipo, ref: linha.dataset.ref };
    const atual = qtdDe(c);
    const nova = b.dataset.box === 'mais' ? atual + 1 : Math.max(0, atual - 1);
    definirQtd(c.tipo, c.ref, nova);
    linha.querySelector('[data-box="qtd"]').value = nova ? paraCampo(nova) : '0';
    atualizarLinhaBox(linha);
  });
  $('#boxBlocos').addEventListener('input', e => {
    if (e.target.dataset.box !== 'qtd') return;
    const linha = e.target.closest('.box-item');
    definirQtd(linha.dataset.tipo, linha.dataset.ref, Math.max(0, lerNumero(e.target.value)));
    atualizarLinhaBox(linha);
  });
  $('#boxBlocos').addEventListener('focusin', e => { if (e.target.dataset.box === 'qtd') e.target.select(); });

  function preencherOpcoesComponente() {
    const sel = $('#compRef');
    const tipo = $('#compTipo').value;
    const fonte = tipo === 'insumo' ? D.insumos : tipo === 'processo' ? D.processos : D.produtos.filter(p => p.id !== rascunho.id);
    const rotulo = x => tipo === 'insumo' ? `${x.nome} (${dinheiroFino(custoInsumo(x))}/${x.unidade || 'un'})`
      : tipo === 'processo' ? `${x.nome} (${dinheiroFino(custoProcesso(x))}/un)`
      : `${x.nome} (${dinheiro(custoProduto(x, D).total)}/un)`;
    sel.innerHTML = fonte.length
      ? [...fonte].sort(ordenar).map(x => `<option value="${esc(x.id)}">${esc(rotulo(x))}</option>`).join('')
      : `<option value="">Nenhum ${tipo} cadastrado</option>`;
    $('#compQtd').placeholder = tipo === 'insumo' ? 'Qtd' : 'Qtd';
    $('#compUnidade').textContent = tipo === 'insumo' ? (fonte.find(x => x.id === sel.value)?.unidade || '') : 'un';
  }
  $('#compTipo').addEventListener('change', preencherOpcoesComponente);
  $('#compRef').addEventListener('change', () => {
    if ($('#compTipo').value === 'insumo') $('#compUnidade').textContent = D.insumos.find(x => x.id === $('#compRef').value)?.unidade || '';
  });
  $('#compAdd').addEventListener('click', () => {
    const tipo = $('#compTipo').value, ref = $('#compRef').value, qtd = lerNumero($('#compQtd').value);
    if (!ref) return;
    if (!qtd) { $('#compQtd').focus(); return; }
    const ja = rascunho.componentes.find(c => c.tipo === tipo && c.ref === ref && !ehLado(c));
    if (ja) ja.qtd = Number(ja.qtd) + qtd; else rascunho.componentes.push({ tipo, ref, qtd });
    $('#compQtd').value = '';
    renderComponentes();
  });
  $('#compQtd').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#compAdd').click(); } });

  function produtoDoForm() {
    return {
      id: rascunho.id, nome: fProd.nome.value.trim(), tipo: fProd.tipo.value, ciclo: fProd.ciclo.value.trim(),
      componentes: rascunho.componentes, perda: lerNumero(fProd.perda.value), precoAtual: lerNumero(fProd.precoAtual.value),
    };
  }

  function renderComponentes() {
    const p = produtoDoForm();
    const r = custoProduto(p, D);
    const tipoNome = { insumo: 'Insumo', processo: 'Processo', produto: 'Produto' };
    $('#compLista').innerHTML = r.linhas.length ? r.linhas.map((l, i) => `
      <li class="comp-linha ${l.faltando || l.ciclo ? 'comp-erro' : ''}" data-i="${i}">
        <span class="comp-txt">
          <span class="comp-nome">${ehLado(l) ? `<span class="comp-lado">${LADOS[l.lado]}</span>` : ''}${esc(l.nome)}${l.faltando ? ' (apagado)' : ''}${l.ciclo ? ' (produto dentro dele mesmo)' : ''}</span>
          <small>${ehLado(l) ? 'Impressão' : tipoNome[l.tipo]} · ${ehLado(l) ? dinheiro3(l.unit) : dinheiroFino(l.unit)} por ${esc(l.unidade || 'un')}</small>
        </span>
        <span class="comp-qtd"><input type="text" inputmode="decimal" value="${esc(paraCampo(l.qtd))}" aria-label="Quantidade de ${esc(l.nome)}" data-comp="qtd" ${ehLado(l) ? 'readonly title="1 lado por unidade"' : ''}><small>${esc(l.unidade || 'un')}</small></span>
        <b class="comp-sub">${dinheiro(l.sub)}</b>
        <button type="button" class="icon-btn comp-remover" data-comp="remover" aria-label="Tirar ${esc(l.nome)}">×</button>
      </li>`).join('') : '<li class="comp-vazio">Adicione os insumos, processos e produtos que compõem este item.</li>';
    renderResumoProduto(p, r);
  }
  $('#compLista').addEventListener('input', e => {
    if (e.target.dataset.comp !== 'qtd') return;
    const i = Number(e.target.closest('[data-i]').dataset.i);
    rascunho.componentes[i].qtd = lerNumero(e.target.value);
    const p = produtoDoForm(), r = custoProduto(p, D);
    e.target.closest('.comp-linha').querySelector('.comp-sub').textContent = dinheiro(r.linhas[i].sub);
    // (a ficha livre e o montador compartilham o rascunho; a tela ativa é só uma)
    renderResumoProduto(p, r);
  });
  $('#compLista').addEventListener('click', e => {
    const b = e.target.closest('[data-comp="remover"]'); if (!b) return;
    rascunho.componentes.splice(Number(b.closest('[data-i]').dataset.i), 1);
    renderImpressao();
    renderComponentes();
  });
  fProd.perda.addEventListener('input', () => { const p = produtoDoForm(); renderResumoProduto(p, custoProduto(p, D)); });
  fProd.precoAtual.addEventListener('input', () => { const p = produtoDoForm(); renderResumoProduto(p, custoProduto(p, D)); });

  function renderResumoProduto(p, r) {
    const linhas = [];
    if (ehBox(p.tipo)) {
      // box: quanto é café, drip, revenda, embalagem/envio e montagem
      const soma = {};
      r.linhas.forEach(l => { const b = blocoDe(l); soma[b] = (soma[b] || 0) + l.sub; });
      BLOCOS_BOX.forEach(b => { if (soma[b.id]) linhas.push([b.titulo, dinheiro(soma[b.id])]); });
    } else {
      const imp = r.linhas.filter(ehLado);
      const somaImp = imp.reduce((s, l) => s + l.sub, 0);
      if (r.insumos - somaImp > 0.00001) linhas.push(['Insumos', dinheiro(r.insumos - somaImp)]);
      if (imp.length) linhas.push([`Impressão (${imp.map(l => LADOS[l.lado].toLowerCase()).join(' + ')})`, dinheiro3(somaImp)]);
      if (r.processos) linhas.push(['Processos', dinheiro(r.processos)]);
      if (r.subprodutos) linhas.push(['Outros produtos', dinheiro(r.subprodutos)]);
    }
    if (r.perda) linhas.push([`Perda no processo (${pct(r.perda)})`, dinheiro(r.total - r.base)]);
    $('#produtoCustoResumo').innerHTML = `
      ${linhas.map(([k, v]) => `<div class="pc-linha"><span>${k}</span><span>${v}</span></div>`).join('')}
      <div class="pc-linha pc-total"><span>Custo por unidade</span><strong>${dinheiro(r.total)}</strong></div>`;
    $('#produtoCustoCanais').innerHTML = canais().map(c => {
      const sug = precoSugerido(r.total, c);
      const res = resultadoDoPreco(p.precoAtual, r.total, c);
      const cls = !res ? '' : res.margem >= (Number(c.margem) || 0) ? 'ok' : res.margem > 0 ? 'meio' : 'baixa';
      return `<div class="pc-canal">
        <div class="pc-canal-nome">${esc(c.nome)}<small>taxas ${pct(variaveisCanal(c))} · margem ${pct(c.margem)}</small></div>
        <div class="pc-canal-preco"><strong>${sug == null ? '—' : dinheiro(sug)}</strong><small>sugerido${sug != null && r.total ? ` · ${num(sug / r.total)}×` : ''}</small></div>
        <div class="pc-canal-hoje ${cls}">${res ? `<strong>${pct(res.margem)}</strong><small>no preço de hoje</small>` : '<small>sem preço de hoje</small>'}</div>
      </div>`;
    }).join('');
  }

  fProd.addEventListener('submit', async e => {
    e.preventDefault();
    const nome = fProd.nome.value.trim();
    if (!nome) { $('#produtoCustoErro').textContent = 'Dê um nome ao produto.'; fProd.nome.focus(); return; }
    const comps = rascunho.componentes.filter(c => Number(c.qtd) > 0)
      .map(c => ehLado(c) ? { tipo: c.tipo, ref: c.ref, qtd: 1, lado: c.lado } : { tipo: c.tipo, ref: c.ref, qtd: Number(c.qtd) });
    const d = {
      ...(editando || {}), id: editando?.id || novoId(), nome, tipo: fProd.tipo.value, componentes: comps,
      ciclo: ehBox(fProd.tipo.value) ? fProd.ciclo.value.trim() : '',
      perda: lerNumero(fProd.perda.value), precoAtual: lerNumero(fProd.precoAtual.value), obs: fProd.obs.value.trim(),
      criadoEm: editando?.criadoEm || new Date().toISOString(), criadoPor: editando?.criadoPor || ctx.quem(),
    };
    dlgProd.close();
    await salvar('produtos', d, editando ? 'Ficha salva' : 'Produto cadastrado');
  });
  $('#excluirProdutoCusto').addEventListener('click', async () => {
    const usado = D.produtos.filter(p => (p.componentes || []).some(c => c.tipo === 'produto' && c.ref === editando.id));
    if (usado.length && !confirm(`${editando.nome} entra em: ${usado.map(p => p.nome).join(', ')}. Excluir mesmo assim?`)) return;
    if (!usado.length && !confirm(`Excluir a ficha de ${editando.nome}?`)) return;
    dlgProd.close();
    await excluir('produtos', editando);
  });

  // ---------------- Cliques ----------------
  function abrirNovo() {
    ({ produtos: abrirProduto, insumos: abrirInsumo, processos: abrirProcesso, canais: abrirCanal })[D.aba]();
  }
  area.addEventListener('click', e => {
    const alvo = e.target.closest('[data-cacao]');
    if (!alvo) return;
    if (alvo.dataset.cacao === 'novo') return abrirNovo();
    if (alvo.dataset.cacao === 'importar') return importarDaAbaProdutos();
    const id = alvo.closest('[data-id]')?.dataset.id;
    if (D.aba === 'produtos') abrirProduto(D.produtos.find(x => x.id === id));
    if (D.aba === 'insumos') abrirInsumo(D.insumos.find(x => x.id === id));
    if (D.aba === 'processos') abrirProcesso(D.processos.find(x => x.id === id));
    if (D.aba === 'canais') abrirCanal(canais().find(x => x.id === id));
  });
  area.addEventListener('keydown', e => {
    const alvo = e.target.closest?.('.abrir');
    if (alvo && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); alvo.click(); }
  });
  $('#novoCusto').addEventListener('click', abrirNovo);
  $$('#custosAbas button').forEach(b => b.addEventListener('click', () => { D.aba = b.dataset.aba; render(); window.scrollTo({ top: 0 }); }));
  $('#custosBusca').addEventListener('input', e => { D.busca = e.target.value; render(); });
  $('#custosCanal').addEventListener('change', e => { D.canalId = e.target.value; render(); });

  // ---------------- Dados ----------------
  function conectar() {
    const st = ctx.store();
    if (!st.onColecao) return [];
    const erro = () => ctx.toast('Erro ao carregar os custos');
    return [
      st.onColecao('custos_insumos', l => { D.insumosSalvos = l; D.insumos = mesclarInsumos(l); render(); }, erro),
      st.onColecao('custos_processos', l => { D.processos = l; render(); }, erro),
      st.onColecao('custos_produtos', l => { D.produtos = l; render(); }, erro),
      st.onColecao('custos_canais', l => { D.canais = l; render(); }, erro),
      // só leitura: produtos da aba Produtos, para trazer os de revenda
      st.onColecao('itens', l => { D.itens = l; if (D.aba === 'insumos') render(); }, () => {}),
    ];
  }

  return { render, conectar };
}
