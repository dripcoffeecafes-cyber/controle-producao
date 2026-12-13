// Kits: o Painel dos kits da loja de presentes dentro do app (pedido do Adriano, 13/12/2026).
// Quem cuida do painel é o projeto "Online - Blooming e Drip Coffee Label" (repositório Kits); aqui só se abre o quadro.
// Nada do painel é copiado para cá: é o mesmo painel do endereço direto, igual nos dois lugares.
// - Ao abrir a tela, o app pede ao painel (POST /api/erp/sessao, corpo {firebaseToken}, sem cabeçalho Authorization) uma sessão;
//   o painel confere o login do Firebase e se a pessoa é membro ativo (membros/{uid}.ativo) e devolve o link (vale 12 h).
//   Recusa = 403. O link fica só na aba aberta (sessionStorage), nunca em log nem no banco.
// - Só cafes.bloomingclub.com.br pode pedir a sessão e abrir o quadro (ERP_ORIGENS no projeto Kits). Mudou o endereço do app,
//   avisar o outro projeto.

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const PAINEL_KITS = 'https://kits.cafes-a81.workers.dev';
export const ORIGEM_APP = 'https://cafes.bloomingclub.com.br';
const LS_SESSAO = 'cp_kits_sessao';
const FOLGA = 10 * 60000; // pede outra sessão quando faltam menos de 10 min

// Confere a resposta do painel e devolve { url, expira } (exportado para o teste)
export function lerSessao(status, d = {}, agora = Date.now()) {
  if (status === 401 || status === 403) throw new Error('Acesso aos Kits não liberado para esta conta.');
  const url = String(d?.url || '');
  if (status !== 201 && status !== 200) throw new Error(d?.erro || `O painel dos Kits não abriu (HTTP ${status}).`);
  if (!url.startsWith(`${PAINEL_KITS}/painel/`)) throw new Error('O painel dos Kits devolveu um endereço inesperado.');
  const horas = Number(d.validadeHoras) > 0 ? Number(d.validadeHoras) : 12;
  return { url, expira: agora + horas * 3600000 };
}

export function criarKitsPainel(ctx) {
  // ctx: { pode: () => boolean, tokenLogin: () => Promise<string> }
  const area = $('#areaPainelKits');
  const K = { abrindo: false, erro: '' };

  function sessaoGuardada() {
    try {
      const s = JSON.parse(sessionStorage.getItem(LS_SESSAO) || 'null');
      return s && s.url && s.expira - Date.now() > FOLGA ? s : null;
    } catch { return null; }
  }
  async function pedirLink() {
    if (location.origin !== ORIGEM_APP) throw new Error('O painel dos Kits só abre no endereço do app: cafes.bloomingclub.com.br.');
    const guardada = sessaoGuardada();
    if (guardada) return guardada.url;
    const token = await ctx.tokenLogin();
    if (!token) throw new Error('Entre de novo no app com a sua conta.');
    let r;
    try { r = await fetch(`${PAINEL_KITS}/api/erp/sessao`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ firebaseToken: token }) }); }
    catch { throw new Error('Não deu para falar com o painel dos Kits agora. Verifique a internet.'); }
    const d = await r.json().catch(() => ({}));
    const s = lerSessao(r.status, d);
    try { sessionStorage.setItem(LS_SESSAO, JSON.stringify(s)); } catch {}
    return s.url;
  }

  const quadro = () => area.querySelector('#kitsQuadro');

  // O quadro ocupa toda a área de conteúdo: do fim do título até a barra de baixo (celular) ou o fim da tela (computador)
  function ajustarAltura() {
    if (area.hidden) return;
    const barra = document.querySelector('.areas');
    let embaixo = 0;
    if (barra && getComputedStyle(barra).position === 'fixed') {
      const r = barra.getBoundingClientRect();
      if (r.top > innerHeight / 2) embaixo = Math.max(0, innerHeight - r.top);
    }
    const topo = area.getBoundingClientRect().top + scrollY;
    area.style.height = `${Math.max(360, Math.floor(innerHeight - topo - embaixo))}px`;
  }
  addEventListener('resize', ajustarAltura);
  visualViewport?.addEventListener?.('resize', ajustarAltura);

  function aviso(titulo, texto, tentar = true) {
    area.innerHTML = `<div class="ge-pagina"><div class="ge-vazio-grande"><h2>${esc(titulo)}</h2><p>${esc(texto)}</p>${tentar ? '<p><button type="button" class="btn btn-primary" data-kits-tentar>Tentar de novo</button></p>' : ''}</div></div>`;
    area.querySelector('[data-kits-tentar]')?.addEventListener('click', () => { K.erro = ''; render(); });
  }

  async function render() {
    area.classList.add('kits-area');
    if (!ctx.pode()) { area.style.height = ''; return aviso('Kits', 'Entre no app com a sua conta para abrir o painel dos Kits.', false); }
    if (K.erro) { area.style.height = ''; return aviso('Kits', K.erro); }
    const fr = quadro();
    if (fr && fr.getAttribute('src') && sessaoGuardada()) { ajustarAltura(); return; } // já aberto: mantém onde a pessoa estava
    if (K.abrindo) return;
    K.abrindo = true;
    area.innerHTML = '<div class="ge-pagina"><p class="ge-carregando">Abrindo o painel dos Kits…</p></div>';
    try {
      const url = await pedirLink();
      // allow: fotos pela câmera e área de transferência; sem sandbox para o painel poder abrir a escolha de arquivo
      area.innerHTML = `<iframe id="kitsQuadro" class="kits-quadro" title="Painel dos Kits" referrerpolicy="no-referrer" allow="camera; clipboard-read; clipboard-write; fullscreen"></iframe>`;
      quadro().setAttribute('src', url);
      ajustarAltura();
    } catch (e) {
      K.erro = e.message || 'O painel dos Kits não abriu agora.';
      area.style.height = '';
      aviso('Kits', K.erro);
    } finally { K.abrindo = false; }
  }

  // ao sair da conta, o link guardado vai embora junto
  function esquecer() {
    try { sessionStorage.removeItem(LS_SESSAO); } catch {}
    K.erro = '';
    area.innerHTML = '';
    area.style.height = '';
  }

  return { render, ajustarAltura, esquecer };
}
