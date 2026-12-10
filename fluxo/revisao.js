// Revisar previstos (Fluxo > Revisar previstos): os lançamentos previstos, agrupados por série, para o dono conferir,
// ajustar ou excluir (Adriano, 08/12/2026: "revisar todos os lançamentos projetados ... em uma lista dinâmica para que
// eu a avalie se esta certo, se precisar excluir ou ajustar. Vamos começar pela receita, depois com as despesas").
// Funções puras (sem tela e sem banco), para o app e para os testes no node.
//
// Exclusão que não volta: o previsto que nasce sozinho (regras, coletor, integração) não é apagado, vira "lápide"
// (valor 0, fixo: true, excluido: {...}), porque apagado ele voltaria na próxima leitura. Valor 0 não conta em tela
// nenhuma (normLanc); fixo: true faz as regras e a integração não mexerem mais nele. "Voltar" desfaz a lápide.
import { cent, addMonths, monthOf } from './calculo.js';

export const ORIGENS = {
  fixa: 'Conta fixa das regras',
  offline: 'Assinatura paga por fora (regras)',
  bl: 'Assinatura da Betalabs, Pix ou outra forma',
  agregada: 'Assinaturas somadas por forma',
  orc: 'Orçamento ou estimativa das regras',
  assmes: 'Assinatura do mês (Betalabs)',
  pedido: 'Pedido da Betalabs a receber',
  venda: 'Venda direta',
  rep: 'Repetição (todo mês ou todo ano)',
  par: 'Parcelas',
  rel: 'A liberar na Pagar.me ou no Mercado Pago',
  fatura: 'Compra no cartão',
  pgfatura: 'Pagamento da fatura do cartão',
  importado: 'Veio de extrato ou fatura',
  manual: 'Lançado à mão no app',
  painel: 'Veio do painel antigo',
};
const AGREGADAS = new Set(['asct', 'aspx', 'asbl', 'asdp']);
const ORCAMENTOS = new Set(['cafo', 'fbor', 'frto', 'das1', 'astx', 'emba', 'aspt']);
const NOME_REGRA = { asct: 'Assinaturas no cartão', aspx: 'Assinaturas por Pix', asbl: 'Assinaturas por boleto', asdp: 'Assinaturas por depósito',
  cafo: 'Compra de café', fbor: 'Anúncios Facebook e Instagram', frto: 'Frete Frenet', das1: 'DAS Simples Nacional', astx: 'Taxa da Pagar.me nas assinaturas', emba: 'Embalagens do Clube', aspt: 'Taxa da Safe2Pay no Pix das assinaturas' };

// tira o mês e a parcela do fim da descrição, para a série ter um nome só
export const limparRotulo = t => String(t || '').replace(/\s*\((\d{2}\/\d{4}|[a-zç]+\/\d{2,4})\)\s*$/i, '').replace(/,?\s*competência \d{2}\/\d{4}\s*$/i, '')
  .replace(/,?\s*parcela \d+ de \d+\s*$/i, '').replace(/,?\s*orçamento do mês\s*$/i, '').trim();

// chave de linha de arquivo ou de leitura automática: extrato OFX, faturas (Sicredi cs|, Itaú it|), Pagar.me (pg|, pgm|) e
// Mercado Pago (mp|, mpl|, mpv|)
const importado = d => !!d?.extrato?.id || (d?.chaves || []).some(k => /^(ofx|csv|cs|it|fat|pg|pgm|mp|mpl|mpv)\|/.test(k)) || d?.origem === 'extrato';
// lançado no app pelo "+ Lançamento" (origem app); sem origem nenhuma = previsto que veio do painel antigo na mudança de 07/12/2026
const aMao = d => d?.origem === 'app' || !!d?.criadoPor ? 'manual' : 'painel';

// grupo (série) e origem de um lançamento previsto. R = config/regras; rel(conta) = conta com gestão pelo relatório; cartao(conta)
export function grupoDe(id, d, { R = {}, rel = () => false, cartao = () => false } = {}) {
  const fixas = new Set((R.fixas || []).map(f => f.sufixo)), offline = new Set((R.offline || []).map(o => o.sufixo));
  if (d.origem === 'regras' && d.regra) {
    const r = d.regra;
    const kind = fixas.has(r) ? 'fixa' : offline.has(r) ? 'offline' : d.serieBL || /^b\w+$/.test(r) && !AGREGADAS.has(r) && !ORCAMENTOS.has(r) ? 'bl' : AGREGADAS.has(r) ? 'agregada' : 'orc';
    const sug = kind === 'fixa' && (R.fixas || []).some(f => f.sufixo === r && f.sugerida);
    return { key: `r|${r}`, kind, regra: r, ...(sug ? { sugerida: true } : {}) };
  }
  // Previsto que nasceu no painel antigo e hoje é mantido pelas regras: é o mesmo lançamento (mesmo código, AAAAMMDD-asct,
  // -cafo, -ctbl, -coc1...), só ficou com a origem antiga e às vezes sem o campo regra. Vale o fim do código: soma das
  // assinaturas por forma, orçamento calculado (café, frete, DAS, taxas, anúncios), conta fixa ou assinatura paga por fora.
  const suf = d.regra || (/^\d{8}-([a-z0-9]+)$/.exec(String(id)) || [])[1];
  if (suf && !d.repete && !d.repeteDe && !d.parcelas?.de && d.origem !== 'integracao' && !importado(d)) {
    if (AGREGADAS.has(suf)) return { key: `r|${suf}`, kind: 'agregada', regra: suf };
    if (ORCAMENTOS.has(suf)) return { key: `r|${suf}`, kind: 'orc', regra: suf };
    if (fixas.has(suf)) return { key: `r|${suf}`, kind: 'fixa', regra: suf };
    // assinatura paga por fora (COC Medicina): os meses lançados antes da regra existir e os que a regra gera são a mesma série
    if (offline.has(suf)) return { key: `r|${suf}`, kind: 'offline', regra: suf };
  }
  if (d.repeteDe) return { key: `rep|${d.repeteDe}`, kind: 'rep', base: d.repeteDe };
  if (d.repete) return { key: `rep|${id}`, kind: 'rep', base: id };
  if (d.parcelas?.de) return { key: `par|${d.parcelas.de}`, kind: 'par' };
  if (d.origem === 'integracao') {
    const kind = d.fonte === 'betalabs-pedido' ? 'pedido' : d.fonte === 'betalabs-assinatura' ? 'assmes' : 'venda';
    return { key: `u|${id}`, kind };
  }
  // pagamento da fatura: transferência para a conta do cartão; o valor é a soma das compras da fatura
  if (d.tipo === 'transferencia' && cartao(d.contaDestino)) return { key: `u|${id}`, kind: 'pgfatura' };
  if (rel(d.conta) && importado(d)) return { key: `rel|${d.conta}|${String(d.data || '').slice(0, 7)}`, kind: 'rel' };
  if (cartao(d.conta) && d.tipo !== 'transferencia') return { key: `u|${id}`, kind: importado(d) ? 'fatura' : aMao(d) };
  return { key: `u|${id}`, kind: importado(d) ? 'importado' : aMao(d) };
}

// lancs: lançamentos normalizados (normLanc) já filtrados como previstos; devolve os grupos com totais
// Previsto avulso (do painel antigo, lançado à mão, de extrato ou fatura) que se repete em vários meses sem marca de série:
// a mesma receita ou despesa vira um grupo só (mesmo tipo, conta, categoria e descrição sem o mês), para conferir de uma vez
// (Adriano, 08/12/2026: "Porque você não agrupou, a mesma receita aparece em vários meses com lançamentos separados").
const AVULSOS = new Set(['painel', 'manual', 'importado', 'fatura']);
const MESES = /\b(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b(\/\d{2,4})?/g;
export const semMes = t => limparRotulo(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\b\d{1,2}\/\d{2,4}\b/g, ' ').replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, ' ').replace(MESES, ' ').replace(/\b20\d{2}\b/g, ' ')
  .replace(/,?\s*parcela \d+ de \d+/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
export const chaveSemelhante = (kind, l) => `s|${kind}|${l.tipo}|${l.conta}|${l.categoria}|${semMes(l.descricao || l.contraparte)}`;

export function agrupar(lancs, op = {}) {
  const G = new Map(), base = new Map(), nSem = new Map();
  for (const l of lancs) {
    const g0 = grupoDe(l.id, l.raw, op); base.set(l, g0);
    if (AVULSOS.has(g0.kind)) { const k = chaveSemelhante(g0.kind, l); nSem.set(k, (nSem.get(k) || 0) + 1); }
  }
  for (const l of lancs) {
    let g0 = base.get(l);
    if (AVULSOS.has(g0.kind)) { const k = chaveSemelhante(g0.kind, l); if (nSem.get(k) > 1) g0 = { key: k, kind: g0.kind, semelhantes: true }; }
    let g = G.get(g0.key);
    if (!g) G.set(g0.key, (g = { ...g0, tipo: l.tipo, itens: [], c: 0, contas: new Set(), cats: new Set(), valores: new Set(), rotulo: '' }));
    g.itens.push(l); g.c += l.c; g.contas.add(l.conta); if (l.categoria) g.cats.add(l.categoria); g.valores.add(l.c);
  }
  for (const g of G.values()) {
    g.itens.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id < b.id ? -1 : 1));
    const p = g.itens[0];
    g.data = p.data; g.ultima = g.itens[g.itens.length - 1].data;
    g.rotulo = g.kind === 'agregada' || g.kind === 'orc' ? NOME_REGRA[g.regra] || limparRotulo(p.descricao) || g.regra
      : g.kind === 'rel' ? `${p.raw.contaNome || ''}`.trim() || 'A liberar'
        : limparRotulo(p.descricao) || p.contraparte || 'Sem descrição';
    g.min = Math.min(...g.valores); g.max = Math.max(...g.valores);
  }
  return [...G.values()];
}

// "impressão digital" do que foi conferido: se mudar depois, o grupo volta a pedir conferência
export function assinatura(g) {
  const base = [g.tipo, [...g.contas].sort().join(','), [...g.cats].sort().join(',')];
  if (g.key.startsWith('u|')) { const l = g.itens[0]; return [...base, l.c, l.data].join('|'); }
  if (g.kind === 'orc' || g.kind === 'agregada' || g.kind === 'rel') return base.join('|'); // estimativas: o valor muda todo mês
  return [...base, [...g.valores].sort((a, b) => a - b).join(',')].join('|');
}
// O que vem sozinho não pede conferência (Adriano, 09/12/2026: "o que é via api eu não preciso conferir, isso só me dá
// trabalho desnecessario"; e, nas despesas, "aqui devemos zerar o que é automatico"): integrações (Betalabs, Pagar.me,
// Mercado Pago, venda direta), o que o sistema calcula (custo do Clube pela tela Custos, DAS, taxas, anúncios), a compra que
// já está na fatura do cartão e o pagamento da fatura. Continua na previsão e aparece em "Todos"; fica para conferir só o
// que é dele: lançado à mão, parcelas e dívidas do painel antigo ou de extrato, e conta fixa nova.
const VIA_API = new Set(['pedido', 'assmes', 'bl', 'agregada', 'rel', 'venda', 'orc', 'fatura', 'pgfatura']);
export const viaApi = g => VIA_API.has(g.kind);
export function situacao(g, conferidos = {}) {
  if (viaApi(g)) return 'api';
  const c = conferidos[g.key];
  if (!c) return 'conferir';
  return c.sig === assinatura(g) ? 'certo' : 'mudou';
}

// lápide: o previsto sai de todas as contas e não volta com as regras, o coletor nem a integração
export function lapide(d, { agora, por = '', serie = '' } = {}) {
  const ex = { em: agora, por, valor: d.valor ?? null, fixo: d.fixo ?? null, pulado: d.pulado ?? null, ...(serie ? { serie } : {}) };
  const out = { ...d, excluido: ex, valor: 0, fixo: true, alteradoEm: agora };
  if (d.repete) delete out.fixo; // lançamento-base de uma repetição: só o mês dele sai; as próximas vezes seguem a regra
  if (d.repeteDe) out.pulado = true; // uma vez de repetição: pulada, senão a repetição a refaz
  delete out.virtual;
  return out;
}
export function reviver(d, { agora } = {}) {
  if (!d?.excluido) return d;
  const { excluido: ex, ...out } = d;
  out.valor = ex.valor; if (ex.fixo == null) delete out.fixo; else out.fixo = ex.fixo;
  if (ex.pulado == null) delete out.pulado; else out.pulado = ex.pulado;
  out.alteradoEm = agora;
  return out;
}

// meses (AAAA-MM) de um grupo, para "a partir de"
export const mesesDoGrupo = g => [...new Set(g.itens.map(l => monthOf(l.data)))].sort();

// config/regras com a série encerrada no mês antes de "desde" (contas fixas, off-line e séries); null se não há o que mudar
export function regrasSemSerie(R, regra, desde) {
  const ate = addMonths(desde, -1), N = JSON.parse(JSON.stringify(R || {}));
  let mudou = false;
  const fechar = o => { if (!o) return; if (!o.ate || o.ate > ate) { o.ate = ate; mudou = true; } };
  for (const f of N.fixas || []) if (f.sufixo === regra) fechar(f);
  for (const o of N.offline || []) if (o.sufixo === regra) fechar(o);
  if (N.series && N.series[regra]) fechar(N.series[regra]);
  return mudou ? N : null;
}
// a parte das regras que uma série usa (para guardar e devolver ao "Voltar a série")
export function parteDaRegra(R, regra) {
  return {
    fixas: (R?.fixas || []).map((f, i) => [i, f]).filter(([, f]) => f.sufixo === regra).map(([i, f]) => ({ i, ate: f.ate ?? null })),
    offline: (R?.offline || []).map((o, i) => [i, o]).filter(([, o]) => o.sufixo === regra).map(([i, o]) => ({ i, ate: o.ate ?? null })),
    serie: R?.series?.[regra] ? { ate: R.series[regra].ate ?? null } : null,
  };
}
export function regrasDeVolta(R, regra, parte) {
  const N = JSON.parse(JSON.stringify(R || {}));
  const por = (o, ate) => { if (!o) return; if (ate == null) delete o.ate; else o.ate = ate; };
  for (const { i, ate } of parte?.fixas || []) if (N.fixas?.[i]?.sufixo === regra) por(N.fixas[i], ate);
  for (const { i, ate } of parte?.offline || []) if (N.offline?.[i]?.sufixo === regra) por(N.offline[i], ate);
  if (parte?.serie && N.series?.[regra]) por(N.series[regra], parte.serie.ate);
  return N;
}
// conta fixa com valor novo (vale do mês que vem em diante nas regras; o mês de hoje é mudado no próprio lançamento)
export function regrasComValor(R, regra, valor) {
  const N = JSON.parse(JSON.stringify(R || {})); let mudou = false;
  for (const f of N.fixas || []) if (f.sufixo === regra && Number(f.valor) !== valor) { f.valor = valor; mudou = true; }
  if (regra === 'fbor' && N.parametros && Number(N.parametros.orcamentoAnuncios) !== valor) { N.parametros.orcamentoAnuncios = valor; mudou = true; }
  return mudou ? N : null;
}

// chave de uma assinatura da Betalabs na revisão (a mesma do sufixo b<id> das regras)
export const sidDe = id => String(id ?? '').replace(/\W/g, '');
// assinaturas da Betalabs com o que o dono mudou na revisão (fim da previsão e valor), sem tocar na Betalabs
export function aplicarRevisaoAssinaturas(v, rev = {}) {
  if (!v || !rev || !Object.keys(rev).length) return v;
  const lista = v.lista.map(a => {
    const o = rev[sidDe(a.id)]; if (!o) return a;
    const b = { ...a };
    if (o.valor != null && Number(o.valor) > 0) b.valorC = cent(o.valor);
    if (o.ate && (!b.ate || o.ate < b.ate)) b.ate = o.ate;
    return b;
  });
  return { ...v, lista };
}

// série que pode ter o valor mudado de uma vez
export const mudaValorSerie = g => !!g.semelhantes || (g.kind === 'fixa' && g.tipo !== 'transferencia') || g.kind === 'bl' || g.kind === 'rep' || (g.kind === 'orc' && g.regra === 'fbor');
// série que pode ser encerrada de um mês em diante
export const excluiSerie = g => !!g.semelhantes || ['fixa', 'offline', 'bl', 'agregada', 'orc', 'rep', 'par'].includes(g.kind);
// lançamento que só se confere (o valor vem do relatório da Pagar.me ou do Mercado Pago e sai sozinho quando libera)
export const soConferir = g => g.kind === 'rel';
