// ---------- DRE gerencial mensal ----------
// Função pura: lê os lançamentos do fluxo de caixa (os mesmos de sempre, nada digitado de novo) e monta a
// Demonstração do Resultado mês a mês. Cada valor guarda a lista dos lançamentos que o formaram.
// Regras (README do gestao-coletor, "DRE gerencial"):
// - Regime de competência por padrão: o mês é o campo "Competência" do lançamento; compra no cartão conta no mês da
//   compra (parcela k de N: mês da compra + k - 1); o resto, no mês da data. Regime de caixa: mês da data.
// - Transferências (fatura do cartão paga, repasse Pagar.me/Mercado Pago, entre contas) ficam fora: o gasto já
//   está na compra do cartão e a venda já está na entrada bruta. Nada conta duas vezes.
// - Aporte, retirada de sócio, empréstimo (recebido e pago) e cota capital não são resultado: aparecem embaixo,
//   em "Fora do resultado".
// - Categoria sem linha (nova ou "A classificar") vai para "Não classificado", com aviso. Nunca some.
// - Previsto entra (venda a receber e conta a pagar são do mês), menos a sobra de orçamento em mês que já passou.
import { monthOf, addMonths, validDate } from './calculo.js';

// Linhas da DRE. sec = bloco; total = linha calculada (soma dos blocos até ela); margem = % sobre a receita líquida
export const BLOCOS = [
  { id: 'rb', nome: 'Receita bruta', sinal: 1 },
  { id: 'de', nome: 'Deduções da receita', sinal: -1 },
  { id: 'cmv', nome: 'Custo dos produtos vendidos (CMV)', sinal: -1 },
  { id: 'dv', nome: 'Despesas de vendas e marketing', sinal: -1 },
  { id: 'dp', nome: 'Despesas com pessoas', sinal: -1 },
  { id: 'da', nome: 'Despesas administrativas', sinal: -1 },
  { id: 'rf', nome: 'Resultado financeiro', sinal: 0 },
  { id: 'no', nome: 'Outras receitas e despesas', sinal: 0 },
  { id: 'nc', nome: 'Não classificado', sinal: 0 },
  { id: 'fo', nome: 'Fora do resultado (sócios, empréstimos e investimentos)', sinal: 0 },
];
export const LINHAS = [
  { id: 'rb-clube', bloco: 'rb', nome: 'Clube de assinatura' },
  { id: 'rb-loja', bloco: 'rb', nome: 'Loja e site (vendas avulsas)' },
  { id: 'rb-direta', bloco: 'rb', nome: 'Venda direta' },
  { id: 'rb-b2b', bloco: 'rb', nome: 'Drip personalizados e corporativo (B2B)' },
  { id: 'rb-ml', bloco: 'rb', nome: 'Mercado Livre' },
  { id: 'rb-shopee', bloco: 'rb', nome: 'Shopee' },
  { id: 'rb-outras', bloco: 'rb', nome: 'Outras vendas' },
  { id: 'de-impostos', bloco: 'de', nome: 'Impostos sobre vendas (DAS)' },
  { id: 'de-devol', bloco: 'de', nome: 'Devoluções e estornos' },
  { id: 'de-taxas', bloco: 'de', nome: 'Taxas de cartão, Pix e marketplace' },
  { id: 'cmv-cafe', bloco: 'cmv', nome: 'Café' },
  { id: 'cmv-torra', bloco: 'cmv', nome: 'Torra' },
  { id: 'cmv-emb', bloco: 'cmv', nome: 'Embalagens' },
  { id: 'cmv-insumos', bloco: 'cmv', nome: 'Insumos' },
  { id: 'cmv-revenda', bloco: 'cmv', nome: 'Produtos de revenda' },
  { id: 'cmv-box', bloco: 'cmv', nome: 'Itens do box' },
  { id: 'cmv-outros', bloco: 'cmv', nome: 'Outros custos do produto' },
  { id: 'dv-frete', bloco: 'dv', nome: 'Fretes' },
  { id: 'dv-anuncios', bloco: 'dv', nome: 'Anúncios (tráfego pago)' },
  { id: 'dv-mkt', bloco: 'dv', nome: 'Marketing' },
  { id: 'dv-relac', bloco: 'dv', nome: 'Marketing de relacionamento' },
  { id: 'dp-prolabore', bloco: 'dp', nome: 'Pró-labore' },
  { id: 'dp-salarios', bloco: 'dp', nome: 'Salários e encargos' },
  { id: 'dp-prestadores', bloco: 'dp', nome: 'Prestadores de serviço' },
  { id: 'dp-seguros', bloco: 'dp', nome: 'Seguros de vida' },
  { id: 'da-aluguel', bloco: 'da', nome: 'Aluguel' },
  { id: 'da-util', bloco: 'da', nome: 'Água, luz, internet e telefone' },
  { id: 'da-sist', bloco: 'da', nome: 'Sistemas e assinaturas' },
  { id: 'da-cont', bloco: 'da', nome: 'Contabilidade' },
  { id: 'da-equip', bloco: 'da', nome: 'Equipamentos e manutenção' },
  { id: 'da-gerais', bloco: 'da', nome: 'Despesas gerais' },
  { id: 'da-outras', bloco: 'da', nome: 'Outras despesas' },
  { id: 'rf-rend', bloco: 'rf', nome: 'Rendimentos' },
  { id: 'rf-tarifas', bloco: 'rf', nome: 'Tarifas bancárias' },
  { id: 'rf-juros', bloco: 'rf', nome: 'Juros e multas' },
  { id: 'no-reemb', bloco: 'no', nome: 'Reembolsos recebidos' },
  { id: 'no-outras', bloco: 'no', nome: 'Outras entradas' },
  { id: 'nc', bloco: 'nc', nome: 'Não classificado' },
  { id: 'fo-aporte', bloco: 'fo', nome: 'Aporte dos sócios' },
  { id: 'fo-retiradas', bloco: 'fo', nome: 'Retiradas dos sócios' },
  { id: 'fo-emp-rec', bloco: 'fo', nome: 'Empréstimos recebidos' },
  { id: 'fo-emp-pag', bloco: 'fo', nome: 'Empréstimos pagos (parcelas)' },
  { id: 'fo-cota', bloco: 'fo', nome: 'Cota capital (cooperativa)' },
  { id: 'fo-outros', bloco: 'fo', nome: 'Outros fora do resultado' },
];
export const LINHA = new Map(LINHAS.map(l => [l.id, l]));
// Totais na ordem da DRE: cada um soma os blocos indicados
export const TOTAIS = [
  { id: 'RB', depois: 'rb', nome: 'Receita bruta', blocos: ['rb'] },
  { id: 'RL', depois: 'de', nome: 'Receita líquida', blocos: ['rb', 'de'] },
  { id: 'LB', depois: 'cmv', nome: 'Lucro bruto', blocos: ['rb', 'de', 'cmv'], margem: 'Margem bruta' },
  { id: 'RO', depois: 'da', nome: 'Resultado operacional (EBITDA)', blocos: ['rb', 'de', 'cmv', 'dv', 'dp', 'da'], margem: 'Margem operacional' },
  { id: 'RLQ', depois: 'nc', nome: 'Resultado líquido', blocos: ['rb', 'de', 'cmv', 'dv', 'dp', 'da', 'rf', 'no', 'nc'], margem: 'Margem líquida' },
  { id: 'CX', depois: 'fo', nome: 'Sobra depois de sócios e empréstimos', blocos: ['rb', 'de', 'cmv', 'dv', 'dp', 'da', 'rf', 'no', 'nc', 'fo'] },
];

// Categoria do fluxo -> linha da DRE (o que vale até alguém mudar em Ajustes > DRE: linhas)
// Chave "categoria@fonte": a mesma categoria vinda de uma fonte específica (venda direta) vai para outra linha
export const MAPA_PADRAO = {
  assinaturas: 'rb-clube',
  'vendas-avulsas': 'rb-loja',
  'vendas-avulsas@venda-direta': 'rb-direta',
  'vendas-b2b': 'rb-b2b',
  'vendas-mercado-livre': 'rb-ml',
  impostos: 'de-impostos',
  devolucoes: 'de-devol',
  'taxas-pagamento': 'de-taxas',
  cafe: 'cmv-cafe',
  torra: 'cmv-torra',
  embalagens: 'cmv-emb',
  insumos: 'cmv-insumos',
  'produtos-revenda': 'cmv-revenda',
  'insumos-box': 'cmv-box',
  fretes: 'dv-frete',
  anuncios: 'dv-anuncios',
  marketing: 'dv-mkt',
  'marketing-relacionamento': 'dv-relac',
  'pro-labore': 'dp-prolabore',
  salarios: 'dp-salarios',
  prestadores: 'dp-prestadores',
  'seguros-vida': 'dp-seguros',
  aluguel: 'da-aluguel',
  utilidades: 'da-util',
  sistemas: 'da-sist',
  contabilidade: 'da-cont',
  equipamentos: 'da-equip',
  'despesas-gerais': 'da-gerais',
  'outras-saidas': 'da-outras',
  rendimentos: 'rf-rend',
  'tarifas-bancarias': 'rf-tarifas',
  'reembolsos-recebidos': 'no-reemb',
  'outras-entradas': 'no-outras',
  'aporte-socios': 'fo-aporte',
  'retiradas-socios': 'fo-retiradas',
  'emprestimos-recebidos': 'fo-emp-rec',
  'emprestimos-pagos': 'fo-emp-pag',
  'cota-capital': 'fo-cota',
};
// categoria nova que se explica pelo nome (Shopee) já cai na linha certa
const PELO_NOME = [[/shopee/i, 'rb-shopee']];

// mapa salvo (config/dre.mapa) por cima do padrão; valor que não é linha conhecida é ignorado
export function mapaEfetivo(salvo = {}) {
  const m = { ...MAPA_PADRAO };
  for (const [k, v] of Object.entries(salvo || {})) if (LINHA.has(v)) m[k] = v;
  return m;
}
const ehAClassificar = id => /^a-classificar/.test(id || '');
// linha de um lançamento: {linha, motivo} (motivo diz por que caiu em Não classificado)
export function linhaDe(l, mapa, cats) {
  const cat = l.categoria || '';
  const fonte = l.raw?.fonte || '';
  if (fonte && mapa[`${cat}@${fonte}`]) return { linha: mapa[`${cat}@${fonte}`] };
  if (!cat) return { linha: 'nc', motivo: 'sem-categoria' };
  if (ehAClassificar(cat)) return { linha: 'nc', motivo: 'a-classificar' };
  if (mapa[cat]) return { linha: mapa[cat] };
  const nome = cats?.get?.(cat)?.nome || cat;
  for (const [re, linha] of PELO_NOME) if (re.test(cat) || re.test(nome)) return { linha };
  return { linha: 'nc', motivo: 'sem-linha' };
}

// Mês de competência: campo competencia; compra no cartão: mês da compra (+ parcela - 1); senão, mês da data
export function competenciaDe(l) {
  const d = l.raw || {};
  if (typeof d.competencia === 'string' && /^\d{4}-\d{2}$/.test(d.competencia)) return d.competencia;
  if (validDate(d.dataCompra)) {
    const p = /parcela (\d+) de (\d+)/i.exec(l.descricao || d.descricao || '');
    return addMonths(monthOf(d.dataCompra), p ? Math.max(0, Number(p[1]) - 1) : 0);
  }
  return monthOf(l.data);
}
export const mesDe = (l, regime) => (regime === 'caixa' ? monthOf(l.data) : competenciaDe(l));

// meses de de até ate (inclusive)
export function mesesEntre(de, ate) {
  const out = []; if (!de || !ate || de > ate) return out;
  for (let m = de, k = 0; m <= ate && k < 600; m = addMonths(m, 1), k++) out.push(m);
  return out;
}

// Início da DRE: o mês em que o fluxo começou (saldo inicial das contas). Antes disso os dados não estão completos.
export function inicioDre(contas) {
  let ini = '';
  for (const c of contas || []) if (c.ativa !== false && validDate(c.dataSaldo) && c.dataSaldo > '1900-01-01') { const m = monthOf(c.dataSaldo); if (!ini || m < ini) ini = m; }
  return ini;
}

// lancs: lançamentos normalizados (normLanc); cats: Map id -> {nome, ...}; contas: normConta[]
// op: { mapa, regime: 'competencia'|'caixa', soReal, hoje: 'AAAA-MM-DD', de, ate: 'AAAA-MM' }
export function montarDre(lancs, cats, contas, op = {}) {
  const regime = op.regime === 'caixa' ? 'caixa' : 'competencia';
  const mapa = op.mapa || mapaEfetivo();
  const hoje = op.hoje || '';
  const mesHoje = hoje ? monthOf(hoje) : '';
  const inicio = inicioDre(contas);
  const de = op.de && (!inicio || op.de >= inicio) ? op.de : (inicio || op.de);
  const ate = op.ate || mesHoje || de;
  const meses = mesesEntre(de, ate);
  const noPeriodo = new Set(meses);
  const linhas = new Map(LINHAS.map(l => [l.id, { ...l, mes: new Map(), total: 0, itens: [] }]));
  const avisos = { semLinha: new Map(), aClassificar: 0, antesDoInicio: 0, sobraOrcamento: 0, previstoAtrasado: 0 };
  let n = 0;
  for (const l of lancs) {
    if (l.tipo === 'transferencia') continue;
    if (op.soReal && l.status !== 'realizado') continue;
    const ym = mesDe(l, regime);
    // sobra de orçamento (previsto que só existe porque o orçamento não foi todo gasto) em mês que já passou: não aconteceu
    if (l.status === 'previsto' && l.raw?.orcamento != null && mesHoje && monthOf(l.data) < mesHoje && ym < mesHoje) { if (noPeriodo.has(ym)) avisos.sobraOrcamento++; continue; }
    if (inicio && ym < inicio) { if (ym >= addMonths(inicio, -1) || noPeriodo.has(ym)) avisos.antesDoInicio++; continue; }
    if (!noPeriodo.has(ym)) continue;
    const { linha, motivo } = linhaDe(l, mapa, cats);
    const v = l.tipo === 'entrada' ? l.c : -l.c;
    const L = linhas.get(linha);
    L.mes.set(ym, (L.mes.get(ym) || 0) + v); L.total += v;
    const item = { id: l.id, ym, v, data: l.data, descricao: l.descricao, conta: l.conta, categoria: l.categoria, status: l.status, contraparte: l.contraparte, dataCompra: l.raw?.dataCompra || '', competencia: l.raw?.competencia || '', motivo };
    L.itens.push(item); n++;
    if (motivo === 'sem-linha') avisos.semLinha.set(l.categoria, (avisos.semLinha.get(l.categoria) || 0) + 1);
    if (motivo === 'a-classificar' || motivo === 'sem-categoria') avisos.aClassificar++;
    if (l.status === 'previsto' && hoje && l.data < hoje) avisos.previstoAtrasado++;
  }
  // blocos e totais por mês
  const somaBloco = (b, ym) => { let s = 0; for (const L of linhas.values()) if (L.bloco === b) s += ym ? (L.mes.get(ym) || 0) : L.total; return s; };
  const blocos = new Map(BLOCOS.map(b => [b.id, { ...b, mes: new Map(meses.map(m => [m, somaBloco(b.id, m)])), total: somaBloco(b.id) }]));
  const totais = new Map(TOTAIS.map(t => {
    const mes = new Map(meses.map(m => [m, t.blocos.reduce((s, b) => s + blocos.get(b).mes.get(m), 0)]));
    return [t.id, { ...t, mes, total: t.blocos.reduce((s, b) => s + blocos.get(b).total, 0) }];
  }));
  const rl = totais.get('RL');
  const margem = (id, ym) => { const base = ym ? rl.mes.get(ym) : rl.total, v = ym ? totais.get(id).mes.get(ym) : totais.get(id).total; return base > 0 ? v / base : null; };
  const estadoMes = ym => (!mesHoje ? 'fechado' : ym < mesHoje ? 'fechado' : ym === mesHoje ? 'atual' : 'futuro');
  return { regime, de, ate, inicio, meses, linhas, blocos, totais, margem, estadoMes, avisos, n, mapa };
}

// lista de lançamentos de uma linha, bloco ou total, num mês (ym) ou no período todo (ym vazio)
export function itensDe(D, chave, ym = '') {
  let ls = [];
  if (D.linhas.has(chave)) ls = [D.linhas.get(chave)];
  else if (D.blocos.has(chave)) ls = [...D.linhas.values()].filter(L => L.bloco === chave);
  else if (D.totais.has(chave)) { const bs = new Set(D.totais.get(chave).blocos); ls = [...D.linhas.values()].filter(L => bs.has(L.bloco)); }
  const out = [];
  for (const L of ls) for (const it of L.itens) if (!ym || it.ym === ym) out.push({ ...it, linha: L.id });
  return out.sort((a, b) => (a.data === b.data ? Math.abs(b.v) - Math.abs(a.v) : a.data < b.data ? -1 : 1));
}

// categorias do fluxo com a linha em que caem hoje (para a tela de Ajustes)
export function linhasDasCategorias(cats, mapa) {
  const out = [];
  for (const c of cats) {
    if (ehAClassificar(c.id)) continue;
    const { linha } = linhaDe({ categoria: c.id, raw: {} }, mapa, new Map(cats.map(x => [x.id, x])));
    out.push({ id: c.id, nome: c.nome, tipo: c.tipo, grupo: c.grupo, linha, padrao: MAPA_PADRAO[c.id] || '' });
  }
  out.push({ id: 'vendas-avulsas@venda-direta', nome: 'Vendas avulsas lançadas pela Venda direta', tipo: 'entrada', grupo: 'Receitas', linha: mapa['vendas-avulsas@venda-direta'] || mapa['vendas-avulsas'] || 'nc', padrao: MAPA_PADRAO['vendas-avulsas@venda-direta'] });
  return out;
}
