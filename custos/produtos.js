// Custos dos outros produtos, da revenda, dos kits de presente e dos drips da Drip Coffee Label (09/12/2026, pedido do
// Adriano: "agora precisamos evoluir para os outros produtos e os produtos de revendas e chegar na precificacao dos kits de
// presente e dos kits de drip coffee ... e precisamos estar preparados para o lançamento de novos produtos, isso deve estar
// automatizado").
// Funções puras, para a tela (custos.js) e para os testes no node. Mesma regra de sempre: preço é da tabela do Adriano;
// aqui só aparece o custo e a margem sobre o preço que já existe. Nada sugere nem muda preço.
//
// - Catálogo (coleção "itens", o cadastro do antigo Orçar kit): cafés usam a ficha do tipo (pacote 250 g, caixa de drip, drip 1 sachê,
//   drip personalizado), herdando o café e a embalagem; revenda (acessórios, xícaras, caixas) usa o custo digitado no catálogo.
//   Produto novo no catálogo entra sozinho.
// - Kit de presente = itens + caixa + a "Montagem padrão do kit de presente" (uma ficha só, igual para todos os kits: mudou ela,
//   todos os kits mudam). Preço pela regra do kit (precoDoKit, logo abaixo).
// - Drip da Drip Coffee Label: uma ficha por material (sachê impresso), mais a embalagem do pedido, e a margem em cada faixa
//   da tabela do site (personalizado, arte pronta e com o seu texto, Kit de Natal).
import { num, sa, custoFicha, custoLinhas, custoDoNome, taxasDaVenda } from './modelo.js';

const r2 = v => Math.round((Number(v) || 0) * 100) / 100;

// Regra do kit de presente (veio do Orçar kit, retirado em 14/12/2026; o catálogo continua na coleção "itens").
// Categorias fixas: um produto na categoria Caixas é a caixa do kit. Drip vira Cafés; outra categoria antiga vira Caixas.
const CAIXAS = 'Caixas', CATEGORIAS = ['Cafés', 'Acessórios', 'Xícaras', CAIXAS];
export const categoriaDe = c => CATEGORIAS.includes(c) ? c : (c === 'Drip' ? 'Cafés' : CAIXAS);
// Regra dos cafés: se os cafés do kit somam menos de R$ 120, o valor do kit sobe 10% (kit sem café também).
const LIMITE_CAFES = 120, ACRESCIMO_CAFES = 10;
// linhas: [{ preco, qtd, categoria }] -> valor do kit (antes de desconto) e o detalhe da regra dos cafés
export function precoDoKit(linhas, precoCaixa) {
  const base = r2(linhas.reduce((s, l) => s + (Number(l.preco) || 0) * l.qtd, 0) + (Number(precoCaixa) || 0));
  const cafes = r2(linhas.filter(l => categoriaDe(l.categoria) === 'Cafés').reduce((s, l) => s + (Number(l.preco) || 0) * l.qtd, 0));
  const acrescimo = cafes < LIMITE_CAFES ? ACRESCIMO_CAFES : 0;
  return { base, cafes, acrescimo, preco: r2(base * (1 + acrescimo / 100)) };
}
export const fichaPorPapel = (D, papel) => [...D.fichas.values()].find(f => f.papel === papel) || null;

// ---------- fichas-base que faltam (criadas uma vez; ele confere e muda) ----------
export const MATERIAIS = [
  { id: 'kraft-classico', nome: 'Kraft Clássico 10×12', papel: 'sache-kc' },
  { id: 'kraft-premium', nome: 'Kraft Premium 10×15', papel: 'sache-kp' },
  { id: 'branco-premium', nome: 'Branco Premium 10×15', papel: 'sache-bp' },
];
export const NOME_MONTAGEM = 'Montagem padrão do kit de presente';
export const NOME_PEDIDO_DRIP = 'Embalagem e envio do pedido de drip';
export const SACHES_POR_CAIXA = 50; // "Os 50 drips vão em uma caixa, com o cartão de envio A6" (briefing do projeto da Drip)
export const BASES_V = 3;
const OBS_SACHE_V1 = 'Base dos drips personalizados, arte pronta e com o seu texto. Confira os lados impressos.';
const OBS_SACHE = 'Base dos drips personalizados, arte pronta e com o seu texto. 2 lados impressos: a arte na frente e o fundo padrão no verso (projeto da Drip: fundo padrão do sachê é a base do verso; Pitágoras "frente e verso"). Confira.';
const OBS_PEDIDO_V1 = 'Uma por pedido de drip (a caixa em que os sachês vão). Inclua os itens.';
const OBS_PEDIDO = 'Um por pedido de drip. Os sachês vão em caixa de 50 (uma caixa a cada 50 sachês) com o cartão de envio A6 (briefing do projeto da Drip). Preencha o custo da caixa e do cartão em Insumos.';
const OBS_PREMIUM_V2 = 'Estimativa a confirmar: o projeto da Drip anota R$ 3,00 por sachê pronto no Kraft Clássico e R$ 3,50 nos premium (com imposto), R$ 0,50 a mais; aqui = sachê 10x12 kraft + R$ 0,50.';
const OBS_PREMIUM = 'Falta o custo por sachê (Adriano cadastra). Referência: o projeto da Drip anota o sachê pronto premium R$ 0,50 mais caro que o Kraft Clássico.';
// devolve as operações para gravar (insumos e fichas que ainda não existem, e o ajuste da v1 nas fichas que ninguém mexeu).
// Roda uma vez por versão (meta.basesV).
export function basesQueFaltam(D, { agora = '' } = {}) {
  if (num(D.meta?.basesV) >= BASES_V) return [];
  const ops = [], ins = [...D.insumos.values()], tem = p => !!fichaPorPapel(D, p);
  const achar = re => ins.find(i => re.test(sa(i.nome)));
  const L = (i, q) => (i ? [{ ref: `i:${i.id}`, qtd: q }] : []);
  const novoIns = (id, nome, grupo, obs, custo = '') => {
    const ja = ins.find(i => sa(i.nome) === sa(nome));
    if (ja) return ja;
    const d = { nome, grupo, unidade: 'un', custo, perda: 0, origem: 'manual', obs, criadoEm: agora };
    ops.push({ id: `i-${id}`, dados: d }); const x = { id, ...d }; ins.push(x); return x;
  };
  const cafe = ins.find(i => i.principal) || ins.find(i => i.grupo === 'Café' && i.unidade === 'kg');
  const filtro = achar(/filtro/), impr = achar(/impress.*(drip|lado)|lado.*impress/);
  const kc = achar(/sache.*10 ?x ?12|sache.*kraft(?!.*premium)/) || achar(/sache.*drip|drip.*sache/);
  // custo do sachê premium: em branco, ele cadastra (Adriano, 09/12: "Os produtos, eu cadastro depois")
  const kp = achar(/sache.*kraft premium|sache.*10 ?x ?15.*kraft/) || novoIns('msache-kp', 'Sachê Drip Coffee 10x15 Kraft Premium', 'Embalagem', OBS_PREMIUM);
  const bp = achar(/sache.*branco/) || novoIns('msache-bp', 'Sachê Drip Coffee 10x15 Branco Premium', 'Embalagem', OBS_PREMIUM);
  // a estimativa da v2 (que ninguém mexeu) volta para em branco
  for (const x of [kp, bp]) if (x && /^msache/.test(x.id) && (x.obs === OBS_PREMIUM_V2 || x.obs === 'Falta o custo por sachê')) {
    const d = { ...x, custo: '', obs: OBS_PREMIUM }; delete d.id; ops.push({ id: `i-${x.id}`, dados: d }); Object.assign(x, { custo: '', obs: OBS_PREMIUM });
  }
  const caixa = achar(/caixa.*envio.*drip|caixa.*50.*sache/) || novoIns('mcx-drip50', 'Caixa de envio dos drips (50 sachês)', 'Embalagem', 'Uma caixa a cada 50 sachês. Falta o custo.');
  const cartao = achar(/cartao.*envio|cartao.*a6/) || novoIns('mcartao-a6', 'Cartão de envio A6', 'Impressão', 'Um por pedido de drip. Falta o custo.');
  const drip1 = fichaPorPapel(D, 'drip1'), cxDrip = achar(/^cx drip|caixa drip/);
  const ficha = (id, dados) => ops.push({ id: `p-${id}`, dados: { vendidoComo: [], criadoEm: agora, ...dados } });
  const ajustar = (f, dados) => { const d = { ...f, ...dados, atualizadoEm: agora }; delete d.id; ops.push({ id: `p-${f.id}`, dados: d }); };
  // sachê impresso de cada material = café 10 g + filtro + sachê + 2 lados impressos (o Kraft Clássico usa o Drip de 1 sachê)
  const sache = (m, saco) => (m.papel === 'sache-kc' && drip1 ? [{ ref: `p:${drip1.id}`, qtd: 1 }] : [...L(cafe, 10), ...L(filtro, 1), ...L(saco, 1)]);
  for (const [m, saco] of [[MATERIAIS[0], kc], [MATERIAIS[1], kp], [MATERIAIS[2], bp]]) {
    const f = fichaPorPapel(D, m.papel);
    if (!f) ficha(m.papel, { nome: `Sachê ${m.nome} impresso (1 drip)`, tipo: 'Drip', papel: m.papel, linhas: [...sache(m, saco), ...L(impr, 2)], obs: OBS_SACHE });
    else if (f.obs === OBS_SACHE_V1 && impr) ajustar(f, { obs: OBS_SACHE, linhas: (f.linhas || []).map(l => (l.ref === `i:${impr.id}` && Number(l.qtd) === 1 ? { ...l, qtd: 2 } : l)) });
  }
  const linhasPedido = [...L(caixa, 1), ...L(cartao, 1)];
  const fp = fichaPorPapel(D, 'pedido-drip');
  if (!fp) ficha('pedido-drip', { nome: NOME_PEDIDO_DRIP, tipo: 'Embalagem', papel: 'pedido-drip', linhas: linhasPedido, obs: OBS_PEDIDO });
  else if (fp.obs === OBS_PEDIDO_V1 && !(fp.linhas || []).length) ajustar(fp, { linhas: linhasPedido, obs: OBS_PEDIDO });
  if (!tem('drip-pers')) ficha('drip-pers', { nome: 'Drip personalizado (caixa com 10)', tipo: 'Drip', papel: 'drip-pers', linhas: [{ ref: `p:${fichaPorPapel(D, 'sache-kc')?.id || 'sache-kc'}`, qtd: 10 }, ...L(cxDrip, 1)], obs: 'Usado no catálogo do kit.' });
  if (!tem('kit')) ficha('montagem-kit', { nome: NOME_MONTAGEM, tipo: 'Kit', papel: 'kit', linhas: [...L(achar(/papel/), 1), ...L(achar(/^cards?/), 1)], obs: 'A mesma para todos os kits de presente: mudou aqui, todos os kits mudam. Cartão com mensagem vai sem custo para o cliente (Adriano, 29/11). Confira os itens.' });
  ops.push({ id: 'meta', dados: { ...(D.meta || {}), basesProdutos: D.meta?.basesProdutos || agora || true, basesV: BASES_V } });
  return ops;
}

// ---------- catálogo (coleção "itens") ----------
export function custoDoItem(item, D, extra = {}) {
  const cat = categoriaDe(item?.categoria);
  const c = custoDoNome(item?.nome, D, extra, { catalogo: [item], categoria: cat });
  return { ...c, custo: c.custo == null ? null : r2(c.custo), categoria: cat };
}
// linhas do catálogo com custo, preço da tabela e margem (antes de taxas)
export function catalogoComCusto(itens = [], D, extra = {}) {
  return itens.filter(i => i && i.nome).map(i => {
    const c = custoDoItem(i, D, extra), preco = num(i.preco) || 0;
    return { item: i, ...c, preco, margem: preco && c.custo != null ? (preco - c.custo) / preco : null };
  }).sort((a, b) => a.categoria.localeCompare(b.categoria, 'pt-BR') || String(a.item.nome).localeCompare(String(b.item.nome), 'pt-BR'));
}
// ---------- kits de presente ----------
// Kits prontos da página do kit (cópia de kits.bloomingclub.com.br/loja.js em 09/12/2026; a tela lê a página quando dá).
export const KITS_PRONTOS = [
  { id: 'pausa', nome: 'Kit Pausa', caixa: 'ad726fe6-875b-4478-9bf5-03ef8333cef9', itens: [['2964a7d3-a2ea-4385-a4a5-5b973ee570bc', 1], ['81f3bfc5-167d-4ec5-970d-b17f2f41138a', 1], ['6f65a543-6ff1-4433-a1d2-01bc7a55a921', 1]] },
  { id: 'prensa', nome: 'Kit Prensa Francesa', caixa: 'b1d10325-3d2d-4f37-b303-ed6c64034852', itens: [['2964a7d3-a2ea-4385-a4a5-5b973ee570bc', 2], ['740272cf-ae5a-4d4f-af69-b5547b984675', 1], ['ccf753ce-7f49-45c4-900a-6e43ff607ef3', 2]] },
  { id: 'coado', nome: 'Kit Coado', caixa: '737bb96f-592a-4fdd-8863-e7f096e744b5', itens: [['2964a7d3-a2ea-4385-a4a5-5b973ee570bc', 2], ['43b99159-8be1-4469-89d7-52c52bcdd04a', 1], ['785f766c-0886-480d-a340-18c484a6a745', 1]] },
  { id: 'moedor', nome: 'Kit Moagem na Hora', caixa: 'b1d10325-3d2d-4f37-b303-ed6c64034852', itens: [['2964a7d3-a2ea-4385-a4a5-5b973ee570bc', 2], ['e8dfc94c-0644-427f-ace0-8ffadd33c66f', 1], ['785f766c-0886-480d-a340-18c484a6a745', 1]] },
];
// kit = { caixa: item | null, linhas: [{ item, qtd }] } -> custo, preço da regra do kit, taxas no cartão e sobra
export function contaDoKit(kit, D, extra = {}, { forma = 'cartao' } = {}) {
  const ls = (kit.linhas || []).filter(l => l.item && (num(l.qtd) || 0) > 0).map(l => {
    const c = custoDoItem(l.item, D, extra), qtd = num(l.qtd);
    return { nome: l.item.nome, categoria: c.categoria, qtd, preco: num(l.item.preco) || 0, unit: c.custo, total: c.custo == null ? null : r2(c.custo * qtd), fonte: c.fonte };
  });
  const cx = kit.caixa ? custoDoItem(kit.caixa, D, extra) : null;
  const mont = fichaPorPapel(D, 'kit'), cMont = mont ? custoFicha(mont, D, extra) : null;
  const custo = r2(ls.reduce((s, l) => s + (l.total || 0), 0) + (cx?.custo || 0) + (cMont?.total || 0));
  const p = precoDoKit(ls.map(l => ({ preco: l.preco, qtd: l.qtd, categoria: l.categoria })), num(kit.caixa?.preco) || 0);
  const T = taxasDaVenda(p.preco, forma, extra.T || {});
  const sobra = r2(p.preco - custo - T.taxa - T.imposto);
  const faltam = [...ls.filter(l => l.unit == null).map(l => l.nome), ...(kit.caixa && cx?.custo == null ? [kit.caixa.nome] : [])];
  return { linhas: ls, caixa: kit.caixa ? { nome: kit.caixa.nome, preco: num(kit.caixa.preco) || 0, custo: cx?.custo ?? null, fonte: cx?.fonte } : null,
    montagem: cMont ? { nome: mont.nome, custo: r2(cMont.total), id: mont.id, semCusto: cMont.semCusto } : null,
    custo, preco: p.preco, regra: p, taxa: T.taxa, imposto: T.imposto, sobra, margem: p.preco ? sobra / p.preco : null, faltam, completo: !faltam.length };
}
export function kitsProntos(lista = KITS_PRONTOS, itens = [], D, extra = {}) {
  const porId = new Map(itens.map(i => [i.id, i]));
  return lista.map(k => {
    const fora = [k.caixa, ...k.itens.map(([id]) => id)].filter(id => id && !porId.has(id));
    const kit = { caixa: porId.get(k.caixa) || null, linhas: k.itens.map(([id, qtd]) => ({ item: porId.get(id), qtd })).filter(l => l.item) };
    return { id: k.id, nome: k.nome, fora, ...contaDoKit(kit, D, extra) };
  });
}
// lê os kits prontos do texto do loja.js da página do kit (sem rodar o arquivo)
export function kitsDoLoja(texto) {
  const i = String(texto || '').indexOf('kitsProntos'); if (i < 0) return null;
  const out = [], re = /id:\s*'([^']+)'[\s\S]*?nome:\s*'([^']+)'[\s\S]*?caixa:\s*'([^']*)'[\s\S]*?itens:\s*\[([\s\S]*?)\]\s*,?\s*\n/g;
  const bloco = texto.slice(i); let m;
  while ((m = re.exec(bloco))) {
    const itens = [...m[4].matchAll(/\['([^']+)',\s*(\d+)\]/g)].map(x => [x[1], Number(x[2])]);
    if (itens.length) out.push({ id: m[1], nome: m[2], caixa: m[3], itens });
  }
  return out.length ? out : null;
}

// ---------- drip da Drip Coffee Label ----------
// Tabela do Adriano no site driplabel.bloomingclub.com.br (cópia de 09/12/2026). A tela tenta ler o site; sem internet, usa esta.
// faixas = [a partir de N sachês, preço por sachê]. Arte com o seu texto usa a mesma tabela da arte pronta.
export const TABELA_DRIP = {
  copia: '09/12/2026',
  personalizado: { min: 50, faixas: {
    'kraft-classico': [[50, 5.9], [100, 5.8], [150, 5.7], [200, 5.6], [250, 5.5], [300, 5.4], [400, 5.15], [500, 4.9]],
    'kraft-premium': [[50, 6.9], [100, 6.8], [150, 6.7], [200, 6.6], [250, 6.5], [300, 6.4], [400, 6.15], [500, 5.9]],
    'branco-premium': [[50, 6.9], [100, 6.8], [150, 6.7], [200, 6.6], [250, 6.5], [300, 6.4], [400, 6.15], [500, 5.9]] } },
  pronta: { min: 20, faixas: {
    'kraft-classico': [[20, 5.9], [50, 5.7], [100, 5.5], [150, 5.3]],
    'kraft-premium': [[20, 6.9], [50, 6.7], [100, 6.5], [150, 6.3]],
    'branco-premium': [[20, 6.9], [50, 6.7], [100, 6.5], [150, 6.3]] } },
  // Kit de Natal: 20 sachês, 4 de cada uma das 5 artes (3 em kraft premium e 2 em branco premium), preço da arte pronta premium
  kitNatal: { saches: 20, material: { 'kraft-premium': 12, 'branco-premium': 8 } },
};
export const precoNaFaixa = (faixas = [], qtd) => { let p = null; for (const [q, v] of faixas) if (qtd >= q) p = v; return p; };
// lê a tabela do site: modelos.json (artes prontas e Kit de Natal) e a página inicial (personalizado, constante M)
export function tabelaDoSite({ modelos, inicio } = {}, base = TABELA_DRIP) {
  const T = JSON.parse(JSON.stringify(base)); let lida = false;
  const ok = f => Array.isArray(f) && f.length && f.every(x => Array.isArray(x) && Number.isFinite(x[0]) && Number.isFinite(x[1]));
  const ap = modelos?.artes_prontas;
  if (ap?.faixas) for (const m of MATERIAIS) if (ok(ap.faixas[m.id])) { T.pronta.faixas[m.id] = ap.faixas[m.id]; lida = true; }
  if (num(ap?.min_arte)) T.pronta.min = num(ap.min_arte);
  const kn = (Array.isArray(modelos?.itens) ? modelos.itens : []).find(x => x?.slug === 'kit-natal')?.kit;
  if (num(kn?.saches)) T.kitNatal.saches = num(kn.saches);
  const mt = String(inicio || '').match(/var M=\{([\s\S]*?)\};/);
  if (mt) {
    const chave = { kraft: 'kraft-classico', kraftp: 'kraft-premium', branco: 'branco-premium' };
    for (const x of mt[1].matchAll(/(\w+):\{n:'[^']*',f:(\[\[[\d.,\[\]\s]*\]\])/g)) {
      try { const f = JSON.parse(x[2]); if (chave[x[1]] && ok(f)) { T.personalizado.faixas[chave[x[1]]] = f; lida = true; } } catch { /* fica a cópia */ }
    }
  }
  return { ...T, lida };
}
// custo por sachê de cada material (ficha) e da embalagem do pedido
export function custosDrip(D, extra = {}) {
  const out = {};
  for (const m of MATERIAIS) { const f = fichaPorPapel(D, m.papel), c = f ? custoFicha(f, D, extra) : null; out[m.id] = { ficha: f, custo: c ? c.total : null, semCusto: c?.semCusto || [] }; }
  const p = fichaPorPapel(D, 'pedido-drip'), cp = p ? custoFicha(p, D, extra) : null;
  // a caixa entra uma vez a cada 50 sachês; o resto (cartão etc.) uma vez por pedido
  const ehCx = l => String(l.ref).startsWith('i:') && /caixa/.test(sa(D.insumos.get(String(l.ref).slice(2))?.nome));
  const cx = p ? custoLinhas((p.linhas || []).filter(ehCx), D, extra).total : 0, total = cp ? cp.total : 0;
  const porQtd = q => r2(total - cx + cx * Math.max(1, Math.ceil((Number(q) || 0) / SACHES_POR_CAIXA)));
  return { materiais: out, pedido: { ficha: p, custo: total, porQtd, semCusto: cp?.semCusto || [], vazio: !p || !(p.linhas || []).length } };
}
// margem em cada faixa: o pedido com a menor quantidade da faixa (custo da embalagem do pedido dividido pelos sachês),
// pago no cartão (taxa e imposto). Nada aqui muda preço: o preço é o da tabela.
export function margensDrip(D, extra = {}, tabela = TABELA_DRIP, { forma = 'cartao' } = {}) {
  const C = custosDrip(D, extra), linhas = [];
  for (const [linha, rot] of [['personalizado', 'Personalizado (com a sua marca)'], ['pronta', 'Arte pronta e com o seu texto']]) {
    for (const m of MATERIAIS) {
      const cm = C.materiais[m.id];
      const faixas = (tabela[linha]?.faixas?.[m.id] || []).map(([q, preco]) => {
        if (cm.custo == null) return { q, preco, custo: null };
        const custo = cm.custo + C.pedido.porQtd(q) / q, receita = preco * q, T = taxasDaVenda(receita, forma, extra.T || {});
        const sobra = (receita - custo * q - T.taxa - T.imposto) / q;
        return { q, preco, custo: r2(custo), taxas: r2((T.taxa + T.imposto) / q), sobra: r2(sobra), margem: preco ? sobra / preco : null };
      });
      linhas.push({ linha, rot, material: m, faixas, semFicha: !cm.ficha, semCusto: cm.semCusto });
    }
  }
  // Kit de Natal
  const kn = tabela.kitNatal || TABELA_DRIP.kitNatal, n = num(kn.saches) || 20;
  const pq = precoNaFaixa(tabela.pronta?.faixas?.['kraft-premium'], n);
  let custo = C.pedido.porQtd(n), falta = false;
  for (const [mat, q] of Object.entries(kn.material || {})) { const c = C.materiais[mat]?.custo; if (c == null) falta = true; else custo += c * q; }
  const preco = pq != null ? r2(pq * n) : null, T = preco ? taxasDaVenda(preco, forma, extra.T || {}) : { taxa: 0, imposto: 0 };
  const sobra = preco != null && !falta ? r2(preco - custo - T.taxa - T.imposto) : null;
  const natal = { saches: n, preco, custo: falta ? null : r2(custo), taxas: r2(T.taxa + T.imposto), sobra, margem: preco && sobra != null ? sobra / preco : null };
  return { linhas, natal, pedido: C.pedido, materiais: C.materiais };
}
