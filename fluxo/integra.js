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

import { pedidoManual, linkDoPedidoManual, diretaDoPedido } from '../vendas-modelo.js';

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
// Conta conferida pelo arquivo do banco (OFX): a venda que cai nela fica a receber até o extrato mostrar o dinheiro, mesmo
// com data de hoje ou de antes (Adriano, 18/12/2026: "o lançamento virá realizado somente após conferência pelo arquivo, até
// lá ela fica como prevista"). Caso: venda direta de R$ 1.100 (Leonardo Casal, Pix no Sicredi, data 18/12) virou realizado
// sozinha às 6h44 e a conferência do Sicredi deu R$ 1.100 de diferença. Quem passa a realizado é a importação do OFX
// (conciliação: mesmo valor, até 10 dias); se o extrato já foi importado antes de a venda ser lançada, liga ao crédito do extrato.
// Dinheiro, Itaú do sócio e outra conta (carteira) não têm arquivo: seguem realizado na data.
export const CONTAS_POR_ARQUIVO = new Set(['sicredi']);
export function desejadosVendas({ diretas = [], hoje, desde = INTEGRA_DESDE }) {
  const out = [];
  for (const v of diretas) {
    // lançada pela tela única de lançamento (noFluxo): entra no fluxo em qualquer data
    const conta = CONTA_FLUXO[v.conta]; if (!conta || !v.data || !(v.valor > 0) || (v.data < desde && !v.noFluxo)) continue;
    // quem pagou, como foi digitado na venda (só texto do fluxo; o cadastro de clientes vem só da Betalabs)
    const quem = v.nomeInformado || v.cliente?.nome || '';
    out.push({ k: v.id, doc: {
      tipo: 'entrada', categoria: 'vendas-avulsas', conta, valor: Math.round(v.valor * 100) / 100, data: v.data,
      status: v.data <= hoje && !CONTAS_POR_ARQUIVO.has(conta) ? 'realizado' : 'previsto', forma: FORMA_DA_CONTA[v.conta] || 'outro',
      ...(quem ? { contraparte: quem } : {}),
      descricao: 'Venda direta' + (quem ? `: ${quem}` : '') + (linha1(v.descricao) ? ` (${linha1(v.descricao)})` : ''),
      origem: 'integracao', fonte: 'venda-direta',
      obs: `Entrou sozinho pela venda lançada (aparece também em Vendas), recebido em ${NOME_CONTA_VD[v.conta] || v.conta}${v.empresa ? `, ${v.empresa}` : ''}.${CONTAS_POR_ARQUIVO.has(conta) ? ' Fica a receber até o extrato do banco mostrar o dinheiro.' : ''}`,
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
// Pedido lançado à mão (sem canal) pode ser pago por Pix, depósito ou TED no Sicredi ou por link de cartão gerado direto na
// Pagar.me, qualquer que seja a forma escrita no pedido (Adriano, 14/12/2026). Pago pelo link (mesmo cliente e valor, regra
// linkDoPedidoManual em vendas-modelo.js): o recebível da Pagar.me já é o a receber e o previsto no Sicredi sai. Ainda sem
// pagamento: fica previsto no Sicredi, mesmo marcado cartão, até o dinheiro aparecer no extrato ou o link ser pago.
// Pix do site (Adriano, 15/12/2026: "quando o pedido é feito pelo site o pix vai automaticamente pela pagar.me, apenas para
// pedidos cadastrados manualmente no beta labs o pix cai na sicredi"): desde PIX_SITE_PAGARME_DESDE o Pix da loja é cobrado
// pela Pagar.me (antes ia pela Safe2Pay e caía no Sicredi). Pago: o recebível da Pagar.me (liberado no mesmo dia, taxa no
// lançamento de taxas do dia) já é o dinheiro, então aqui não cria nada. Ainda não pago: previsto na Pagar.me até o Pix ser
// pago (sai sozinho quando a Betalabs dá o pedido como negado, o que acontece quando o Pix vence).
// Pedido cadastrado na Betalabs só para emitir a nota de uma venda já lançada no app (venda direta: mesmo valor, mesmo primeiro
// nome, até 5 dias; regra diretaDoPedido em vendas-modelo.js, a mesma de Vendas): o dinheiro já está no lançamento da venda
// direta, então o pedido não vira a receber (Adriano, 17/12/2026: pedido 741 da Gaurama entrava em dobro no saldo).
// Pedido negado ou cancelado não entra; se sair da Betalabs ou for cancelado depois, o previsto criado aqui sai.
export const BL_PEDIDOS_DESDE = '2026-12-01'; // os anteriores já estão no fluxo pelos extratos e pelo painel antigo
// Medido em 15/12/2026 (vendas/pagarme e vendas/betalabs de jul a dez): a 1ª cobrança Pix do site na Pagar.me é de 08/12 (não
// paga, como as de 11 e 14/12); o 1º Pix pago é de 15/12 (R$ 106,20, taxa R$ 0,95, liberado no mesmo dia). O último Pix do site
// pela Safe2Pay é o pedido de 01/12 (repasse de 02/12). Pix do site antes desta data segue a regra antiga (Sicredi).
export const PIX_SITE_PAGARME_DESDE = '2026-12-08';
const PIX_T = t => /pix/i.test(String(t || ''));
const nomes2 = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/\s+/).filter(Boolean);
// Cobrança Pix paga na Pagar.me que é deste pedido da Betalabs: pela transação ou, sem ela, mesmo valor até `maxDias` do pedido
// (e mesmo primeiro nome, quando os dois têm nome). `pagos` = cobranças Pix pagas { id, transacao, valor, data, nome }; cada uma serve a um pedido.
export function pixPagoNaPagarme(p, pagos, usados, maxDias = 3) {
  const livres = (pagos || []).filter(x => x && !usados.has(x.id));
  if (p?.transacao) { const t = livres.find(x => x.transacao && String(x.transacao) === String(p.transacao)); if (t) return t; }
  const v = cent(p?.total), nb = nomes2(p?.cliente?.nome)[0];
  if (!(v > 0) || !p?.data) return null;
  return livres.filter(x => cent(x.valor) === v && Math.abs(dias(x.data, p.data)) <= maxDias && (!nb || !x.nome || nomes2(x.nome)[0] === nb))
    .sort((a, b) => Math.abs(dias(a.data, p.data)) - Math.abs(dias(b.data, p.data)))[0] || null;
}
// cobranças Pix pagas dos pedidos da Pagar.me (vendas/pagarme_AAAA-MM)
export function pixPagosPagarme(pedidosPG = []) {
  const out = [];
  for (const o of pedidosPG || []) for (const c of o?.cobrancas || []) if (c && c.status === 'paid' && PIX_T(c.forma))
    out.push({ id: String(c.id), transacao: c.transacao ? String(c.transacao) : '', valor: Number(c.pago ?? c.valor) || 0, data: c.pagoEm || o.data, nome: o.cliente?.nome || '' });
  return out;
}
const NEGADO = /negad|cancel|reembols|estorn|devolv/i;
const CARTAO = t => /credit|cr[eé]dito|card|cart/i.test(String(t || ''));
const BOLETO = t => /slip|boleto/i.test(String(t || ''));
export function desejadosPedidosBetalabs({ pedidos = [], pagarme = [], diretas = [], desde = BL_PEDIDOS_DESDE }) {
  const out = [], vistos = new Set(), links = new Set(), pixUsados = new Set(), diretasUsadas = new Set();
  const pagos = pagarme.filter(x => x?.status === 'paid' && x.data), pixPg = pixPagosPagarme(pagarme);
  for (const p of pedidos) {
    if (!p?.id || vistos.has(String(p.id))) continue; vistos.add(String(p.id));
    if (p.assinatura || (p.assinaturas || []).length) continue;           // assinatura: fica com o motor
    if (!p.data || p.data < desde || NEGADO.test(p.status || '')) continue;
    const forma = `${p.formaTipo || ''} ${p.pagamento || ''}`;
    const manual = pedidoManual(p) && !p.transacao;
    if (CARTAO(forma) && !manual) continue;                               // cartão: o recebível da Pagar.me já é o a receber
    const boleto = BOLETO(forma);
    const pixPagarme = !manual && !boleto && PIX_T(forma) && p.data >= PIX_SITE_PAGARME_DESDE; // Pix do site: cobrado pela Pagar.me
    if (pixPagarme) { const pg = pixPagoNaPagarme(p, pixPg, pixUsados); if (pg) { pixUsados.add(pg.id); continue; } }
    if (manual && !boleto) {                                              // pago pelo link de cartão da Pagar.me: não é a receber no Sicredi
      const link = pagos.filter(x => !links.has(x.id) && linkDoPedidoManual(p, x))
        .sort((x, y) => Math.abs(Date.parse(x.data) - Date.parse(p.data)) - Math.abs(Date.parse(y.data) - Date.parse(p.data)))[0];
      if (link) { links.add(link.id); continue; }
    }
    const vd = diretaDoPedido(p, diretas, diretasUsadas);                 // já lançado como venda direta: conta uma vez, por ela
    if (vd) { diretasUsadas.add(vd.id); continue; }
    const valor = Math.round(Number(p.total || 0) * 100) / 100; if (!(valor > 0)) continue;
    const quem = p.cliente?.nome ? String(p.cliente.nome).trim() : '';
    const itens = (p.itens || []).map(i => `${i.qtd || 1}x ${i.nome || 'item ' + (i.produto || '')}`.trim()).join(', ');
    out.push({ k: `bl-${p.id}`, doc: {
      tipo: 'entrada', categoria: pedidoManual(p) ? 'vendas-b2b' : 'vendas-avulsas', conta: boleto || pixPagarme ? 'pagarme' : 'sicredi', valor,
      data: p.pagoEm && p.pagoEm >= p.data ? p.pagoEm : p.data, status: 'previsto', forma: boleto ? 'boleto' : 'pix',
      ...(boleto && p.transacao ? { transacao: String(p.transacao) } : {}),
      ...(quem ? { contraparte: quem } : {}),
      descricao: `Pedido ${p.id} da Betalabs` + (quem ? `: ${quem}` : ''),
      origem: 'integracao', fonte: 'betalabs-pedido', pedidoBetalabs: String(p.id),
      obs: `Entrou sozinho pelo pedido ${p.id} da Betalabs (${dm(p.data)}, ${p.formaTipo || p.pagamento || 'sem forma'}, ${pedidoManual(p) ? 'lançado à mão' : 'loja do site'})`
        + (itens ? `: ${linha1(itens)}` : '') + (boleto ? '. Boleto: fica previsto na Pagar.me até o boleto ser pago; a taxa sai em lançamento próprio.'
          : pixPagarme ? '. Pix do site, cobrado pela Pagar.me: fica previsto até o Pix ser pago; pago, o recebível da Pagar.me entra no lugar e a taxa sai no lançamento de taxas do dia.'
          : '. Fica previsto até o extrato do Sicredi mostrar o dinheiro; a taxa sai em lançamento próprio.'),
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
    // mesma entrada já lançada à mão ou já vinda do extrato (realizado: mesma conta e valor, até 3 dias): liga a ela. Venda em
    // conta conferida pelo arquivo também procura aqui: o OFX pode ter sido importado antes de a venda ser lançada
    if (doc.status === 'realizado' || (doc.fonte === 'venda-direta' && CONTAS_POR_ARQUIVO.has(doc.conta))) {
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
    if (!nosso(a) || a.excluido) continue; // excluído da previsão pelo dono: fica como está, sem aviso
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

// ---------- Assinaturas do mês corrente, assinatura por assinatura (v79) ----------
// O motor (regras) prevê os meses seguintes; o mês corrente fica como foi gravado e só desconta o que liga a ele. Aqui cada
// assinatura é olhada no ciclo do mês (o pedido que a Betalabs gera no dia da cobrança), para o mesmo dinheiro nunca contar
// duas vezes e nada faltar (dono, 08/12/2026: "Isso já serve para todos os casos no futuro?"):
// 1) Cobrança no cartão refeita fora do lote do dia 5 (a Pagar.me ou a Betalabs tenta de novo e às vezes cria outra transação;
//    dono: "não é uma venda nova"): o pedido do ciclo leva a transação nova, e a cobrança liga ao orçamento do cartão do mês.
// 2) Depois do lote, o que falta no cartão é só o das cobranças negadas de assinaturas que seguem ativas (a Pagar.me tenta de
//    novo); encerrada ou que não chegou a ativar (tentativas de adesão recusadas) sai. Um aviso em Pendentes dá os nomes.
// 3) Quem paga por Pix e neste mês pagou no cartão (troca de forma no meio do mês): o Pix previsto do mês vai a zero.
// 4) Pedido do ciclo por Pix sem previsto no mês (ex.: cliente com duas assinaturas, uma no boleto e outra no Pix): cria o
//    previsto daquela assinatura. Cliente com mais de uma assinatura conta cada uma, porque cada uma tem o seu pedido.
// 5) Repasse da Safe2Pay (Pix de assinatura, sem nome; dono: "pode ser de qualquer assinatura via pix"): se só um Pix de
//    assinatura em aberto fecha com ele (o valor dele ou até 4% / R$ 4 abaixo), dá baixa nele pelo bruto, com a taxa à parte.
//    Com mais de um que sirva, não escolhe: fica a pergunta "Pode ser o mesmo dinheiro" de sempre.
const semAc = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean);
const mesmoNome = (a, b) => { const x = semAc(a), y = semAc(b); return x.length > 0 && y.length > 0 && (x.every(w => y.includes(w)) || y.every(w => x.includes(w)) || (x.length >= 2 && y.includes(x[0]) && y.includes(x[x.length - 1]))); };
const PIX = t => /pix/i.test(String(t || ''));
const STATUS_PAGO_BL = /^(paga|pago|enviada|entregue|faturada|processando etiqueta)$/i;
const pagoBL = p => !NEGADO.test(p.status || '') && !/aguardando/i.test(p.status || '') && (p.pago === true || !!p.pagoEm || STATUS_PAGO_BL.test(String(p.status || '').trim()));
const reais = c => (c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const nomeBonito = t => String(t || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|\s)\S/g, s => s.toUpperCase());
// Pedido do ciclo do mês de cada assinatura: o pedido que a Betalabs gera no dia da cobrança (o pago primeiro, se houver
// mais de um; a cobrança refeita fica no mesmo pedido). Regra única: o fluxo (abaixo) e a aba Assinaturas usam esta.
const sidDoPedido = p => (p?.assinatura?.id ? String(p.assinatura.id) : p?.sid ? String(p.sid) : '');
export function pedidosDoCiclo(pedidos = [], ym) {
  const ciclo = new Map();
  for (const p of pedidos) {
    const sid = sidDoPedido(p); if (!sid || String(p.data || '').slice(0, 7) !== ym) continue;
    const a = ciclo.get(sid); if (!a || (pagoBL(p) && !pagoBL(a)) || (pagoBL(p) === pagoBL(a) && p.data > a.data)) ciclo.set(sid, p);
  }
  return ciclo;
}
// De qual assinatura é um Pix previsto do mês no fluxo: pelo nº no id (-b<assinatura>), pela chave int|ass-<assinatura>-<mês>
// ou pelo nome do cliente (e o valor, se houver mais de um com o mesmo nome).
function assinaturaDoLancamento(id, d, ciclo, sub) {
  const m = /-b(\d+)$/.exec(id); if (m) return m[1];
  const k = (d?.chaves || []).map(x => /^int\|ass-(.+)-\d{4}-\d{2}$/.exec(x)).find(Boolean); if (k) return k[1];
  const cands = [...ciclo].filter(([sid, p]) => mesmoNome(d.contraparte, p?.cliente?.nome || sub.get(sid)?.cliente?.nome));
  const v = cent(d.orcamento != null ? d.orcamento : d.valor), mesmoV = cands.filter(([, p]) => cent(p.total) === v);
  return (mesmoV.length === 1 ? mesmoV[0] : cands.length === 1 ? cands[0] : [null])[0];
}

// ---------- Cobrança do mês de cada assinatura (aba Assinaturas, v81) ----------
// Pedido do dono (08/12/2026): "AQUI VOCE PODERIA POR AS ASSINATURA DO MES COM FATURAMENTO EM ABERTO". Para cada assinatura
// ativa (ativa, processando ou em atraso; pausada não é cobrada; cancelada ou que não chegou a ativar fica fora, como no fluxo),
// olha o ciclo do mês pelas mesmas regras do fluxo (pedidosDoCiclo): pago, cartão negado (a Pagar.me tenta de novo), Pix ou
// boleto aguardando (também o despachado que a Betalabs diz não pago, v105), cobrança vencida sem pedido ou ainda a cobrar no mês. O Pix que a Betalabs não marcou pago mas que o
// fluxo já mostra entrando (extrato do Sicredi ou repasse da Safe2Pay ligado ao previsto da assinatura) conta como pago.
// Cada assinatura conta uma vez (cliente com duas assinaturas tem dois ciclos). Só leitura: não grava nada.
// Boleto ou Pix cobrado pela Pagar.me (v106): a Betalabs demora ou não marca o pedido como pago (em 10/12/2026 o boleto da
// Uniprime, pago na Pagar.me em 09/12, seguia `pago: false` na Betalabs). `pagarme` = vendas pagas da Pagar.me (id, data, valor,
// forma); a de mesma forma e mesmo valor, até 10 dias do pedido, dá o ciclo como pago. Cada venda cobre um ciclo só.
export function ciclosDoMes({ subs = [], pedidos = [], ym, hoje, docs = null, pagarme = [] }) {
  const fimMes = `${ym}-31`, iniMes = `${ym}-01`, corrente = ym === String(hoje || '').slice(0, 7);
  const ciclo = pedidosDoCiclo(pedidos, ym), sub = new Map(subs.map(s => [String(s.id), s]));
  const pagosDe = new Map(); for (const p of pedidos) { const sid = sidDoPedido(p); if (sid && p.data && pagoBL(p)) { if (!pagosDe.has(sid)) pagosDe.set(sid, []); pagosDe.get(sid).push(p.data); } }
  // Pix já entrou pelo fluxo: previsto da assinatura no mês realizado ou com dinheiro ligado a ele
  const pixPago = new Set();
  if (docs) {
    const ligado = new Map(); for (const [, d] of docs) if (d?.orcamentoDe && d.status === 'realizado') ligado.set(d.orcamentoDe, (ligado.get(d.orcamentoDe) || 0) + cent(d.valor));
    for (const [id, d] of docs) {
      if (!d || d.tipo !== 'entrada' || d.categoria !== 'assinaturas' || !['sicredi', 'carteira'].includes(d.conta) || String(d.data || '').slice(0, 7) !== ym) continue;
      const entrou = (d.status === 'realizado' && cent(d.valor) > 0) || (ligado.get(id) || 0) > 0; if (!entrou) continue;
      const sid = assinaturaDoLancamento(id, d, ciclo, sub); if (sid) pixPago.add(String(sid));
    }
  }
  const linhas = [];
  for (const s of subs) {
    if (!s || !['active', 'processing', 'overdue'].includes(s.status)) continue;
    const sid = String(s.id), p = ciclo.get(sid);
    const forma = FORMA_BL(p ? `${p.formaTipo || ''} ${p.pagamento || ''}` : s.pagamento) || 'outro';
    const base = { sid, cliente: nomeBonito(p?.cliente?.nome || s.cliente?.nome || '') || 'Sem cliente', plano: s.plano?.nome || '', forma, mes: ym };
    if (p) {
      // Pix, boleto ou depósito que a loja já despachou (status Enviada, Entregue, Processando etiqueta) mas a Betalabs diz
      // não pago (pago: false, sem data de pagamento): o dinheiro ainda não veio. Fica "aguardando" até a Betalabs marcar pago
      // ou o fluxo mostrar o dinheiro, igual ao a receber do Fluxo (v105; em 10/12/2026 o Fluxo mostrava 3 Pix atrasados que
      // esta lista dava como pagos só porque o pedido tinha sido despachado).
      const semDinheiro = p.pago === false && !p.pagoEm && !CARTAO(`${p.formaTipo || ''} ${p.pagamento || ''}`) && !NEGADO.test(p.status || '') && !/aguardando/i.test(p.status || '');
      if (pixPago.has(sid) || (pagoBL(p) && !semDinheiro)) continue;
      // negada no cartão: a Pagar.me tenta de novo (como o "falta no cartão" do fluxo); cancelado ou estornado não é cobrado
      const estado = /negad/i.test(p.status || '') ? (CARTAO(`${p.formaTipo || ''} ${p.pagamento || ''}`) ? 'negada' : 'aguardando') : NEGADO.test(p.status || '') ? '' : 'aguardando';
      if (!estado) continue;
      linhas.push({ ...base, estado, valor: Number(p.total) || 0, data: p.data, pedido: String(p.id ?? '') });
      continue;
    }
    if (pixPago.has(sid)) continue;
    // sem pedido no mês: vale a cobrança do mês no financeiro da Betalabs (vencimento no mês). Se a próxima cobrança em aberto
    // já é de um mês seguinte, o ciclo deste mês está coberto. Sem cobranças na Betalabs, o dia de cobrança do plano; ciclo pago
    // na adesão ou logo antes (menos de 25 dias) já cobre o mês. Dia que passou sem pedido = não foi cobrada.
    const cob = (s.cobrancas || []).filter(c => c?.vencimento && c.vencimento >= iniMes && c.vencimento <= fimMes);
    if (cob.some(c => c.pago)) continue;
    const aberta = cob.filter(c => !c.pago).sort((x, y) => x.vencimento.localeCompare(y.vencimento))[0];
    if (!aberta && (s.cobrancas || []).length) continue;
    const dia = s.plano?.diaCobranca ? Math.min(28, Math.max(1, Number(s.plano.diaCobranca))) : 0;
    const data = aberta?.vencimento || (dia ? `${ym}-${String(dia).padStart(2, '0')}` : '');
    if (!data || String(s.inicio || '').slice(0, 10) > data) continue;
    const pagos = [...(pagosDe.get(sid) || []), ...(s.cobrancas || []).filter(c => c?.pago).map(c => c.pagoEm || c.vencimento)].filter(d => d && d <= data);
    const ult = pagos.sort().pop();
    if (ult && dias(data, ult) < 25) continue;
    const estado = data < hoje ? 'vencida' : 'a-cobrar';
    if (estado === 'a-cobrar' && !corrente) continue;
    const valorPlano = s.plano?.valor != null ? Math.max(0, Number(s.plano.valor) - (Number(s.desconto) < Number(s.plano.valor) ? Number(s.desconto) || 0 : 0)) : 0;
    linhas.push({ ...base, estado, valor: aberta?.valor != null ? Number(aberta.valor) : valorPlano, data, pedido: '' });
  }
  const livres = pagarme.filter(v => v && ['boleto', 'pix'].includes(v.forma) && cent(v.valor) > 0 && v.data), usadas = new Set();
  const perto = (x, y) => Math.abs(new Date(`${x}T12:00:00`) - new Date(`${y}T12:00:00`)) / 864e5 <= 10;
  for (let i = linhas.length - 1; i >= 0; i--) {
    const x = linhas[i]; if (x.estado !== 'aguardando' || !x.pedido) continue;
    const v = livres.find(v => !usadas.has(v) && v.forma === x.forma && cent(v.valor) === cent(x.valor) && perto(v.data, x.data));
    if (v) { usadas.add(v); linhas.splice(i, 1); }
  }
  const atrasada = x => x.estado === 'negada' || x.estado === 'vencida' || (x.estado === 'aguardando' && x.data < hoje);
  for (const x of linhas) x.atrasada = atrasada(x);
  const ORD = { negada: 0, vencida: 1, aguardando: 2, 'a-cobrar': 3 };
  linhas.sort((a, b) => ORD[a.estado] - ORD[b.estado] || String(a.data).localeCompare(String(b.data)) || a.cliente.localeCompare(b.cliente, 'pt-BR'));
  return { mes: ym, linhas, total: linhas.reduce((t, x) => t + cent(x.valor), 0) / 100 };
}

// pagarme: pedidos da Pagar.me (vendas/pagarme_AAAA-MM). Pix de assinatura cobrado pela Pagar.me (se a loja passar a cobrar
// a renovação por Pix lá também, como o Pix do site desde 08/12/2026): o dinheiro entra pelo recebível, então o Pix previsto no
// Sicredi vai a zero e não se cria outro (mesmo valor até 10 dias do pedido do ciclo, ou a mesma transação).
export function planoAssinaturasMes({ subs = [], pedidos = [], docs, hoje, agora, taxaSafe2Pay = 0, pagarme = [] }) {
  const itens = [], analisar = [];
  if (!subs.length || !pedidos.length) return { itens, analisar }; // Betalabs não lida nesta rodada: não mexe em nada
  const ym = hoje.slice(0, 7), mmaa = `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
  const D = new Map(docs); const muda = (id, antes, depois) => { itens.push({ id, antes, depois }); D.set(id, depois); };
  const sub = new Map(subs.map(s => [String(s.id), s]));
  const ativa = s => s && ['active', 'processing', 'overdue'].includes(s.status);
  const ciclo = pedidosDoCiclo(pedidos, ym);
  const quem = (p, s) => nomeBonito(p?.cliente?.nome || s?.cliente?.nome || '');
  const consumo = id => { let c = 0; for (const [, d] of D) if (d && d.orcamentoDe === id) c += cent(d.valor); return c; };
  const asct = [...D].find(([id, d]) => d && id.endsWith('-asct') && String(d.data || '').slice(0, 7) === ym && d.orcamento != null);
  const asctOk = asct && asct[1].fixo !== true && asct[1].status === 'previsto';

  // 1) cobrança do ciclo no cartão fora do lote: liga ao orçamento do cartão do mês
  const porTx = new Map(); for (const [id, d] of D) for (const k of d?.chaves || []) if (k.startsWith('pg|')) { const t = k.split('|')[1]; if (!porTx.has(t)) porTx.set(t, new Set()); porTx.get(t).add(id); }
  if (asctOk) for (const [sid, p] of ciclo) {
    const s = sub.get(sid); if (!CARTAO(`${p.formaTipo || ''} ${p.pagamento || ''}`) || !pagoBL(p) || !p.transacao) continue;
    if (String(s?.inicio || '').slice(0, 7) === ym) continue; // adesão do mês: não estava no orçamento, fica como adesão
    const ids = [...(porTx.get(String(p.transacao)) || [])]; if (ids.length !== 1) continue;
    const id = ids[0], d = D.get(id);
    if (!d || d.tipo !== 'entrada' || d.conta !== 'pagarme' || d.orcamentoDe || d.ligadoA || (d.chaves || []).length !== 1) continue;
    muda(id, docs.get(id) || null, { ...d, orcamentoDe: asct[0], categoria: 'assinaturas', contraparte: d.contraparte || quem(p, s), alteradoEm: agora,
      descricao: `Assinatura no cartão, ${quem(p, s)}, cobrança de ${mmaa} refeita fora do lote`,
      obs: `${d.obs ? d.obs + ' ' : ''}É a cobrança do ciclo de ${mmaa} da assinatura ${sid} (pedido ${p.id} da Betalabs), refeita depois de negada: não é venda nova e desconta do orçamento do cartão do mês.` });
  }

  // 2) depois do lote do mês: falta no cartão só o das negadas de assinaturas ainda ativas
  const loteChegou = asctOk && [...D].some(([, d]) => d && d.orcamentoDe === asct[0] && /lote do dia/i.test(d.descricao || ''));
  if (loteChegou) {
    const faltam = [], foraN = [];
    for (const [sid, p] of ciclo) {
      if (!CARTAO(`${p.formaTipo || ''} ${p.pagamento || ''}`) || !/negad/i.test(p.status || '')) continue;
      const s = sub.get(sid);
      if (ativa(s)) faltam.push({ sid, p, s, c: cent(p.total) }); else foraN.push(quem(p, s));
    }
    const resto = faltam.reduce((t, x) => t + x.c, 0), usado = consumo(asct[0]), [aid, a] = asct;
    const orc = usado + resto, nomes = faltam.map(x => `${quem(x.p, x.s)}, R$ ${reais(x.c)}`);
    if (cent(a.orcamento) !== orc || cent(a.valor) !== resto) {
      muda(aid, docs.get(aid) || null, { ...a, orcamento: orc / 100, valor: resto / 100, alteradoEm: agora,
        obs: `Orçamento do mês = o que já entrou ligado a ele (lote do dia 5, cobranças refeitas e quem pagou por Pix) mais as cobranças negadas de assinaturas ainda ativas, que a Pagar.me tenta de novo${nomes.length ? `: ${nomes.join('; ')}` : ': nenhuma'}. Recalculado sozinho a cada leitura da Betalabs (v79).` });
    }
    if (faltam.length || foraN.length) analisar.push(`Assinaturas no cartão de ${mmaa}: ${faltam.length ? `faltam R$ ${reais(resto)} de ${faltam.length === 1 ? 'uma cobrança negada' : faltam.length + ' cobranças negadas'} que a Pagar.me tenta de novo: ${nomes.join('; ')}. Se passar, dá baixa sozinho; se não passar até o fim do mês, esse dinheiro não vem.` : 'nenhuma cobrança negada de assinatura ativa.'}${foraN.length ? ` Ficam fora, porque a assinatura não está ativa: ${[...new Set(foraN)].join(', ')}.` : ''}`);
  }

  // 3) e 4) Pix das assinaturas no mês: zera quem pagou no cartão; cria o que falta
  // o que foi tirado da previsão (lápide) não cobre a assinatura: se o Pix do mês está em aberto na Betalabs, ele entra por aqui
  const prevMes = [...D].filter(([, d]) => d && !d.excluido && d.tipo === 'entrada' && d.categoria === 'assinaturas' && String(d.data || '').slice(0, 7) === ym);
  const subDoPrev = (id, d) => assinaturaDoLancamento(id, d, ciclo, sub);
  const cobertos = new Set(), pixPg = pixPagosPagarme(pagarme), pixUsados = new Set();
  const pixPelaPagarme = p => { if (!p || !PIX(`${p.formaTipo || ''} ${p.pagamento || ''}`) || NEGADO.test(p.status || '')) return null; const x = pixPagoNaPagarme(p, pixPg, pixUsados, 10); if (x) pixUsados.add(x.id); return x; };
  for (const [id, d] of prevMes) {
    if (d.fonte === 'betalabs-assinatura' || (!d.contraparte && !/-b\d+$/.test(id))) continue; // os criados aqui seguem o pedido (abaixo)
    if (!['sicredi', 'carteira'].includes(d.conta)) continue;
    const sid = subDoPrev(id, d); if (!sid) continue; cobertos.add(sid);
    const p = ciclo.get(sid);
    if (d.status !== 'previsto' || d.fixo === true || d.orcamento == null || consumo(id) > 0 || !(cent(d.valor) > 0)) continue;
    if (p && CARTAO(`${p.formaTipo || ''} ${p.pagamento || ''}`) && pagoBL(p)) {
      muda(id, docs.get(id) || null, { ...d, orcamento: 0, valor: 0, alteradoEm: agora,
        obs: `${d.obs ? d.obs + ' ' : ''}${quem(p, sub.get(sid))} pagou o ciclo de ${mmaa} no cartão (pedido ${p.id} da Betalabs): o dinheiro entra pela Pagar.me, então este Pix não conta (v79).` });
      continue;
    }
    if (d.conta === 'sicredi' && pixPelaPagarme(p)) {
      muda(id, docs.get(id) || null, { ...d, orcamento: 0, valor: 0, alteradoEm: agora,
        obs: `${d.obs ? d.obs + ' ' : ''}${quem(p, sub.get(sid))} pagou o Pix do ciclo de ${mmaa} pela Pagar.me (pedido ${p.id} da Betalabs): o dinheiro entra pelo recebível da Pagar.me, então este Pix no Sicredi não conta (v130).` });
    }
  }
  const desejo = new Set();
  for (const [sid, p] of ciclo) {
    const s = sub.get(sid);
    if (cobertos.has(sid) || !ativa(s) || !PIX(`${p.formaTipo || ''} ${p.pagamento || ''}`) || NEGADO.test(p.status || '')) continue;
    const v = cent(p.total); if (!(v > 0)) continue;
    if (pixPelaPagarme(p)) continue; // Pix pago pela Pagar.me: o recebível já é o dinheiro
    // já existe neste mês um Pix de assinatura dessa pessoa com esse valor (lançado à mão ou pelo extrato): não cria outro
    if (prevMes.some(([, d]) => d.fonte !== 'betalabs-assinatura' && d.conta === 'sicredi' && mesmoNome(d.contraparte, p?.cliente?.nome) && cent(d.orcamento != null ? d.orcamento : d.valor) === v)) continue;
    const id = `${ym.replace('-', '')}05-b${sid.replace(/\W/g, '')}`, k = CHAVE(`ass-${sid}-${ym}`); desejo.add(k);
    if (D.has(id)) continue;
    muda(id, null, { tipo: 'entrada', categoria: 'assinaturas', conta: 'sicredi', forma: 'pix', data: `${ym}-05`, status: 'previsto', orcamento: v / 100, valor: v / 100,
      contraparte: quem(p, s), descricao: `${s?.plano?.nome || 'Assinatura'}, ${quem(p, s)} (${mmaa})`, origem: 'integracao', fonte: 'betalabs-assinatura', chaves: [k], criadoEm: agora,
      obs: `Entrou sozinho pelo pedido ${p.id} da Betalabs, ciclo de ${mmaa} da assinatura ${sid} por Pix (o cliente tem outra assinatura em outra forma, ou o Pix deste mês não estava previsto). Fica previsto até o extrato do Sicredi mostrar o dinheiro (v79).` });
  }
  for (const [id, d] of D) { // previsto criado aqui cujo pedido saiu ou foi cancelado: sai, se nada foi ligado a ele
    if (!d || d.fonte !== 'betalabs-assinatura' || d.status !== 'previsto' || !(d.chaves || []).some(k => k.startsWith(`int|ass-`) && k.endsWith(`-${ym}`))) continue;
    if (!(d.chaves || []).some(k => desejo.has(k)) && consumo(id) === 0 && !itens.some(x => x.id === id)) muda(id, docs.get(id) || null, null);
  }

  // 5) repasse da Safe2Pay: dá baixa no único Pix de assinatura em aberto que fecha com ele
  const abertos = [...D].filter(([, d]) => d && d.tipo === 'entrada' && d.categoria === 'assinaturas' && d.status === 'previsto' && d.conta === 'sicredi' && d.orcamento != null && d.fixo !== true && cent(d.valor) > 0);
  for (const [cid, c] of [...D]) {
    if (!c || c.tipo !== 'entrada' || c.status !== 'realizado' || c.conta !== 'sicredi' || c.ligadoA || c.orcamentoDe || c.pedidoBetalabs || c.fixo === true) continue;
    if ((c.chaves || []).some(k => k.startsWith('int|')) || !/safe2pay/i.test(`${c.contraparte || ''} ${c.descricao || ''} ${c.obs || ''}`)) continue;
    if (String(c.data || '').slice(0, 7) !== ym) continue; // só repasses do mês corrente (o passado fica como está)
    const vc = cent(c.valor);
    const serve = abertos.filter(([pid, d]) => { const v = cent(d.valor), max = Math.max(Math.round(v * 0.04), 400, Math.round(v * (taxaSafe2Pay || 0)) + 1); return v >= vc && v - vc <= max && dias(c.data, d.data) >= -10; });
    if (serve.length !== 1) continue;
    const [pid, d] = serve[0], bruto = cent(d.valor), taxa = bruto - vc;
    muda(cid, docs.get(cid) || null, { ...c, valor: bruto / 100, orcamentoDe: pid, categoria: 'assinaturas', contraparte: d.contraparte || c.contraparte, alteradoEm: agora,
      descricao: `Assinatura por Pix pela Safe2Pay${d.contraparte ? `, ${d.contraparte}` : ''} (${mmaa})`,
      obs: `${c.obs ? c.obs + ' ' : ''}Repasse da Safe2Pay que fecha só com o Pix previsto "${d.descricao}": valor bruto R$ ${reais(bruto)}; a taxa da Safe2Pay (R$ ${reais(taxa)}) está em lançamento próprio (v79).` });
    if (taxa > 0 && !D.has(`${cid}-taxa`)) muda(`${cid}-taxa`, null, { tipo: 'saida', categoria: 'taxas-pagamento', conta: 'sicredi', valor: taxa / 100, data: c.data, status: 'realizado', forma: 'outro',
      contraparte: 'Safe2Pay', descricao: `Taxa Safe2Pay do Pix da assinatura${d.contraparte ? ` de ${d.contraparte}` : ''}`, origem: 'integracao', fonte: 'betalabs-assinatura', criadoEm: agora,
      obs: 'Diferença entre o Pix previsto da assinatura e o que a Safe2Pay creditou no Sicredi.' });
    const resto = Math.max(0, cent(d.orcamento) - consumo(pid));
    muda(pid, docs.get(pid) || null, { ...D.get(pid), valor: resto / 100, alteradoEm: agora });
    abertos.splice(abertos.findIndex(([x]) => x === pid), 1);
  }
  // um item por lançamento, com o antes original
  const fim = new Map(); for (const x of itens) { const a = fim.get(x.id); fim.set(x.id, { id: x.id, antes: a ? a.antes : x.antes, depois: x.depois }); }
  return { itens: [...fim.values()].filter(x => JSON.stringify(x.antes) !== JSON.stringify(x.depois)), analisar };
}
