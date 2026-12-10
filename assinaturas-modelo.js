// Assinaturas do Clube: números da gestão a partir do que o coletor lê da Betalabs (só leitura):
// vendas/assinaturas_betalabs_pN (assinaturas, com plano, cobranças, histórico e pedido de cancelamento) e
// vendas/betalabs_AAAA-MM (pedidos de cada ciclo). O dinheiro que entrou vem das vendas do Clube, já juntadas
// com o Pagar.me sem contar duas vezes (vendas-modelo.js). Função pura: não lê nem grava nada.
// Valores dos planos: só mostrados como estão na Betalabs; o app não muda preço nenhum.

export const STATUS = {
  active: 'Ativa', processing: 'Processando', paused: 'Pausada', overdue: 'Em atraso', inactive: 'Cancelada', finalized: 'Finalizada',
};
export const ORDEM_STATUS = ['active', 'overdue', 'paused', 'processing', 'inactive', 'finalized'];
export const VIVAS = new Set(['active', 'overdue', 'paused', 'processing']);
export const nomeStatus = s => STATUS[s] || (s ? String(s) : 'Sem status');
const ENCERRADAS = new Set(['inactive', 'finalized']);
const STATUS_FALHA = new Set(['negada', 'recusada', 'cancelado', 'cancelada', 'estornada', 'estornado', 'reembolsada', 'reembolsado', 'aguardando pagamento']);
const semAcento = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const n = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function lerAssinaturas(docs = {}) {
  const partes = docs.assinaturas_betalabs?.partes || 0, lista = [];
  for (let i = 1; i <= partes; i++) lista.push(...(docs[`assinaturas_betalabs_p${i}`]?.assinaturas || []));
  return lista.filter(a => a && a.id != null);
}
export function pedidosDeAssinatura(docs = {}) {
  const lista = [];
  for (const [id, doc] of Object.entries(docs)) {
    if (!/^betalabs_\d{4}-\d{2}$/.test(id)) continue;
    for (const p of doc?.pedidos || []) {
      const sid = p.assinatura?.id ?? (p.assinaturas || [])[0];
      if (sid != null && p.data) lista.push({ ...p, sid: String(sid) });
    }
  }
  return lista.sort((a, b) => a.data.localeCompare(b.data));
}

// ---------- datas ----------
const addMes = (ym, k) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + k, 1)); return d.toISOString().slice(0, 7); };
export const mesesAte = (hoje, quantos = 12) => Array.from({ length: quantos }, (_, i) => addMes(hoje.slice(0, 7), i - quantos + 1));
const diasEntre = (a, b) => (new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 864e5;
const somaDias = (iso, k) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
function proximoDia(hoje, dia) {
  const d = Math.min(Math.max(1, dia || 5), 28);
  const este = `${hoje.slice(0, 8)}${String(d).padStart(2, '0')}`;
  return este > hoje ? este : `${addMes(hoje.slice(0, 7), 1)}-${String(d).padStart(2, '0')}`;
}

// Quando terminou: data em que ficou inativa / acabou; se faltar, o pedido de cancelamento ou a última mudança de status.
function fimDe(a) {
  if (!ENCERRADAS.has(a.status)) return '';
  return a.inativaDesde || a.fim || a.cancelamento?.data || (a.historico || []).map(h => h.data).filter(Boolean).sort().pop() || '';
}

// Adesão que nunca foi aprovada (Adriano, 10/12/2026: "considero cancelada apenas assinaturas ativas que foram canceladas ou
// inativas depois de já terem sido aprovadas"): o primeiro pagamento não passa, a Betalabs deixa a assinatura inativa e o
// cliente faz outra até aprovar. Não é assinatura para a gestão: fica fora de tudo (lista, canceladas, novas, churn, retenção,
// motivos e perfil do cliente). Sinal na Betalabs: encerrada sem nunca ter ficado ativa no histórico de status (vai de
// "Processando" direto para "Inativa"), sem pedido pago, sem cobrança paga e sem passar do ciclo 1.
const JA_VALEU = new Set(['active', 'overdue', 'paused']);
export function nuncaAprovada(a, pedidosDela = []) {
  if (!a || !ENCERRADAS.has(a.status)) return false;
  if ((a.historico || []).some(h => JA_VALEU.has(h.status))) return false;
  if ((a.cobrancas || []).some(c => c.pago) || n(a.cicloAtual) > 1) return false;
  return !pedidosDela.some(p => !STATUS_FALHA.has(semAcento(p.status)));
}

// Cada assinatura com o que as telas usam: valor por mês, fim, meses de vida, pedidos, próxima cobrança e falhas.
// As adesões nunca aprovadas não entram.
export function montar(assinaturas = [], pedidos = [], hoje) {
  const porSub = new Map();
  for (const p of pedidos) { if (!porSub.has(p.sid)) porSub.set(p.sid, []); porSub.get(p.sid).push(p); }
  return assinaturas.filter(a => !nuncaAprovada(a, porSub.get(String(a.id)) || [])).map(a => {
    const ped = (porSub.get(String(a.id)) || []).slice().sort((x, y) => x.data.localeCompare(y.data));
    const ultimoValor = [...ped].reverse().find(p => p.assinatura?.valorPlano != null)?.assinatura?.valorPlano;
    const valorPlano = a.plano?.valor != null ? n(a.plano.valor) : (ultimoValor != null ? n(ultimoValor) : null);
    const desconto = n(a.desconto);
    const valorMes = valorPlano != null ? Math.max(0, valorPlano - (desconto < valorPlano ? desconto : 0)) : null;
    const fim = fimDe(a);
    const inicio = a.inicio || ped[0]?.data || '';
    const meses = inicio ? Math.max(0, diasEntre(inicio, fim || hoje) / 30.44) : null;
    const cob = a.cobrancas || [];
    const abertas = cob.filter(c => !c.pago && c.vencimento);
    const futura = abertas.filter(c => c.vencimento >= hoje).sort((x, y) => x.vencimento.localeCompare(y.vencimento))[0];
    const viva = VIVAS.has(a.status);
    let proxima = null;
    if (futura) proxima = { data: futura.vencimento, valor: futura.valor ?? valorMes, estimada: false };
    else if (a.status === 'active' || a.status === 'overdue') proxima = { data: proximoDia(hoje, a.plano?.diaCobranca), valor: valorMes, estimada: true };
    const falhas = [
      ...abertas.filter(c => c.vencimento < hoje).map(c => ({ data: c.vencimento, valor: c.valor ?? valorMes, motivo: 'Cobrança vencida sem pagamento' })),
      ...ped.filter(p => STATUS_FALHA.has(semAcento(p.status))).map(p => ({ data: p.data, valor: n(p.total), motivo: `Pedido ${String(p.status).toLowerCase()}`, pedido: String(p.id) })),
    ].sort((x, y) => y.data.localeCompare(x.data));
    const pagos = ped.filter(p => !STATUS_FALHA.has(semAcento(p.status)));
    return {
      ...a, viva, fimEm: fim, inicio, meses, valorPlano, valorMes, pedidos: ped, pagos: pagos.length, recebido: pagos.reduce((s, p) => s + n(p.total), 0),
      ultimaCobranca: ped.at(-1)?.data || '', proxima, falhas,
      nomePlano: a.plano?.nome || (a.plano?.id ? `Plano ${a.plano.id}` : 'Sem plano'),
      pagamentoNome: a.pagamento || 'Não informado', canalNome: a.canal || 'Não informado',
      pediuCancelamento: Boolean(a.cancelamento),
    };
  });
}

// ---------- números ----------
export function resumo(lista, hoje) {
  const porStatus = Object.fromEntries(ORDEM_STATUS.map(s => [s, 0]));
  for (const a of lista) porStatus[a.status] = (porStatus[a.status] || 0) + 1;
  const vivas = lista.filter(a => a.viva);
  const cobradas = lista.filter(a => a.status === 'active' || a.status === 'overdue');
  const mrr = cobradas.reduce((s, a) => s + (a.valorMes || 0), 0);
  const comValor = cobradas.filter(a => a.valorMes != null).length;
  const encerradas = lista.filter(a => a.fimEm && a.meses != null);
  const media = xs => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  return {
    total: lista.length, porStatus, vivas: vivas.length, ativas: porStatus.active || 0,
    mrr, ticket: comValor ? mrr / comValor : 0, semValor: cobradas.length - comValor,
    vidaEncerradas: media(encerradas.map(a => a.meses)), vidaVivas: media(vivas.filter(a => a.meses != null).map(a => a.meses)),
    pediram: lista.filter(a => a.pediuCancelamento && a.viva).length,
  };
}

// Novas, canceladas, ativas no começo do mês e churn (canceladas ÷ ativas no começo), mês a mês.
export function porMes(lista, meses) {
  return meses.map(m => {
    const ini = `${m}-01`, prox = `${addMes(m, 1)}-01`;
    const novas = lista.filter(a => a.inicio && a.inicio >= ini && a.inicio < prox).length;
    const canceladas = lista.filter(a => a.fimEm && a.fimEm >= ini && a.fimEm < prox).length;
    const noComeco = lista.filter(a => a.inicio && a.inicio < ini && (!a.fimEm || a.fimEm >= ini)).length;
    const noFim = lista.filter(a => a.inicio && a.inicio < prox && (!a.fimEm || a.fimEm >= prox)).length;
    return { mes: m, novas, canceladas, noComeco, noFim, churn: noComeco ? canceladas / noComeco : null };
  });
}

// Retenção por safra: de quem começou em cada mês, quantos % ainda estavam com a assinatura depois de k meses.
export const MARCOS = [1, 2, 3, 6, 12];
export function safras(lista, hoje, quantos = 12) {
  const mesHoje = hoje.slice(0, 7);
  return mesesAte(hoje, quantos).map(m => {
    const grupo = lista.filter(a => a.inicio && a.inicio.slice(0, 7) === m);
    const ret = {};
    for (const k of MARCOS) {
      const alvo = addMes(m, k);
      if (alvo > mesHoje || !grupo.length) { ret[k] = null; continue; }
      const corte = `${alvo}-01` > hoje ? hoje : `${alvo}-01`;
      ret[k] = grupo.filter(a => !a.fimEm || a.fimEm >= corte).length / grupo.length;
    }
    return { mes: m, comecaram: grupo.length, hoje: grupo.filter(a => a.viva).length, ret };
  }).filter(s => s.comecaram);
}

// Distribuição (plano, pagamento, origem) entre as vivas, com quantas e quanto por mês.
export function distribuicao(lista, campo) {
  const m = new Map();
  for (const a of lista.filter(x => x.viva)) {
    const k = a[campo] || 'Não informado';
    const x = m.get(k) || { nome: k, qtd: 0, valor: 0 };
    x.qtd++; if (a.status === 'active' || a.status === 'overdue') x.valor += a.valorMes || 0;
    m.set(k, x);
  }
  return [...m.values()].sort((a, b) => b.qtd - a.qtd || b.valor - a.valor);
}

export function motivos(lista) {
  const m = new Map();
  for (const a of lista.filter(x => x.fimEm || x.pediuCancelamento)) {
    const k = String(a.cancelamento?.motivo || '').trim() || 'Sem motivo informado';
    m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m.entries()].map(([nome, qtd]) => ({ nome, qtd })).sort((a, b) => b.qtd - a.qtd);
}

export function proximas(lista, hoje, dias = 30) {
  const ate = somaDias(hoje, dias);
  return lista.filter(a => a.proxima && a.proxima.data >= hoje && a.proxima.data <= ate)
    .map(a => ({ a, ...a.proxima })).sort((x, y) => x.data.localeCompare(y.data));
}

export function falhas(lista, hoje, dias = 90) {
  const desde = somaDias(hoje, -dias);
  return lista.flatMap(a => a.falhas.filter(f => f.data >= desde).map(f => ({ a, ...f }))).sort((x, y) => y.data.localeCompare(x.data));
}
