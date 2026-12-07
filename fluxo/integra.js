// Integrações do fluxo de caixa com as outras frentes do sistema (funções puras, sem tela e sem Firebase).
//
// 1) Vendas que já existem no sistema viram lançamentos sozinhas, uma vez só:
//    - venda direta (tela Venda direta) e pedido da Produção marcado como Pago com a conta onde o dinheiro caiu:
//      lançamento de entrada na conta (realizado no dia do pagamento);
//    - pedido da Produção ainda não pago: entrada prevista com o que falta receber, no prazo do pedido;
//      quando o pedido é pago, o previsto sai e entra o realizado; pago pela loja ou pelo Mercado Livre, o previsto
//      só sai (o dinheiro chega pelo Pagar.me ou pelo Mercado Pago, que já entram sozinhos).
//    Cada lançamento leva a chave "int|<origem>", então nunca entra duas vezes. Se o fluxo já tem a mesma entrada
//    lançada à mão (mesma conta, mesmo valor, até 3 dias), liga a ela em vez de criar outra. Se há um previsto
//    parecido lançado à mão, não cria nada e avisa em Pendentes (baixa em previsto é decisão do dono).
//    Lançamento já conciliado com o extrato do banco não muda mais.
// 2) Assinaturas do Clube direto da Betalabs (assinatura por assinatura): ver assinaturasBetalabs().

export const CONTA_FLUXO = { sicredi: 'sicredi', itau: 'carteira', dinheiro: 'carteira', outra: 'carteira' };
const FORMA_DA_CONTA = { sicredi: 'pix', itau: 'transferencia', dinheiro: 'dinheiro', outra: 'outro' };
const NOME_CONTA_VD = { sicredi: 'Pix no Sicredi', itau: 'Itaú do sócio', dinheiro: 'dinheiro', outra: 'outra conta' };
const cent = v => Math.round(Number(v || 0) * 100);
const dias = (a, b) => Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 864e5);
const dm = d => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');
const linha1 = t => { const l = String(t || '').split('\n').map(x => x.trim()).find(Boolean) || ''; return l.length > 70 ? `${l.slice(0, 67)}...` : l; };
const CHAVE = k => `int|${k}`;
const conciliado = d => !!(d?.extrato?.id) || (d?.chaves || []).some(k => /^ofx\|/.test(k));
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Desejado: lista de { k (origem), doc } a partir das vendas diretas, dos pedidos e de quem os lançou.
// desde: vendas recebidas antes desse dia já estão no fluxo pelo histórico (extratos e painel antigo) e ficam de fora,
// menos as lançadas pela tela única de lançamento (noFluxo: true), que entram em qualquer data.
export const INTEGRA_DESDE = '2026-12-07';
export function desejadosVendas({ diretas = [], pedidos = [], hoje, desde = INTEGRA_DESDE }) {
  const out = [];
  for (const v of diretas) {
    // lançada pela tela única de lançamento (noFluxo): entra no fluxo em qualquer data
    const conta = CONTA_FLUXO[v.conta]; if (!conta || !v.data || !(v.valor > 0) || (v.data < desde && !v.noFluxo)) continue;
    const pedido = v.origem === 'pedido';
    // quem pagou, como foi digitado na venda (só texto do fluxo; o cadastro de clientes vem só da Betalabs)
    const quem = v.nomeInformado || v.cliente?.nome || '';
    out.push({ k: v.id, doc: {
      tipo: 'entrada', categoria: pedido ? 'vendas-b2b' : 'vendas-avulsas', conta, valor: Math.round(v.valor * 100) / 100, data: v.data,
      status: v.data <= hoje ? 'realizado' : 'previsto', forma: FORMA_DA_CONTA[v.conta] || 'outro',
      ...(quem ? { contraparte: quem } : {}),
      descricao: (pedido ? 'Pedido pago' : 'Venda direta') + (quem ? `: ${quem}` : '') + (linha1(v.descricao) && !pedido ? ` (${linha1(v.descricao)})` : ''),
      origem: 'integracao', fonte: pedido ? 'producao' : 'venda-direta',
      obs: `Entrou sozinho pela ${pedido ? 'Produção (pedido marcado como Pago)' : 'venda lançada (aparece também em Vendas)'}, recebido em ${NOME_CONTA_VD[v.conta] || v.conta}${v.empresa ? `, ${v.empresa}` : ''}.`,
    } });
  }
  for (const p of pedidos) {
    if (p.status === 'cancelado' || p.pagamento === 'pago') continue;
    const falta = Math.max(0, (Number(p.valor) || 0) - (p.pagamento === 'parcial' ? Number(p.valorPago) || 0 : 0));
    // data: o prazo de entrega do pedido (é quando se espera receber); sem prazo, o dia em que foi cadastrado
    const data = /^\d{4}-\d{2}-\d{2}$/.test(p.prazo || '') ? p.prazo : String(p.criadoEm || '').slice(0, 10) || hoje;
    if (!(falta > 0)) continue;
    out.push({ k: `pr-${p.id}`, doc: {
      tipo: 'entrada', categoria: 'vendas-b2b', conta: 'sicredi', valor: Math.round(falta * 100) / 100, data, status: 'previsto', forma: 'pix',
      ...(p.cliente ? { contraparte: String(p.cliente) } : {}),
      descricao: `A receber: pedido ${p.cliente ? String(p.cliente) : ''}`.trim(),
      origem: 'integracao', fonte: 'producao',
      obs: `Entrou sozinho pela Produção: pedido ${p.pagamento === 'parcial' ? 'com pagamento parcial' : 'ainda não pago'}, ${p.prazo ? 'data do prazo de entrega' : 'sem prazo, data do cadastro'}. Quando o pedido for marcado como Pago, este previsto sai e entra o recebimento na conta escolhida.`,
    } });
  }
  return out;
}

// Compara o desejado com o banco e devolve { itens: [{id, antes, depois}], analisar: [texto] }.
// Só cria, altera ou apaga lançamentos que esta integração criou (chave int|...); nos lançados à mão, só acrescenta a chave.
export function planoIntegracao(desejados, docs, { hoje, agora, fontes = null }) {
  const porChave = new Map();
  for (const [id, d] of docs) for (const k of d?.chaves || []) if (k.startsWith('int|')) porChave.set(k.slice(4), id);
  const itens = [], analisar = [], usados = new Set(), vistos = new Set();
  const nosso = d => d && d.origem === 'integracao';
  for (const { k, doc } of desejados) {
    vistos.add(k);
    const id0 = porChave.get(k);
    if (id0) {
      const a = docs.get(id0);
      if (!a || !nosso(a) || conciliado(a) || a.fixo === true) continue; // lançado à mão ou já conciliado: não mexe
      const novo = { ...a, ...doc, chaves: a.chaves, criadoEm: a.criadoEm };
      const campos = ['tipo', 'categoria', 'conta', 'valor', 'data', 'status', 'contraparte', 'descricao'];
      if (campos.every(c => igual(a[c], novo[c]))) continue;
      itens.push({ id: id0, antes: a, depois: { ...novo, alteradoEm: agora } });
      continue;
    }
    // mesma entrada já lançada à mão (realizado: mesma conta e valor, até 3 dias): liga a ela
    if (doc.status === 'realizado') {
      const mao = [...docs].find(([id, d]) => d && !usados.has(id) && !nosso(d) && d.tipo === 'entrada' && d.status === 'realizado' && d.conta === doc.conta
        && cent(d.valor) === cent(doc.valor) && Math.abs(dias(d.data, doc.data)) <= 3 && !(d.chaves || []).some(c => c.startsWith('int|')));
      if (mao) { usados.add(mao[0]); itens.push({ id: mao[0], antes: mao[1], depois: { ...mao[1], chaves: [...(mao[1].chaves || []), CHAVE(k)], alteradoEm: agora } }); continue; }
    }
    // previsto parecido lançado à mão: não cria nada, avisa (dar baixa é do dono)
    const prev = [...docs].filter(([id, d]) => d && !usados.has(id) && !nosso(d) && d.tipo === 'entrada' && d.status === 'previsto' && d.orcamento == null
      && d.conta === doc.conta && cent(d.valor) === cent(doc.valor) && Math.abs(dias(d.data, doc.data)) <= 10);
    // a receber de pedido que já está previsto à mão (mesmo valor, até 15 dias, qualquer conta): liga a ele, não cria outro
    if (doc.status === 'previsto') {
      const mao = [...docs].filter(([id, d]) => d && !usados.has(id) && !nosso(d) && d.tipo === 'entrada' && d.status === 'previsto' && d.orcamento == null
        && cent(d.valor) === cent(doc.valor) && Math.abs(dias(d.data, doc.data)) <= 15 && !(d.chaves || []).some(c => c.startsWith('int|')));
      if (mao.length === 1) { usados.add(mao[0][0]); itens.push({ id: mao[0][0], antes: mao[0][1], depois: { ...mao[0][1], chaves: [...(mao[0][1].chaves || []), CHAVE(k)], alteradoEm: agora } }); continue; }
    }
    if (prev.length === 1 && doc.status === 'realizado') {
      usados.add(prev[0][0]);
      analisar.push(`${doc.descricao} (${dm(doc.data)}, R$ ${String(doc.valor.toFixed(2)).replace('.', ',')}) entrou pela ${doc.fonte === 'producao' ? 'Produção' : 'Venda direta'}. O previsto "${prev[0][1].descricao}" de ${dm(prev[0][1].data)} parece ser a mesma venda: se for, dê baixa nele; o app não lançou de novo.`);
      continue;
    }
    const id = `int-${k}`.replace(/[^\w-]/g, '_');
    if (docs.has(id)) continue;
    itens.push({ id, antes: null, depois: { ...doc, chaves: [CHAVE(k)], criadoEm: agora } });
  }
  // origem que sumiu (venda apagada, pedido pago ou cancelado): o lançamento criado por aqui sai, se ainda não foi conciliado
  for (const [k, id] of porChave) {
    if (vistos.has(k)) continue;
    if (fontes && !fontes(k)) continue; // fonte que não foi lida nesta rodada: não apaga nada
    const a = docs.get(id);
    if (!nosso(a)) continue;
    if (conciliado(a) || a.fixo === true) { analisar.push(`${a.descricao} (${dm(a.data)}) saiu da ${a.fonte === 'producao' ? 'Produção' : 'Venda direta'}, mas já está conciliado com o extrato: confira.`); continue; }
    itens.push({ id, antes: a, depois: null });
  }
  return { itens, analisar };
}

// ---------- Assinaturas do Clube direto da Betalabs ----------
// Cada assinatura ativa vira receita prevista todo mês, com o valor da última cobrança dela na Betalabs (total do pedido,
// já com frete e desconto) e a forma de pagamento desse pedido. Pausada, em atraso, inativa ou encerrada: fica fora,
// e volta sozinha quando a Betalabs disser que está ativa. Prazo do plano (ciclos contratados sem renovação): para no fim.
// Gramas de café por assinatura (para o orçamento do café): tabela config/planos.gramasCafe pelo nome do plano; se o nome
// não está na tabela, pelo nome: 250 g por café ou pacote, mais 100 g quando leva Drip Coffee (é a regra que a tabela segue).
export function gramasDoPlano(nome, tabela = {}) {
  if (tabela[nome] != null) return Number(tabela[nome]);
  const t = String(nome || '').toLowerCase();
  const n = Number((t.match(/(\d+)\s*(caf[eé]s?|pacotes?)/) || [])[1] || (/\b1?\s*caf[eé]\b/.test(t) ? 1 : 0));
  if (!n) return null;
  return n * 250 + (/drip/.test(t) ? 100 : 0);
}
const FORMA_BL = t => {
  const s = String(t || '').toLowerCase();
  if (/credit|cr[eé]dito|card|cart/.test(s)) return 'cartao';
  if (/slip|boleto/.test(s)) return 'boleto';
  if (/pix/.test(s)) return 'pix';
  if (/dep[oó]sito|transfer/.test(s)) return 'deposito';
  if (/dinheiro|cash/.test(s)) return 'dinheiro';
  return s ? 'outro' : '';
};
// subs: vendas/assinaturas_betalabs_pN; pedidos: pedidos da Betalabs (com o campo assinatura). Devolve a lista usada pelas
// regras: [{ id, cliente, plano, forma, valorC, gramas, ultimo, ate }] e avisos.
export function assinaturasBetalabs(subs = [], pedidos = [], tabelaGramas = {}) {
  const ultimo = new Map();
  for (const p of pedidos) {
    const a = p?.assinatura; if (!a?.id || !p.data) continue;
    const st = String(p.status || '').toLowerCase();
    if (/negad|cancel|reembols|estorn/.test(st)) continue;
    const u = ultimo.get(a.id);
    if (!u || p.data > u.data) ultimo.set(a.id, p);
  }
  const lista = [], avisos = [];
  for (const s of subs) {
    if (!s || !['active', 'processing'].includes(s.status)) continue;
    const p = ultimo.get(String(s.id));
    const nome = s.plano?.nome || '';
    const valor = p ? Number(p.total) : null;
    const g = gramasDoPlano(nome, tabelaGramas);
    if (g == null) avisos.push(`Assinatura do plano "${nome}" sem gramas de café conhecidas: o orçamento do café não conta ela.`);
    if (!(valor > 0)) { avisos.push(`Assinatura ${s.id} (${nome}) sem cobrança na Betalabs nos últimos meses: fica fora da receita prevista até a primeira cobrança.`); continue; }
    // prazo: ciclos contratados sem renovação automática terminam no último ciclo
    let ate = '';
    if (s.ciclos && s.renovaSozinha === false && s.cicloAtual && p?.data) {
      const faltam = Math.max(0, s.ciclos - s.cicloAtual);
      const [y, m] = p.data.slice(0, 7).split('-').map(Number), d = new Date(y, m - 1 + faltam, 1);
      ate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }
    lista.push({ id: String(s.id), cliente: s.cliente?.nome || '', plano: nome, forma: FORMA_BL(p.formaTipo || p.pagamento) || 'outro', valorC: cent(valor), gramas: g || 0, ultimo: p.data, ate });
  }
  return { lista, avisos };
}
