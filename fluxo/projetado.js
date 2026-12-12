// Projetado refeito do zero (Adriano, 08/12/2026: "Com a migração o projetado ficou confuso ... estou pensando em refazer do
// zero com nossas regras e novas estratégias de cálculo"; "nossa única certeza é o faturamento do clube"; "os pesos da
// betalabs não estão certos, e tem as box que variam"; "Cada assinatura tem uma configuração, podemos padronizar elas para o app").
//
// Regras do projetado:
// 1) Receita prevista: só o Clube (assinaturas ativas da Betalabs, valor da última cobrança) e o que já foi vendido e falta
//    receber (pedidos da Betalabs, a liberar na Pagar.me e no Mercado Pago). Venda avulsa, Drip e Mercado Livre entram
//    só quando acontecem.
// 2) Custo variável do Clube = assinaturas ativas de cada mês × custo de cada configuração (gramas de café, com as gramas do
//    mês quando a box varia, embalagem e frete por envio). A configuração é da tela Custos; o fluxo só lê (C, ver
//    lerCustosClube em fluxo.js). Sem configuração salva: gramas pelo nome do plano e as médias abaixo.
//    Café: gramas × custo do grama. Custo do grama = compras de café dos últimos 3 meses fechados ÷ café que saiu nesses
//    meses (Clube + avulsas + Drip, que gasta bem menos café), para o Clube ficar só com a parte dele. Pode ser fixado à mão.
//    Embalagem e frete em branco: a média por envio dos mesmos 3 meses. Taxas pela forma de pagamento de cada assinatura.
// Funções puras (sem tela e sem banco), para o app e para os testes no node. Nada muda na Betalabs.
import { cent, addMonths, monthOf } from './calculo.js';

export const SACHE_G = 10; // gramas de café num sachê de Drip (dá para mudar em Ajustes)
const sa = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// gramas de café por unidade, pelo nome do produto ou do plano; null quando o nome não diz
export function pesoPeloNome(nome, { sache = SACHE_G } = {}) {
  const t = sa(nome);
  let m = t.match(/(\d+(?:[.,]\d+)?)\s*kg\b/);
  if (m) return Math.round(Number(m[1].replace(',', '.')) * 1000);
  const drip = /drip|sache/.test(t);
  m = t.match(/(?:kit|caixa|cx)\s*(?:com|de)\s*(\d+)/) || t.match(/(\d+)\s*(?:unid|un\b|saches|sache\b)/);
  if (drip && m) return Number(m[1]) * sache;
  m = t.match(/(\d+)\s*g\b/);
  if (m) return Number(m[1]);
  if (drip && /personaliz|sache/.test(t)) return sache;
  const n = Number((t.match(/(\d+)\s*(?:cafes?|pacotes?)\b/) || [])[1]) || (/\bduo\b/.test(t) ? 2 : /\btrio\b/.test(t) ? 3 : 0);
  if (n) return n * 250 + (/drip/.test(t) ? 10 * sache : 0);
  return null;
}

const NEGADO = /negad|cancel|reembols|estorn|devolv/i;
const PAGO = p => p && !NEGADO.test(String(p.status || '')) && (p.pago === true || /^(paga|pago|enviada|entregue|faturada|processando etiqueta)$/i.test(String(p.status || '')));
const ehDrip = nome => /drip|sache/.test(sa(nome));

// configuração de uma assinatura (pelo nome do plano): o que está salvo, senão o que o nome diz
export function configDe(plano, C = {}) {
  const s = (C.configs || {})[plano] || {};
  const sug = pesoPeloNome(plano, { sache: Number(C.sache) || SACHE_G });
  const num = v => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  return { plano, gramas: num(s.gramas), gramasSug: sug, porMes: s.porMes || {}, embalagem: num(s.embalagem), frete: num(s.frete), cafeMao: num(s.cafeMao) };
}
export const gramasNoMes = (cf, ym) => { const v = cf.porMes?.[ym]; return v !== '' && v != null && Number.isFinite(Number(v)) ? Number(v) : (cf.gramas ?? cf.gramasSug); };
export const gramasDoProduto = (nome, C = {}) => { const s = (C.produtos || {})[nome]; return s !== '' && s != null && Number.isFinite(Number(s)) ? Number(s) : pesoPeloNome(nome, { sache: Number(C.sache) || SACHE_G }); };

// meses fechados usados nas médias (os 3 antes do mês de hoje)
export const mesesBase = (hoje, n = 3) => { const ym = monthOf(hoje), out = []; for (let i = n; i >= 1; i--) out.push(addMonths(ym, -i)); return out; };

// Café que saiu, envios e médias dos últimos meses fechados.
// docs: lançamentos (id -> dados); pedidos: pedidos da Betalabs; ml: pagamentos do Mercado Livre; subs: assinaturas da Betalabs
export function mediasDoCafe({ docs, pedidos = [], ml = [], subs = [], C = {}, hoje }) {
  const meses = mesesBase(hoje), de = meses[0], ate = meses[meses.length - 1], dentro = d => { const m = String(d || '').slice(0, 7); return m >= de && m <= ate; };
  const planoDaSub = new Map(subs.map(s => [String(s.id), s.plano?.nome || '']));
  const g = { clube: 0, avulsas: 0, drip: 0 }, sem = new Map(); let envios = 0;
  const semPeso = (nome, qtd, valor) => { const k = nome || '(sem nome)', x = sem.get(k) || { nome: k, qtd: 0, valor: 0 }; x.qtd += qtd; x.valor += valor; sem.set(k, x); };
  for (const p of pedidos) {
    if (!dentro(p?.data) || !PAGO(p)) continue;
    envios++;
    const sid = p.assinatura?.id ? String(p.assinatura.id) : '';
    if (sid) {
      const plano = planoDaSub.get(sid) || p.itens?.[0]?.nome || '';
      const gg = gramasNoMes(configDe(plano, C), String(p.data).slice(0, 7));
      if (gg == null) semPeso(plano, 1, Number(p.total) || 0); else g.clube += gg;
      continue;
    }
    for (const it of p.itens || []) {
      const q = Number(it.qtd) || 1, gg = gramasDoProduto(it.nome, C);
      if (gg == null) { semPeso(it.nome, q, (Number(it.preco) || 0) * q); continue; }
      g[ehDrip(it.nome) ? 'drip' : 'avulsas'] += gg * q;
    }
  }
  for (const v of ml) {
    if (!dentro(v?.data) || NEGADO.test(String(v.status || '')) || !/approved|aprovad|pago/i.test(String(v.status || 'approved'))) continue;
    envios++;
    const nome = v.titulo || v.itens?.[0]?.nome || '';
    const gg = nome ? gramasDoProduto(nome, C) : null;
    if (gg == null) semPeso(nome || 'Venda no Mercado Livre sem título', 1, Number(v.total) || 0); else g[ehDrip(nome) ? 'drip' : 'avulsas'] += gg;
  }
  let compraC = 0, embC = 0, freteC = 0;
  for (const [, d] of docs) {
    if (!d || d.status !== 'realizado' || d.tipo !== 'saida' || d.excluido || !dentro(d.data)) continue;
    if (d.categoria === 'cafe') compraC += cent(d.valor);
    else if (d.categoria === 'embalagens') embC += cent(d.valor);
    else if (d.categoria === 'fretes') freteC += cent(d.valor);
  }
  const total = g.clube + g.avulsas + g.drip;
  return { meses, de, ate, compraC, gramas: { ...g, total }, semPeso: [...sem.values()].sort((a, b) => b.valor - a.valor), envios,
    porKgC: total >= 1000 && compraC > 0 ? Math.round(compraC * 1000 / total) : null,
    embPorEnvioC: envios ? Math.round(embC / envios) : null, fretePorEnvioC: envios ? Math.round(freteC / envios) : null, embC, freteC };
}

// custo do kg de café usado no projetado: à mão, senão o calculado, senão o preço por kg das regras (com a quebra)
export function custoDoKg(C = {}, M = null, P = {}) {
  const mao = Number(C.custoKgMao);
  if (C.custoKgMao !== '' && C.custoKgMao != null && mao > 0) return { porKgC: cent(mao), fonte: 'mao' };
  if (M?.porKgC) return { porKgC: M.porKgC, fonte: 'calculado' };
  const p = Number(P.cafePrecoKg) || 0;
  return { porKgC: Math.round(p * (100 + Number(P.cafeQuebraPct || 1))), fonte: p ? 'regras' : 'nenhum' };
}

// Liga cada assinatura ativa (lista de assinaturasBetalabs) à sua configuração e devolve B com B.custo para o motor.
// Cada assinatura ganha cfg: { gramas, porMes, cafeMaoC, embC, freteC }; o que estiver em branco usa a média.
export function custoDoClube(B, { C = {}, M = null, R = {} } = {}) {
  if (!B || !Array.isArray(B.lista)) return B;
  const P = R.parametros || {}, kg = custoDoKg(C, M, P);
  const emb0 = M?.embPorEnvioC ?? 0, fr0 = M?.fretePorEnvioC ?? 0, faltam = new Map();
  const lista = B.lista.map(a => {
    const cf = configDe(a.plano, C), gramas = cf.gramas ?? cf.gramasSug;
    if (gramas == null && cf.cafeMao == null) faltam.set(a.plano, (faltam.get(a.plano) || 0) + 1);
    return { ...a, gramas: gramas ?? 0, cfg: { gramas: gramas ?? 0, porMes: cf.porMes, cafeMaoC: cf.cafeMao != null ? cent(cf.cafeMao) : null,
      embC: cf.embalagem != null ? cent(cf.embalagem) : emb0, freteC: cf.frete != null ? cent(cf.frete) : fr0 } };
  });
  const avisos = (B.avisos || []).filter(t => !/sem gramas de café conhecidas/.test(t));
  for (const [plano, n] of faltam) avisos.push(`${n} ${n === 1 ? 'assinatura' : 'assinaturas'} do plano "${plano}" sem gramas de café: informe na tela Custos.`);
  const E = C.embalagem || {};
  return { ...B, lista, avisos, faltam: [...faltam.keys()],
    custo: { porKgC: kg.porKgC, fonteKg: kg.fonte, emb: { dia: Math.min(28, Math.max(1, Number(E.dia) || 10)), conta: E.conta || 'sicredi', forma: E.forma || 'pix' },
      boletoC: cent(Number(C.taxaBoleto) || 0), pixPct: (Number(C.taxaPix ?? R.importacao?.taxaSafe2Pay) || 0),
      cartaoPct: C.taxaCartao !== '' && C.taxaCartao != null && Number(C.taxaCartao) > 0 ? Number(C.taxaCartao) : null } };
}
