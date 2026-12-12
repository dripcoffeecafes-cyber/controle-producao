// Login da equipe: e-mail e senha ou conta Google (Firebase Authentication).
// Cada pessoa tem um documento em membros/{uid} com nome, e-mail, papel (admin ou equipe),
// se está ativa e a chave da equipe (só enquanto estiver ativa).
// Quem cria as contas é o administrador, em Ajustes > Equipe: o app cria a conta com uma
// senha aleatória e manda o e-mail de "redefinir senha", para a pessoa criar a dela.
import { baseFirebase, SDK_FIREBASE } from './store.js';

const LS_MEMBRO = 'cp_membro';

const MENSAGENS = {
  'auth/invalid-email': 'Esse e-mail não parece certo. Confira e tente de novo.',
  'auth/missing-password': 'Digite a senha.',
  'auth/invalid-credential': 'E-mail ou senha incorretos.',
  'auth/wrong-password': 'E-mail ou senha incorretos.',
  'auth/user-not-found': 'E-mail ou senha incorretos.',
  'auth/user-disabled': 'Esta conta foi desativada. Fale com a administração.',
  'auth/too-many-requests': 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.',
  'auth/network-request-failed': 'Sem conexão com a internet. Tente de novo quando a conexão voltar.',
  'auth/email-already-in-use': 'Já existe uma conta com esse e-mail no Firebase, mas ela não está na lista da equipe.',
  'auth/operation-not-allowed': 'Esse jeito de entrar ainda não foi ativado no Firebase.',
  'auth/popup-closed-by-user': 'A janela do Google foi fechada antes de terminar. Se ela não voltou sozinha para o app, entre com e-mail e senha.',
  'auth/popup-blocked': 'O navegador bloqueou a janela do Google. Libere as janelas pop-up para este site e tente de novo.',
  'auth/account-exists-with-different-credential': 'Esse e-mail já tem conta com senha. Entre com o e-mail e a senha.',
  'auth/unauthorized-domain': 'Este endereço ainda não está autorizado no Firebase.',
  'permission-denied': 'Sem permissão para essa ação.',
};
export function mensagemErro(err) {
  return MENSAGENS[err?.code] || 'Não deu certo agora. Tente de novo em instantes.';
}

// Último perfil lido, para o app abrir sem internet
export function perfilGuardado(uid) {
  try {
    const p = JSON.parse(localStorage.getItem(LS_MEMBRO) || 'null');
    return p && p.uid === uid ? p : null;
  } catch { return null; }
}
function guardarPerfil(p) {
  try { if (p) localStorage.setItem(LS_MEMBRO, JSON.stringify(p)); else localStorage.removeItem(LS_MEMBRO); } catch {}
}

const senhaAleatoria = () => {
  const a = new Uint8Array(24); crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)) + 'Aa1!';
};

export async function criarAcesso(firebaseConfig) {
  const [{ app, db, fs, appMod }, au] = await Promise.all([
    baseFirebase(firebaseConfig),
    import(`${SDK_FIREBASE}/firebase-auth.js`),
  ]);
  // Sessão guardada no aparelho (o app instalado continua conectado)
  const auth = au.initializeAuth(app, { persistence: [au.indexedDBLocalPersistence, au.browserLocalPersistence] });
  auth.languageCode = 'pt-BR';

  const docMembro = uid => fs.doc(db, 'membros', uid);
  // Depois de criar a senha, o e-mail traz um botão "Continuar" que volta para o app
  const voltarParaApp = () => ({ url: location.origin + location.pathname });

  async function enviarEmailSenha(email) {
    try {
      await au.sendPasswordResetEmail(auth, email, voltarParaApp());
    } catch (err) {
      // endereço do app ainda não autorizado no Firebase: manda sem o botão de voltar
      if (err?.code === 'auth/unauthorized-continue-uri' || err?.code === 'auth/invalid-continue-uri') {
        await au.sendPasswordResetEmail(auth, email);
      } else throw err;
    }
  }

  return {
    onUsuario(cb) { return au.onAuthStateChanged(auth, u => cb(u ? { uid: u.uid, email: u.email } : null)); },

    // Login atual (ID token do Firebase), que o robô de atendimento confere antes de abrir o painel
    async tokenLogin() { return auth.currentUser ? auth.currentUser.getIdToken() : ''; },

    async entrar(email, senha) { await au.signInWithEmailAndPassword(auth, email.trim(), senha); },

    // Conta Google. Para Gmail, o Firebase junta com a conta criada pelo administrador
    // (mesmo uid), então o acesso continua o mesmo.
    // redirecionar = true (app instalado no iPhone, onde a janela não abre): vai para a página
    // do Google e volta para o app; o resultado chega por onUsuario (erros em resultadoGoogle).
    async entrarComGoogle({ redirecionar = false } = {}) {
      const provedor = new au.GoogleAuthProvider();
      provedor.setCustomParameters({ prompt: 'select_account' });
      if (redirecionar) await au.signInWithRedirect(auth, provedor, au.browserPopupRedirectResolver);
      else await au.signInWithPopup(auth, provedor, au.browserPopupRedirectResolver);
    },
    // Ao abrir o app depois de voltar do Google: devolve o erro, se houve (null se deu certo ou não veio do Google)
    async resultadoGoogle() {
      try { await au.getRedirectResult(auth, au.browserPopupRedirectResolver); return null; }
      catch (err) { return err; }
    },

    async sair() {
      guardarPerfil(null);
      try { localStorage.removeItem('cp_chave'); } catch {}
      await au.signOut(auth);
    },

    async esqueciSenha(email) {
      try { await enviarEmailSenha(email.trim()); }
      catch (err) { if (err?.code !== 'auth/user-not-found') throw err; } // não revela se o e-mail existe
    },

    // Perfil de quem entrou. Sem internet, usa o último perfil guardado no aparelho.
    async meuPerfil(uid) {
      try {
        const snap = await fs.getDoc(docMembro(uid));
        const p = snap.exists() ? { ...snap.data(), uid } : null;
        guardarPerfil(p);
        return p;
      } catch (err) {
        if (err?.code === 'permission-denied') { guardarPerfil(null); return null; }
        const salvo = perfilGuardado(uid);
        if (salvo) return salvo;
        throw err;
      }
    },

    // ----- Só para o administrador -----
    onMembros(cb, onErro) {
      return fs.onSnapshot(fs.collection(db, 'membros'),
        snap => cb(snap.docs.map(d => ({ ...d.data(), uid: d.id }))),
        err => onErro && onErro(err));
    },

    async adicionarPessoa({ nome, email, chave, quem }) {
      email = email.trim().toLowerCase();
      // Cria a conta numa instância separada, para quem está cadastrando continuar conectado
      const sec = appMod.initializeApp(firebaseConfig, `cadastro-${Date.now()}`);
      let uid;
      try {
        const authSec = au.initializeAuth(sec, { persistence: au.inMemoryPersistence });
        const cred = await au.createUserWithEmailAndPassword(authSec, email, senhaAleatoria());
        uid = cred.user.uid;
        await au.signOut(authSec);
      } finally {
        appMod.deleteApp(sec).catch(() => {});
      }
      await fs.setDoc(docMembro(uid), {
        nome: nome.trim(), email, papel: 'equipe', ativo: true, chave,
        criadoEm: new Date().toISOString(), criadoPor: quem,
      });
      await enviarEmailSenha(email);
      return uid;
    },

    async bloquear(uid, quem) {
      await fs.updateDoc(docMembro(uid), {
        ativo: false, chave: fs.deleteField(), atualizadoEm: new Date().toISOString(), atualizadoPor: quem,
      });
    },
    async liberar(uid, chave, quem) {
      await fs.updateDoc(docMembro(uid), { ativo: true, chave, atualizadoEm: new Date().toISOString(), atualizadoPor: quem });
    },
    // Acesso ao Financeiro (recebíveis): só o administrador liga ou desliga
    async definirFinanceiro(uid, valor, quem) {
      await fs.updateDoc(docMembro(uid), { financeiro: !!valor, atualizadoEm: new Date().toISOString(), atualizadoPor: quem });
    },
    reenviarSenha: email => enviarEmailSenha(email),
  };
}
