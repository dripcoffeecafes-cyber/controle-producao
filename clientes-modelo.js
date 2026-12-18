// Clientes: a Betalabs é a fonte do cadastro (regra do Adriano, 07/12/2026). O coletor copia o cadastro
// completo de cada cliente para vendas/clientes_betalabs_pN (só os sócios leem); aqui ele é ligado às vendas e às
// assinaturas pelo código do cliente na Betalabs. Venda lançada no app sem cliente da Betalabs: se o nome digitado é igual
// ao de um só cliente, liga a ele; senão vira "cliente sem dados", só com o nome (Adriano, 17/12/2026).
// Venda da Pagar.me sem pedido na Betalabs (link criado direto na Pagar.me): o cliente vem da Pagar.me, com nome, e-mail,
// CPF/CNPJ e telefone (Adriano, 18/12/2026: "pegar o nome e os dados desse cliente na pagar.me e fazer o cadastro, e caso
// já tivesse outra venda, conciliar"). Concilia com a Betalabs pelo CPF/CNPJ, depois e-mail, depois nome igual a um só
// cliente; senão vira um cadastro do app ("Cadastro da Pagar.me"), e as outras vendas da mesma pessoa (mesmo documento,
// e-mail ou nome, inclusive venda lançada no app) entram nele. O cadastro fica só no app: nada é criado, juntado ou alterado
// na Betalabs nem na Pagar.me. Venda sem cliente em fonte nenhuma (Mercado Livre) fica como "Cliente não informado".
// Função pura: não lê nem grava nada.

export const NAO_INFORMADO = 'Cliente não informado';
export const SEM_DADOS = 'Cliente sem dados';
const digitos = t => { const d = String(t || '').replace(/\D/g, ''); return d.length === 11 || d.length === 14 ? d : ''; };
const chaveEmail = t => { const e = String(t || '').trim().toLowerCase(); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : ''; };
// dados do cliente da Pagar.me no formato do cadastro da Betalabs (o que a Pagar.me não manda fica vazio)
const cadastroPg = p => ({ id: String(p.id || ''), nome: String(p.nome || '').trim(), pj: !!p.pj, documento: p.documento || null, email: p.email || null,
  telefones: p.telefones || [], enderecos: [], origem: 'Pagar.me' });
function completar(c, p) { // outra venda da mesma pessoa pode trazer o que a primeira não trouxe
  if (!c?.cadastro) return;
  const d = c.cadastro;
  if (!d.documento && p.documento) d.documento = p.documento;
  if (!d.email && p.email) { d.email = p.email; c.email = p.email; }
  if (!(d.telefones || []).length && (p.telefones || []).length) { d.telefones = p.telefones; c.telefone = telefoneTexto(p.telefones[0]); }
}
const chaveNome = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// lê as partes gravadas pelo coletor
export function lerCadastro(docs = {}) {
  const n = docs.clientes_betalabs?.partes || 0, lista = [];
  for (let i = 1; i <= n; i++) lista.push(...(docs[`clientes_betalabs_p${i}`]?.clientes || []));
  return lista.filter(c => c && c.id != null);
}

export const telefoneTexto = t => (t ? [t.ddd ? `(${t.ddd})` : '', t.numero || ''].join(' ').trim() : '');
export const enderecoTexto = e => (e ? [[e.rua, e.numero].filter(Boolean).join(', '), e.complemento, e.bairro, [e.cidade, e.uf].filter(Boolean).join(' / '), e.cep ? `CEP ${e.cep}` : ''].filter(Boolean).join(' · ') : '');
const principal = c => c?.enderecos?.[0] || null;

// liga cadastro, vendas e assinaturas. Cliente = um cliente da Betalabs (id "bl:<código>").
export function unificar(vendas = [], cadastro = [], assinaturas = []) {
  const clientes = new Map();
  const novo = (id, nome, cad) => ({
    id, nome: cad?.nome || nome || 'Cliente sem nome', cadastro: cad || null, idBetalabs: id.slice(3),
    vendas: [], assinaturas: [], total: 0, pedidos: 0, ticket: 0, primeira: '', ultima: '', clube: false, canais: new Set(),
    email: cad?.email || '', telefone: telefoneTexto(cad?.telefones?.[0]), cidade: principal(cad)?.cidade || '', uf: principal(cad)?.uf || '',
    clienteDesde: cad?.criadoEm || '',
  });
  for (const c of cadastro) { const id = `bl:${c.id}`; clientes.set(id, novo(id, c.nome, c)); }
  const deVenda = new Map();
  // nome -> cliente da Betalabs (só nomes que não se repetem no cadastro)
  const porNome = new Map(), repetidos = new Set();
  for (const c of cadastro) { const k = chaveNome(c.nome); if (!k) continue; if (porNome.has(k)) repetidos.add(k); else porNome.set(k, `bl:${c.id}`); }
  for (const k of repetidos) porNome.delete(k);
  // CPF/CNPJ e e-mail que não se repetem no cadastro da Betalabs
  const unico = (lista, chave) => { const m = new Map(), rep = new Set(); for (const c of lista) { const k = chave(c); if (!k) continue; if (m.has(k)) rep.add(k); else m.set(k, `bl:${c.id}`); } for (const k of rep) m.delete(k); return m; };
  const porDoc = unico(cadastro, c => digitos(c.documento)), porEmail = unico(cadastro, c => chaveEmail(c.email));
  // cliente da Pagar.me (venda sem pedido na Betalabs) -> cliente da Betalabs ou cadastro do app pg:<documento, e-mail ou código>
  const pgDoc = new Map(), pgEmail = new Map(), pgNome = new Map(), dePg = new Map();
  for (const v of vendas) {
    const p = v.cliente?.id ? null : v.clientePg; if (!p) continue;
    const d = digitos(p.documento), e = chaveEmail(p.email), k = chaveNome(p.nome);
    let id = (d && porDoc.get(d)) || (e && porEmail.get(e)) || (k && porNome.get(k)) || (d && pgDoc.get(d)) || (e && pgEmail.get(e)) || (k && pgNome.get(k));
    if (!id) {
      id = `pg:${p.id || k}`;
      clientes.set(id, { ...novo(id, String(p.nome || '').trim(), cadastroPg(p)), idBetalabs: '', doPagarme: true });
    } else if (id.startsWith('pg:')) completar(clientes.get(id), p);
    if (id.startsWith('pg:')) { if (d) pgDoc.set(d, id); if (e) pgEmail.set(e, id); if (k && !pgNome.has(k)) pgNome.set(k, id); }
    dePg.set(v.id, id);
  }
  for (const v of vendas) {
    let id = v.cliente?.id || dePg.get(v.id);
    if (!id && v.manual && v.nomeInformado) {
      const k = chaveNome(v.nomeInformado);
      id = porNome.get(k) || pgNome.get(k);
      if (!id && k) { id = `sd:${k}`; if (!clientes.has(id)) clientes.set(id, { ...novo(id, String(v.nomeInformado).trim(), null), idBetalabs: '', semDados: true }); }
    }
    if (!id || !/^(bl|sd|pg):/.test(String(id))) continue;
    if (!clientes.has(id)) clientes.set(id, novo(id, v.cliente?.nome, null)); // cadastro ainda não chegou do coletor
    const c = clientes.get(id);
    deVenda.set(v.id, id);
    c.vendas.push(v);
    c.pedidos++; c.total += Number(v.valor) || 0;
    if (!c.primeira || v.data < c.primeira) c.primeira = v.data;
    if (v.data >= c.ultima) c.ultima = v.data;
    if (v.canal === 'clube') c.clube = true;
    c.canais.add(v.canal);
  }
  for (const a of assinaturas) {
    if (a.cliente?.id == null) continue;
    const id = `bl:${a.cliente.id}`;
    if (!clientes.has(id)) clientes.set(id, novo(id, a.cliente.nome, null));
    const c = clientes.get(id);
    c.assinaturas.push(a);
    if (['active', 'paused', 'overdue', 'processing'].includes(a.status)) c.assinante = true;
  }
  for (const c of clientes.values()) {
    c.ticket = c.pedidos ? c.total / c.pedidos : 0;
    c.vendas.sort((a, b) => (a.data < b.data ? 1 : -1));
    if (c.assinaturas.length) c.clube = true;
  }
  return { clientes: [...clientes.values()], porId: clientes, deVenda };
}
