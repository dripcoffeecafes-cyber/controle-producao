// Marketing (Fase 1, aprovada pelo Adriano em 17/12/2026: "Aprovo tudo"): transforma o que o ERP já tem em ação de
// marketing, com os dois segmentos separados. Blooming Club: saúde do Clube, LTV, mês perigoso, fila do dia (régua de
// relacionamento) e clientes da loja que podem virar assinantes (RFM). Drip Coffee Label: calendário de datas e
// recompra das empresas. Usa só os dados já ligados do painel (assinaturas montadas, clientes da Betalabs e vendas).
// Função pura: não lê nem grava nada, não manda mensagem e não sugere preço nem desconto.

const n = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const semAcento = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const somaDias = (iso, k) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
export const diasEntre = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 864e5);
const somaMeses = (iso, k) => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const ult = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + k, Math.min(d, ult))).toISOString().slice(0, 10);
};
const addMes = (ym, k) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 7); };
const media = xs => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const br = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
export const primeiroNome = nome => {
  const p = String(nome || '').trim().split(/\s+/)[0] || '';
  return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : '';
};

// ---------- marca de cada venda ----------
// Clube = assinatura. Drip Coffee Label = venda direta lançada na empresa Drip, ou item de drip personalizado
// (nome com "personaliz", "logo" ou "label"). O resto é a loja da Blooming (site, Mercado Livre e outros).
const ITEM_DRIP = /personaliz|\blogo\b|\blabel\b/i;
export function marcaDaVenda(v) {
  if (!v) return 'blooming';
  if (v.canal === 'clube') return 'clube';
  if (v.canal === 'direta') return /drip/i.test(v.empresa || '') ? 'drip' : (v.itens || []).some(i => ITEM_DRIP.test(i.nome || '')) ? 'drip' : 'blooming';
  return (v.itens || []).some(i => ITEM_DRIP.test(i.nome || '')) ? 'drip' : 'blooming';
}

// ---------- WhatsApp ----------
// Link que só abre a conversa com a mensagem escrita; quem envia é a pessoa (nada sai sozinho do ERP).
export function numeroWhats(cadastro) {
  for (const t of cadastro?.telefones || []) {
    const ddd = String(t?.ddd || '').replace(/\D/g, ''), num = String(t?.numero || '').replace(/\D/g, '');
    let tudo = `${ddd}${num}`;
    if (!ddd && num.length >= 12 && num.startsWith('55')) tudo = num.slice(2);
    if (tudo.length < 10 || tudo.length > 11) continue;
    const ddi = String(t?.ddi || '55').replace(/\D/g, '') || '55';
    return `${ddi}${tudo}`;
  }
  return '';
}
export const linkWhats = (numero, texto) => (numero ? `https://wa.me/${numero}?text=${encodeURIComponent(texto || '')}` : '');

// ---------- Blooming Club: saúde ----------
// LTV = ticket médio do plano × tempo médio de vida de quem já saiu (meses). Mês perigoso = o ciclo pago em que mais
// gente sai (de quem cancelou depois de pagar pelo menos um ciclo).
export function saudeClube(lista = [], hoje) {
  const mes = hoje.slice(0, 7), ini = `${mes}-01`;
  const cobradas = lista.filter(a => a.status === 'active' || a.status === 'overdue');
  const comValor = cobradas.filter(a => a.valorMes != null);
  const ticket = comValor.length ? comValor.reduce((s, a) => s + a.valorMes, 0) / comValor.length : 0;
  const encerradas = lista.filter(a => a.fimEm && a.meses != null && a.pagos > 0);
  const vida = media(encerradas.map(a => Math.max(1, a.pagos)));
  const churnDe = m => {
    const i = `${m}-01`, p = `${addMes(m, 1)}-01`;
    const comeco = lista.filter(a => a.inicio && a.inicio < i && (!a.fimEm || a.fimEm >= i)).length;
    const canc = lista.filter(a => a.fimEm && a.fimEm >= i && a.fimEm < p).length;
    return comeco ? canc / comeco : null;
  };
  const ult3 = [addMes(mes, -3), addMes(mes, -2), addMes(mes, -1)].map(churnDe).filter(x => x != null);
  // saída por ciclo pago
  const faixas = [1, 2, 3, 4, 5, 6].map(c => ({ id: String(c), nome: `${c}º ciclo`, qtd: 0 })).concat([{ id: '7-12', nome: '7º ao 12º', qtd: 0 }, { id: '13+', nome: '13º ou mais', qtd: 0 }]);
  for (const a of encerradas) {
    const c = a.pagos, f = c <= 6 ? faixas[c - 1] : c <= 12 ? faixas[6] : faixas[7];
    f.qtd++;
  }
  const unicos = faixas.slice(0, 6).filter(f => f.qtd);
  const perigoso = unicos.length ? Number(unicos.reduce((x, y) => (y.qtd > x.qtd ? y : x)).id) : null;
  // por plano (vivas), com o LTV do plano (vida do plano quando há pelo menos 3 que saíram; senão a geral)
  const planos = new Map();
  for (const a of lista) {
    const k = a.nomePlano || 'Sem plano';
    const p = planos.get(k) || { nome: k, ativas: 0, valores: [], saidas: [] };
    if (a.status === 'active' || a.status === 'overdue') { p.ativas++; if (a.valorMes != null) p.valores.push(a.valorMes); }
    if (a.fimEm && a.pagos > 0) p.saidas.push(Math.max(1, a.pagos));
    planos.set(k, p);
  }
  const porPlano = [...planos.values()].filter(p => p.ativas).map(p => {
    const t = media(p.valores) || 0, v = p.saidas.length >= 3 ? media(p.saidas) : vida;
    return { nome: p.nome, ativas: p.ativas, ticket: t, vida: v, ltv: v != null ? t * v : null, vidaPropria: p.saidas.length >= 3 };
  }).sort((a, b) => b.ativas - a.ativas);
  return {
    ativas: lista.filter(a => a.status === 'active').length,
    pausadas: lista.filter(a => a.status === 'paused').length,
    novasMes: lista.filter(a => a.inicio && a.inicio >= ini && a.inicio <= hoje).length,
    canceladasMes: lista.filter(a => a.fimEm && a.fimEm >= ini && a.fimEm <= hoje).length,
    churn3m: media(ult3), ticket, vida, ltv: vida != null ? ticket * vida : null, saidas: encerradas.length,
    faixas, perigoso, porPlano,
  };
}

// ---------- Blooming Club: fila do dia ----------
// Cada momento da régua de relacionamento, com a mensagem pronta (sem preço nem desconto; a oferta é decisão do dono).
export const MOMENTOS = [
  { id: 'boasvindas', nome: 'Boas-vindas', quando: 'assinatura aprovada nos últimos 7 dias' },
  { id: 'primeira', nome: 'Primeira entrega', quando: '7 a 13 dias depois do primeiro pedido pago' },
  { id: 'perigoso', nome: 'Antes do mês perigoso', quando: 'próxima cobrança em até 10 dias, no ciclo em que mais gente sai' },
  { id: 'negada', nome: 'Cobrança negada', quando: 'cobrança negada ou vencida nos últimos 10 dias' },
  { id: 'pausada', nome: 'Pausada há mais de 30 dias', quando: 'assinatura pausada há 30 dias ou mais' },
  { id: 'pediu', nome: 'Pediu cancelamento', quando: 'pedido de cancelamento aberto' },
  { id: 'aniversario', nome: 'Aniversário de assinatura', quando: '6, 12 ou 24 meses de Clube nos últimos 7 dias' },
  { id: 'nascimento', nome: 'Aniversário da pessoa', quando: 'aniversário hoje ou nos próximos 6 dias' },
  { id: 'volta', nome: 'Volta de quem saiu', quando: '30, 60 ou 90 dias depois de cancelar (últimos 7 dias)' },
];
export const NOME_MOMENTO = Object.fromEntries(MOMENTOS.map(m => [m.id, m.nome]));

export function mensagem(momento, nome, extra = {}) {
  const oi = nome ? `Oi, ${nome}!` : 'Oi!';
  switch (momento) {
    case 'boasvindas': return `${oi} Que alegria ter você no Blooming Club. Todo mês você vai receber microlotes de origem única, acima de 85 pontos, do Sul de Minas e da Região Vulcânica, com a história de quem plantou. Qualquer dúvida sobre o envio ou o preparo, é só chamar aqui.`;
    case 'primeira': return `${oi} Seu primeiro café do Blooming Club já chegou? Queria muito saber o que achou do lote: as notas, o preparo que você usou e se algo pode ficar melhor pra você.`;
    case 'perigoso': return `${oi} Passando pra contar do próximo lote que vai na sua caixa: um microlote de origem única com uma história bem especial. Se quiser, te mando uma dica de preparo pra tirar o melhor dele.`;
    case 'negada': return `${oi} A cobrança da sua assinatura do Blooming Club não passou dessa vez. Pode ter sido o cartão vencido ou o limite. Se quiser, te ajudo a atualizar pra seu café não atrasar.`;
    case 'pausada': return `${oi} Sentimos sua falta no Blooming Club! O lote deste mês é um microlote de origem única que acabou de chegar. Quando quiser voltar a receber, é só me avisar aqui.`;
    case 'pediu': return `${oi} Vi seu pedido de cancelamento no Blooming Club. Antes de encerrar, posso te perguntar o que te fez sair? Sua resposta ajuda muito a gente a melhorar.`;
    case 'aniversario': return `${oi} Hoje faz ${extra.meses || ''} meses que você está no Blooming Club. Obrigado por viajar com a gente pelos microlotes do Sul de Minas e da Região Vulcânica!`.replace('faz  meses', 'faz meses');
    case 'nascimento': return `${oi} Feliz aniversário! Toda a equipe do Blooming Club deseja um dia com muito café bom.`;
    case 'volta': return `${oi} Faz um tempinho que você saiu do Blooming Club. Desde então chegaram microlotes novos de origem única, acima de 85 pontos. Se quiser conhecer, te conto quais são.`;
    case 'recompra': return `${oi} No ano passado vocês fizeram drips personalizados com a Drip Coffee Label${extra.ocasiao ? ` para ${extra.ocasiao}` : ''}. Vamos preparar de novo este ano? A arte de vocês está guardada e o café segue sendo especial de origem única.`;
    case 'convite': return `${oi} Vi que você já comprou nossos cafés algumas vezes. Sabia que no Blooming Club você recebe todo mês um microlote de origem única, acima de 85 pontos, em casa? Se quiser, te conto como funciona.`;
    default: return oi;
  }
}

// lista: assinaturas montadas (assinaturas-modelo.montar); porId: clientes ligados (clientes-modelo.unificar)
export function filaClube(lista = [], porId = new Map(), hoje, { perigoso = null } = {}) {
  const fila = [], visto = new Set();
  const semana = d => d && d >= somaDias(hoje, -6) && d <= hoje;
  const vivaDoCliente = new Set(lista.filter(a => a.viva && a.cliente?.id != null).map(a => String(a.cliente.id)));
  const add = (momento, a, quando, extra = {}) => {
    const cid = a.cliente?.id != null ? String(a.cliente.id) : '';
    const chave = `${momento}|${cid || a.id}`;
    if (visto.has(chave)) return;
    visto.add(chave);
    const cli = cid ? porId.get(`bl:${cid}`) : null;
    const nome = cli?.nome || a.cliente?.nome || 'Cliente sem nome';
    const whats = numeroWhats(cli?.cadastro);
    fila.push({
      chave: `${chave}|${quando}`, momento, quando, sid: String(a.id), cliente: cid ? `bl:${cid}` : '', nome, plano: a.nomePlano || '',
      whats, texto: mensagem(momento, primeiroNome(nome), extra), detalhe: extra.detalhe || '',
    });
  };
  for (const a of lista) {
    const pagos = (a.pedidos || []).filter(p => !/negad|recusad|cancelad|estornad|reembolsad|aguardando/i.test(semAcento(p.status)));
    if (a.viva) {
      if (a.inicio && semana(a.inicio) && a.pagos <= 1) add('boasvindas', a, a.inicio, { detalhe: `começou em ${br(a.inicio)}` });
      const primeiro = pagos[0]?.data;
      if (a.pagos === 1 && primeiro && diasEntre(primeiro, hoje) >= 7 && diasEntre(primeiro, hoje) <= 13) add('primeira', a, somaDias(primeiro, 7), { detalhe: `1º pedido pago em ${br(primeiro)}` });
      if (perigoso && perigoso > 1 && a.status === 'active' && a.pagos === perigoso - 1 && a.proxima?.data && a.proxima.data >= hoje && a.proxima.data <= somaDias(hoje, 10)) add('perigoso', a, a.proxima.data, { detalhe: `vai para o ${perigoso}º ciclo em ${br(a.proxima.data)}` });
      const falha = (a.falhas || []).find(f => f.data >= somaDias(hoje, -10) && f.data <= hoje);
      if (falha && a.status !== 'paused') add('negada', a, falha.data, { detalhe: falha.motivo });
      if (a.status === 'paused') {
        const desde = [...(a.historico || [])].reverse().find(h => h.status === 'paused')?.data || (a.pausas || []).map(p => p.inicio).filter(Boolean).sort().pop() || '';
        if (desde && diasEntre(desde.slice(0, 10), hoje) >= 30) add('pausada', a, desde.slice(0, 10), { detalhe: `pausada desde ${br(desde.slice(0, 10))}` });
      }
      if (a.pediuCancelamento) add('pediu', a, a.cancelamento?.data?.slice(0, 10) || hoje, { detalhe: a.cancelamento?.motivo ? `motivo: ${a.cancelamento.motivo}` : 'sem motivo informado' });
      if (a.inicio && a.status !== 'paused') for (const m of [6, 12, 24]) { const d = somaMeses(a.inicio, m); if (semana(d)) add('aniversario', a, d, { meses: m, detalhe: `${m} meses de Clube` }); }
      const cad = a.cliente?.id != null ? porId.get(`bl:${a.cliente.id}`)?.cadastro : null;
      const nasc = cad?.nascimento;
      if (nasc && /^\d{4}-\d{2}-\d{2}/.test(nasc)) {
        for (const ano of [Number(hoje.slice(0, 4)), Number(hoje.slice(0, 4)) + 1]) {
          const d = `${ano}${nasc.slice(4, 10)}`;
          if (d >= hoje && d <= somaDias(hoje, 6)) add('nascimento', a, d, { detalhe: `aniversário em ${d.slice(8, 10)}/${d.slice(5, 7)}` });
        }
      }
    } else if (a.fimEm && a.pagos > 0 && !(a.cliente?.id != null && vivaDoCliente.has(String(a.cliente.id)))) {
      for (const k of [30, 60, 90]) { const d = somaDias(a.fimEm.slice(0, 10), k); if (semana(d)) add('volta', a, d, { detalhe: `saiu em ${br(a.fimEm.slice(0, 10))} (há ${k} dias)` }); }
    }
  }
  const ordem = Object.fromEntries(MOMENTOS.map((m, i) => [m.id, i]));
  return fila.sort((x, y) => ordem[x.momento] - ordem[y.momento] || x.quando.localeCompare(y.quando) || x.nome.localeCompare(y.nome, 'pt-BR'));
}

// ---------- Blooming Club: RFM dos clientes da loja ----------
// Notas fixas e fáceis de explicar (a loja é pequena para usar quintis):
// Recência: até 60 dias = 5, 120 = 4, 180 = 3, 365 = 2, mais = 1. Frequência: pedidos da loja 1, 2, 3, 4-5, 6+ = 1 a 5.
export const SEGMENTOS = [
  { id: 'campeoes', nome: 'Campeões', dica: 'compram sempre e compraram há pouco' },
  { id: 'fieis', nome: 'Fiéis', dica: 'já voltaram a comprar' },
  { id: 'novos', nome: 'Novos', dica: 'primeira compra há pouco' },
  { id: 'risco', nome: 'Em risco', dica: 'compravam e sumiram' },
  { id: 'dormindo', nome: 'Dormindo', dica: 'uma compra, há meses' },
  { id: 'perdidos', nome: 'Perdidos', dica: 'uma compra, há mais de um ano' },
];
export const NOME_SEGMENTO = Object.fromEntries(SEGMENTOS.map(s => [s.id, s.nome]));
const notaR = d => (d <= 60 ? 5 : d <= 120 ? 4 : d <= 180 ? 3 : d <= 365 ? 2 : 1);
const notaF = f => (f >= 6 ? 5 : f >= 4 ? 4 : f);
export function segmentoDe(r, f) {
  if (f >= 2) return r >= 4 && f >= 3 ? 'campeoes' : r >= 3 ? 'fieis' : 'risco';
  return r >= 4 ? 'novos' : r >= 2 ? 'dormindo' : 'perdidos';
}
// clientes: clientes ligados. Só quem não tem assinatura viva; só as compras fora do Clube (loja, ML com cliente, direta ligada).
export function rfmLoja(clientes = [], hoje) {
  const linhas = [];
  for (const c of clientes) {
    if (c.assinante) continue;
    const compras = (c.vendas || []).filter(v => v.canal !== 'clube' && v.data <= hoje);
    if (!compras.length) continue;
    const ultima = compras.reduce((m, v) => (v.data > m ? v.data : m), '');
    const dias = diasEntre(ultima, hoje), f = compras.length, valor = compras.reduce((s, v) => s + n(v.valor), 0);
    const r = notaR(dias), fn = notaF(f), seg = segmentoDe(r, f);
    linhas.push({
      id: c.id, nome: c.nome, ultima, dias, pedidos: f, valor, r, f: fn, segmento: seg, exClube: Boolean(c.clube),
      candidato: f >= 2 && r >= 3, whats: numeroWhats(c.cadastro), texto: mensagem('convite', primeiroNome(c.nome)), cidade: c.cidade || '', uf: c.uf || '',
    });
  }
  return linhas.sort((a, b) => b.r - a.r || b.pedidos - a.pedidos || b.valor - a.valor);
}

// ---------- Drip Coffee Label: calendário de datas ----------
// Antecedência: personalizado precisa de arte, aprovação e produção (45 dias; Natal e fim de ano corporativo, 60).
function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}
function domingo(ano, mes, qual) { // qual-ésimo domingo do mês
  const d = new Date(Date.UTC(ano, mes - 1, 1)); const primeiro = (7 - d.getUTCDay()) % 7 + 1;
  return `${ano}-${String(mes).padStart(2, '0')}-${String(primeiro + 7 * (qual - 1)).padStart(2, '0')}`;
}
export function datasDoAno(ano) {
  const f = (m, d) => `${ano}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return [
    { id: 'mulher', nome: 'Dia da Mulher', data: f(3, 8), antecedencia: 45, publico: 'empresas e pessoas' },
    { id: 'pascoa', nome: 'Páscoa', data: pascoa(ano), antecedencia: 45, publico: 'empresas e pessoas' },
    { id: 'maes', nome: 'Dia das Mães', data: domingo(ano, 5, 2), antecedencia: 45, publico: 'empresas e pessoas' },
    { id: 'cafe-nacional', nome: 'Dia Nacional do Café', data: f(5, 24), antecedencia: 45, publico: 'todos' },
    { id: 'namorados', nome: 'Dia dos Namorados', data: f(6, 12), antecedencia: 45, publico: 'pessoas' },
    { id: 'pais', nome: 'Dia dos Pais', data: domingo(ano, 8, 2), antecedencia: 45, publico: 'empresas e pessoas' },
    { id: 'cliente', nome: 'Dia do Cliente', data: f(9, 15), antecedencia: 45, publico: 'empresas' },
    { id: 'cafe-internacional', nome: 'Dia Internacional do Café', data: f(10, 1), antecedencia: 45, publico: 'todos' },
    { id: 'professor', nome: 'Dia do Professor', data: f(10, 15), antecedencia: 45, publico: 'escolas e empresas' },
    { id: 'medico', nome: 'Dia do Médico', data: f(10, 18), antecedencia: 45, publico: 'clínicas e hospitais' },
    { id: 'natal', nome: 'Natal e fim de ano corporativo', data: f(12, 25), antecedencia: 60, publico: 'empresas' },
  ];
}
// vendasDrip: vendas da marca Drip. Para cada data dos próximos 12 meses: quando começar a divulgar e o que vendemos
// na mesma janela do ano anterior.
export function calendario(hoje, vendasDrip = []) {
  const ano = Number(hoje.slice(0, 4)), lim = somaDias(hoje, 365);
  const todas = [...datasDoAno(ano), ...datasDoAno(ano + 1)].filter(d => d.data >= hoje && d.data <= lim);
  return todas.map(d => {
    const inicio = somaDias(d.data, -d.antecedencia);
    const anterior = datasDoAno(Number(d.data.slice(0, 4)) - 1).find(x => x.id === d.id);
    const de = somaDias(anterior.data, -d.antecedencia), ate = anterior.data;
    const vs = vendasDrip.filter(v => v.data >= de && v.data <= ate);
    const situacao = hoje >= inicio ? 'agora' : diasEntre(hoje, inicio) <= 30 ? 'logo' : 'depois';
    return { ...d, inicio, situacao, faltam: diasEntre(hoje, d.data), anoPassado: { de, ate, pedidos: vs.length, valor: vs.reduce((s, v) => s + n(v.valor), 0), ids: vs.map(v => v.id) } };
  }).sort((a, b) => a.data.localeCompare(b.data));
}

// ---------- Drip Coffee Label: recompra das empresas ----------
// Quem comprou há quase um ano aparece 60 dias antes de fazer um ano (até 7 dias depois), se não comprou de novo.
export const nomeDaVenda = v => v.cliente?.nome || v.nomeInformado || '';
export function recompraDrip(vendasDrip = [], porId = new Map(), hoje) {
  const grupos = new Map();
  for (const v of vendasDrip) {
    const nome = nomeDaVenda(v); if (!nome) continue;
    const k = v.cliente?.id || `n:${semAcento(nome)}`;
    if (!grupos.has(k)) grupos.set(k, { k, nome, vendas: [] });
    grupos.get(k).vendas.push(v);
  }
  const datas = [...datasDoAno(Number(hoje.slice(0, 4)) - 1), ...datasDoAno(Number(hoje.slice(0, 4)) - 2)];
  const ocasiaoDe = d => { const x = datas.find(o => d >= somaDias(o.data, -o.antecedencia - 15) && d <= o.data); return x ? x.nome : ''; };
  const lista = [];
  for (const g of grupos.values()) {
    const vs = g.vendas.slice().sort((a, b) => a.data.localeCompare(b.data));
    for (const v of vs) {
      const umAno = somaDias(v.data, 365);
      if (umAno < somaDias(hoje, -7) || umAno > somaDias(hoje, 60)) continue;
      if (vs.some(o => o.data > somaDias(v.data, 300))) continue; // já comprou de novo
      const cli = v.cliente?.id ? porId.get(v.cliente.id) : null;
      const ocasiao = ocasiaoDe(v.data);
      lista.push({
        chave: `recompra|${g.k}|${v.id}`, nome: cli?.nome || g.nome, venda: v.id, data: v.data, umAno, faltam: diasEntre(hoje, umAno), valor: n(v.valor),
        itens: (v.itens || []).map(i => i.nome).join(', '), ocasiao, cliente: cli?.id || '', whats: numeroWhats(cli?.cadastro),
        texto: mensagem('recompra', primeiroNome(cli?.nome || g.nome), { ocasiao }),
      });
      break;
    }
  }
  return lista.sort((a, b) => a.umAno.localeCompare(b.umAno));
}

// Resumo da Drip nos últimos 12 meses: pedidos e valor por mês e por canal.
export function resumoDrip(vendasDrip = [], hoje) {
  const meses = Array.from({ length: 12 }, (_, i) => addMes(hoje.slice(0, 7), i - 11));
  const porMes = meses.map(m => { const vs = vendasDrip.filter(v => v.data.slice(0, 7) === m); return { mes: m, pedidos: vs.length, valor: vs.reduce((s, v) => s + n(v.valor), 0) }; });
  const doAno = vendasDrip.filter(v => v.data >= `${meses[0]}-01` && v.data <= hoje);
  const canais = new Map();
  for (const v of doAno) { const c = canais.get(v.canal) || { canal: v.canal, pedidos: 0, valor: 0 }; c.pedidos++; c.valor += n(v.valor); canais.set(v.canal, c); }
  const nomes = new Set(doAno.map(nomeDaVenda).filter(Boolean).map(semAcento));
  return { porMes, pedidos: doAno.length, valor: doAno.reduce((s, v) => s + n(v.valor), 0), clientes: nomes.size, canais: [...canais.values()].sort((a, b) => b.valor - a.valor) };
}
