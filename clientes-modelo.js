// Clientes: a Betalabs é a única fonte do cadastro (regra do Adriano, 07/12/2026). O coletor copia o cadastro
// completo de cada cliente para vendas/clientes_betalabs_pN (só os sócios leem); aqui ele é ligado às vendas e às
// assinaturas pelo código do cliente na Betalabs. Venda sem cliente da Betalabs (Mercado Livre, Pagar.me que não
// casou) fica como "Cliente não informado". Venda lançada no app sem cliente da Betalabs: se o nome digitado é igual ao de
// um só cliente da Betalabs, liga a ele; senão vira "cliente sem dados", só com o nome (Adriano, 17/12/2026). Nada é
// cadastrado, juntado ou alterado na Betalabs.
// Função pura: não lê nem grava nada.

export const NAO_INFORMADO = 'Cliente não informado';
export const SEM_DADOS = 'Cliente sem dados';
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
  for (const v of vendas) {
    let id = v.cliente?.id;
    if (!id && v.manual && v.nomeInformado) {
      const k = chaveNome(v.nomeInformado);
      id = porNome.get(k);
      if (!id && k) { id = `sd:${k}`; if (!clientes.has(id)) clientes.set(id, { ...novo(id, String(v.nomeInformado).trim(), null), idBetalabs: '', semDados: true }); }
    }
    if (!id || !(String(id).startsWith('bl:') || String(id).startsWith('sd:'))) continue;
    if (!clientes.has(id)) clientes.set(id, novo(id, v.cliente.nome, null)); // cadastro ainda não chegou do coletor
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
