// Clientes ligados às vendas: junta num cliente só o que é a mesma pessoa vindo de lugares diferentes
// (Pagar.me, Betalabs, vendas diretas, pedidos da Produção e o cadastro feito à mão no app).
// Liga por: 1) o mesmo pedido (Betalabs e Pagar.me são a mesma venda); 2) o mesmo nome (sem acento e sem diferença
// de maiúsculas); 3) a ligação feita à mão em "É a mesma pessoa" (fica no cadastro, em "ligados").
// Função pura: não lê nem grava nada. O cadastro fica em fluxo/banco/clientes (só os sócios leem e gravam).

const semAcento = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
// nomes genéricos não ligam ninguém
const GENERICO = /^(cliente( sem nome)?|sem nome|consumidor( final)?|teste|n\/?a|-)$/;
export const chaveNome = nome => { const k = semAcento(nome); return k.length >= 3 && !GENERICO.test(k) ? k : ''; };

export function unificar(vendas = [], cadastro = []) {
  const pai = new Map();
  const achar = k => { if (!pai.has(k)) pai.set(k, k); let r = k; while (pai.get(r) !== r) r = pai.get(r); let x = k; while (pai.get(x) !== r) { const p = pai.get(x); pai.set(x, r); x = p; } return r; };
  const unir = (a, b) => { const ra = achar(a), rb = achar(b); if (ra !== rb) pai.set(rb, ra); };

  const ativos = cadastro.filter(c => c && c.id && !c.apagado);
  for (const v of vendas) {
    if (!v.cliente?.id) continue;
    const ks = [v.cliente.id, ...(v.outrosIds || [])].map(x => `src:${x}`);
    ks.forEach(k => achar(k));
    for (const k of ks.slice(1)) unir(ks[0], k);
    const n = chaveNome(v.cliente.nome);
    if (n) unir(`nome:${n}`, ks[0]);
  }
  for (const c of ativos) {
    const k = `cad:${c.id}`; achar(k);
    const n = chaveNome(c.nome);
    if (n) unir(k, `nome:${n}`);
    for (const l of c.ligados || []) unir(k, String(l).startsWith('cad:') ? String(l) : `src:${l}`);
    if (c.juntadoEm) unir(`cad:${c.juntadoEm}`, k);
  }

  // grupos
  const grupos = new Map();
  for (const k of pai.keys()) { const r = achar(k); if (!grupos.has(r)) grupos.set(r, []); grupos.get(r).push(k); }
  const porCad = new Map(ativos.map(c => [c.id, c]));
  const clientes = new Map(), deChave = new Map();
  for (const ks of grupos.values()) {
    const cads = ks.filter(k => k.startsWith('cad:')).map(k => porCad.get(k.slice(4))).filter(Boolean);
    const srcs = ks.filter(k => k.startsWith('src:')).map(k => k.slice(4)).sort();
    if (!cads.length && !srcs.length) continue;
    const principal = cads.filter(c => !c.juntadoEm).sort((a, b) => String(a.criadoEm || '').localeCompare(String(b.criadoEm || '')))[0] || null;
    const id = principal ? `cad:${principal.id}` : `src:${srcs[0]}`;
    const c = { id, nome: principal?.nome || '', cadastro: principal, cadastros: cads, idsFonte: srcs, vendas: [], total: 0, pedidos: 0, ticket: 0, primeira: '', ultima: '', clube: false, fontes: new Set(), canais: new Set() };
    if (principal) c.fontes.add('Cadastro');
    clientes.set(id, c);
    for (const k of ks) deChave.set(k, id);
  }
  const deVenda = new Map();
  for (const v of vendas) {
    if (!v.cliente?.id) continue;
    const id = deChave.get(`src:${v.cliente.id}`);
    const c = id && clientes.get(id);
    if (!c) continue;
    deVenda.set(v.id, id);
    c.vendas.push(v);
    c.pedidos++; c.total += Number(v.valor) || 0;
    if (!c.primeira || v.data < c.primeira) c.primeira = v.data;
    if (v.data >= c.ultima) { c.ultima = v.data; if (!c.cadastro) c.nome = v.cliente.nome; }
    if (v.canal === 'clube') c.clube = true;
    c.canais.add(v.canal);
    if (v.fonte) c.fontes.add(v.fonte);
  }
  for (const c of clientes.values()) {
    c.ticket = c.pedidos ? c.total / c.pedidos : 0;
    c.vendas.sort((a, b) => (a.data < b.data ? 1 : -1));
    if (!c.nome) c.nome = 'Cliente sem nome';
  }
  return { clientes: [...clientes.values()], porId: clientes, deVenda };
}

// Ligar dois clientes ("É a mesma pessoa"): devolve os cadastros a gravar. Quem fica é o "alvo";
// se o alvo ainda não tem cadastro, um é criado com o nome dele. Nada é apagado: o outro cadastro fica marcado como juntado.
export function ligar(alvo, outro, { agora = new Date().toISOString(), novoId = () => `c${Date.now().toString(36)}` } = {}) {
  const gravar = [];
  const base = alvo.cadastro ? { ...alvo.cadastro } : { id: novoId(), nome: alvo.nome, criadoEm: agora, ligados: [...alvo.idsFonte] };
  const ligados = new Set(base.ligados || []);
  for (const x of outro.idsFonte) ligados.add(x);
  for (const c of outro.cadastros || []) if (c.id !== base.id) { ligados.add(`cad:${c.id}`); gravar.push({ ...c, juntadoEm: base.id, alteradoEm: agora }); }
  base.ligados = [...ligados];
  base.alteradoEm = agora;
  gravar.unshift(base);
  return gravar;
}

// validação do cadastro rápido
export function validarCliente(d) {
  const erros = {};
  const nome = String(d.nome || '').trim();
  if (nome.length < 2) erros.nome = 'Escreva o nome (pelo menos 2 letras).';
  const tel = String(d.telefone || '').replace(/\D/g, '');
  if (d.telefone && (tel.length < 10 || tel.length > 13)) erros.telefone = 'Telefone com DDD: 10 ou 11 números.';
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(d.email).trim())) erros.email = 'E-mail incompleto.';
  if (d.uf && !/^[A-Za-z]{2}$/.test(String(d.uf).trim())) erros.uf = 'UF com 2 letras.';
  const doc = String(d.documento || '').replace(/\D/g, '');
  if (d.documento && doc.length !== 11 && doc.length !== 14) erros.documento = 'CPF com 11 números ou CNPJ com 14.';
  return erros;
}
