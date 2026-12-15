// ---------- Taxas por venda (v129) ----------
// Funções puras, sem tela e sem Firebase. Adriano, 14/12/2026: "ter gestão sobre o que realmente está sendo cobrado de cada
// venda bruta, o que creditou na conta". Cada venda do mês com o bruto, cada taxa, o líquido e onde e quando o dinheiro cai,
// e o resumo por canal. Nada aqui grava ou muda lançamento: o fluxo continua igual, esta é só outra forma de olhar.
// Fontes (o que o coletor grava, só leitura):
//  - Pagar.me (cartão e boleto da loja e do Clube, e o Pix do site desde 08/12/2026): vendas/pagarme_AAAA-MM, cobrança paga com `taxas` (venda, antecipacao,
//    antifraude), `liquido` e `liberacoes` (versão 3 do coletor, 14/12/2026). O mês é o do pagamento da cobrança.
//  - Pix pela Safe2Pay (cai no Sicredi; era o Pix do site até 07/12/2026 e é o das assinaturas por Pix): os lançamentos de taxa que o fluxo já cria por pedido (id `<entrada>-taxa`).
//  - Mercado Livre e Mercado Pago: vendas/mercadopago_AAAA-MM, venda com `taxas` por tipo (comissao, processamento,
//    parcelamento, frete, outras; versão 4 do coletor). O mês é o da venda.
// Cada venda leva os ids dos lançamentos do fluxo onde o dinheiro dela entrou (o bruto e a taxa do dia), para a tela abrir.

export const CANAIS = [
  { id: 'cartao', nome: 'Cartão (Pagar.me)' },
  { id: 'boleto', nome: 'Boleto (Pagar.me)' },
  { id: 'pix-pagarme', nome: 'Pix do site (Pagar.me)' },
  { id: 'pix', nome: 'Pix pela Safe2Pay (Sicredi)' },
  { id: 'ml', nome: 'Mercado Livre' },
  { id: 'mp', nome: 'Mercado Pago' },
];
// tipos de taxa, na ordem das colunas
export const TIPOS = [
  { id: 'venda', nome: 'Taxa da venda', dica: 'Pagar.me: taxa da operação no cartão, boleto ou Pix do site. Pix pela Safe2Pay: taxa da Safe2Pay.' },
  { id: 'antecipacao', nome: 'Antecipação', dica: 'Pagar.me: custo de receber antes (a conta antecipa sozinha).' },
  { id: 'comissao', nome: 'Comissão ML', dica: 'Tarifa de venda do Mercado Livre.' },
  { id: 'frete', nome: 'Frete do envio', dica: 'Frete do Mercado Envios pago pela empresa, descontado da venda.' },
  { id: 'parcelamento', nome: 'Parcelamento', dica: 'Mercado Pago: custo do parcelamento sem juros para o cliente.' },
  { id: 'outras', nome: 'Outras', dica: 'Tarifa de processamento do Mercado Pago, antifraude da Pagar.me e o que vier sem nome.' },
];

const cent = v => Math.round((Number(v) || 0) * 100);
const mesDe = d => String(d || '').slice(0, 7);
const zero = () => Object.fromEntries(TIPOS.map(t => [t.id, 0]));
const doc = (V, re) => Object.keys(V || {}).filter(id => re.test(id)).sort();

// Mercado Pago: lançamentos do fluxo de cada pagamento, pelo extrato.id "mp-<data>-<id>+<id>..." (entrada e tarifas do dia)
function indiceMp(docs) {
  const m = new Map();
  for (const [id, d] of docs || []) {
    const e = String(d?.extrato?.id || ''); if (!/^mp-\d{4}-\d{2}-\d{2}-/.test(e)) continue;
    for (const pid of e.slice(14).split('+')) { if (!pid) continue; const a = m.get(pid) || []; a.push(id); m.set(pid, a); }
  }
  return m;
}
// Pagar.me: lançamentos do dia de cada liberação (extrato.id "pagarme-<data>": o bruto e as taxas do dia)
function indicePagarme(docs) {
  const m = new Map();
  for (const [id, d] of docs || []) {
    const e = String(d?.extrato?.id || ''); if (!/^pagarme-\d{4}-\d{2}-\d{2}$/.test(e)) continue;
    const dia = e.slice(8), a = m.get(dia) || []; a.push(id); m.set(dia, a);
  }
  return m;
}

function formaPagarme(c) {
  const f = String(c.forma || '');
  if (/boleto/.test(f)) return { canal: 'boleto', forma: 'Boleto' };
  if (/pix/.test(f)) return { canal: 'pix-pagarme', forma: 'Pix' };
  const n = Number(c.parcelas) || 1;
  return { canal: 'cartao', forma: n > 1 ? `Cartão em ${n}x` : 'Cartão à vista' };
}
const FORMA_MP = { credit_card: 'Cartão', debit_card: 'Débito', account_money: 'Saldo do Mercado Pago', bank_transfer: 'Pix', ticket: 'Boleto', digital_currency: 'Linha de crédito', consumer_credits: 'Linha de crédito' };

// V: documentos vendas/* (como o app recebe); docs: Map id -> lançamento do fluxo; ym: 'AAAA-MM'
export function vendasComTaxas({ V = {}, docs = new Map(), ym }) {
  const out = [];
  const pgDia = indicePagarme(docs), mpIds = indiceMp(docs);
  // Pagar.me: cobranças pagas no mês (o pedido pode ser do mês anterior)
  for (const k of doc(V, /^pagarme_\d{4}-\d{2}$/)) for (const p of V[k]?.pedidos || []) for (const c of p.cobrancas || []) {
    if (c.status !== 'paid') continue;
    const data = c.pagoEm || p.data; if (mesDe(data) !== ym) continue;
    const { canal, forma } = formaPagarme(c), bruto = cent(c.pago ?? c.valor), t = zero();
    const tem = !!c.taxas;
    if (tem) { t.venda = cent(c.taxas.venda); t.antecipacao = cent(c.taxas.antecipacao); t.outras = cent(c.taxas.antifraude); }
    const libs = (c.liberacoes || []).map(l => ({ data: l.data, c: cent(l.valor) }));
    out.push({
      id: `pg-${c.id}`, canal, forma, data, quem: p.cliente?.nome || '', descricao: (p.itens || []).map(i => i.nome).filter(Boolean).join(', ') || (p.codigo ? `Pedido ${p.codigo}` : 'Venda na Pagar.me'),
      bruto, taxas: t, semDetalhe: !tem, liquido: tem ? cent(c.liquido) : null, conta: 'pagarme', liberacoes: libs,
      lancs: [...new Set(libs.flatMap(l => pgDia.get(l.data) || []))], ref: c.transacao ? `transação ${c.transacao}` : '',
    });
  }
  // Pix pela Safe2Pay: a taxa que o fluxo já lançou por pedido, com a entrada (bruto) ao lado
  for (const [id, d] of docs || []) {
    if (!/-taxa$/.test(id) || d?.pulado || d?.tipo !== 'saida' || !/safe2pay/i.test(`${d.contraparte || ''} ${d.descricao || ''}`)) continue;
    if (mesDe(d.data) !== ym) continue;
    const eid = id.replace(/-taxa$/, ''), e = docs.get(eid), taxa = cent(d.valor), bruto = e ? cent(e.valor) : 0, t = zero(); t.venda = taxa;
    out.push({
      id: `s2p-${eid}`, canal: 'pix', forma: 'Pix', data: d.data, quem: e?.contraparte || '', descricao: e?.descricao || d.descricao || 'Pix da loja',
      bruto, taxas: t, semDetalhe: false, liquido: bruto - taxa, conta: e?.conta || d.conta || 'sicredi', liberacoes: [{ data: d.data, c: bruto - taxa }],
      lancs: [eid, id].filter(x => docs.has(x)), ref: '',
    });
  }
  // Mercado Livre e Mercado Pago: vendas do mês (aprovadas, ou devolvidas em parte)
  for (const k of doc(V, /^mercadopago_\d{4}-\d{2}$/)) for (const p of V[k]?.pagamentos || []) {
    if (p.tipo !== 'venda' || mesDe(p.data) !== ym || !['approved', 'refunded', 'partially_refunded'].includes(p.status)) continue;
    if (p.status === 'refunded' && !(Number(p.liquido) > 0)) continue; // devolvida inteira: não houve venda
    const bruto = cent(p.total) + cent(p.frete) - cent(p.estornado), liquido = cent(p.liquido), t = zero();
    if (p.taxas) { t.comissao = cent(p.taxas.comissao); t.frete = cent(p.taxas.frete); t.parcelamento = cent(p.taxas.parcelamento); t.outras = cent(p.taxas.processamento) + cent(p.taxas.outras); }
    else t.outras = Math.max(0, bruto - liquido);
    const n = Number(p.parcelas) || 1, f = FORMA_MP[p.forma] || p.forma || '';
    out.push({
      id: `mp-${p.id}`, canal: p.canal === 'mercadolivre' ? 'ml' : 'mp', forma: f === 'Cartão' ? (n > 1 ? `Cartão em ${n}x` : 'Cartão à vista') : f, data: p.data, quem: '',
      descricao: p.titulo || (p.itens || []).map(i => i.nome).filter(Boolean).join(', ') || 'Venda', bruto, taxas: t, semDetalhe: !p.taxas, liquido,
      conta: 'mercado-pago', liberacoes: p.liberadoEm ? [{ data: p.liberadoEm, c: liquido }] : [], lancs: mpIds.get(String(p.id)) || [], ref: p.pedido ? `pedido ${p.pedido}` : '',
    });
  }
  for (const v of out) { v.total = TIPOS.reduce((s, x) => s + v.taxas[x.id], 0); v.pct = v.bruto > 0 ? v.total / v.bruto : null; if (v.liquido == null && !v.semDetalhe) v.liquido = v.bruto - v.total; }
  return out.sort((a, b) => (a.data === b.data ? b.bruto - a.bruto : a.data < b.data ? 1 : -1));
}

// resumo por canal (e o total): vendas, bruto, cada taxa, total de taxas, líquido, %
export function resumoPorCanal(vendas) {
  const novo = id => ({ id, n: 0, bruto: 0, taxas: zero(), total: 0, liquido: 0, semDetalhe: 0 });
  const m = new Map(CANAIS.map(c => [c.id, { ...novo(c.id), nome: c.nome }])), tot = { ...novo('todos'), nome: 'Todos os canais' };
  for (const v of vendas) for (const r of [m.get(v.canal), tot]) {
    if (!r) continue;
    r.n++; r.bruto += v.bruto; r.total += v.total; r.liquido += v.liquido ?? (v.bruto - v.total); if (v.semDetalhe) r.semDetalhe++;
    for (const t of TIPOS) r.taxas[t.id] += v.taxas[t.id];
  }
  const pct = r => ({ ...r, pct: r.bruto > 0 ? r.total / r.bruto : null });
  return { canais: [...m.values()].filter(r => r.n).map(pct), total: pct(tot) };
}

// Outras cobranças das plataformas no mês que não são de uma venda: tarifa de saque (TED) e mensalidade do gateway da Pagar.me,
// taxa de antecipação do Mercado Pago e o resto da categoria de taxas que não é a taxa do dia das vendas. Pela data do lançamento.
export function outrasCobrancas({ docs = new Map(), ym }) {
  const out = [];
  for (const [id, d] of docs || []) {
    if (!d || d.pulado || d.tipo !== 'saida' || d.categoria !== 'taxas-pagamento' || mesDe(d.data) !== ym || !(Number(d.valor) > 0)) continue;
    if (doDia(id, d)) continue;
    out.push({ id, data: d.data, descricao: d.descricao || 'Taxa', conta: d.conta || '', c: cent(d.valor), status: d.status === 'previsto' ? 'previsto' : 'realizado' });
  }
  return out.sort((a, b) => (a.data < b.data ? -1 : 1));
}
// taxa do dia que já está nas vendas acima (Pagar.me da liquidação, Pix da Safe2Pay por pedido, tarifas do ML da liberação)
function doDia(id, d) {
  const e = String(d.extrato?.id || '');
  if (/-taxa$/.test(id) && /safe2pay/i.test(`${d.contraparte || ''} ${d.descricao || ''}`)) return true;
  if (/^pagarme-\d{4}-\d{2}-\d{2}$/.test(e)) return true;
  if (/^mp-\d{4}-\d{2}-\d{2}-/.test(e)) return true;
  return false;
}

// ---------- DRE ----------
// Linha da DRE de um lançamento de taxa (categoria taxas-pagamento, quando ela vai para a linha padrão de taxas):
// Pagar.me nas vendas (cartão, boleto e Pix do site), saques e mensalidade da Pagar.me, Pix da Safe2Pay, Mercado Livre e Mercado Pago, e o resto.
export function linhaDaTaxa(l) {
  const d = l.raw || {}, txt = `${l.descricao || ''} ${l.contraparte || ''}`;
  if (/safe2pay/i.test(txt)) return 'de-tx-pix';
  if (l.conta === 'mercado-pago' || /mercado (livre|pago)/i.test(txt)) return 'de-tx-ml';
  if (l.conta === 'pagarme' || /pagar\.?me/i.test(txt)) return /TED|saque|gateway|cobran[çc]a de tarifa|transfer/i.test(`${txt} ${String(d.extrato?.id || '').endsWith('-tarifa') ? 'TED' : ''}`) ? 'de-tx-saques' : 'de-tx-pagarme';
  return 'de-tx-outras';
}

// Frete do envio do Mercado Livre dentro de cada lançamento de tarifas da liberação (centavos), pelas vendas da liberação
// (extrato.id "mp-<data>-<ids>") e o `taxas.frete` de cada uma. A DRE põe essa parte em Fretes. Nunca passa do valor do lançamento.
export function freteMlPorLancamento(docs, V = {}) {
  const frete = new Map();
  for (const k of doc(V, /^mercadopago_\d{4}-\d{2}$/)) for (const p of V[k]?.pagamentos || []) if (p.taxas?.frete) frete.set(String(p.id), cent(p.taxas.frete));
  const out = new Map(); if (!frete.size) return out;
  for (const [id, d] of docs || []) {
    if (!d || d.tipo !== 'saida' || d.categoria !== 'taxas-pagamento') continue;
    const e = String(d.extrato?.id || ''); if (!/^mp-\d{4}-\d{2}-\d{2}-/.test(e)) continue;
    const f = e.slice(14).split('+').reduce((s, pid) => s + (frete.get(pid) || 0), 0);
    if (f > 0) out.set(id, Math.min(f, cent(d.valor)));
  }
  return out;
}
