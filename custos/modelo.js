// Custos (refeito do zero em 08/12/2026, pedido do Adriano: "Vamos redesenhar e refazer a tela de custos do app que veio
// na integração e não uso, vamos recriar do zero com nossas necessidades").
//
// O que é (funções puras, sem tela e sem banco, para o app e para os testes no node):
// - Insumos: o que compramos (café, embalagem, sachê, etiqueta, brinde...). Custo por unidade de compra (kg, L, un).
//   O café pode vir das compras do fluxo: R$ por kg = compras de café ÷ kg comprados.
// - Fichas técnicas (produtos): linhas de insumos e de outras fichas, com quantidade (g para insumo em kg, ml para L).
// - Configuração de cada assinatura do Clube (uma por plano da Betalabs): box padrão + café, itens a mais e um valor médio a mais
//   para as box que variam. Sem configuração salva, o app sugere uma pelo nome e pela descrição do plano.
// - Taxas: imposto, cartão, Pix, boleto e Mercado Livre, para a sobra de cada venda e de cada assinatura.
// Regra do Adriano: preço é decisão dele e fica na tabela. Aqui nada sugere, calcula nem muda preço; a margem só é
// mostrada sobre o preço que já existe (o da Betalabs ou o da venda). A Betalabs é só leitura.
//
// Onde fica: Firestore fluxo/banco/custos (um documento por coisa): i-<id> insumo, p-<id> ficha, a-<planoId>
// configuração de assinatura, taxas, compras ({ id do lançamento: kg }), meta. A tela grava também o resumo que o
// projetado do fluxo lê (fluxo/banco/config/clube), em paraProjetado().

export const GRUPOS = ['Café', 'Embalagem', 'Material', 'Impressão', 'Brinde', 'Frete', 'Revenda', 'Outro'];
export const UNIDADES = { kg: { uso: 'g', fator: 1000, nome: 'kg' }, L: { uso: 'ml', fator: 1000, nome: 'litro' }, un: { uso: 'un', fator: 1, nome: 'unidade' }, m: { uso: 'cm', fator: 100, nome: 'metro' }, lado: { uso: 'lado', fator: 1, nome: 'lado impresso' } };
export const TIPOS_FICHA = ['Café', 'Drip', 'Box', 'Kit', 'Embalagem', 'Outro'];
// grupo do insumo -> categoria de saída do fluxo (para o custo por categoria que o projetado e a DRE usam)
export const CATEGORIA_DO_GRUPO = { 'Café': 'cafe', 'Embalagem': 'embalagens', 'Material': 'insumos', 'Impressão': 'insumos', 'Brinde': 'insumos-box', 'Frete': 'fretes', 'Revenda': 'produtos-revenda', 'Outro': 'insumos' };

export const num = v => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
export const sa = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const novoId = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ---------- leitura dos documentos (Map id -> dados) ----------
export function ler(docs) {
  const D = { insumos: new Map(), fichas: new Map(), configs: new Map(), taxas: {}, compras: {}, meta: {} };
  for (const [id, d] of docs || []) {
    if (!d) continue;
    if (id.startsWith('i-')) D.insumos.set(id.slice(2), { id: id.slice(2), ...d });
    else if (id.startsWith('p-')) D.fichas.set(id.slice(2), { id: id.slice(2), linhas: [], vendidoComo: [], ...d });
    else if (id.startsWith('a-')) D.configs.set(id.slice(2), { planoId: id.slice(2), linhas: [], ...d });
    // frete por envio = um valor padrão digitado junto da box padrão (Adriano, 09/12/2026); antes da v90 o campo chamava freteMedio
    else if (id === 'taxas') { const { freteMedio, ...t } = d; D.taxas = { ...t, fretePadrao: t.fretePadrao ?? freteMedio ?? '' }; }
    else if (id === 'compras') D.compras = d;
    else if (id === 'meta') D.meta = d;
  }
  return D;
}

// ---------- café pelas compras do fluxo ----------
// kg escrito na descrição de uma compra ("NF 475 45 kg", "Moca 10kg")
export function kgDoTexto(t) {
  const m = String(t || '').match(/(\d+(?:[.,]\d+)?)\s*(kg|quilos?)\b/i);
  return m ? Number(m[1].replace(',', '.')) : null;
}
const somaDias = (iso, d) => { const x = new Date(`${iso}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
// compras de café realizadas nos últimos `dias` (lançamentos do fluxo, categoria café), com o kg de cada uma
export function comprasDeCafe(lancamentos, compras = {}, { hoje, dias = 183 } = {}) {
  const de = somaDias(hoje, -dias), out = [];
  for (const [id, d] of lancamentos || []) {
    if (!d || d.excluido || d.tipo !== 'saida' || d.status !== 'realizado' || d.categoria !== 'cafe') continue;
    if (!d.data || d.data < de || d.data > hoje) continue;
    const salvo = num(compras[id]), lido = kgDoTexto(`${d.descricao || ''} ${d.obs || ''}`);
    out.push({ id, data: d.data, descricao: d.descricao || d.contraparte || 'Compra de café', contraparte: d.contraparte || '', valor: r2(Math.abs(Number(d.valor) || 0)),
      kg: salvo ?? lido, kgFonte: salvo != null ? 'informado' : lido != null ? 'descricao' : '' });
  }
  return out.sort((a, b) => b.data.localeCompare(a.data));
}
export function cafePorKg(lista) {
  const com = lista.filter(c => c.kg > 0), valor = com.reduce((s, c) => s + c.valor, 0), kg = com.reduce((s, c) => s + c.kg, 0);
  return { porKg: kg > 0 ? r2(valor / kg) : null, valor: r2(valor), kg, usadas: com.length, semKg: lista.length - com.length };
}

// ---------- custos ----------
// custo de uma unidade de uso (g, ml, un...) de um insumo, com a perda
export function custoUso(ins, extra = {}) {
  if (!ins) return 0;
  const u = UNIDADES[ins.unidade] || UNIDADES.un;
  let c = num(ins.custo) ?? 0;
  if (ins.origem === 'fluxo' && extra.cafeKg) c = extra.cafeKg; // café pelas compras do fluxo
  const perda = Math.min(90, Math.max(0, num(ins.perda) ?? 0));
  return c / u.fator / (1 - perda / 100);
}
export const custoDeCompra = (ins, extra = {}) => (ins?.origem === 'fluxo' && extra.cafeKg ? extra.cafeKg : num(ins?.custo) ?? 0);

// custo de uma lista de linhas: total, por grupo, por categoria do fluxo, gramas de café e as linhas abertas
export function custoLinhas(linhas, D, extra = {}, prof = 0) {
  const R = { total: 0, porGrupo: {}, porCategoria: {}, cafeG: 0, itens: [], faltam: [], semCusto: [] };
  if (prof > 6) return R; // ficha dentro de ficha dentro de ficha... (evita laço)
  for (const l of linhas || []) {
    const q = num(l.qtd) ?? 0, [tipo, ref] = String(l.ref || '').split(/:(.*)/s);
    if (tipo === 'i') {
      const ins = D.insumos.get(ref);
      if (!ins) { R.faltam.push(l.ref); continue; }
      const v = custoUso(ins, extra) * q, g = ins.grupo || 'Outro', cat = CATEGORIA_DO_GRUPO[g] || 'insumos';
      R.total += v; R.porGrupo[g] = (R.porGrupo[g] || 0) + v; R.porCategoria[cat] = (R.porCategoria[cat] || 0) + v;
      if (g === 'Café' && ins.unidade === 'kg') R.cafeG += q;
      if (q && !(ins.origem === 'fluxo' && extra.cafeKg) && num(ins.custo) == null && !R.semCusto.includes(ins.nome)) R.semCusto.push(ins.nome);
      R.itens.push({ ref: l.ref, nome: ins.nome, qtd: q, uso: (UNIDADES[ins.unidade] || UNIDADES.un).uso, valor: v });
    } else if (tipo === 'p') {
      const f = D.fichas.get(ref);
      if (!f) { R.faltam.push(l.ref); continue; }
      const s = custoLinhas(f.linhas, D, extra, prof + 1);
      R.total += s.total * q; R.cafeG += s.cafeG * q;
      for (const [k, v] of Object.entries(s.porGrupo)) R.porGrupo[k] = (R.porGrupo[k] || 0) + v * q;
      for (const [k, v] of Object.entries(s.porCategoria)) R.porCategoria[k] = (R.porCategoria[k] || 0) + v * q;
      R.faltam.push(...s.faltam);
      if (q) for (const n of s.semCusto) if (!R.semCusto.includes(n)) R.semCusto.push(n);
      R.itens.push({ ref: l.ref, nome: f.nome, qtd: q, uso: 'un', valor: s.total * q, ficha: true });
    }
  }
  return R;
}
export const custoFicha = (f, D, extra) => custoLinhas(f?.linhas, D, extra);

// composição aberta, item a item (da etiqueta ao café): cada linha com o custo de uma unidade de uso, a quantidade e o
// valor; uma ficha dentro de outra abre os itens dela, com o valor já multiplicado pela quantidade de cima.
// Devolve [{ nivel, nome, grupo, qtd, uso, unit, valor, ficha, ref }]
export function detalhe(linhas, D, extra = {}, prof = 0, mult = 1) {
  const out = [];
  if (prof > 6) return out;
  for (const l of linhas || []) {
    const q = num(l.qtd) ?? 0, [tipo, ref] = String(l.ref || '').split(/:(.*)/s);
    if (tipo === 'i') {
      const ins = D.insumos.get(ref); if (!ins) continue;
      const unit = custoUso(ins, extra);
      out.push({ nivel: prof, nome: ins.nome, grupo: ins.grupo || 'Outro', qtd: q * mult, qtdPor: q, uso: (UNIDADES[ins.unidade] || UNIDADES.un).uso, unit, valor: unit * q * mult, ref: l.ref });
    } else if (tipo === 'p') {
      const f = D.fichas.get(ref); if (!f) continue;
      const s = custoLinhas(f.linhas, D, extra, prof + 1);
      out.push({ nivel: prof, nome: f.nome, grupo: '', qtd: q * mult, qtdPor: q, uso: 'un', unit: s.total, valor: s.total * q * mult, ficha: true, ref: l.ref });
      out.push(...detalhe(f.linhas, D, extra, prof + 1, mult * q));
    }
  }
  return out;
}

// ---------- taxas ----------
// forma de pagamento -> 'cartao' | 'pix' | 'boleto' | 'ml' | 'outra'
export function formaDe(t, canal = '') {
  if (canal === 'ml') return 'ml';
  const s = sa(t);
  if (/pix|bank_transfer|sicredi/.test(s)) return 'pix';
  if (/bolet|ticket|bank_slip/.test(s)) return 'boleto';
  if (/card|cartao|credit|debit|credito|debito/.test(s)) return 'cartao';
  return 'outra';
}
// taxas e imposto de uma venda de valor v, pela forma de pagamento: % mais um valor fixo por venda (ex.: Pix 0,99% + R$ 2,50)
export const FORMAS_TAXA = [['cartao', 'Cartão (Pagar.me)'], ['pix', 'Pix (Safe2Pay / Sicredi)'], ['boleto', 'Boleto (Pagar.me)'], ['ml', 'Mercado Livre']];
export function taxasDaVenda(v, forma, T = {}) {
  const k = FORMAS_TAXA.some(([f]) => f === forma) ? forma : null;
  const taxa = k ? v * ((num(T[`${k}Pct`]) ?? 0) / 100) + (num(T[`${k}R`]) ?? 0) : 0;
  const imposto = v * ((num(T.impostoPct) ?? num(T.impostoAuto) ?? 0) / 100);
  return { taxa: r2(taxa), imposto: r2(imposto) };
}
// imposto % e taxas por forma de pagamento, pelo realizado dos últimos 3 meses fechados
export function automaticos({ lancamentos, categorias, hoje }) {
  const ym = String(hoje).slice(0, 7), meses = [];
  for (let i = 3; i >= 1; i--) { const [y, m] = ym.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 - i, 1)); meses.push(d.toISOString().slice(0, 7)); }
  const dentro = d => meses.includes(String(d || '').slice(0, 7));
  const classe = id => categorias?.get?.(id)?.classe || '';
  let receita = 0, impostos = 0;
  const tx = { cartao: { taxas: 0, base: 0, n: 0 }, pix: { taxas: 0, base: 0, n: 0 }, ml: { taxas: 0, base: 0, n: 0 } };
  for (const [, d] of lancamentos || []) {
    if (!d || d.excluido || d.status !== 'realizado' || !dentro(d.data)) continue;
    const v = Math.abs(Number(d.valor) || 0);
    if (d.tipo === 'entrada' && classe(d.categoria) === 'receita') {
      receita += v;
      const f = formaDoRecebimento(d); if (f) { tx[f].base += v; tx[f].n++; }
    } else if (d.tipo === 'saida' && d.categoria === 'impostos') impostos += v;
    else if (d.tipo === 'saida' && d.categoria === 'taxas-pagamento') { const f = formaDaTaxa(d); if (f) tx[f].taxas += v; }
  }
  const taxas = {};
  for (const [f, t] of Object.entries(tx)) taxas[f] = { taxas: r2(t.taxas), base: r2(t.base), n: t.n, pct: t.base > 0 && t.taxas > 0 ? Math.round(t.taxas / t.base * 10000) / 100 : null };
  return { meses, receita: r2(receita), impostos: r2(impostos), taxas,
    impostoPct: receita > 0 && impostos > 0 ? Math.round(impostos / receita * 1000) / 10 : null };
}
// de que forma de pagamento é o dinheiro que entrou / a taxa cobrada (pela conta e por quem cobrou, como o fluxo lança)
//   cartão: Pagar.me (conta pagarme); Mercado Livre: conta mercado-pago; Pix: Sicredi (Safe2Pay e Pix dos pedidos da Betalabs)
function formaDoRecebimento(d) {
  if (d.conta === 'mercado-pago' || d.categoria === 'vendas-mercado-livre') return 'ml';
  if (d.conta === 'pagarme') return d.forma === 'boleto' ? null : 'cartao';
  if (d.conta === 'sicredi') return 'pix';
  return null;
}
function formaDaTaxa(d) {
  const t = sa(`${d.contraparte || ''} ${d.descricao || ''}`);
  if (d.conta === 'mercado-pago' || /mercado (livre|pago)/.test(t)) return 'ml';
  if (d.conta === 'pagarme' || /pagar\.?me/.test(t)) return /bolet/.test(t) && !/liberacao/.test(t) ? null : 'cartao';
  if (/safe2pay|pix|recebimento do pedido/.test(t)) return 'pix';
  return null;
}
// taxas que valem de verdade: o que está preenchido na aba Taxas; em branco, o automático do fluxo (já com tudo dentro,
// então o R$ fixo fica 0); sem dado no fluxo, o padrão abaixo
export const TAXA_PADRAO = { cartaoPct: 3.9, pixPct: 0.99, pixR: 2.5, boletoR: 3.49 };
export const AUTO_TAXA = ['cartao', 'pix', 'ml'];
export function taxasEfetivas(T = {}, auto = {}) {
  const out = { fonte: {} };
  for (const [f] of FORMAS_TAXA) {
    const pct = num(T[`${f}Pct`]), r = num(T[`${f}R`]), a = AUTO_TAXA.includes(f) ? auto?.taxas?.[f]?.pct ?? null : null;
    if (pct != null || r != null) { out[`${f}Pct`] = pct ?? 0; out[`${f}R`] = r ?? 0; out.fonte[f] = 'manual'; }
    else if (a != null) { out[`${f}Pct`] = a; out[`${f}R`] = 0; out.fonte[f] = 'auto'; }
    else { out[`${f}Pct`] = TAXA_PADRAO[`${f}Pct`] ?? 0; out[`${f}R`] = TAXA_PADRAO[`${f}R`] ?? 0; out.fonte[f] = 'padrao'; }
  }
  const ip = num(T.impostoPct);
  out.impostoPct = ip ?? auto?.impostoPct ?? 0; out.fonte.imposto = ip != null ? 'manual' : auto?.impostoPct != null ? 'auto' : 'padrao';
  return out;
}

// ---------- assinaturas do Clube ----------
// receita sugerida pelo nome e pela descrição do plano (o Adriano confere e salva)
export function receitaPeloPlano(plano = {}) {
  const t = sa(`${plano.nome || ''} ${plano.descricao || ''}`);
  // todos os pacotes são de 250 g (Adriano, 09/12/2026: "todos nosso pacotes são de 250gramas"): 1 kg = 4 pacotes
  const kg = t.match(/(\d+(?:[.,]\d+)?)\s*kg\b/);
  if (kg) return { cafeG: 0, cafes: Math.max(1, Math.round(Number(kg[1].replace(',', '.')) * 4)), drips: 0 };
  const drip = /drip/.test(t);
  let cafes = Number((t.match(/(\d+)\s*(?:cafes?|pacotes?)\b/) || [])[1]) || 0;
  if (!cafes) cafes = /\btrio\b/.test(t) ? 3 : /\bduo\b|\bcompleto\b/.test(t) ? 2 : /\bessencial\b/.test(t) ? 1 : 0;
  if (!cafes && drip) return { cafeG: 0, cafes: 0, drips: 2 };
  return { cafeG: 0, cafes, drips: drip ? 1 : 0 };
}
// fichas e insumos-base que as sugestões usam (pelo papel salvo na ficha; senão pelo nome)
export function bases(D) {
  const acha = (re, tipo) => [...D.fichas.values()].find(f => f.papel === tipo) || [...D.fichas.values()].find(f => re.test(sa(f.nome)));
  const cafeIns = [...D.insumos.values()].filter(i => i.grupo === 'Café' && i.unidade === 'kg');
  return { cafe250: acha(/^cafe.*250/, 'cafe250'), drip: acha(/^drip.*(100|caixa|10)/, 'drip'), box: acha(/box de envio|box do clube|embalagem da box/, 'box'),
    cafe: cafeIns.find(i => i.principal) || cafeIns.find(i => i.origem === 'fluxo') || cafeIns[0] };
}
export function configSugerida(plano, D) {
  const r = receitaPeloPlano(plano), B = bases(D), extras = [];
  let cafes = r.cafes || 0;
  if (r.cafeG) { if (B.cafe250) cafes += Math.max(1, Math.round(r.cafeG / 250)); else if (B.cafe) extras.push({ ref: `i:${B.cafe.id}`, qtd: r.cafeG }); }
  return montarConfig({ planoId: String(plano.id ?? ''), planoNome: plano.nome || '', modelo: 'padrao', cafes, drips: r.drips || 0, extras, variavel: '', sugerida: true }, D);
}
// configuração de uma assinatura = a box de envio padrão (a mesma ficha para todos os planos) + o café que o plano leva
// (pacotes de 250 g e caixas de drip, pelas fichas) + itens a mais só dele (Adriano, 09/12/2026: "quando altera a box
// padrão, todas as box alteram automaticamente, quanto altera o café, as box alteram automaticamente"). As linhas saem
// sempre das fichas na hora: mudou a box, o café ou a ficha do pacote, todos os planos mudam juntos.
// Configuração salva antes (só uma lista de linhas) é lida no mesmo formato: box, pacotes e drips saem da lista, o resto vira item a mais.
export function montarConfig(raw = {}, D) {
  const B = bases(D), ref = f => (f ? `p:${f.id}` : null);
  let cafes = num(raw.cafes) ?? 0, drips = num(raw.drips) ?? 0, extras = Array.isArray(raw.extras) ? raw.extras : [], semBox = !!raw.semBox;
  if (raw.modelo !== 'padrao') {
    cafes = 0; drips = 0; extras = []; let box = false;
    for (const l of raw.linhas || []) {
      if (B.box && l.ref === ref(B.box)) box = true;
      else if (B.cafe250 && l.ref === ref(B.cafe250)) cafes += num(l.qtd) || 0;
      else if (B.drip && l.ref === ref(B.drip)) drips += num(l.qtd) || 0;
      else extras.push(l);
    }
    semBox = !box;
  }
  const linhas = [
    ...(!semBox && B.box ? [{ ref: ref(B.box), qtd: 1 }] : []),
    ...(cafes && B.cafe250 ? [{ ref: ref(B.cafe250), qtd: cafes }] : []),
    ...(drips && B.drip ? [{ ref: ref(B.drip), qtd: drips }] : []),
    ...extras];
  return { ...raw, modelo: 'padrao', cafes, drips, extras, semBox, linhas };
}
// configuração de um plano: a salva, senão a sugerida
export const configDoPlano = (plano, D) => { const s = D.configs.get(String(plano?.id ?? '')); return s ? montarConfig(s, D) : configSugerida(plano, D); };

// planos das assinaturas vivas (Betalabs), com quantas ativas e o valor
export function planosAtivos(assinaturas = []) {
  const P = new Map();
  for (const a of assinaturas) {
    if (!a?.plano?.id && !a?.plano?.nome) continue;
    const id = String(a.plano.id ?? a.plano.nome);
    const x = P.get(id) || { id, nomeOriginal: String(a.plano.nome || ''), nome: String(a.plano.nome || '').trim() || `Plano ${id}`, descricao: a.plano.descricao || '', valor: num(a.plano.valor), ativas: 0, pausadas: 0, valores: [], formas: {} };
    if (a.status === 'active' || a.status === 'processing' || a.status === 'overdue') {
      x.ativas++; x.valores.push(num(a.valorMes) ?? num(a.plano.valor) ?? 0);
      const f = formaDe(a.pagamento); x.formas[f] = (x.formas[f] || 0) + 1;
    } else if (a.status === 'paused') x.pausadas++;
    else continue;
    P.set(id, x);
  }
  return [...P.values()].sort((a, b) => b.ativas - a.ativas || a.nome.localeCompare(b.nome, 'pt-BR'));
}

// custo de um envio de uma configuração: linhas + frete padrão (um valor só para todos os planos) + o valor das box que variam
export function custoConfig(cfg, D, extra = {}) {
  const s = custoLinhas(cfg?.linhas, D, extra);
  const frete = num(D.taxas.fretePadrao) ?? 0, variavel = num(cfg?.variavel) ?? 0;
  const porCategoria = { ...s.porCategoria };
  if (frete) porCategoria.fretes = (porCategoria.fretes || 0) + frete;
  if (variavel) porCategoria['insumos-box'] = (porCategoria['insumos-box'] || 0) + variavel;
  for (const k of Object.keys(porCategoria)) porCategoria[k] = r2(porCategoria[k]);
  return { ...s, frete: r2(frete), variavel: r2(variavel), produto: r2(s.total), total: r2(s.total + frete + variavel), porCategoria };
}

// INTERFACE para o projetado do fluxo e outras telas: custo de cada assinatura viva.
// assinaturas: lista montada (painel.dados().assinaturas). Devolve [{ sid, planoId, planoNome, valor, forma, custo,
// cafeG, porCategoria: { cafe, embalagens, insumos, 'insumos-box', fretes, ... }, taxa, imposto, sobra, sugerida }]
export function custoDasAssinaturas(docs, assinaturas = [], extra = {}) {
  const D = docs instanceof Map ? ler(docs) : docs;
  const out = [];
  for (const a of assinaturas) {
    if (!a?.plano || !['active', 'processing', 'overdue'].includes(a.status)) continue;
    const cfg = configDoPlano(a.plano, D), c = custoConfig(cfg, D, extra);
    const valor = num(a.valorMes) ?? num(a.plano.valor) ?? 0, forma = formaDe(a.pagamento), T = taxasDaVenda(valor, forma, extra.T || taxasEfetivas(D.taxas, { impostoPct: extra.impostoAuto }));
    out.push({ sid: String(a.id), planoId: String(a.plano.id ?? ''), planoNome: a.plano.nome || '', valor, forma, custo: c.total, cafeG: c.cafeG,
      porCategoria: c.porCategoria, taxa: T.taxa, imposto: T.imposto, sobra: r2(valor - c.total - T.taxa - T.imposto), sugerida: !!cfg.sugerida });
  }
  return out;
}

// Resumo que o projetado do fluxo lê (fluxo/banco/config/clube; ver lerCustosClube em fluxo.js e fluxo/projetado.js):
// configs por nome do plano { gramas, embalagem (R$ por envio sem café e sem frete), frete, cafeMao }, produtos
// { nome vendido: gramas de café }, custoKgMao (R$/kg do café), taxaBoleto (R$), taxaPix (fração).
export function paraProjetado(D, planos = [], extra = {}) {
  const configs = {}, produtos = {};
  for (const p of planos) {
    const cfg = configDoPlano(p, D), c = custoConfig(cfg, D, extra), cafeR = c.porCategoria.cafe || 0;
    const linha = { gramas: c.cafeG || null, embalagem: r2(c.produto - cafeR + c.variavel), frete: num(D.taxas.fretePadrao) ?? 0, cafeMao: null, planoId: p.id, sugerida: !!cfg.sugerida };
    configs[p.nome] = linha; if (p.nomeOriginal && p.nomeOriginal !== p.nome) configs[p.nomeOriginal] = linha; // o fluxo usa o nome como vem da Betalabs
  }
  for (const f of D.fichas.values()) {
    const g = custoFicha(f, D, extra).cafeG;
    for (const nome of f.vendidoComo || []) if (nome) produtos[nome] = g;
  }
  const B = bases(D), cafeKg = B.cafe ? r2(custoDeCompra(B.cafe, extra) / (1 - (num(B.cafe.perda) ?? 0) / 100)) : '';
  // o projetado usa Pix só em %: o valor fixo entra como % sobre o valor médio das assinaturas
  const medio = planos.length ? planos.reduce((s, p) => s + (num(p.valor) || 0), 0) / planos.length : 0;
  const TT = extra.T || taxasEfetivas(D.taxas, { impostoPct: extra.impostoAuto });
  const taxaPix = Math.round((TT.pixPct / 100 + (medio ? TT.pixR / medio : 0)) * 10000) / 10000;
  const taxaCartao = Math.round((TT.cartaoPct / 100 + (medio ? TT.cartaoR / medio : 0)) * 10000) / 10000;
  return { configs, produtos, custoKgMao: cafeKg || '', taxaBoleto: TT.boletoR || '', taxaPix, taxaCartao,
    origem: 'custos', atualizadoEm: extra.agora || '' };
}

// ---------- vendas: custo e sobra de cada venda ----------
// item vendido -> ficha (pelo nome em "vendido como"; senão pelo nome igual)
export function fichaDoItem(nome, D) {
  const t = sa(nome); if (!t) return null;
  for (const f of D.fichas.values()) if ((f.vendidoComo || []).some(v => sa(v) === t)) return f;
  for (const f of D.fichas.values()) if (sa(f.nome) === t) return f;
  return null;
}
// Produto novo entra sozinho (Adriano, 09/12/2026: "precisamos estar preparados para o lançamento de novos produtos, isso
// deve estar automatizado"): um café ou drip sem ficha própria usa a ficha-base do tipo dele, pelo nome. Todos os pacotes são
// de 250 g; drip de 1 sachê, caixa com 10 ou caixa personalizada. Devolve a ficha ou null (aí vale o custo digitado).
export function fichaPeloTipo(nome, D, { categoria = '' } = {}) {
  const t = sa(nome); if (!t) return null;
  const papel = p => [...D.fichas.values()].find(f => f.papel === p) || null;
  if (/\bdrip/.test(t)) {
    const caixa = /\b10 sache|\bcaixa\b|\bcx\b/.test(t);
    if (/personaliz/.test(t) && caixa) return papel('drip-pers') || papel('drip');
    // drip da Drip Coffee Label (personalizado, arte pronta, com o seu texto, Kit de Natal): vendido por sachê, pelo material
    if (/personaliz|arte|seu texto|adaptav|natal|kraft|branco/.test(t)) return papel(/branco/.test(t) ? 'sache-bp' : /premium/.test(t) ? 'sache-kp' : 'sache-kc') || papel('drip1');
    if (/\b1 sache|\bunidade\b|\bavuls/.test(t)) return papel('drip1');
    return papel('drip');
  }
  const naoCafe = /xicara|caneca|coador|moedor|prensa|presca|caixa|kit|filtro|chaleira|balanca|garrafa/.test(t);
  if (!naoCafe && (/\b250 ?g\b/.test(t) || (categoria === 'Cafés' && /cafe|microlote|blend/.test(t)))) return papel('cafe250');
  return null;
}
// item vendido ou do catálogo: ficha ligada pelo nome, senão a ficha do tipo, senão o custo digitado no catálogo (revenda)
export function custoDoNome(nome, D, extra = {}, { catalogo = [], categoria = '' } = {}) {
  const lig = fichaDoItem(nome, D);
  if (lig) return { custo: custoFicha(lig, D, extra).total, fonte: 'ficha', ficha: lig };
  const it = catalogo.find(i => sa(i.nome) === sa(nome));
  const tipo = fichaPeloTipo(nome, D, { categoria: categoria || it?.categoria || '' });
  if (tipo) return { custo: custoFicha(tipo, D, extra).total, fonte: 'tipo', ficha: tipo };
  const m = num(it?.custo);
  if (m != null && m > 0) return { custo: m, fonte: 'catalogo', item: it };
  return { custo: null, fonte: null };
}
export function custoDaVenda(v, D, { planoDaAssinatura = new Map(), extra = {}, catalogo = [] } = {}) {
  let custo = 0, sem = [], fonte = 'ficha', estimado = [];
  const plano = v.assinatura ? planoDaAssinatura.get(String(v.assinatura)) : null;
  if (plano) custo = custoConfig(configDoPlano(plano, D), D, extra).total, fonte = 'assinatura';
  else for (const it of v.itens || []) {
    const c = custoDoNome(it.nome, D, extra, { catalogo });
    if (c.custo == null) { sem.push(it.nome); continue; }
    if (c.fonte !== 'ficha') estimado.push(it.nome);
    custo += c.custo * (num(it.qtd) || 1);
  }
  const forma = formaDe(v.forma, v.canal), T = taxasDaVenda(num(v.valor) || 0, forma, extra.T || taxasEfetivas(D.taxas, { impostoPct: extra.impostoAuto }));
  const valor = num(v.valor) || 0;
  return { custo: r2(custo), taxa: T.taxa, imposto: T.imposto, sobra: r2(valor - custo - T.taxa - T.imposto), margem: valor ? (valor - custo - T.taxa - T.imposto) / valor : null,
    sem, estimado, completo: !sem.length, fonte, forma };
}

// ---------- primeira vez: traz os insumos e as fichas da tela antiga e monta as bases ----------
// antigos: { insumos: [{ id, nome, grupo, unidade, preco, rende, perda }], produtos: [{ id, nome, tipo, perda, componentes }] }
export function migrar(antigos = {}, { agora = '' } = {}) {
  const out = [], idsIns = new Map();
  for (const i of antigos.insumos || []) {
    if (!i?.nome) continue;
    const un = String(i.unidade || 'un'), preco = num(i.preco) ?? 0, rende = num(i.rende) || 1;
    let unidade = 'un', custo = preco / rende;
    if (un === 'g' || un === 'kg') { unidade = 'kg'; custo = un === 'g' ? preco / rende * 1000 : preco / rende; }
    else if (un === 'ml' || un === 'L' || un === 'l') { unidade = 'L'; custo = un === 'ml' ? preco / rende * 1000 : preco / rende; }
    else if (un === 'lado') unidade = 'lado';
    let grupo = GRUPOS.includes(i.grupo) ? i.grupo : 'Outro';
    const t = sa(i.nome);
    if (/mimo|brinde|cookie/.test(t)) grupo = 'Brinde';
    else if (grupo === 'Outro' && /^(cx|caixa)\b/.test(t)) grupo = 'Embalagem';
    else if (grupo === 'Outro' && /impress/.test(t)) grupo = 'Impressão';
    const id = `m${String(i.id).replace(/[^\w-]/g, '').slice(0, 30)}`;
    idsIns.set(String(i.id), id);
    out.push({ id: `i-${id}`, dados: { nome: i.nome, grupo, unidade, custo: r2(custo), perda: num(i.perda) ?? 0, origem: 'manual', obs: 'Veio da tela antiga', criadoEm: agora } });
  }
  const ins = out.map(x => ({ id: x.id.slice(2), ...x.dados }));
  const achar = re => ins.find(i => re.test(sa(i.nome)));
  const cafe = ins.find(i => i.grupo === 'Café' && i.unidade === 'kg' && /territorio/.test(sa(i.nome))) || ins.find(i => i.grupo === 'Café' && i.unidade === 'kg');
  // café: R$ 110 o kg, à mão (Adriano, 09/12/2026: "O preço por kg é 110,00"); na ficha dá para trocar para as compras do fluxo
  if (cafe) { const d = out.find(x => x.id === `i-${cafe.id}`).dados; d.principal = true; d.obs = 'R$ 110 o kg (Adriano, 09/12/2026)'; }
  const L = (i, q) => (i ? [{ ref: `i:${i.id}`, qtd: q }] : []);
  const fichas = [
    { id: 'p-cafe250', dados: { nome: 'Café 250g (pacote)', tipo: 'Café', papel: 'cafe250', linhas: [...L(cafe, 250), ...L(achar(/pouch|standup/), 1), ...L(achar(/etiqueta.*descri/), 1)], vendidoComo: [] } },
    { id: 'p-drip1', dados: { nome: 'Drip Coffee (1 sachê de 10 g)', tipo: 'Drip', papel: 'drip1', linhas: [...L(cafe, 10), ...L(achar(/sache.*drip|drip.*sache/), 1), ...L(achar(/filtro/), 1)], vendidoComo: [] } },
    { id: 'p-drip100', dados: { nome: 'Drip Coffee 100g (caixa com 10)', tipo: 'Drip', papel: 'drip', linhas: [{ ref: 'p:drip1', qtd: 10 }, ...L(achar(/^cx drip|caixa drip/), 1)], vendidoComo: [] } },
    { id: 'p-box', dados: { nome: NOME_BOX, tipo: 'Box', papel: 'box', linhas: [...L(achar(/sedex|magnani/), 1), ...L(achar(/^cards?/), 1), ...L(achar(/papel/), 1), ...L(achar(/etiqueta de transporte/), 1), ...L(achar(/mimo/), 1)], vendidoComo: [] } },
  ];
  for (const p of antigos.produtos || []) {
    if (!p?.nome) continue;
    const linhas = (p.componentes || []).filter(c => c.tipo === 'insumo' ? idsIns.has(String(c.ref)) : c.tipo === 'produto')
      .map(c => ({ ref: c.tipo === 'insumo' ? `i:${idsIns.get(String(c.ref))}` : `p:m${String(c.ref).replace(/[^\w-]/g, '').slice(0, 30)}`, qtd: num(c.qtd) ?? 1 }));
    fichas.push({ id: `p-m${String(p.id).replace(/[^\w-]/g, '').slice(0, 30)}`, dados: { nome: p.nome, tipo: TIPOS_FICHA.includes(p.tipo) ? p.tipo : 'Outro', linhas, vendidoComo: [], obs: 'Veio da tela antiga' } });
  }
  for (const f of fichas) f.dados.criadoEm = agora;
  out.push(...fichas);
  out.push({ id: 'taxas', dados: { impostoPct: '', cartaoPct: '', cartaoR: '', pixPct: '', pixR: '', boletoPct: '', boletoR: 3.49, mlPct: '', mlR: '', fretePadrao: '', modo: 'automatico',
    obs: 'Cartão, Pix, Mercado Livre e imposto em branco: saem do que foi cobrado no fluxo (Adriano, 09/12/2026). Boleto R$ 3,49 (extrato Pagar.me de dez/2026).' } });
  out.push({ id: 'meta', dados: { migradoEm: agora, insumosAntigos: (antigos.insumos || []).length, fichasAntigas: (antigos.produtos || []).length } });
  return out;
}

// taxas gravadas antes de 09/12/2026 (v87) com os valores padrão: passam a sair do fluxo (Adriano: "você usa automaticamente
// do sistema"). Só limpa o que ainda está igual ao padrão; o que ele mudou à mão fica.
export function taxasParaAutomatico(T) {
  if (!T || T.modo === 'automatico') return null;
  const n = { ...T, modo: 'automatico' }, igual = (k, v) => num(T[k]) === v;
  if (igual('cartaoPct', 3.9) && num(T.cartaoR) == null) n.cartaoPct = '';
  if (igual('pixPct', 0.99) && igual('pixR', 2.5)) { n.pixPct = ''; n.pixR = ''; }
  n.obs = 'Cartão, Pix, Mercado Livre e imposto em branco: saem do que foi cobrado no fluxo (Adriano, 09/12/2026). Boleto R$ 3,49 (extrato Pagar.me de dez/2026).';
  return n;
}

// a ficha da box do Clube passou a ser a box de envio padrão de todos os planos (09/12/2026): o nome acompanha
export const NOME_BOX = 'Box de envio padrão (todos os planos)';
export function renomearBox(D) {
  const b = [...D.fichas.values()].find(f => f.papel === 'box' && f.nome === 'Box do Clube (caixa e o que vai junto)');
  if (!b) return null;
  const { id, ...dados } = b;
  return { id: `p-${id}`, dados: { ...dados, nome: NOME_BOX } };
}
