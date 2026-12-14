// Fluxo de caixa: contas, saldos, projeção, meses e pendências, a partir dos lançamentos.
// Funções puras (sem tela e sem banco), para o app e para os testes no node.
// O cálculo é o mesmo do painel Fluxo de Caixa BLOOMING (função calcular), trazido para o sistema novo.
// Valores internos em centavos; nos documentos, em reais (como no painel).

export const pad = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = t => { const [y, m, d] = t.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (t, n) => { const d = parse(t); d.setDate(d.getDate() + n); return iso(d); };
export const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / 864e5);
export const monthOf = t => t.slice(0, 7);
export const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
export const validDate = t => typeof t === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t) && iso(parse(t)) === t;
export const cent = v => Math.round(Number(v) * 100);
export const dm = t => `${t.slice(8)}/${t.slice(5, 7)}`;
export const MES_LONGO = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const mesNome = ym => `${MES_LONGO[Number(ym.slice(5, 7)) - 1]} de ${ym.slice(0, 4)}`;
export const mesCurto = ym => `${MES_CURTO[Number(ym.slice(5, 7)) - 1]}/${ym.slice(2, 4)}`;
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const money = c => (c < 0 ? '−' : '') + BRL.format(Math.abs(c) / 100);
export const semAc = t => String(t || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Formas de pagamento, como no painel
export const FORMAS = { pix: 'Pix', boleto: 'Boleto', 'cartao-credito': 'Cartão de crédito', 'cartao-debito': 'Cartão de débito', transferencia: 'Transferência', 'debito-automatico': 'Débito automático', dinheiro: 'Dinheiro', outro: 'Outro' };

// ---------- normalização ----------
export function normConta(id, d = {}) {
  const c = cent(d.saldoInicial);
  return { id, nome: String(d.nome || id), tipo: String(d.tipo || 'banco'), saldoC: Number.isFinite(c) ? c : 0, dataSaldo: validDate(d.dataSaldo) ? d.dataSaldo : '1900-01-01', ordem: Number(d.ordem) || 0, ativa: d.ativa !== false, pagaPor: String(d.pagaPor || ''), gestao: String(d.gestao || ''), raw: d };
}
export function normCat(id, d = {}) {
  return { id, nome: String(d.nome || id), grupo: String(d.grupo || 'Outras'), tipo: d.tipo === 'entrada' ? 'entrada' : 'saida', classe: String(d.classe || ''), ordem: Number(d.ordem) || 0 };
}
export function normLanc(id, d = {}) {
  if (d.pulado === true) return null; // mês pulado de uma repetição: não conta
  const c = cent(d.valor);
  const tipo = ['entrada', 'saida', 'transferencia'].includes(d.tipo) ? d.tipo : '';
  if (!tipo || !validDate(d.data) || !Number.isFinite(c) || c <= 0) return null;
  return { id, raw: d, tipo, c, data: d.data, status: d.status === 'previsto' ? 'previsto' : 'realizado', descricao: String(d.descricao || ''), categoria: String(d.categoria || ''), conta: String(d.conta || ''), contaDestino: String(d.contaDestino || ''), forma: String(d.forma || ''), contraparte: String(d.contraparte || ''), obs: String(d.obs || ''), ref: d.data, atraso: 0, e: 0 };
}

// docs: Map id -> dados do lançamento; contas/categorias: Map id -> dados
export function montarEstado({ contas, categorias, docs, config = {} }) {
  const lancs = [];
  for (const [id, d] of docs) { const l = d && normLanc(id, d); if (l) lancs.push(l); }
  return {
    contas: [...contas].map(([id, d]) => normConta(id, d)),
    cats: [...categorias].map(([id, d]) => normCat(id, d)),
    lancs, cfg: config.geral || {},
  };
}

const novoMes = () => ({ ent: 0, sai: 0, entP: 0, saiP: 0, receita: 0, custo: 0, despesa: 0, entNao: 0, saiNao: 0, cat: new Map() });

// ---------- contas: saldo, projeção e meses (igual ao painel) ----------
export function calcular(S, hoje, fora = null) {
  // horizonteFim (AAAA-MM-DD): até onde vai a projeção, sem limite (escolha na tela); sem ele, horizonteDias como no painel
  const fimEscolhido = validDate(S.cfg.horizonteFim) && S.cfg.horizonteFim >= hoje ? S.cfg.horizonteFim : '';
  const horiz = fimEscolhido ? diffDays(fimEscolhido, hoje) : Math.min(180, Math.max(30, Math.round(Number(S.cfg.horizonteDias) || 90)));
  const reserva = Math.max(0, cent(S.cfg.caixaMinimo || 0));
  const contas = S.contas.filter(c => c.ativa && !(fora && fora.has(c.id))).sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR'));
  const cMap = new Map(contas.map(c => [c.id, c])), catMap = new Map(S.cats.map(c => [c.id, c]));
  const saldos = new Map(contas.map(c => [c.id, c.saldoC]));
  const real = new Map(), prev = new Map(), movs = new Map(), meses = new Map();
  const soma = (mapa, k, v) => mapa.set(k, (mapa.get(k) || 0) + v);
  const vale = (id, ref) => { const c = cMap.get(id); return !!c && ref >= c.dataSaldo; };
  const mesDe = ym => { let a = meses.get(ym); if (!a) meses.set(ym, (a = novoMes())); return a; };
  const pagar = [], receber = [];
  let semConta = 0, semCat = 0;

  for (const l of S.lancs) {
    const p = l.status === 'previsto', tr = l.tipo === 'transferencia', ent = l.tipo === 'entrada';
    const ref = p && l.data < hoje ? hoje : l.data; // pendência vencida conta a partir de hoje
    l.ref = ref; l.atraso = p && l.data < hoje ? diffDays(hoje, l.data) : 0;
    let e = 0;
    if (ent) { if (vale(l.conta, ref)) e = l.c; }
    else { if (vale(l.conta, ref)) e = -l.c; if (tr && vale(l.contaDestino, ref)) e += l.c; }
    l.e = e;
    if (!cMap.has(l.conta) || (tr && !cMap.has(l.contaDestino))) semConta++;
    if (!p && ref <= hoje) {
      if (vale(l.conta, ref)) soma(saldos, l.conta, ent ? l.c : -l.c);
      if (tr && vale(l.contaDestino, ref)) soma(saldos, l.contaDestino, l.c);
    }
    if (e !== 0) { soma(p ? prev : real, ref, e); let lista = movs.get(ref); if (!lista) movs.set(ref, (lista = [])); lista.push(l); }
    if (tr) continue;
    const cat = catMap.get(l.categoria);
    if (!cat || l.categoria.indexOf('a-classificar') === 0) semCat++;
    const a = mesDe(monthOf(ref)), chave = l.tipo + '|' + (cat ? cat.id : '');
    let k = a.cat.get(chave);
    if (!k) a.cat.set(chave, (k = { tipo: l.tipo, id: cat ? cat.id : '', nome: cat ? cat.nome : 'Sem categoria', grupo: cat ? cat.grupo : 'Outras', classe: cat ? cat.classe : '', ordem: cat ? cat.ordem : 999, real: 0, prev: 0 }));
    if (p) { if (ent) a.entP += l.c; else a.saiP += l.c; k.prev += l.c; if (!fimEscolhido || ref <= fimEscolhido) (ent ? receber : pagar).push(l); }
    else {
      k.real += l.c;
      if (ent) { a.ent += l.c; if (cat && cat.classe === 'receita') a.receita += l.c; else a.entNao += l.c; }
      else { a.sai += l.c; if (cat && cat.classe === 'custo') a.custo += l.c; else if (cat && cat.classe === 'nao-operacional') a.saiNao += l.c; else a.despesa += l.c; }
    }
  }
  const porData = (a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id < b.id ? -1 : 1);
  // cartão: os previstos de um cartão com o mesmo vencimento formam uma fatura (uma linha só em A pagar)
  const ehCartao = id => { const c = cMap.get(id); return !!c && c.tipo === 'cartao'; };
  const faturas = new Map();
  for (const l of S.lancs) {
    if (l.status !== 'previsto' || l.tipo === 'transferencia' || !ehCartao(l.conta)) continue;
    const k = l.conta + '|' + l.data;
    let f = faturas.get(k);
    if (!f) faturas.set(k, (f = { fatura: true, id: 'fat:' + k, tipo: 'saida', status: 'previsto', conta: l.conta, data: l.data, ref: l.ref, atraso: l.atraso, c: 0, sai: 0, ent: 0, itens: [], pag: [], descricao: 'Fatura ' + cMap.get(l.conta).nome, contraparte: '', categoria: '' }));
    f.itens.push(l);
    if (l.tipo === 'saida') f.sai += l.c; else f.ent += l.c;
  }
  for (const l of S.lancs) if (l.status === 'previsto' && l.tipo === 'transferencia' && ehCartao(l.contaDestino)) { const f = faturas.get(l.contaDestino + '|' + l.data); if (f) f.pag.push(l); }
  const porCompra = (a, b) => { const x = a.raw.dataCompra || a.data, y = b.raw.dataCompra || b.data; return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1; };
  // contas com gestão pelo relatório (Pagar.me, Mercado Pago): os previstos viram uma linha só, para consultar
  // Duas linhas por conta (v94, revisão de 09/12/2026): o que já foi vendido e está a liberar (veio do relatório da conta, ou
  // é pedido da Betalabs por boleto) e o que é só previsão dos próximos meses (assinaturas e taxas das regras). Juntas, a
  // linha "Pagar.me: a liberar" mostrava R$ 102.691,21 quando a Pagar.me tinha R$ 7.950,95 a liberar.
  const ehRel = id => { const c = cMap.get(id); return !!c && c.gestao === 'relatorio' && c.tipo !== 'cartao'; };
  const jaVendido = l => l.raw.origem === 'extrato' || l.raw.fonte === 'betalabs-pedido' || (l.raw.chaves || []).some(k => /^(pg|mpl|mpv)\|/.test(k));
  const grRel = new Map();
  for (const l of pagar.concat(receber)) {
    if (!ehRel(l.conta)) continue;
    const prevGr = !jaVendido(l), kGr = l.conta + (prevGr ? '|previsto' : '');
    let gr = grRel.get(kGr);
    if (!gr) grRel.set(kGr, (gr = { relatorio: true, soPrevisao: prevGr, id: 'rel:' + kGr, tipo: 'entrada', status: 'previsto', conta: l.conta, data: l.data, ref: l.ref, atraso: 0, c: 0, ent: 0, sai: 0, itens: [], aguard: 0, prox: '', descricao: '', contraparte: '', categoria: '' }));
    gr.itens.push(l);
    if (l.tipo === 'entrada') gr.ent += l.c; else gr.sai += l.c;
    if (l.data < gr.data) gr.data = l.data;
    if (l.ref < gr.ref) gr.ref = l.ref;
    if (l.atraso > 0) gr.aguard++; else if (!gr.prox || l.data < gr.prox) gr.prox = l.data;
  }
  // vendas já feitas que ainda não caíram, por conta, de TODO o período (sem o corte do "Planejado até"). Adriano, 14/12/2026:
  // "o valor a liberar ou receber de todo o periodo, pois é a tela de resumo" e "as vendas da carteira que ainda não creditaram".
  // Conta por relatório (Pagar.me, Mercado Pago): o já vendido, menos as taxas e estornos lançados. Outras contas (banco,
  // dinheiro): venda direta e pedido da Betalabs com data por vir, menos a taxa deles. Previsão (assinatura, regra) não entra.
  const vendaFeita = l => ehRel(l.conta) ? jaVendido(l) : ['venda-direta', 'betalabs-pedido'].includes(l.raw.fonte);
  const aLiberar = new Map();
  for (const l of S.lancs) if (l.status === 'previsto' && l.tipo !== 'transferencia' && !ehCartao(l.conta) && cMap.has(l.conta) && vendaFeita(l)) aLiberar.set(l.conta, (aLiberar.get(l.conta) || 0) + (l.tipo === 'entrada' ? l.c : -l.c));
  const pagarF = pagar.filter(l => !ehCartao(l.conta) && !ehRel(l.conta)), receberF = receber.filter(l => !ehCartao(l.conta) && !ehRel(l.conta));
  for (const f of faturas.values()) {
    f.itens.sort(porCompra); f.c = f.sai - f.ent;
    if (f.c > 0) pagarF.push(f); else if (f.c < 0) { f.tipo = 'entrada'; f.c = -f.c; f.descricao = 'Crédito no ' + cMap.get(f.conta).nome; receberF.push(f); }
  }
  for (const gr of grRel.values()) {
    gr.itens.sort(porData);
    const liq = gr.ent - gr.sai, nome = cMap.get(gr.conta).nome;
    if (liq >= 0) { gr.c = liq; gr.descricao = nome + (gr.soPrevisao ? ': previsto dos próximos meses' : ': a liberar'); receberF.push(gr); }
    else { gr.tipo = 'saida'; gr.c = -liq; gr.descricao = nome + (gr.soPrevisao ? ': taxas previstas dos próximos meses' : ': a descontar'); pagarF.push(gr); }
  }
  pagar.length = 0; pagar.push(...pagarF.sort(porData)); receber.length = 0; receber.push(...receberF.sort(porData));

  const inicial = contas.reduce((t, c) => t + c.saldoC, 0);
  let abertura = '';
  for (const c of contas) if (c.dataSaldo !== '1900-01-01' && (!abertura || c.dataSaldo < abertura)) abertura = c.dataSaldo;
  let ini = addDays(hoje, -30);
  if (abertura) { const piso = addDays(abertura, -1); if (piso > ini) ini = piso > hoje ? hoje : piso; }
  const fim = addDays(hoje, horiz);
  let acc = inicial;
  for (const [d, v] of real) if (d < ini) acc += v;
  const serie = [];
  for (let d = ini; d <= hoje; d = addDays(d, 1)) { acc += real.get(d) || 0; serie.push({ data: d, c: acc, fut: false }); }
  const saldoHoje = acc;
  let pr = saldoHoje + (prev.get(hoje) || 0);
  const projHoje = pr;
  for (let d = addDays(hoje, 1); d <= fim; d = addDays(d, 1)) { pr += (prev.get(d) || 0) + (real.get(d) || 0); serie.push({ data: d, c: pr, fut: true }); }

  let abaixo = null;
  if (contas.length) {
    if (saldoHoje < reserva) abaixo = { data: hoje, c: saldoHoje, agora: true };
    else if (projHoje < reserva) abaixo = { data: hoje, c: projHoje, agora: false };
    else { const f = serie.find(q => q.fut && q.c < reserva); if (f) abaixo = { data: f.data, c: f.c, agora: false }; }
  }
  let menor = null; for (const q of serie) if (q.fut && (!menor || q.c < menor.c)) menor = q;
  const lim30 = addDays(hoje, 30), p30 = serie.find(q => q.data === lim30);
  const resumo = lista => {
    const r = { total: 0, n30: 0, v30: 0, nVenc: 0, vVenc: 0 };
    for (const l of lista) {
      r.total += l.c;
      if (l.relatorio) { for (const it of l.itens) if (it.ref <= lim30) { r.n30++; r.v30 += it.tipo === l.tipo ? it.c : -it.c; } continue; }
      if (l.ref <= lim30) { r.n30++; r.v30 += l.c; } if (l.atraso > 0) { r.nVenc++; r.vVenc += l.c; }
    }
    return r;
  };
  const mesAtual = monthOf(hoje);
  // visão por mês: saldo no fim de cada mês
  let ultimo = hoje, primeiro = abertura || hoje;
  for (const d of real.keys()) { if (d > ultimo) ultimo = d; if (!abertura && d < primeiro) primeiro = d; }
  for (const d of prev.keys()) if (d > ultimo) ultimo = d;
  let mIni = monthOf(primeiro), mFim = monthOf(ultimo);
  const mPiso = addMonths(mesAtual, -12), mTeto = fimEscolhido ? monthOf(fimEscolhido) : addMonths(mesAtual, 24);
  if (mIni > mesAtual) mIni = mesAtual; if (mIni < mPiso) mIni = mPiso; if (mFim > mTeto) mFim = mTeto;
  const mensal = [], d0 = mIni + '-01';
  let am = inicial;
  for (const [d, v] of real) if (d < d0) am += v;
  for (let ym = mIni; ym <= mFim; ym = addMonths(ym, 1)) {
    const [y, mo] = ym.split('-').map(Number), nd = new Date(y, mo, 0).getDate();
    const p = { ym, c: am, min: am, minData: ym + '-01', fut: ym > mesAtual, atual: ym === mesAtual };
    for (let i = 1; i <= nd; i++) { const d = ym + '-' + pad(i); am += (real.get(d) || 0) + (prev.get(d) || 0); if (i === 1 || am < p.min) { p.min = am; p.minData = d; } }
    p.c = am; mensal.push(p);
  }
  return { hoje, horiz, reserva, contas, cMap, catMap, saldos, serie, mensal, saldoHoje, projHoje, movs, meses, pagar, receber, aLiberar, rp: resumo(pagar), rr: resumo(receber), abaixo, menor, lim30, em30: p30 ? p30.c : pr, semConta, semCat, fim };
}

// ---------- recortes de A pagar e A receber: o que vence num prazo e o que está atrasado ----------
// A linha de grupo de uma conta por relatório (Pagar.me, Mercado Pago) junta previstos de muitos dias. Num recorte só entram
// os itens dela que passam no filtro, pelo valor deles. Até a v93 o grupo entrava inteiro pelo dia do primeiro item: em
// 09/12/2026 o "a receber em 7 dias" mostrava R$ 106.217,21 (13 meses de assinaturas previstas) no lugar de R$ 1.477,35.
// Devolve { linhas, receber, pagar, n }: linhas prontas para a lista (as de grupo levam parcial: true e só os itens do recorte).
function recorte(M, passa, sufixo, rotulo) {
  const linhas = [];
  for (const l of M.pagar.concat(M.receber)) {
    if (!l.relatorio) { if (passa(l)) linhas.push(l); continue; }
    const itens = l.itens.filter(passa); if (!itens.length) continue;
    let ent = 0, sai = 0, data = itens[0].data, ref = itens[0].ref, atraso = 0;
    for (const i of itens) { if (i.tipo === 'entrada') ent += i.c; else sai += i.c; if (i.data < data) data = i.data; if (i.ref < ref) ref = i.ref; if (i.atraso > atraso) atraso = i.atraso; }
    const liq = ent - sai; if (!liq) continue;
    linhas.push({ ...l, id: l.id + sufixo, parcial: true, itens, ent, sai, tipo: liq > 0 ? 'entrada' : 'saida', c: Math.abs(liq), data, ref, atraso,
      // o nome segue o sinal do recorte (o grupo inteiro pode ser a receber e o recorte de um mês ser só taxa a descontar)
      descricao: l.descricao.split(':')[0] + ': ' + (rotulo || (l.soPrevisao ? (liq > 0 ? 'previsto do Clube, ainda não vendido' : 'taxas previstas') : (liq > 0 ? 'a liberar' : 'a descontar'))) });
  }
  linhas.sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : a.data < b.data ? -1 : a.data > b.data ? 1 : a.id < b.id ? -1 : 1));
  const tot = tipo => linhas.reduce((t, l) => t + (l.tipo === tipo ? l.c : 0), 0);
  return { linhas, receber: tot('entrada'), pagar: tot('saida'), n: linhas.length };
}
// o que vence de hoje até lim (inclusive), sem os atrasados
export const vencendoAte = (M, lim) => recorte(M, l => !(l.atraso > 0) && l.ref <= lim, '#prazo', '');
// previsto com a data passada e sem baixa (na conta por relatório: passou do dia e ainda não liberou)
export const atrasadosDe = M => recorte(M, l => l.atraso > 0, '#atraso', 'passou da data, aguardando');

// o que cai num mês (pela data em que conta: previsto vencido conta em hoje), sem os atrasados; a linha de grupo das contas
// por relatório entra só com os itens daquele mês (v104: A pagar e receber separado por mês)
export const noMes = (M, ym) => recorte(M, l => !(l.atraso > 0) && monthOf(l.ref) === ym, '#m' + ym, '');

// ---------- cartões: a fatura de cada mês (v104) ----------
// O cartão não tem "saldo": a compra conta no dia da fatura e o pagamento zera a conta, então a tela de saldos mostrava
// R$ 0,00 (Adriano, 10/12/2026: "os cartões na tela mostram saldo zero, mas qual é a fatura daquele mês, e quais as dos
// próximos meses"). Aqui cada cartão vira uma lista de faturas: as compras (e estornos) com o mesmo vencimento, pagas ou não,
// e o pagamento ligado a ela (a transferência para o cartão naquele dia).
// Devolve [{ conta, nome, pagaPor, faturas: [{ id, data, ym, c, n, itens, paga, vencida, pagPrev, pagReal, dif }], aVencer, nAVencer }].
export function faturasDosCartoes(S, hoje) {
  const cartoes = S.contas.filter(c => c.ativa && c.tipo === 'cartao').sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR'));
  const mapa = new Map(cartoes.map(c => [c.id, new Map()]));
  const fat = (conta, data) => { const m = mapa.get(conta); let f = m.get(data);
    if (!f) m.set(data, (f = { id: 'fat:' + conta + '|' + data, conta, data, ym: monthOf(data), c: 0, n: 0, itens: [], aberto: 0, pagPrev: 0, pagReal: 0, aEntrar: 0, nAEntrar: 0, nBanco: 0 })); return f; };
  for (const l of S.lancs) {
    if (l.tipo === 'transferencia') { if (mapa.has(l.contaDestino)) { const f = fat(l.contaDestino, l.data); if (l.status === 'previsto') f.pagPrev += l.c; else f.pagReal += l.c; } continue; }
    if (!mapa.has(l.conta)) continue;
    const f = fat(l.conta, l.data);
    f.itens.push(l); f.n++; f.c += l.tipo === 'saida' ? l.c : -l.c;
    if (l.status === 'previsto') f.aberto++;
    // recorrente previsto pela regra (Adobe, Google, Vivo...) que o banco ainda não cobrou: a fatura aberta do banco não tem (v107)
    if (l.status === 'previsto' && l.raw.regra && l.tipo === 'saida') { f.aEntrar += l.c; f.nAEntrar++; }
    if (l.raw.extrato || (Array.isArray(l.raw.chaves) && l.raw.chaves.some(k => /^it\|/.test(k)))) f.nBanco++; // veio da fatura do banco
  }
  const porCompra = (a, b) => { const x = a.raw.dataCompra || a.data, y = b.raw.dataCompra || b.data; return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1; };
  return cartoes.map(c => {
    const faturas = [...mapa.get(c.id).values()].filter(f => f.n).sort((a, b) => (a.data < b.data ? -1 : 1));
    let aVencer = 0, nAVencer = 0;
    for (const f of faturas) {
      f.itens.sort(porCompra);
      f.paga = f.aberto === 0; f.vencida = !f.paga && f.data < hoje;
      // pagamento previsto diferente das compras lançadas: a conta do cartão não fecha em zero depois de paga
      f.dif = !f.paga && f.pagPrev ? f.pagPrev - f.c : 0;
      if (!f.paga) { aVencer += f.c; nAVencer++; }
    }
    return { conta: c.id, nome: c.nome, pagaPor: c.pagaPor, dia: Number(c.raw.diaVencimento) || 0, final: String(c.raw.final || ''), faturas, aVencer, nAVencer };
  });
}

// ---------- saldo por tipo de conta, hoje e no fim de um mês (v104) ----------
// "Saldo hoje" somava banco, Pagar.me, Mercado Pago e a carteira (dinheiro e o que os sócios pagam pela empresa) num número só.
// Aqui o saldo sai em três partes: disponível (banco, Pagar.me, Mercado Pago, investimento), carteira (conta do tipo caixa) e
// cartões. No previsto, a compra no cartão sai da conta que paga a fatura (pagaPor) no dia do vencimento, e o pagamento
// previsto da fatura não conta de novo. A soma das partes é o mesmo saldo de todas as contas do cálculo principal.
export const grupoDaConta = c => (c.tipo === 'cartao' ? 'cartoes' : c.tipo === 'caixa' ? 'carteira' : 'disponivel');
export function saldosPorGrupo(S, M, ate = '') {
  const por = new Map(M.contas.map(c => [c.id, M.saldos.get(c.id) || 0]));
  const soma = (id, v) => { if (por.has(id)) por.set(id, por.get(id) + v); };
  const cartao = id => M.cMap.get(id)?.tipo === 'cartao';
  const vale = (id, ref) => { const c = M.cMap.get(id); return !!c && ref >= c.dataSaldo; };
  if (ate && ate > M.hoje) for (const l of S.lancs) {
    const futuro = l.status === 'previsto' || l.ref > M.hoje;
    if (!futuro || l.ref > ate) continue;
    if (l.tipo === 'transferencia') {
      if (l.status === 'previsto' && cartao(l.contaDestino)) continue; // pagamento previsto de fatura: já conta pelas compras
      if (vale(l.conta, l.ref)) soma(l.conta, -l.c);
      if (vale(l.contaDestino, l.ref)) soma(l.contaDestino, l.c);
      continue;
    }
    if (!vale(l.conta, l.ref)) continue;
    const quem = l.status === 'previsto' && cartao(l.conta) && M.cMap.has(M.cMap.get(l.conta).pagaPor) ? M.cMap.get(l.conta).pagaPor : l.conta;
    soma(quem, l.tipo === 'entrada' ? l.c : -l.c);
  }
  const r = { disponivel: 0, carteira: 0, cartoes: 0, total: 0, por };
  for (const c of M.contas) { const v = por.get(c.id) || 0; r[grupoDaConta(c)] += v; r.total += v; }
  return r;
}

// ---------- um mês inteiro, com o realizado separado do previsto (v104) ----------
// { ym, passado, atual, futuro, ini, fim, ent, sai, entP, saiP, faturasP }: ini = saldo de todas as contas no último dia do mês
// anterior; fim = no último dia deste mês (com o previsto, quando o mês não acabou); faturasP = quanto do saiP é fatura de cartão.
export function resumoDoMes(S, M, ym) {
  const a = M.meses.get(ym) || novoMes(), atual = monthOf(M.hoje);
  const i = M.mensal.findIndex(p => p.ym === ym), p = i >= 0 ? M.mensal[i] : null;
  const fim = p ? p.c : null, ini = p ? p.c - (a.ent + a.entP - a.sai - a.saiP) - transfDoMes(S, M, ym) : null;
  let faturasP = 0;
  for (const l of S.lancs) if (l.status === 'previsto' && l.tipo !== 'transferencia' && monthOf(l.ref) === ym && M.cMap.get(l.conta)?.tipo === 'cartao') faturasP += l.tipo === 'saida' ? l.c : -l.c;
  return { ym, passado: ym < atual, atual: ym === atual, futuro: ym > atual, ini, fim, ent: a.ent, sai: a.sai, entP: a.entP, saiP: a.saiP, faturasP };
}
// efeito das transferências no saldo de todas as contas num mês: zero entre duas contas ativas; diferente de zero só quando
// um dos lados é conta desativada, de fora ou ainda sem saldo de abertura (para o saldo inicial do mês fechar com o final)
function transfDoMes(S, M, ym) {
  let t = 0;
  for (const l of S.lancs) if (l.tipo === 'transferencia' && monthOf(l.ref) === ym) t += l.e;
  // entradas e saídas em conta que não vale (fora das ativas ou antes do saldo de abertura) entram nos totais do mês, mas não no saldo
  for (const l of S.lancs) if (l.tipo !== 'transferencia' && monthOf(l.ref) === ym && l.e === 0) t += l.tipo === 'entrada' ? -l.c : l.c;
  return t;
}

// ---------- repetições: lançamento que repete todo mês ou todo ano, sem data para acabar ----------
// O lançamento-base guarda repete = { freq: 'mensal' | 'anual', desde: 'AAAA-MM', dia, valor, ate?: 'AAAA-MM' }.
// As próximas vezes ficam gravadas só dentro da janela do banco (a mesma das regras) e, dali em diante, são calculadas
// na hora de mostrar. Cada vez tem o id do base + '~AAAAMM'. Mês editado à mão (manual: true) não é mais ajustado;
// mês apagado vira { pulado: true } (não volta).
export const diaNoMes = (ym, dia) => { const [y, m] = ym.split('-').map(Number), n = new Date(y, m, 0).getDate(); return `${ym}-${pad(Math.min(Math.max(1, Number(dia) || 1), n))}`; };
const repeteValido = d => !!d && !d.pulado && !d.repeteDe && d.repete && ['mensal', 'anual'].includes(d.repete.freq) && /^\d{4}-\d{2}$/.test(d.repete.desde || '');
const CAMPOS_REP = ['tipo', 'valor', 'conta', 'contaDestino', 'categoria', 'descricao', 'contraparte', 'forma'];
function vezDe(id, d, ym) {
  const r = d.repete, o = { status: 'previsto', data: diaNoMes(ym, r.dia || String(d.data || '').slice(8)), repeteDe: id, origem: 'repeticao',
    obs: `Repete ${r.freq === 'anual' ? 'todo ano' : 'todo mês'} (lançamento de ${String(d.data || '').slice(8, 10)}/${String(d.data || '').slice(5, 7)}/${String(d.data || '').slice(0, 4)}).` };
  for (const k of CAMPOS_REP) if (d[k] != null && d[k] !== '') o[k] = d[k];
  if (r.valor != null) o.valor = r.valor;
  return o;
}
// meses de uma repetição entre deMes (exclusive) e ateMes (inclusive)
function mesesDa(d, deMes, ateMes) {
  const r = d.repete, passo = r.freq === 'anual' ? 12 : 1, out = [];
  for (let k = 1; k < 5000; k++) {
    const ym = addMonths(r.desde, passo * k);
    if (ym > ateMes || (r.ate && ym > r.ate)) break;
    if (ym > deMes) out.push(ym);
  }
  return out;
}
const idVez = (id, ym) => `${id}~${ym.replace('-', '')}`;
// o que gravar para manter as repetições em dia dentro da janela do banco (de hoje até ateMes)
export function planoRepeticoes(docs, { hoje, ateMes, agora = '' }) {
  const itens = [], quer = new Map();
  for (const [id, d] of docs) {
    if (!repeteValido(d)) continue;
    for (const ym of mesesDa(d, '0000-00', ateMes)) {
      const alvo = vezDe(id, d, ym); if (alvo.data < hoje) continue;
      const vid = idVez(id, ym); quer.set(vid, alvo);
      const atual = docs.get(vid);
      if (!atual) { itens.push({ id: vid, antes: null, depois: { ...alvo, criadoEm: agora } }); continue; }
      if (atual.pulado || atual.manual || atual.status !== 'previsto' || atual.repeteDe !== id) continue;
      const dif = CAMPOS_REP.concat('data').filter(k => String(atual[k] ?? '') !== String(alvo[k] ?? ''));
      if (dif.length) itens.push({ id: vid, antes: atual, depois: { ...atual, ...alvo, alteradoEm: agora } });
    }
  }
  // vez que não vale mais (repetição parou, mudou ou o base foi apagado): sai, se ainda está prevista e ninguém mexeu nela
  for (const [id, d] of docs) {
    if (!d || !d.repeteDe || d.pulado || d.manual || d.status !== 'previsto' || String(d.data || '') < hoje || quer.has(id)) continue;
    itens.push({ id, antes: d, depois: null });
  }
  return itens;
}
// as vezes depois da janela do banco, calculadas para mostrar (nunca gravadas)
export function repeticoesVirtuais(docs, { deMes, ateData }) {
  const out = new Map(), ateMes = monthOf(ateData);
  for (const [id, d] of docs) {
    if (!repeteValido(d)) continue;
    for (const ym of mesesDa(d, deMes, ateMes)) {
      const vid = idVez(id, ym); if (docs.has(vid)) continue;
      const v = vezDe(id, d, ym); if (v.data > ateData) break;
      out.set(vid, { ...v, virtual: 'repeticao' });
    }
  }
  return out;
}

// Resultado de um mês por grupo de categoria (receitas, custos, despesas, não operacional), realizado e previsto
export function resultadoMes(M, ym) {
  const a = M.meses.get(ym);
  if (!a) return { ym, grupos: [], receita: 0, custo: 0, despesa: 0, entNao: 0, saiNao: 0, resultado: 0, entP: 0, saiP: 0 };
  const grupos = new Map();
  for (const k of a.cat.values()) {
    const g = (k.tipo === 'entrada' ? 'E|' : 'S|') + k.grupo;
    let x = grupos.get(g);
    if (!x) grupos.set(g, (x = { tipo: k.tipo, nome: k.grupo, real: 0, prev: 0, ordem: k.ordem, cats: [] }));
    x.real += k.real; x.prev += k.prev; x.ordem = Math.min(x.ordem, k.ordem); x.cats.push(k);
  }
  const lista = [...grupos.values()].sort((x, y) => (x.tipo === y.tipo ? x.ordem - y.ordem : x.tipo === 'entrada' ? -1 : 1));
  for (const g of lista) g.cats.sort((x, y) => x.ordem - y.ordem);
  return { ym, grupos: lista, receita: a.receita, custo: a.custo, despesa: a.despesa, entNao: a.entNao, saiNao: a.saiNao, resultado: a.receita - a.custo - a.despesa, entP: a.entP, saiP: a.saiP, ent: a.ent, sai: a.sai };
}

// Pagamento a sócio: perguntar antes de classificar (pode ser retirada, reembolso ou outra coisa)
export const SOCIOS = /\bADRIANO\b|\bMANOELA\b|\bZANIN\b|\bSMANIOTTO\b/;
export function pareceSocio(d) {
  return !!d && d.tipo === 'saida' && SOCIOS.test(semAc([d.contraparte, d.descricao, d.obs].join(' ')));
}
// Lançamentos que precisam de uma decisão: a classificar e pagamento a sócio ainda sem resposta
export function aClassificar(docs) {
  const out = [];
  for (const [id, d] of docs) {
    if (!d || d.tipo === 'transferencia' || d.excluido || d.pulado) continue; // excluído da previsão: não pede categoria
    if (/^a-classificar/.test(d.categoria || '') || (d.perguntaSocio === true)) out.push({ id, d, socio: d.perguntaSocio === true });
  }
  return out.sort((a, b) => (a.d.data < b.d.data ? 1 : -1));
}
// Depois de uma importação: saída para sócio fica a classificar, com a pergunta (o dono decide)
export function marcarSocios(itens) {
  for (const x of itens) {
    const d = x.depois;
    if (x.antes || !pareceSocio(d) || d.categoria === 'retiradas-socios') continue;
    x.depois = { ...d, categoria: 'a-classificar-saida', perguntaSocio: true, obs: ((d.obs || '') + ' Pagamento a sócio: retirada, reembolso ou outra coisa? Confirmar antes de classificar.').trim() };
  }
  return itens;
}

// ---------- migração: cópia de segurança do painel antigo -> documentos do sistema novo ----------
// copia = { feitaEm, lancamentos, colecoes: { lancamentos, contas, categorias, config, ... } } (botão "Fazer cópia agora" do painel)
// legado = { lancamentos: { id: [chaves] } } (carimbo das importações antigas, ferramentas/config-chaves.json do painel)
export function lerCopia(copia, legado = null) {
  const col = copia?.colecoes;
  if (!col || typeof col.lancamentos !== 'object' || typeof col.contas !== 'object') return { erro: 'Este arquivo não é a cópia de segurança do painel Fluxo de Caixa.' };
  const limpar = d => { const o = { ...d }; for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };
  const lancamentos = {}, exemplo = [];
  for (const [id, d] of Object.entries(col.lancamentos)) {
    if (!d || d.exemplo === true) { exemplo.push(id); continue; }
    const extra = legado?.lancamentos?.[id] || [];
    const chaves = [...new Set([...(d.chaves || []), ...extra])];
    lancamentos[id] = limpar(chaves.length ? { ...d, chaves } : d);
  }
  const contas = {}, categorias = {};
  for (const [id, d] of Object.entries(col.contas || {})) if (d && d.exemplo !== true) contas[id] = limpar(d);
  for (const [id, d] of Object.entries(col.categorias || {})) if (d && d.exemplo !== true) categorias[id] = limpar(d);
  const config = {};
  // a cópia de segurança diária do sistema novo (copia-fluxo-v1, usada na prévia) traz toda a configuração; a do painel antigo, só estas
  const ids = copia.formato === 'copia-fluxo-v1' ? Object.keys(col.config || {}).filter(id => id !== 'migracao') : ['geral', 'regras', 'planos', 'pendencias', 'manual'];
  for (const id of ids) if (col.config?.[id]) config[id] = limpar(col.config[id]);
  const n = Object.keys(lancamentos).length;
  if (!Object.keys(contas).length || !Object.keys(categorias).length) return { erro: 'A cópia não tem contas ou categorias.' };
  return { feitaEm: copia.feitaEm || '', lancamentos, contas, categorias, config, exemplo, resumo: { lancamentos: n, contas: Object.keys(contas).length, categorias: Object.keys(categorias).length } };
}
