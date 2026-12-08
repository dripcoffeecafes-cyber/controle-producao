// Integrações do fluxo de caixa com as outras frentes do sistema (funções puras, sem tela e sem Firebase).
//
// 1) Venda direta (tela Venda direta) vira lançamento de entrada na conta onde o dinheiro caiu, uma vez só.
//    A Produção é um controle à parte (dono, 08/12/2026): pedido pago ou não pago não entra no fluxo.
//    Cada lançamento leva a chave "int|<origem>", então nunca entra duas vezes. Se o fluxo já tem a mesma entrada
//    lançada à mão (mesma conta, mesmo valor, até 3 dias), liga a ela em vez de criar outra. Se há um previsto
//    parecido lançado à mão, não cria nada e avisa em Pendentes (baixa em previsto é decisão do dono).
//    Lançamento já conciliado com o extrato do banco não muda mais.
// 2) Assinaturas do Clube direto da Betalabs (assinatura por assinatura): ver assinaturasBetalabs().
// 3) Pedidos da Betalabs que não são de assinatura (venda avulsa do site, drip personalizado, kit, pedido com nota emitida
//    pela Betalabs): ver desejadosPedidosBetalabs(). Dono, 08/12/2026: "tudo que a gente fizer na Beta Labs ali conta";
//    o dinheiro cai na Pagar.me se for cartão ou boleto, ou no Sicredi se for Pix, um pouco menor por causa da taxa.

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

// Desejado: lista de { k (origem), doc } a partir das vendas diretas e de quem as lançou.
// desde: vendas recebidas antes desse dia já estão no fluxo pelo histórico (extratos e painel antigo) e ficam de fora,
// menos as lançadas pela tela única de lançamento (noFluxo: true), que entram em qualquer data.
export const INTEGRA_DESDE = '2026-12-07';
export function desejadosVendas({ diretas = [], hoje, desde = INTEGRA_DESDE }) {
  const out = [];
  for (const v of diretas) {
    // lançada pela tela única de lançamento (noFluxo): entra no fluxo em qualquer data
    const conta = CONTA_FLUXO[v.conta]; if (!conta || !v.data || !(v.valor > 0) || (v.data < desde && !v.noFluxo)) continue;
    // quem pagou, como foi digitado na venda (só texto do fluxo; o cadastro de clientes vem só da Betalabs)
    const quem = v.nomeInformado || v.cliente?.nome || '';
    out.push({ k: v.id, doc: {
      tipo: 'entrada', categoria: 'vendas-avulsas', conta, valor: Math.round(v.valor * 100) / 100, data: v.data,
      status: v.data <= hoje ? 'realizado' : 'previsto', forma: FORMA_DA_CONTA[v.conta] || 'outro',
      ...(quem ? { contraparte: quem } : {}),
      descricao: 'Venda direta' + (quem ? `: ${quem}` : '') + (linha1(v.descricao) ? ` (${linha1(v.descricao)})` : ''),
      origem: 'integracao', fonte: 'venda-direta',
      obs: `Entrou sozinho pela venda lançada (aparece também em Vendas), recebido em ${NOME_CONTA_VD[v.conta] || v.conta}${v.empresa ? `, ${v.empresa}` : ''}.`,
    } });
  }
  return out;
}

// ---------- Pedidos da Betalabs (fora as assinaturas) ----------
// Cada pedido vira um a receber pelo valor bruto, na conta onde o dinheiro cai, uma vez só (chave int|bl-<pedido>).
// Cartão passa pela Pagar.me, que cria o recebível na hora da compra: esse recebível já é o a receber do pedido (entra sozinho
// pelo coletor, bruto e taxa em lançamentos próprios), então aqui não cria nada. Boleto também cai na Pagar.me, mas o
// recebível só existe depois que o cliente paga (dono, 08/12/2026: "tem cobrança via boleto também e processa no pagar.me"):
// vira previsto na Pagar.me pelo bruto, e quando o boleto é liquidado o coletor liga a ele (pela transação ou, sem ela, pelo
// valor) em vez de criar outra entrada; a taxa da Pagar.me sai no lançamento de taxas do dia. Pix e os demais (pagamento
// na entrega, depósito, pedido manual) caem no Sicredi: vira previsto no Sicredi e só passa a realizado quando o extrato
// mostra o dinheiro (conciliação na importação, ou Recebido > "É este"). Pedido de assinatura fica com as assinaturas (motor).
// O "pago" da Betalabs não decide nada: em pedido manual a loja quase nunca marca pago, e quem confirma é o extrato.
// Pedido negado ou cancelado não entra; se sair da Betalabs ou for cancelado depois, o previsto criado aqui sai.
export const BL_PEDIDOS_DESDE = '2026-12-01'; // os anteriores já estão no fluxo pelos extratos e pelo painel antigo
const NEGADO = /negad|cancel|reembols|estorn|devolv/i;
const CARTAO = t => /credit|cr[eé]dito|card|cart/i.test(String(t || ''));
const BOLETO = t => /slip|boleto/i.test(String(t || ''));
export function desejadosPedidosBetalabs({ pedidos = [], desde = BL_PEDIDOS_DESDE }) {
  const out = [], vistos = new Set();
  for (const p of pedidos) {
    if (!p?.id || vistos.has(String(p.id))) continue; vistos.add(String(p.id));
    if (p.assinatura || (p.assinaturas || []).length) continue;           // assinatura: fica com o motor
    if (!p.data || p.data < desde || NEGADO.test(p.status || '')) continue;
    const forma = `${p.formaTipo || ''} ${p.pagamento || ''}`;
    if (CARTAO(forma)) continue;                                          // cartão: o recebível da Pagar.me já é o a receber
    const boleto = BOLETO(forma);
    const valor = Math.round(Number(p.total || 0) * 100) / 100; if (!(valor > 0)) continue;
    const quem = p.cliente?.nome ? String(p.cliente.nome).trim() : '';
    const itens = (p.itens || []).map(i => `${i.qtd || 1}x ${i.nome || 'item ' + (i.produto || '')}`.trim()).join(', ');
    const manual = !p.canal; // pedido lançado à mão na Betalabs (nota, kit, B2B); com canal = loja do site
    out.push({ k: `bl-${p.id}`, doc: {
      tipo: 'entrada', categoria: manual ? 'vendas-b2b' : 'vendas-avulsas', conta: boleto ? 'pagarme' : 'sicredi', valor,
      data: p.pagoEm && p.pagoEm >= p.data ? p.pagoEm : p.data, status: 'previsto', forma: boleto ? 'boleto' : 'pix',
      ...(boleto && p.transacao ? { transacao: String(p.transacao) } : {}),
      ...(quem ? { contraparte: quem } : {}),
      descricao: `Pedido ${p.id} da Betalabs` + (quem ? `: ${quem}` : ''),
      origem: 'integracao', fonte: 'betalabs-pedido', pedidoBetalabs: String(p.id),
      obs: `Entrou sozinho pelo pedido ${p.id} da Betalabs (${dm(p.data)}, ${p.formaTipo || p.pagamento || 'sem forma'}, ${manual ? 'lançado à mão' : 'loja do site'})`
        + (itens ? `: ${linha1(itens)}` : '') + (boleto ? '. Boleto: fica previsto na Pagar.me até o boleto ser pago; a taxa sai em lançamento próprio.' : '. Fica previsto até o extrato do Sicredi mostrar o dinheiro; a taxa sai em lançamento próprio.'),
    } });
  }
  return out;
}

// Compara o desejado com o banco e devolve { itens: [{id, antes, depois}], analisar: [texto] }.
// Só cria, altera ou apaga lançamentos que esta integração criou (chave int|...); nos lançados à mão, só acrescenta a chave.
export function planoIntegracao(desejados, docs, { hoje, agora, fontes = null, taxaSafe2Pay = 0 }) {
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
      if (doc.fonte === 'betalabs-pedido' && a.status === 'realizado') continue; // recebido (baixa do dono): não volta a previsto
      const novo = { ...a, ...doc, chaves: a.chaves, criadoEm: a.criadoEm };
      const campos = ['tipo', 'categoria', 'conta', 'valor', 'data', 'status', 'contraparte', 'descricao'];
      if (campos.every(c => igual(a[c], novo[c]))) continue;
      itens.push({ id: id0, antes: a, depois: { ...novo, alteradoEm: agora } });
      continue;
    }
    // pedido da Betalabs cujo dinheiro já entrou no Sicredi antes de o app criar o a receber: liga a esse crédito
    if (doc.fonte === 'betalabs-pedido') {
      const livre = ([id, d]) => d && !usados.has(id) && !nosso(d) && d.tipo === 'entrada' && d.status === 'realizado' && d.conta === doc.conta
        && !d.ligadoA && !d.orcamentoDe && !(d.chaves || []).some(c => c.startsWith('int|')) && dias(d.data, doc.data) >= -3; // o Pix pode cair muitos dias depois do pedido (dono, 08/12/2026): sem limite depois
      // boleto já liquidado na Pagar.me: liga pela transação do pedido, mesmo que o coletor tenha posto como assinatura por boleto
      const pelaTx = doc.transacao ? [...docs].filter(([id, d]) => d && !usados.has(id) && !nosso(d) && d.tipo === 'entrada' && d.conta === doc.conta
        && (d.chaves || []).some(c => c.startsWith(`pg|${doc.transacao}|`)) && !(d.chaves || []).some(c => c.startsWith('int|'))) : [];
      if (pelaTx.length === 1) {
        const [id, d] = pelaTx[0]; usados.add(id); const { orcamentoDe, ...resto } = d;
        itens.push({ id, antes: d, depois: { ...resto, categoria: doc.categoria, contraparte: doc.contraparte || d.contraparte, descricao: doc.descricao, pedidoBetalabs: doc.pedidoBetalabs,
          chaves: [...(d.chaves || []), CHAVE(k)], alteradoEm: agora, obs: `${d.obs ? d.obs + ' ' : ''}É o boleto do pedido ${doc.pedidoBetalabs} da Betalabs.` } });
        continue;
      }
      const igualV = [...docs].filter(x => livre(x) && cent(x[1].valor) === cent(doc.valor));
      if (igualV.length === 1) { const [id, d] = igualV[0]; usados.add(id); itens.push({ id, antes: d, depois: { ...d, chaves: [...(d.chaves || []), CHAVE(k)], alteradoEm: agora } }); continue; }
      // repasse da Safe2Pay (Pix pago pela loja): chega com a taxa descontada; um só crédito que fecha com este pedido.
      // A taxa real varia (08/12/2026: R$ 3,88 em R$ 138, 2,81%, e config/regras.importacao.taxaSafe2Pay diz 1,58%), então
      // aceita de 0 a 4% (ou até R$ 4 em pedido pequeno) abaixo do valor do pedido, desde que só um crédito sirva.
      {
        const v = cent(doc.valor), maxTaxa = Math.max(Math.round(v * 0.04), 400, Math.round(v * (taxaSafe2Pay || 0)) + 1);
        const s2p = [...docs].filter(x => livre(x) && /safe2pay/i.test(`${x[1].contraparte || ''} ${x[1].descricao || ''} ${x[1].obs || ''}`) && cent(x[1].valor) < v && v - cent(x[1].valor) <= maxTaxa);
        if (s2p.length === 1) {
          const [id, d] = s2p[0], taxa = cent(doc.valor) - cent(d.valor); usados.add(id);
          itens.push({ id, antes: d, depois: { ...d, categoria: doc.categoria, contraparte: doc.contraparte || d.contraparte, descricao: doc.descricao, valor: doc.valor,
            chaves: [...(d.chaves || []), CHAVE(k)], pedidoBetalabs: doc.pedidoBetalabs, alteradoEm: agora,
            obs: `${d.obs ? d.obs + ' ' : ''}É o pedido ${doc.pedidoBetalabs} da Betalabs: valor bruto R$ ${(doc.valor).toFixed(2).replace('.', ',')}; a taxa da Safe2Pay (R$ ${(taxa / 100).toFixed(2).replace('.', ',')}) está em lançamento próprio.` } });
          if (taxa > 0) {
            const tid = `${id}-taxa`;
            if (!docs.has(tid)) itens.push({ id: tid, antes: null, depois: { tipo: 'saida', categoria: 'taxas-pagamento', conta: d.conta, valor: taxa / 100, data: d.data, status: 'realizado', forma: 'outro',
              contraparte: 'Safe2Pay', descricao: `Taxa Safe2Pay do pedido ${doc.pedidoBetalabs} da Betalabs`, origem: 'integracao', fonte: 'betalabs-pedido', chaves: [CHAVE(k + '|taxa')],
              obs: 'Diferença entre o valor do pedido na Betalabs e o que a Safe2Pay creditou no Sicredi.', criadoEm: agora } });
          }
          continue;
        }
      }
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
    // venda com data por vir que já está prevista à mão (mesmo valor, até 15 dias, qualquer conta): liga a ela, não cria outra
    if (doc.status === 'previsto') {
      const mao = [...docs].filter(([id, d]) => d && !usados.has(id) && !nosso(d) && d.tipo === 'entrada' && d.status === 'previsto' && d.orcamento == null
        && cent(d.valor) === cent(doc.valor) && Math.abs(dias(d.data, doc.data)) <= 15 && !(d.chaves || []).some(c => c.startsWith('int|')));
      if (mao.length === 1) { usados.add(mao[0][0]); itens.push({ id: mao[0][0], antes: mao[0][1], depois: { ...mao[0][1], chaves: [...(mao[0][1].chaves || []), CHAVE(k)], alteradoEm: agora } }); continue; }
    }
    if (prev.length === 1 && doc.status === 'realizado') {
      usados.add(prev[0][0]);
      analisar.push(`${doc.descricao} (${dm(doc.data)}, R$ ${String(doc.valor.toFixed(2)).replace('.', ',')}) entrou pela Venda direta. O previsto "${prev[0][1].descricao}" de ${dm(prev[0][1].data)} parece ser a mesma venda: se for, dê baixa nele; o app não lançou de novo.`);
      continue;
    }
    const id = `int-${k}`.replace(/[^\w-]/g, '_');
    if (docs.has(id)) continue;
    itens.push({ id, antes: null, depois: { ...doc, chaves: [CHAVE(k)], criadoEm: agora } });
  }
  // origem que sumiu (venda apagada): o lançamento criado por aqui sai, se ainda não foi conciliado
  for (const [k, id] of porChave) {
    if (vistos.has(k) || /\|taxa$/.test(k)) continue;
    if (fontes && !fontes(k)) continue; // fonte que não foi lida nesta rodada: não apaga nada
    const a = docs.get(id);
    if (!nosso(a)) continue;
    if (conciliado(a) || a.fixo === true) { analisar.push(`${a.descricao} (${dm(a.data)}) saiu da Venda direta, mas já está conciliado com o extrato: confira.`); continue; }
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
