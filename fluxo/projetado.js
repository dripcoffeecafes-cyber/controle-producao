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
// 3) Despesas fixas: sugeridas pelo que se repetiu no realizado (sugerirFixas), para o dono conferir uma vez em Revisar previstos.
// 4) Previstos que vieram do painel antigo saem da previsão (arquivarPainel), com Voltar em Revisar previstos > Excluídos.
// Funções puras (sem tela e sem banco), para o app e para os testes no node. Nada muda na Betalabs.
import { cent, addMonths, monthOf } from './calculo.js';
import { grupoDe, lapide, semMes, limparRotulo, regrasSemSerie, parteDaRegra, regrasComValor } from './revisao.js';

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

// configurações distintas das assinaturas ativas (para a tela de Ajustes), com quantas assinaturas cada uma tem
export function configsAtivas(subs = [], C = {}) {
  const n = new Map();
  for (const s of subs) if (s && ['active', 'processing'].includes(s.status)) { const p = s.plano?.nome || ''; n.set(p, (n.get(p) || 0) + 1); }
  return [...n].map(([plano, q]) => ({ ...configDe(plano, C), n: q })).sort((a, b) => b.n - a.n || a.plano.localeCompare(b.plano));
}

// ---------- despesas fixas sugeridas pelo realizado ----------
// Saída realizada que se repete: mesmo nome (contraparte, ou a descrição sem mês e sem números) e mesma categoria, em pelo
// menos 3 dos últimos 4 meses fechados, e em um dos 2 últimos. Valor = mediana do total do mês; dia e conta = os mais comuns.
// Fora: custos do Clube que o projetado já calcula (café, embalagem, frete, taxas, impostos, anúncios), sócios e empréstimos,
// transferências e o que uma conta fixa das regras ou uma repetição já cobre.
const FORA_FIXAS = new Set(['cafe', 'torra', 'embalagens', 'insumos', 'insumos-box', 'produtos-revenda', 'fretes', 'impostos', 'taxas-pagamento', 'anuncios',
  'devolucoes', 'aporte-socios', 'retiradas-socios', 'emprestimos-recebidos', 'emprestimos-pagos', 'pagamento-emprestimos', 'investimentos', 'rendimentos']);
const nomeChave = d => semMes(d.contraparte || d.descricao || '').replace(/\b\d+\b/g, ' ').replace(/\s+/g, ' ').trim();
const parecidos = (a, b) => { const x = a.split(' ').filter(w => w.length > 2), y = new Set(b.split(' ').filter(w => w.length > 2)); return x.length > 0 && x.some(w => y.has(w)); };
const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h.toString(36).slice(0, 5); };
const moda = arr => { const n = new Map(); for (const v of arr) n.set(v, (n.get(v) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; };

export function sugerirFixas(docs, R = {}, hoje, { meses = 4, minimo = 3 } = {}) {
  const base = mesesBase(hoje, meses), ult2 = new Set(base.slice(-2)), de = base[0], ate = base[base.length - 1];
  const fixasR = R.fixas || [], sufR = new Set(fixasR.map(f => f.sufixo));
  const G = new Map();
  for (const [id, d] of docs) {
    if (!d || d.status !== 'realizado' || d.tipo !== 'saida' || d.excluido) continue;
    const ym = String(d.data || '').slice(0, 7); if (ym < de || ym > ate) continue;
    if (!d.categoria || /^a-classificar/.test(d.categoria) || FORA_FIXAS.has(d.categoria)) continue;
    if (d.origem === 'regras' && sufR.has(d.regra)) continue;
    const nome = nomeChave(d); if (!nome) continue;
    const k = `${d.categoria}|${nome}`, x = G.get(k) || { categoria: d.categoria, nome, mes: new Map(), dias: [], contas: [], formas: [], cps: [], ult: null };
    x.mes.set(ym, (x.mes.get(ym) || 0) + cent(d.valor));
    x.dias.push(Number(String(d.data).slice(8, 10)) || 1); x.contas.push(d.conta); if (d.forma) x.formas.push(d.forma); if (d.contraparte) x.cps.push(d.contraparte);
    if (!x.ult || d.data > x.ult.data) x.ult = { ...d, id };
    G.set(k, x);
  }
  // o que já está coberto: contas fixas das regras e repetições lançadas (mesma categoria e nome parecido)
  const cobertos = [...fixasR.map(f => ({ categoria: f.categoria, nome: nomeChave(f) }))];
  for (const [, d] of docs) if (d && d.repete && d.tipo === 'saida' && !d.excluido) cobertos.push({ categoria: d.categoria, nome: nomeChave(d) });
  const out = [], usados = new Set(sufR);
  for (const [k, x] of G) {
    const ms = [...x.mes.keys()];
    if (ms.length < minimo || !ms.some(m => ult2.has(m))) continue;
    if (cobertos.some(c => c.categoria === x.categoria && (c.nome === x.nome || parecidos(x.nome, c.nome)))) continue;
    const vals = ms.sort().slice(-3).map(m => x.mes.get(m)).sort((a, b) => a - b), med = vals[Math.floor(vals.length / 2)];
    if (med < 100) continue;
    let suf = 'fs' + hash(k); while (usados.has(suf)) suf = 'fs' + hash(suf + 'x'); usados.add(suf);
    const desc = limparRotulo(x.ult.contraparte || x.ult.descricao || x.nome).replace(/,?\s*parcela.*$/i, '').slice(0, 60);
    const cp = moda(x.cps), forma = moda(x.formas);
    out.push({ sufixo: suf, tipo: 'saida', categoria: x.categoria, conta: moda(x.contas), dia: Math.min(28, moda(x.dias) || 10), valor: med / 100, descricao: desc,
      ...(cp ? { contraparte: cp } : {}), ...(forma ? { forma } : {}), sugerida: monthOf(hoje),
      obs: `Conta fixa sugerida pelo realizado: saiu em ${ms.length} dos ${meses} meses de ${de} a ${ate} (${ms.sort().map(m => `${m.slice(5)}/${m.slice(2, 4)}: R$ ${(x.mes.get(m) / 100).toFixed(2).replace('.', ',')}`).join(', ')}). Valor = o do meio.` });
  }
  return out.sort((a, b) => b.valor - a.valor);
}

// ---------- previstos do painel antigo saem da previsão ----------
// Receitas do painel antigo saem todas (eram projeção de vendas; o que já foi vendido e falta receber vem das integrações).
// Despesas e transferências do painel antigo saem de hoje em diante; as vencidas ficam, porque podem ser contas a pagar de verdade.
export function arquivarPainel(docs, { hoje, agora, por = '', op = {} } = {}) {
  const itens = [];
  for (const [id, d] of docs) {
    if (!d || d.status !== 'previsto' || d.excluido || d.pulado || !(cent(d.valor) > 0)) continue;
    if (grupoDe(id, d, op).kind !== 'painel') continue;
    if (d.tipo !== 'entrada' && String(d.data || '') < hoje) continue;
    const depois = lapide(d, { agora, por, serie: 'painel-antigo' }); depois.excluido.motivo = 'projetado refeito do zero';
    itens.push({ id, antes: d, depois });
  }
  return itens;
}

// ---------- ajuste do projetado de 09/12/2026 (uma vez) ----------
// Adriano, 09/12/2026: "se vamos considerar apenas o clube como receita, precisamos considerar apenas as despesas do clube
// mais as fixas"; "vamos retirar a entrada e saída da permuta, isso não vai mais acontecer nos próximos meses, vivo passa a
// ser fixo de 45,00 por mês ..., anuncios é 200 do clube". Do mês que vem em diante saem da previsão a permuta com a Spark
// (a mensalidade e a assinatura que entrava em troca) e a Leadteam/BNI (despesa de outra frente, entra quando acontece);
// deste mês em diante a Vivo passa a R$ 45 e o orçamento de anúncios a R$ 200 (a parte do Clube). Usa os mesmos caminhos
// de Revisar previstos (série encerrada, com Voltar em Excluídos; valor mudado). Devolve null se não há o que mudar.
export function ajusteProjetado1209({ docs, R = {}, A = {}, S2 = {}, hoje, agora, por = '' }) {
  const mes = monthOf(hoje), desde = addMonths(mes, 1), itens = [], exc = { ...(S2.excluidas || {}) }, feito = [];
  let N = R, NA = A;
  const prev = (regra, de) => [...docs].filter(([, d]) => d && d.status === 'previsto' && !d.excluido && !d.pulado && d.origem === 'regras' && d.regra === regra && String(d.data || '').slice(0, 7) >= de);
  const sair = (regra, key, rec) => { for (const [id, d] of prev(regra, desde)) itens.push({ id, antes: d, depois: lapide(d, { agora, por, serie: key }) }); exc[key] = { desde, em: agora, por, regra, ...rec }; };
  for (const [regra, rotulo] of [['sprk', 'Spark Produção de Vídeos (permuta encerrada)'], ['lead', 'Leadteam (BNI): despesa de outra frente']]) {
    const f = (N.fixas || []).find(x => x.sufixo === regra), parte = parteDaRegra(N, regra), M = f && regrasSemSerie(N, regra, desde);
    if (!M) continue;
    N = M; sair(regra, `r|${regra}`, { rotulo, kind: 'fixa', tipo: f.tipo, parte }); feito.push(rotulo);
  }
  // a assinatura que entrava em troca da permuta: a única da Betalabs prevista na carteira por R$ 198
  const troca = new Set([...docs].filter(([, d]) => d && d.status === 'previsto' && !d.excluido && d.origem === 'regras' && d.serieBL && d.conta === 'carteira' && cent(d.valor) === 19800 && String(d.data || '').slice(0, 7) >= desde).map(([, d]) => d.regra));
  if (feito.length && troca.size === 1) {
    const regra = [...troca][0], sid = regra.slice(1), o = NA[sid] || {};
    NA = { ...NA, [sid]: { ...o, ate: mes, em: agora, por } };
    sair(regra, `r|${regra}`, { rotulo: 'Assinatura da permuta com a Spark', kind: 'bl', tipo: 'entrada', ateAntes: o.ate ?? null, sid }); feito.push('assinatura da permuta');
  }
  const consumo = new Map(); for (const [, d] of docs) if (d?.orcamentoDe) consumo.set(d.orcamentoDe, (consumo.get(d.orcamentoDe) || 0) + cent(d.valor));
  for (const [regra, valor, rotulo] of [['vivo', 45, 'Vivo a R$ 45'], ['fbor', 200, 'anúncios a R$ 200 (parte do Clube)']]) {
    const M = regrasComValor(N, regra, valor); if (!M) continue;
    N = M; feito.push(rotulo);
    for (const [id, d] of prev(regra, mes)) {
      if (d.fixo === true || d.manual) continue;
      const novo = { ...d, alteradoEm: agora };
      if (d.orcamento != null) { novo.orcamento = valor; novo.valor = Math.max(0, cent(valor) - (consumo.get(id) || 0)) / 100; } else novo.valor = valor;
      itens.push({ id, antes: d, depois: novo });
    }
  }
  if (!feito.length) return null;
  const config = [];
  if (N !== R) config.push({ id: 'regras', antes: R, depois: N });
  if (NA !== A) config.push({ id: 'revisao-assinaturas', antes: A, depois: NA });
  if (Object.keys(exc).length !== Object.keys(S2.excluidas || {}).length) config.push({ id: 'revisao-series', antes: S2, depois: { ...S2, excluidas: exc } });
  return { itens, config, feito };
}

// ---------- vencimento de uma conta fixa (uma vez) ----------
// Adriano, 09/12/2026, sobre a Internet GL Fibra: "o vencimento é dia 10 sempre" (estava no dia 5 desde o painel antigo).
// Muda o dia da conta fixa nas regras e leva os previstos dela, do mês atual em diante, para o dia certo (mesmo lançamento,
// código novo com o dia; o que já foi pago, o que foi fixado à mão e o que saiu da previsão ficam como estão).
// Devolve null se não há o que mudar.
export function ajusteDiaDaFixa({ docs, R = {}, regra, dia, hoje, agora }) {
  const mes = monthOf(hoje), dd = String(dia).padStart(2, '0'), fim = new RegExp(`-${regra}$`), itens = [];
  const N = JSON.parse(JSON.stringify(R || {})); let mudou = false;
  for (const f of N.fixas || []) if (f.sufixo === regra && Number(f.dia) !== dia) { f.dia = dia; mudou = true; }
  for (const [id, d] of docs) {
    if (!d || !fim.test(id) || d.status !== 'previsto' || d.fixo === true || d.excluido || d.pulado) continue;
    const data = String(d.data || '');
    if (data.slice(0, 7) < mes || data.slice(8, 10) === dd) continue;
    const novaData = `${data.slice(0, 8)}${dd}`, novoId = `${novaData.replace(/-/g, '')}-${regra}`;
    if (docs.has(novoId)) continue;
    itens.push({ id, antes: d, depois: null }, { id: novoId, antes: null, depois: { ...d, data: novaData, alteradoEm: agora } });
  }
  if (!mudou && !itens.length) return null;
  return { itens, config: mudou ? [{ id: 'regras', antes: R, depois: N }] : [] };
}

// ---------- ajuste de 10/12/2026 (uma vez) ----------
// (1) Internet GL Fibra no dia 10 (ajusteDiaDaFixa). (2) Adriano, 09/12/2026, com a Spark de 05/12 ainda na tela: "Porque a
// spark ainda aparece". O ajuste de 09/12 tirou a permuta só do mês seguinte em diante e deixou a mensalidade do mês atual;
// a entrada que vinha em troca ele mesmo já tinha tirado em 08/12. A mensalidade do mês atual também sai (série encerrada,
// com Voltar em Revisar previstos > Excluídos); o que já foi pago fica.
export function ajusteProjetado1210({ docs, R = {}, S2 = {}, hoje, agora, por = '' }) {
  const mes = monthOf(hoje), itens = [], feito = [];
  let N = R, exc = S2.excluidas || {};
  const dia = ajusteDiaDaFixa({ docs, R: N, regra: 'intr', dia: 10, hoje, agora });
  if (dia) { itens.push(...dia.itens); if (dia.config.length) N = dia.config[0].depois; feito.push('Internet GL Fibra no dia 10'); }
  const spark = [...docs].filter(([id, d]) => d && /-sprk$/.test(id) && d.status === 'previsto' && !d.excluido && !d.pulado && String(d.data || '').slice(0, 7) >= mes);
  const M = regrasSemSerie(N, 'sprk', mes);
  if (spark.length || M) {
    for (const [id, d] of spark) itens.push({ id, antes: d, depois: lapide(d, { agora, por, serie: 'r|sprk' }) });
    const antes = exc['r|sprk'], f = (N.fixas || []).find(x => x.sufixo === 'sprk');
    exc = { ...exc, 'r|sprk': { rotulo: 'Spark Produção de Vídeos (permuta encerrada)', kind: 'fixa', tipo: f?.tipo || 'saida', parte: parteDaRegra(N, 'sprk'), regra: 'sprk', ...antes, desde: mes, em: agora, por } };
    if (M) N = M;
    feito.push('Spark do mês atual fora da previsão');
  }
  if (!feito.length) return null;
  const config = [];
  if (N !== R) config.push({ id: 'regras', antes: R, depois: N });
  if (exc !== (S2.excluidas || {})) config.push({ id: 'revisao-series', antes: S2, depois: { ...S2, excluidas: exc } });
  return { itens, config, feito };
}

// ---------- segundo ajuste de 09/12/2026 (uma vez) ----------
// (1) Completa o ajuste acima: os previstos da Spark e o orçamento de anúncios de dezembro tinham vindo do painel antigo
// (sem a marca da regra, só o código terminando em -sprk e -fbor) e ficaram de fora. (2) Adriano, 09/12/2026: "todas as
// assinaturas hoje são gerenciadas pelo api da beta, então todos os lançamentos manuais assinaturas previstas você pode
// apagar": as regras de assinatura paga por fora que já estão na Betalabs (conferido em 09/12/2026: pjul, pric e pgab)
// param no mês atual; do mês que vem em diante a previsão delas vem da própria assinatura na Betalabs, pelo mesmo valor.
// Só roda com as assinaturas da Betalabs carregadas (temBL), para a receita não sumir. Série encerrada, com Voltar.
export function ajusteProjetado1209b({ docs, R = {}, S2 = {}, hoje, agora, por = '', temBL = false, offline = ['pjul', 'pric', 'pgab'] }) {
  const mes = monthOf(hoje), desde = addMonths(mes, 1), itens = [], exc = { ...(S2.excluidas || {}) }, feito = [];
  let N = R;
  const da = (regra, de) => [...docs].filter(([id, d]) => d && d.status === 'previsto' && !d.excluido && !d.pulado && (d.regra === regra || (!d.regra && id.endsWith('-' + regra))) && String(d.data || '').slice(0, 7) >= de);
  // Spark: os previstos que sobraram, na série que o primeiro ajuste já encerrou
  if ((R.fixas || []).some(f => f.sufixo === 'sprk' && f.ate && f.ate < desde)) {
    const l = da('sprk', desde); for (const [id, d] of l) itens.push({ id, antes: d, depois: lapide(d, { agora, por, serie: 'r|sprk' }) });
    if (l.length) feito.push(`Spark: ${l.length} previstos que tinham ficado`);
  }
  // anúncios: o orçamento que ficou com o valor antigo
  const alvo = Number(R.parametros?.orcamentoAnuncios);
  if (alvo > 0) {
    const consumo = new Map(); for (const [, d] of docs) if (d?.orcamentoDe) consumo.set(d.orcamentoDe, (consumo.get(d.orcamentoDe) || 0) + cent(d.valor));
    let n = 0;
    for (const [id, d] of da('fbor', mes)) {
      if (d.fixo === true || d.manual || d.orcamento == null || cent(d.orcamento) === cent(alvo)) continue;
      itens.push({ id, antes: d, depois: { ...d, orcamento: alvo, valor: Math.max(0, cent(alvo) - (consumo.get(id) || 0)) / 100, alteradoEm: agora } }); n++;
    }
    if (n) feito.push('anúncios do mês no orçamento novo');
  }
  // assinaturas pagas por fora que já vêm da Betalabs
  if (temBL) for (const regra of offline) {
    const o = (N.offline || []).find(x => x.sufixo === regra), parte = parteDaRegra(N, regra), M = o && regrasSemSerie(N, regra, desde);
    if (!M) continue;
    N = M; const key = `r|${regra}`;
    for (const [id, d] of da(regra, desde)) itens.push({ id, antes: d, depois: lapide(d, { agora, por, serie: key }) });
    exc[key] = { desde, em: agora, por, regra, rotulo: `${o.plano || 'Assinatura'}, ${o.cliente || ''}: paga por fora (agora vem da Betalabs)`, kind: 'offline', tipo: 'entrada', parte };
    feito.push(`assinatura por fora ${regra}`);
  }
  if (!feito.length) return null;
  const config = [];
  if (N !== R) config.push({ id: 'regras', antes: R, depois: N });
  if (Object.keys(exc).length !== Object.keys(S2.excluidas || {}).length) config.push({ id: 'revisao-series', antes: S2, depois: { ...S2, excluidas: exc } });
  return { itens, config, feito };
}

// ---------- terceiro ajuste de 09/12/2026 (uma vez) ----------
// O segundo ajuste tirou as assinaturas pagas por fora de janeiro em diante e deixou a parcela de dezembro, já vencida, como
// lançamento manual para conferir (Adriano, 09/12/2026: "ainda aparece essas duas assinaturas"). Agora o mês atual também
// sai das regras: a regra para no mês anterior e o previsto do mês vira lápide, menos se já tem recebimento ligado a ele.
// O Pix do mês em aberto na Betalabs entra sozinho pela integração (planoAssinaturasMes), como "Assinatura do mês (Betalabs)".
export function ajusteProjetado1209c({ docs, R = {}, S2 = {}, hoje, agora, por = '', temBL = false, offline = ['pjul', 'pric', 'pgab'] }) {
  if (!temBL) return null;
  const mes = monthOf(hoje), itens = [], exc = { ...(S2.excluidas || {}) }, feito = [];
  let N = R;
  const ligado = new Set(); for (const [, d] of docs) if (d?.orcamentoDe) ligado.add(d.orcamentoDe);
  for (const regra of offline) {
    const o = (N.offline || []).find(x => x.sufixo === regra); if (!o || !o.ate || o.ate > mes) continue; // só as que o segundo ajuste encerrou
    const key = `r|${regra}`, M = regrasSemSerie(N, regra, mes); if (M) N = M;
    let n = 0;
    for (const [id, d] of docs) {
      if (!d || d.status !== 'previsto' || d.excluido || d.pulado || String(d.data || '').slice(0, 7) !== mes || !(d.regra === regra || (!d.regra && id.endsWith('-' + regra))) || ligado.has(id) || !(cent(d.valor) > 0)) continue;
      itens.push({ id, antes: d, depois: lapide(d, { agora, por, serie: key }) }); n++;
    }
    if (exc[key] && exc[key].desde > mes) exc[key] = { ...exc[key], desde: mes };
    if (M || n) feito.push(`assinatura por fora ${regra}: o mês atual também`);
  }
  if (!feito.length) return null;
  const config = [];
  if (N !== R) config.push({ id: 'regras', antes: R, depois: N });
  if (JSON.stringify(exc) !== JSON.stringify(S2.excluidas || {})) config.push({ id: 'revisao-series', antes: S2, depois: { ...S2, excluidas: exc } });
  return { itens, config, feito };
}
