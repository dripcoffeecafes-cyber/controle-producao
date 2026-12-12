// Camada de dados: modo local (só este aparelho) ou Firebase (equipe sincronizada).
// O app usa sempre a mesma interface, independente do modo.

const LS_PEDIDOS = 'cp_pedidos_v1';
const LS_CONFIG = 'cp_config_v1';
const SDK = 'https://www.gstatic.com/firebasejs/10.12.2';

export const CONFIG_PADRAO = { empresas: ['Drip Coffee Label', 'Blooming Club'] };

function lerLocal(chave, padrao) {
  try { const v = localStorage.getItem(chave); return v ? JSON.parse(v) : padrao; }
  catch { return padrao; }
}
function gravarLocal(chave, valor) {
  try { localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* armazenamento indisponível */ }
}

export function pedidosLocais() { return lerLocal(LS_PEDIDOS, []); }
export function limparPedidosLocais() { try { localStorage.removeItem(LS_PEDIDOS); } catch {} }

// ---------------- Modo local ----------------
export function criarStoreLocal() {
  const ouvintes = new Set();
  const ouvintesCfg = new Set();
  let pedidos = pedidosLocais();
  let config = lerLocal(LS_CONFIG, CONFIG_PADRAO);
  const emitir = () => ouvintes.forEach(cb => cb([...pedidos]));

  // sincroniza entre abas do mesmo navegador
  window.addEventListener('storage', e => {
    if (e.key === LS_PEDIDOS) { pedidos = pedidosLocais(); emitir(); }
    if (e.key === LS_CONFIG) { config = lerLocal(LS_CONFIG, CONFIG_PADRAO); ouvintesCfg.forEach(cb => cb(config)); }
  });

  return {
    modo: 'local',
    usuario: { email: 'este aparelho' },
    onUsuario(cb) { cb(this.usuario); return () => {}; },
    onPedidos(cb) { ouvintes.add(cb); cb([...pedidos]); return () => ouvintes.delete(cb); },
    async salvarPedido(p) {
      const i = pedidos.findIndex(x => x.id === p.id);
      if (i >= 0) pedidos[i] = p; else pedidos.push(p);
      gravarLocal(LS_PEDIDOS, pedidos); emitir();
    },
    async excluirPedido(id) {
      pedidos = pedidos.filter(x => x.id !== id);
      gravarLocal(LS_PEDIDOS, pedidos); emitir();
    },
    onConfig(cb) { ouvintesCfg.add(cb); cb(config); return () => ouvintesCfg.delete(cb); },
    async salvarConfig(c) { config = c; gravarLocal(LS_CONFIG, c); ouvintesCfg.forEach(cb => cb(c)); },

    // Coleções extras (itens e kits): mesma ideia dos pedidos
    onColecao(nome, cb) { const c = colecaoLocal(nome); c.ouvintes.add(cb); cb([...c.docs]); return () => c.ouvintes.delete(cb); },
    async salvarDoc(nome, d) {
      const c = colecaoLocal(nome);
      const i = c.docs.findIndex(x => x.id === d.id);
      if (i >= 0) c.docs[i] = d; else c.docs.push(d);
      if (!gravarLocalOk(c.chave, c.docs)) throw new Error('sem-espaco');
      c.emitir();
    },
    async excluirDoc(nome, id) {
      const c = colecaoLocal(nome);
      c.docs = c.docs.filter(x => x.id !== id);
      gravarLocal(c.chave, c.docs); c.emitir();
    },

    // Coleções públicas (catálogo e pedidos da página do cliente). No teste, ficam no aparelho
    // com o prefixo "pub_", e a página do cliente (kit/) lê e grava as mesmas chaves.
    onPublico(nome, cb) { return this.onColecao('pub_' + nome, cb); },
    salvarPublico(nome, d) { return this.salvarDoc('pub_' + nome, d); },
    excluirPublico(nome, id) { return this.excluirDoc('pub_' + nome, id); },

    // Fluxo de caixa (fluxo/banco/{nome} no Firebase). No teste fica no aparelho; na prévia, só na memória.
    onFluxo(nome, cb) { const c = fluxoLocal(nome); c.ouvintes.add(cb); cb(new Map(c.docs)); return () => c.ouvintes.delete(cb); },
    async gravarFluxo(nome, ops) {
      const c = fluxoLocal(nome);
      for (const o of ops) { if (o.dados) c.docs.set(o.id, limparDoc(o.dados)); else c.docs.delete(o.id); }
      c.salvar(); c.emitir();
    },
    onFluxoPagarme(cb) { cb(window.__PREVIA?.fluxoPagarme || null); return () => {}; },
    onFluxoMercadoPago(cb) { cb(window.__PREVIA?.fluxoMercadoPago || null); return () => {}; },
    onConferencia(cb) { cb(window.__PREVIA?.conferencia || null); return () => {}; },
  };
}

const fluxosLocais = {};
function fluxoLocal(nome) {
  if (fluxosLocais[nome]) return fluxosLocais[nome];
  const chave = `cp_fluxo_${nome}_v1`, memoria = !!window.__PREVIA;
  const c = { docs: new Map(memoria ? [] : Object.entries(lerLocal(chave, {}))), ouvintes: new Set() };
  c.emitir = () => c.ouvintes.forEach(cb => cb(new Map(c.docs)));
  c.salvar = () => { if (!memoria && !gravarLocalOk(chave, Object.fromEntries(c.docs))) throw new Error('sem-espaco'); };
  return (fluxosLocais[nome] = c);
}
// Firestore não aceita undefined: o documento vai como JSON puro
const limparDoc = d => JSON.parse(JSON.stringify(d));

const colecoesLocais = {};
function colecaoLocal(nome) {
  if (colecoesLocais[nome]) return colecoesLocais[nome];
  const chave = `cp_${nome}_v1`;
  const c = { chave, docs: lerLocal(chave, []), ouvintes: new Set() };
  c.emitir = () => c.ouvintes.forEach(cb => cb([...c.docs]));
  window.addEventListener('storage', e => { if (e.key === chave) { c.docs = lerLocal(chave, []); c.emitir(); } });
  return (colecoesLocais[nome] = c);
}
function gravarLocalOk(chave, valor) {
  try { localStorage.setItem(chave, JSON.stringify(valor)); return true; } catch { return false; }
}

// ---------------- Modo Firebase ----------------
// Os dados da equipe ficam em equipes/{chave}/... A chave nunca fica no código:
// vem da conta de quem entrou (membros/{uid}).

// App do Firebase e banco, criados uma vez só e usados pelo login (acesso.js) e pelos dados.
export const SDK_FIREBASE = SDK;
let base = null;
export function baseFirebase(firebaseConfig) {
  if (!base) base = (async () => {
    const [appMod, fs] = await Promise.all([
      import(`${SDK}/firebase-app.js`),
      import(`${SDK}/firebase-firestore.js`),
    ]);
    const app = appMod.initializeApp(firebaseConfig);
    // Cache offline: o app abre e mostra os pedidos mesmo sem internet,
    // e envia as alterações quando a conexão volta.
    let db;
    try {
      db = fs.initializeFirestore(app, {
        localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
      });
    } catch {
      db = fs.getFirestore(app);
    }
    return { app, db, fs, appMod };
  })();
  return base;
}

export async function criarStoreFirebase(firebaseConfig, chave) {
  const { db, fs } = await baseFirebase(firebaseConfig);

  const colPedidos = fs.collection(db, 'equipes', chave, 'pedidos');
  const docConfig = fs.doc(db, 'equipes', chave, 'config', 'geral');

  const store = {
    modo: 'firebase',

    onPedidos(cb, onErro) {
      return fs.onSnapshot(colPedidos,
        snap => cb(snap.docs.map(d => ({ ...d.data(), id: d.id }))),
        err => onErro && onErro(err));
    },
    async salvarPedido(p) {
      const { id, ...dados } = p;
      // não espera o servidor: com o cache offline a gravação aparece na hora
      fs.setDoc(fs.doc(colPedidos, id), dados).catch(e => store._onErro && store._onErro(e));
    },
    async excluirPedido(id) {
      fs.deleteDoc(fs.doc(colPedidos, id)).catch(e => store._onErro && store._onErro(e));
    },
    onConfig(cb) {
      return fs.onSnapshot(docConfig,
        snap => cb(snap.exists() ? { ...CONFIG_PADRAO, ...snap.data() } : CONFIG_PADRAO),
        () => cb(CONFIG_PADRAO));
    },
    async salvarConfig(c) { await fs.setDoc(docConfig, c, { merge: true }); },

    // Coleções extras (itens e kits) ficam ao lado dos pedidos: equipes/{chave}/{nome}
    onColecao(nome, cb, onErro) {
      return fs.onSnapshot(fs.collection(db, 'equipes', chave, nome),
        snap => cb(snap.docs.map(d => ({ ...d.data(), id: d.id }))),
        err => onErro && onErro(err));
    },
    async salvarDoc(nome, d) {
      const { id, ...dados } = d;
      fs.setDoc(fs.doc(db, 'equipes', chave, nome, id), dados).catch(e => store._onErro && store._onErro(e));
    },
    async excluirDoc(nome, id) {
      fs.deleteDoc(fs.doc(db, 'equipes', chave, nome, id)).catch(e => store._onErro && store._onErro(e));
    },

    // Coleções públicas, fora da equipe: "catalogo" (a página do cliente lê) e "solicitacoes"
    // (pedidos que a página do cliente envia). Só quem entrou com a conta grava ou lê os pedidos.
    onPublico(nome, cb, onErro) {
      return fs.onSnapshot(fs.collection(db, nome),
        snap => cb(snap.docs.map(d => ({ ...d.data(), id: d.id }))),
        err => onErro && onErro(err));
    },
    async salvarPublico(nome, d) {
      const { id, ...dados } = d;
      await fs.setDoc(fs.doc(db, nome, id), dados);
    },
    async excluirPublico(nome, id) {
      await fs.deleteDoc(fs.doc(db, nome, id));
    },

    // Financeiro: um documento só (financeiro/recebiveis), gravado pelo coletor. O app só lê,
    // e as regras só deixam ler quem tem financeiro: true no perfil.
    onFinanceiro(cb, onErro) {
      return fs.onSnapshot(fs.doc(db, 'financeiro', 'recebiveis'),
        snap => cb(snap.exists() ? snap.data() : null),
        err => onErro && onErro(err));
    },
    // Atendimento do robô (WhatsApp e Instagram): um documento só (financeiro/atendimento), gravado pelo coletor.
    onAtendimento(cb, onErro) {
      return fs.onSnapshot(fs.doc(db, 'financeiro', 'atendimento'),
        snap => cb(snap.exists() ? snap.data() : null),
        err => onErro && onErro(err));
    },
    // Vendas: documentos vendas/* (pagarme_AAAA-MM, mercadopago_AAAA-MM...), gravados pelo coletor.
    // Mesma regra do Financeiro: só quem tem financeiro: true lê. Entrega { id: dados }.
    onVendas(cb, onErro) {
      return fs.onSnapshot(fs.collection(db, 'vendas'),
        snap => cb(Object.fromEntries(snap.docs.map(d => [d.id, d.data()]))),
        err => onErro && onErro(err));
    },

    // Fluxo de caixa: fluxo/banco/{lancamentos|contas|categorias|config|registro}. Lê e grava só quem tem financeiro: true.
    // Entrega Map(id -> dados). Gravação em lotes (até 400 por vez); dados null = apagar.
    onFluxo(nome, cb, onErro) {
      return fs.onSnapshot(fs.collection(db, 'fluxo', 'banco', nome),
        snap => cb(new Map(snap.docs.map(d => [d.id, d.data()]))),
        err => onErro && onErro(err));
    },
    async gravarFluxo(nome, ops) {
      for (let i = 0; i < ops.length; i += 400) {
        const lote = fs.writeBatch(db);
        for (const o of ops.slice(i, i + 400)) {
          const ref = fs.doc(db, 'fluxo', 'banco', nome, o.id);
          if (o.dados) lote.set(ref, limparDoc(o.dados)); else lote.delete(ref);
        }
        await lote.commit();
      }
    },
    // Recebíveis do Pagar.me linha a linha (financeiro/fluxo_pagarme), gravados pelo coletor: a conciliação automática lê daqui
    onFluxoPagarme(cb, onErro) {
      return fs.onSnapshot(fs.doc(db, 'financeiro', 'fluxo_pagarme'),
        snap => cb(snap.exists() ? snap.data() : null),
        err => onErro && onErro(err));
    },
    onFluxoMercadoPago(cb, onErro) {
      return fs.onSnapshot(fs.doc(db, 'financeiro', 'fluxo_mercadopago'),
        snap => cb(snap.exists() ? snap.data() : null),
        err => onErro && onErro(err));
    },
    // Conferência diária contra as fontes (financeiro/conferencia), gravada pelo coletor na rodada das 3h. O app só lê.
    onConferencia(cb, onErro) {
      return fs.onSnapshot(fs.doc(db, 'financeiro', 'conferencia'),
        snap => cb(snap.exists() ? snap.data() : null),
        err => onErro && onErro(err));
    },
  };
  return store;
}
