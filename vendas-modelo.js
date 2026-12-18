// Modelo dos painéis de gestão: transforma os documentos vendas/* (gravados pelo coletor do
// repositório gestao-coletor) numa lista única de vendas e calcula os números das telas.
// Funções puras: sem Firebase e sem tela, para dar para testar com dados de exemplo.

// Canais na ordem fixa das cores dos gráficos (a cor segue o canal, nunca a posição).
export const CANAIS = [
  { id: 'clube', nome: 'Clube (assinaturas)' },
  { id: 'loja', nome: 'Loja do site' },
  { id: 'ml', nome: 'Mercado Livre' },
  { id: 'outros', nome: 'Outros no Mercado Pago' },
  { id: 'direta', nome: 'Vendas diretas' },
];
export const NOME_CANAL = Object.fromEntries(CANAIS.map(c => [c.id, c.nome]));

const ehClube = nome => /clube|assinatura/i.test(String(nome || ''));
const n = v => Number(v) || 0;

// Vendas diretas: onde o dinheiro caiu (só a conta; nada é separado por sócio).
export const CONTAS = [
  { id: 'sicredi', nome: 'Pix no Sicredi' },
  { id: 'itau', nome: 'Itaú do sócio' },
  { id: 'dinheiro', nome: 'Dinheiro' },
  { id: 'outra', nome: 'Outra conta' },
];
export const NOME_CONTA = Object.fromEntries(CONTAS.map(c => [c.id, c.nome]));

const primeiraLinha = t => { const l = String(t || '').split('\n').map(x => x.trim()).find(Boolean) || ''; return l.length > 70 ? `${l.slice(0, 67)}...` : l; };

// Vendas diretas: os lançamentos da tela Venda direta (coleção vendasDiretas).
// A Produção é um controle à parte (dono, 08/12/2026): pedido pago ou não pago na Produção não vira venda nem entra no fluxo.
export function diretasDe(lancamentos = []) {
  const lista = [];
  const montar = (id, origem, x) => {
    const valor = n(x.valor);
    if (!x.data || valor <= 0) return;
    const nomeCli = String(x.cliente || '').trim();
    lista.push({
      id, origem, data: x.data, mes: x.data.slice(0, 7), canal: 'direta', valor, liquido: valor,
      forma: `d_${x.conta}`, conta: x.conta, empresa: x.empresa || '',
      itens: [{ nome: primeiraLinha(x.descricao) || 'Venda direta', qtd: 1, valor }],
      // cadastro do cliente vem só da Betalabs: cliente escolhido na lista ao lançar (clienteBL = código na Betalabs) ou achado
      // depois pelo pedido da Betalabs que casa com a venda. Sem cadastro, fica o nome digitado: "cliente sem dados" em Clientes
      // (Adriano, 17/12/2026: "caso não tenha cadastro que salve apenas o nome, com uma classificação, cliente sem dados").
      cliente: x.clienteBL ? { id: `bl:${x.clienteBL}`, nome: nomeCli || 'Cliente sem nome' } : null, nomeInformado: nomeCli,
      descricao: x.descricao || '', obs: x.obs || '',
      fonte: 'Venda direta', manual: true, situacao: 'Recebida',
      ...(x.noFluxo ? { noFluxo: true } : {}),
      ...(x.notaBetalabs ? { notaBetalabs: true } : {}),
    });
  };
  for (const l of lancamentos) {
    if (!NOME_CONTA[l.conta]) continue;
    montar(`vd-${l.id}`, 'lancamento', l);
  }
  return lista.sort((a, b) => a.data.localeCompare(b.data));
}

// Betalabs (loja do site e Clube): o mesmo pedido também passa pelo Pagar.me. Cada venda conta uma vez:
// 1. casa pelo ID da transação (o NSU que a Betalabs guarda no pedido = "ID da Transação" da cobrança no Pagar.me);
// 2. se não casar, pelo mesmo valor com até 1 dia de diferença.
// Casou: vale a venda do Pagar.me (o dinheiro que entrou), com o Clube e o custo vindos da Betalabs.
// Não casou: entra só se a Betalabs diz que foi paga (Negada, Cancelado, Reembolsada e Aguardando pagamento ficam de fora).
const semAcento = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const STATUS_PAGO = new Set(['paga', 'pago', 'enviada', 'entregue', 'faturada', 'processando etiqueta']);
const STATUS_NAO = new Set(['negada', 'cancelado', 'cancelada', 'aguardando pagamento', 'reembolsada', 'reembolsado', 'estornada', 'estornado']);
export function betalabsPago(b) {
  const st = semAcento(b.status);
  if (STATUS_NAO.has(st)) return false;
  return b.pago === true || Boolean(b.pagoEm) || STATUS_PAGO.has(st);
}
const FORMA_BL = { credit_card: 'credit_card', debit_card: 'debit_card', pix: 'pix', bank_slip: 'boleto', boleto: 'boleto' };
// Pedido da loja pago por pix (ou outra conta) que também foi lançado como venda direta: é a mesma venda. Reconhece pelo mesmo valor, data perto e,
// quando os dois têm nome, uma palavra importante em comum no nome (sem acento, maiúscula ou pontuação; palavras genéricas de empresa como
// "Empresa", "Ltda", "ME", "Comércio" e ligações como "de" não contam). Adriano, 17/12/2026: nome de empresa muda entre a venda direta e a
// Betalabs ("Gaurama Transportes" x "Empresa de Transportes Gaurama Ltda"); antes só o primeiro nome contava e esses não casavam.
// Venda direta marcada "Será emitida nota na Betalabs" (Adriano, 17/12/2026: "o sistema compara valores e nomes sem data limite. Fica
// valendo as duas regras"): com o mesmo valor e uma palavra importante do nome em comum, casa com o pedido cadastrado em qualquer data depois da venda.
// A venda direta fica (é onde o dinheiro caiu) e o pedido da Betalabs não conta de novo.
const GENERICAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'empresa', 'ltda', 'me', 'mei', 'epp', 'eireli', 'sa', 'cia', 'comercio', 'servicos', 'industria', 'grupo']);
const palavrasDoNome = t => semAcento(t).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length >= 2 && !GENERICAS.has(w));
export function mesmaVendaDireta(d, b) {
  if (Math.abs(n(d.valor) - n(b.total)) >= 0.01) return false;
  const nd = palavrasDoNome(d.nomeInformado ?? d.cliente?.nome), nb = new Set(palavrasDoNome(b.cliente?.nome));
  if (nd.length && nb.size) return nd.some(w => nb.has(w)) && (dias(d.data, b.data) <= 5 || (d.notaBetalabs === true && b.data >= d.data));
  return dias(d.data, b.data) <= 1;
}
const dias = (a, b) => Math.abs((new Date(`${a}T12:00:00`) - new Date(`${b}T12:00:00`)) / 864e5);
// A venda direta que é este pedido da Betalabs (cada venda direta serve a um pedido só). Mesma regra em Vendas e no fluxo
// (fluxo/integra.js): pedido cadastrado na Betalabs só para emitir a nota de uma venda já lançada no app conta uma vez, pela venda
// direta (Adriano, 17/12/2026: pedido 741 da Empresa de Transportes Gaurama, R$ 235 em dinheiro, entrava de novo como previsto no Sicredi).
// Clientes da Betalabs com nome parecido com o digitado (para sugerir ao lançar a venda): todas as palavras digitadas (sem acento,
// maiúscula nem palavras genéricas como Ltda) começam uma palavra do nome; os que começam pelo digitado vêm primeiro.
export function clientesParecidos(texto, clientes = [], max = 5) {
  const q = palavrasDoNome(texto); if (!q.length) return [];
  const alvo = semAcento(texto).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const out = [];
  for (const c of clientes) {
    const ws = palavrasDoNome(c?.nome); if (!ws.length) continue;
    if (!q.every(w => ws.some(x => x.startsWith(w)))) continue;
    const nome = semAcento(c.nome).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    out.push({ c, nota: nome === alvo ? 0 : nome.startsWith(alvo) ? 1 : 2 });
  }
  return out.sort((a, b) => a.nota - b.nota || String(a.c.nome).localeCompare(String(b.c.nome), 'pt-BR')).slice(0, max).map(x => x.c);
}
// nome digitado igual (sem acento, maiúscula e pontuação) ao de um único cliente da Betalabs
export const mesmoNome = (a, b) => { const f = t => semAcento(t).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); return !!f(a) && f(a) === f(b); };
export function diretaDoPedido(b, diretas = [], usadas = new Set()) {
  return diretas.find(x => !usadas.has(x.id) && mesmaVendaDireta(x, b)) || null;
}

// Pedido lançado à mão na Betalabs (sem canal da loja, fora assinatura) pode ser pago por Pix, depósito ou TED no Sicredi
// ou por um link de cartão gerado direto na Pagar.me (Adriano, 14/12/2026: o pedido 736 da Valéria Nieto, de 12/12, foi
// pago pelo link em 14/12 e contava duas vezes). O link não leva a transação para a Betalabs, então o pagamento é
// reconhecido assim: mesmo cliente (primeiro e último nome, sem acento), mesmo valor (total ou valor pago com juros
// do parcelamento) e pago de 3 dias antes até 30 dias depois do pedido. É a mesma venda: conta uma vez, pelo Pagar.me.
const nomes = t => semAcento(t).replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean);
export const pedidoManual = b => !b?.canal && !b?.assinatura?.id && !(b?.assinaturas || []).length;
export function linkDoPedidoManual(b, p) {
  const nb = nomes(b?.cliente?.nome), np = nomes(p?.cliente?.nome);
  if (!nb.length || !np.length || nb[0] !== np[0] || nb.at(-1) !== np.at(-1)) return false;
  const t = Math.round(n(b.total) * 100);
  if (!(t > 0) || (Math.round(n(p.total) * 100) !== t && Math.round(n(p.pago) * 100) !== t)) return false;
  const d = (new Date(`${p.data}T12:00:00`) - new Date(`${b.data}T12:00:00`)) / 864e5;
  return d >= -3 && d <= 30;
}

// Lista única de vendas pagas. Pagar.me: pedidos com status paid. Mercado Pago: aprovados,
// menos o que foi estornado, e só o que a empresa recebeu (compras e tarifas ficam de fora).
// Betalabs: junta com o Pagar.me sem contar duas vezes (regra acima).
// Venda com data por vir (ex.: venda direta lançada com a data em que o cliente vai pagar) só conta quando o dia chegar:
// com `ate` (hoje), fica de fora de todos os números e gráficos; até lá ela é só um a receber no fluxo.
// Uma regra só para o card do mês, o gráfico mês a mês, o Por canal, Vendas e Clientes (Adriano, 13/12/2026).
export function vendasDe(docs = {}, diretas = [], { ate = '' } = {}) {
  const lista = [...diretas], diretasUsadas = new Set();
  const doPagarme = [], porTransacao = new Map(), betalabs = [], doMP = new Map();
  for (const [id, doc] of Object.entries(docs)) {
    if (/^pagarme_\d{4}-\d{2}$/.test(id)) {
      for (const p of doc?.pedidos || []) {
        if (p.status !== 'paid' || !p.data) continue;
        const valor = n(p.pago) || n(p.total);
        const itens = (p.itens || []).map(i => ({ nome: i.nome || 'Item sem nome', qtd: n(i.qtd) || 1, valor: n(i.qtd || 1) * n(i.preco) }));
        // Assinatura só vem da Betalabs (Adriano, 18/12/2026). Pedido criado pela Betalabs na Pagar.me leva o item do plano;
        // link de pagamento criado direto na Pagar.me (código pl_...) nunca é Clube, qualquer que seja o nome do item.
        const link = /^pl_/i.test(String(p.codigo || ''));
        const v = {
          id: `pg-${p.id}`, data: p.data, mes: p.data.slice(0, 7),
          canal: !link && itens.some(i => ehClube(i.nome)) ? 'clube' : 'loja',
          valor, liquido: null, forma: p.forma || null, itens,
          cliente: null, // casou com a Betalabs: o cliente da Betalabs; senão o da Pagar.me (clientePg), ligado em clientes-modelo.js
          ...(p.cliente?.id || p.cliente?.nome ? { clientePg: p.cliente } : {}), ...(link ? { link: true } : {}),
          fonte: 'Pagar.me', manual: false, situacao: 'Paga', ref: String(p.id), _pg: p,
          transacoes: (p.cobrancas || []).map(c => c.transacao).filter(Boolean).map(String), // liga ao lançamento do fluxo (pg|transação|...)
        };
        lista.push(v); doPagarme.push(v);
        for (const c of p.cobrancas || []) if (c.transacao) porTransacao.set(String(c.transacao), v);
      }
    } else if (/^mercadopago_\d{4}-\d{2}$/.test(id)) {
      for (const p of doc?.pagamentos || []) {
        if (p.status !== 'approved' || p.tipo === 'compra' || !p.data) continue;
        if (n(p.total) - n(p.estornado) <= 0) continue;
        // Um pedido do Mercado Livre pode ser pago em partes (ex.: parte com saldo do Mercado Pago e parte no cartão):
        // cada parte é um pagamento, mas é uma venda só.
        const chave = p.canal === 'mercadolivre' && p.pedido ? `ml:${p.pedido}` : `p:${p.id}`;
        (doMP.get(chave) || doMP.set(chave, []).get(chave)).push(p);
      }
    } else if (/^betalabs_\d{4}-\d{2}$/.test(id)) {
      for (const b of doc?.pedidos || []) if (b?.data) betalabs.push(b);
    }
  }

  for (const ps of doMP.values()) {
    ps.sort((a, b) => n(b.total) - n(a.total) || String(a.id).localeCompare(String(b.id)));
    const p = ps[0];
    const valorDe = x => n(x.total) - n(x.estornado);
    const valor = Math.round(ps.reduce((s, x) => s + valorDe(x), 0) * 100) / 100;
    const liq = ps.every(x => x.liquido != null) ? Math.round(ps.reduce((s, x) => s + n(x.liquido), 0) * 100) / 100 : null;
    const comItens = ps.find(x => (x.itens || []).some(i => i.nome)) || p;
    let itens = (comItens.itens || []).filter(i => i.nome).map(i => ({ nome: i.nome, qtd: n(i.qtd) || 1, valor: (n(i.qtd) || 1) * n(i.preco) }));
    if (!itens.length) itens = [{ nome: ps.map(x => x.titulo).find(Boolean) || 'Venda sem descrição', qtd: 1, valor }];
    const formasP = [...new Set(ps.map(x => x.forma || null))];
    const v = {
      id: `mp-${p.id}`, data: ps.map(x => x.data).sort()[0], mes: '',
      canal: p.canal === 'mercadolivre' ? 'ml' : 'outros',
      valor, liquido: liq, forma: formasP.length > 1 ? 'misto' : formasP[0], itens, cliente: null,
      fonte: 'Mercado Pago', manual: false, situacao: 'Aprovada',
      ref: ps.length > 1 && p.pedido ? String(p.pedido) : String(p.id),
      pagamentos: ps.map(x => String(x.id)), // liga ao lançamento do fluxo (mpl|pagamento)
    };
    v.mes = v.data.slice(0, 7);
    if (ps.length > 1) v.partes = ps.map(x => ({ id: String(x.id), forma: x.forma || null, valor: valorDe(x), liquido: x.liquido != null ? n(x.liquido) : null }));
    lista.push(v);
  }

  // Betalabs × Pagar.me: primeiro pelo ID da transação, depois valor igual com até 1 dia de diferença.
  const usados = new Set(), sobra = [];
  const juntar = (v, b) => {
    usados.add(v);
    v.betalabs = String(b.id);
    v.fonte = 'Betalabs e Pagar.me';
    if (b.status) v.situacao = String(b.status);
    // o cliente é o da Betalabs (única fonte do cadastro)
    if (b.cliente?.id) v.cliente = { id: `bl:${b.cliente.id}`, nome: b.cliente.nome || 'Cliente sem nome' };
    if (b.assinatura?.id) v.assinatura = String(b.assinatura.id);
    if (doClube(b)) v.canal = 'clube';
    if (b.custo != null) v.custo = n(b.custo);
    if (b.transacao && !(v.transacoes || []).includes(String(b.transacao))) v.transacoes = [...(v.transacoes || []), String(b.transacao)];
  };
  // A API de pedidos da Betalabs traz de cada item só o código, a quantidade e o preço (sem o nome).
  // Pedido de assinatura (primeira cobrança ou renovação) é do Clube e o item leva o nome do plano.
  // Outros itens: o nome do mesmo produto visto em outro lugar (pedido da Betalabs ou item do Pagar.me com o mesmo código);
  // sem nenhum, o código, para não juntar produtos diferentes num "Item da loja" só.
  const planoDe = new Map(), planoPorId = new Map();
  for (let k = 1; k <= (n(docs.assinaturas_betalabs?.partes) || 0); k++) for (const a of docs[`assinaturas_betalabs_p${k}`]?.assinaturas || []) {
    if (a?.plano?.nome) { planoDe.set(String(a.id), a.plano.nome); if (a.plano.id) planoPorId.set(String(a.plano.id), a.plano.nome); }
  }
  const nomeProd = new Map();
  for (const b of betalabs) for (const i of b.itens || []) if (i?.nome) { if (i.produto) nomeProd.set(`c:${i.produto}`, i.nome); if (i.sku) nomeProd.set(`c:${i.sku}`, i.nome); }
  for (const id of Object.keys(docs)) if (/^pagarme_\d{4}-\d{2}$/.test(id)) for (const p of docs[id]?.pedidos || []) for (const i of p.itens || []) if (i?.codigo && i.nome && !nomeProd.has(`c:${i.codigo}`)) nomeProd.set(`c:${i.codigo}`, i.nome);
  const doClube = b => Boolean((b.assinaturas || []).length || b.assinatura?.id);
  const nomeItemBL = (i, b, unico) => i.nome
    || (doClube(b) && unico ? planoDe.get(String(b.assinatura?.id ?? b.assinaturas?.[0])) || planoPorId.get(String(b.assinatura?.plano)) || 'Assinatura do Clube' : '')
    || nomeProd.get(`c:${i.produto}`) || nomeProd.get(`c:${i.sku}`)
    || (doClube(b) ? 'Item do Clube' : i.sku ? `Produto da loja (SKU ${i.sku})` : i.produto ? `Produto da loja (código ${i.produto})` : 'Item da loja');
  for (const b of betalabs) {
    const v = b.transacao ? porTransacao.get(String(b.transacao)) : null;
    if (v && !usados.has(v)) juntar(v, b); else sobra.push(b);
  }
  // Pedidos pagos primeiro: um pagamento do Pagar.me que não casou pelo ID (ex.: cartão cobrado de novo com outra
  // transação) fica com o pedido pago de mesmo valor, e não com um pedido negado ou aguardando de mesmo valor.
  // Sem isso o pedido pago sobrava e entrava de novo como venda só da Betalabs (a mesma venda contada duas vezes).
  sobra.sort((a, b) => Number(betalabsPago(b)) - Number(betalabsPago(a)));
  for (const b of sobra) {
    const total = n(b.total);
    const v = total > 0 ? doPagarme
      .filter(x => !usados.has(x) && Math.abs(x.valor - total) < 0.01 && dias(x.data, b.data) <= 1)
      .sort((x, y) => dias(x.data, b.data) - dias(y.data, b.data))[0] : null;
    if (v) { juntar(v, b); continue; }
    // pedido manual pago pelo link de cartão da Pagar.me (regra em linkDoPedidoManual)
    const link = pedidoManual(b) ? doPagarme
      .filter(x => !usados.has(x) && linkDoPedidoManual(b, x._pg))
      .sort((x, y) => dias(x.data, b.data) - dias(y.data, b.data))[0] : null;
    if (link) { juntar(link, b); continue; }
    if (!betalabsPago(b) || total <= 0) continue;
    const d = diretaDoPedido(b, diretas, diretasUsadas);
    if (d) { diretasUsadas.add(d.id); d.betalabs = String(b.id); if (b.cliente?.id) d.cliente = { id: `bl:${b.cliente.id}`, nome: b.cliente.nome || 'Cliente sem nome' }; continue; }
    let itens = (b.itens || []).map((i, _, todos) => ({ nome: nomeItemBL(i, b, todos.length === 1), qtd: n(i.qtd) || 1, valor: (n(i.qtd) || 1) * n(i.preco) }));
    if (!itens.length) itens = [{ nome: 'Pedido da loja', qtd: 1, valor: total }];
    lista.push({
      id: `bl-${b.id}`, data: b.data, mes: b.data.slice(0, 7),
      canal: doClube(b) || itens.some(i => ehClube(i.nome)) ? 'clube' : 'loja',
      valor: total, liquido: null, forma: FORMA_BL[b.formaTipo] || null, itens,
      cliente: b.cliente?.id ? { id: `bl:${b.cliente.id}`, nome: b.cliente.nome || 'Cliente sem nome' } : null,
      ...(b.custo != null ? { custo: n(b.custo) } : {}), betalabs: String(b.id), ...(b.assinatura?.id ? { assinatura: String(b.assinatura.id) } : {}),
      fonte: 'Betalabs', manual: false, situacao: String(b.status || 'Paga'), ref: String(b.id),
    });
  }
  for (const v of doPagarme) delete v._pg;
  return (ate ? lista.filter(v => v.data <= ate) : lista).sort((a, b) => a.data.localeCompare(b.data));
}

// Vendas manda na classificação da cobrança da Pagar.me no fluxo (Adriano, 15/12/2026: "no vendas está certo e não é clube";
// 18/12/2026: "as assinaturas possuem como origem apenas o sistema da Betalabs"). Por transação da Pagar.me:
// - Clube em Vendas (pedido de assinatura da Betalabs, ou pedido que a Betalabs criou na Pagar.me com o item do plano): clube,
//   e o fluxo separa lote, adesão e cobrança refeita pela regra do valor (chaves.js, proporPagarme);
// - fora do Clube é venda, nunca adesão, mesmo com valor de tabela ou tabela + frete: pedido da loja do site = vendas-avulsas;
//   pedido lançado à mão na Betalabs ou link criado direto na Pagar.me sem pedido na Betalabs = vendas-b2b.
// Transação que Vendas ainda não conhece não entra aqui: o fluxo usa a regra do valor e corrige quando Vendas a conhecer.
export function pagarmePorTransacao(docs = {}) {
  const out = new Map(), bl = new Map();
  for (const [id, doc] of Object.entries(docs || {})) if (/^betalabs_\d{4}-\d{2}$/.test(id)) for (const b of doc?.pedidos || []) if (b?.id != null) bl.set(String(b.id), b);
  for (const v of vendasDe(docs)) {
    if (!/Pagar\.me/.test(v.fonte || '') || !(v.transacoes || []).length) continue;
    const b = v.betalabs ? bl.get(v.betalabs) : null, clube = v.canal === 'clube';
    const x = { clube, pedido: v.betalabs || '', categoria: clube ? 'assinaturas' : !v.betalabs || (b && pedidoManual(b)) ? 'vendas-b2b' : 'vendas-avulsas',
      cliente: v.cliente?.nome || v.clientePg?.nome || '', ...(v.link ? { link: true } : {}) };
    for (const t of v.transacoes) out.set(String(t), x);
  }
  return out;
}

// ---------- venda <-> lançamento do fluxo de caixa ----------
// Adriano, 14/12/2026: "quando eu clico numa venda ou despesa o sistema levar para as informações ... tudo precisa estar
// interligado". A venda e o lançamento se acham pelas mesmas marcas que a integração já grava no lançamento:
// venda direta (int|vd-id), pedido da Betalabs (int|bl-id, pedidoBetalabs), transação da Pagar.me (pg|transação|...),
// pagamento do Mercado Pago (mpl|id, mpv|id ou o número na observação) e assinatura do Clube (int|ass-id-AAAA-MM).
// Funções puras: nada é gravado.
export function marcasDoLancamento(d) {
  const out = new Set();
  if (!d) return out;
  for (const k of d.chaves || []) {
    let m;
    if ((m = /^int\|vd-(.+)$/.exec(k))) out.add(`vd:${m[1]}`);
    else if ((m = /^int\|bl-([^|]+)/.exec(k))) out.add(`bl:${m[1]}`);
    else if ((m = /^int\|ass-(.+)-\d{4}-\d{2}$/.exec(k))) out.add(`ass:${m[1]}`);
    else if ((m = /^pg\|([^|]+)\|/.exec(k))) out.add(`pg:${m[1]}`);
    else if ((m = /^mp[lv]\|(.+)$/.exec(k))) out.add(`mp:${m[1]}`);
  }
  if (d.pedidoBetalabs) out.add(`bl:${d.pedidoBetalabs}`);
  // liberação do Mercado Pago pelo coletor: extrato.id "mp-AAAA-MM-DD-id1+id2" (a entrada) e "...-taxa" (as tarifas)
  const ext = /^mp-\d{4}-\d{2}-\d{2}-(.+?)(?:-taxa)?$/.exec(String(d.extrato?.id || ''));
  if (ext) for (const x of ext[1].split('+')) if (x) out.add(`mp:${x}`);
  if (/^mercado-?pago$/.test(d.conta || '')) for (const x of `${d.obs || ''} ${d.descricao || ''}`.match(/\b\d{10,13}\b/g) || []) out.add(`mp:${x}`);
  return out;
}
export function marcasDaVenda(v) {
  const out = new Set();
  if (!v) return out;
  if (v.id.startsWith('vd-')) out.add(`vd:${v.id.slice(3)}`);
  const bl = v.betalabs || (v.id.startsWith('bl-') ? v.id.slice(3) : '');
  if (bl) out.add(`bl:${bl}`);
  for (const t of v.transacoes || []) out.add(`pg:${t}`);
  for (const p of v.pagamentos || (v.id.startsWith('mp-') ? [v.id.slice(3)] : [])) out.add(`mp:${p}`);
  return out;
}
// índice marca -> ids, para achar rápido nos dois sentidos
export function indicePorMarca(lista, marcasDe) {
  const ix = new Map();
  for (const [id, x] of lista) for (const m of marcasDe(x)) (ix.get(m) || ix.set(m, new Set()).get(m)).add(id);
  return ix;
}
export function idsPorMarcas(marcas, indice) {
  const out = new Set();
  for (const m of marcas) for (const id of indice.get(m) || []) out.add(id);
  return [...out];
}

// ---------- datas ----------
export function hojeISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function somarMeses(mes, k) { // 'AAAA-MM'
  const [a, m] = mes.split('-').map(Number);
  const x = new Date(a, m - 1 + k, 1);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
}
const fimDoMes = mes => { const [a, m] = mes.split('-').map(Number); return `${mes}-${String(new Date(a, m, 0).getDate()).padStart(2, '0')}`; };
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const nomeMes = (mes, ano = false) => { const [a, m] = mes.split('-').map(Number); return `${MESES[m - 1]}${ano ? `/${String(a).slice(2)}` : ''}`; };
const nomeMesLongo = mes => ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'][Number(mes.slice(5)) - 1];

// Períodos do filtro. comparar = mesmo tamanho logo antes (no mês atual: o mês passado até o mesmo dia).
export const PERIODOS = [
  { id: 'mes', nome: 'Este mês' },
  { id: 'passado', nome: 'Mês passado' },
  { id: '3m', nome: '3 meses' },
  { id: '12m', nome: '12 meses' },
];
export function periodo(id, hoje = hojeISO()) {
  const mes = hoje.slice(0, 7), dia = Number(hoje.slice(8));
  const diaNoMes = (m, d) => { const f = fimDoMes(m); return `${m}-${String(Math.min(d, Number(f.slice(8)))).padStart(2, '0')}`; };
  if (id === 'passado') {
    const p = somarMeses(mes, -1), pp = somarMeses(mes, -2);
    return { id, de: `${p}-01`, ate: fimDoMes(p), comp: { de: `${pp}-01`, ate: fimDoMes(pp) }, rotulo: nomeMesLongo(p), rotuloComp: nomeMesLongo(pp) };
  }
  if (id === '3m' || id === '12m') {
    const k = id === '3m' ? 3 : 12;
    const ini = somarMeses(mes, -(k - 1));
    return { id, de: `${ini}-01`, ate: hoje, comp: { de: `${somarMeses(ini, -k)}-01`, ate: diaNoMes(somarMeses(mes, -k), dia) }, rotulo: `últimos ${k} meses`, rotuloComp: `os ${k} meses antes` };
  }
  const p = somarMeses(mes, -1);
  return { id: 'mes', de: `${mes}-01`, ate: hoje, comp: { de: `${p}-01`, ate: diaNoMes(p, dia) }, rotulo: nomeMesLongo(mes), rotuloComp: `${nomeMesLongo(p)} até o dia ${dia}` };
}
export const noPeriodo = (vendas, de, ate) => vendas.filter(v => v.data >= de && v.data <= ate);

// ---------- números ----------
export function resumo(vendas) {
  const valor = vendas.reduce((s, v) => s + v.valor, 0);
  const porCanal = Object.fromEntries(CANAIS.map(c => {
    const vs = vendas.filter(v => v.canal === c.id);
    const val = vs.reduce((s, v) => s + v.valor, 0);
    const comLiq = vs.filter(v => v.liquido != null);
    return [c.id, { valor: val, pedidos: vs.length, ticket: vs.length ? val / vs.length : 0, liquido: comLiq.length === vs.length && vs.length ? comLiq.reduce((s, v) => s + v.liquido, 0) : null }];
  }));
  return { valor, pedidos: vendas.length, ticket: vendas.length ? valor / vendas.length : 0, porCanal };
}
export const variacao = (agora, antes) => (antes > 0 ? (agora - antes) / antes : null);

export function porMes(vendas, meses) {
  return meses.map(mes => {
    const vs = vendas.filter(v => v.mes === mes);
    return { mes, total: vs.reduce((s, v) => s + v.valor, 0), pedidos: vs.length,
      ...Object.fromEntries(CANAIS.map(c => [c.id, vs.filter(v => v.canal === c.id).reduce((s, v) => s + v.valor, 0)])) };
  });
}
export const ultimosMeses = (hoje = hojeISO(), k = 12) => Array.from({ length: k }, (_, i) => somarMeses(hoje.slice(0, 7), i - (k - 1)));

export function porDia(vendas, de, ate) {
  const dias = [];
  for (let d = new Date(`${de}T12:00:00`); hojeISO(d) <= ate; d.setDate(d.getDate() + 1)) dias.push(hojeISO(d));
  return dias.map(dia => {
    const vs = vendas.filter(v => v.data === dia);
    return { dia, total: vs.reduce((s, v) => s + v.valor, 0), ...Object.fromEntries(CANAIS.map(c => [c.id, vs.filter(v => v.canal === c.id).reduce((s, v) => s + v.valor, 0)])) };
  });
}

// Produtos: junta pelo nome (sem diferença de maiúsculas e espaços)
export function produtos(vendas) {
  const mapa = new Map();
  for (const v of vendas) for (const i of v.itens) {
    const chave = i.nome.trim().toLowerCase().replace(/\s+/g, ' ');
    const p = mapa.get(chave) || { nome: i.nome.trim(), qtd: 0, valor: 0, canais: new Set() };
    p.qtd += i.qtd; p.valor += i.valor; p.canais.add(v.canal);
    mapa.set(chave, p);
  }
  return [...mapa.values()].map(p => ({ ...p, canais: [...p.canais] })).sort((a, b) => b.valor - a.valor || b.qtd - a.qtd);
}

export const FORMAS = { credit_card: 'Cartão de crédito', debit_card: 'Cartão de débito', pix: 'Pix', boleto: 'Boleto', ticket: 'Boleto', bank_transfer: 'Pix', account_money: 'Saldo Mercado Pago', checkout: 'Checkout', misto: 'Mais de uma forma',
  d_sicredi: 'Pix no Sicredi', d_itau: 'Itaú do sócio', d_dinheiro: 'Dinheiro', d_outra: 'Outra conta' };
// Nome da forma de pagamento; venda paga em partes mostra as formas juntas (ex.: "Saldo Mercado Pago + Cartão de crédito").
export function nomeForma(v) {
  if (v?.partes?.length) return [...new Set(v.partes.map(x => FORMAS[x.forma] || 'Outras'))].join(' + ');
  return FORMAS[v?.forma] || 'Outras';
}
export function formas(vendas) {
  const m = {};
  for (const v of vendas) {
    if (v.partes?.length) for (const x of v.partes) { const f = FORMAS[x.forma] || 'Outras'; m[f] = (m[f] || 0) + x.valor; }
    else { const f = FORMAS[v.forma] || 'Outras'; m[f] = (m[f] || 0) + v.valor; }
  }
  return Object.entries(m).map(([nome, valor]) => ({ nome, valor })).sort((a, b) => b.valor - a.valor);
}

// Clientes: só vendas com cliente da Betalabs (loja do site e Clube) têm cliente identificado.
// Recorrente no período = já tinha comprado antes do período. Novo = primeira compra no período.
export function clientes(vendas, de, ate) {
  const comCliente = vendas.filter(v => v.cliente);
  const primeira = new Map(), info = new Map();
  for (const v of comCliente) {
    const id = v.cliente.id;
    if (!primeira.has(id) || v.data < primeira.get(id)) primeira.set(id, v.data);
    const c = info.get(id) || { id, nome: v.cliente.nome, pedidos: 0, valor: 0, ultima: '', clube: false };
    c.pedidos++; c.valor += v.valor; if (v.data > c.ultima) c.ultima = v.data; if (v.canal === 'clube') c.clube = true;
    info.set(id, c);
  }
  const doPeriodo = new Set(comCliente.filter(v => v.data >= de && v.data <= ate).map(v => v.cliente.id));
  const novos = [...doPeriodo].filter(id => primeira.get(id) >= de).length;
  const voltaram = doPeriodo.size - novos;
  const variasVezes = [...info.values()].filter(c => c.pedidos > 1).length;
  return {
    ativos: doPeriodo.size, novos, voltaram,
    recompra: info.size ? variasVezes / info.size : 0, total: info.size,
    ranking: [...info.values()].sort((a, b) => b.valor - a.valor),
    primeira,
  };
}
export function clientesPorMes(vendas, meses) {
  const c = clientes(vendas, '0000-00-00', '9999-12-31');
  return meses.map(mes => {
    const ids = new Set(vendas.filter(v => v.cliente && v.mes === mes).map(v => v.cliente.id));
    const novos = [...ids].filter(id => c.primeira.get(id).slice(0, 7) === mes).length;
    return { mes, novos, voltaram: ids.size - novos };
  });
}

// Primeiro mês com dados (para avisar que "novo" no começo da série inclui quem já era cliente antes)
export const primeiroMes = vendas => vendas.length ? vendas[0].mes : null;
