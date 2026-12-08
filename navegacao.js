// Navegação do app: pilha de telas e o "voltar" (seta do topo no celular, botão/gesto voltar do Android
// e voltar do navegador). Pedido do Adriano em 08/12/2026: no celular, saber onde está e voltar à tela anterior.
//
// Regras:
// - Barra de baixo (ou a primeira tela ao abrir) = tela principal: a pilha recomeça nela, sem seta no topo.
// - Tela aberta pelo "Mais" ou por um número/botão de outra tela = tela por cima: aparece a seta, que volta.
//   Duas telas seguidas pelo "Mais" não se empilham (a seta volta para onde se estava antes do "Mais").
// - Sub-telas (ex.: abas do Fluxo de caixa) que saem da tela padrão empilham uma vez; trocar entre elas substitui.
// - Voltar fecha primeiro o que está por cima (janela ou painel de detalhes), depois a tela empilhada; numa tela
//   principal que não é a inicial, vai para a inicial; na inicial, o próximo voltar sai do app.
// - O navegador guarda só uma entrada extra ("armado"): cada voltar do aparelho cai no popstate e é tratado aqui.
// Só cuida de navegação: não lê nem grava dados.
//
// ctx: { irPara(area), areaAtual(), inicio(), sub: { [area]: { padrao, ler(), ir(v), nome(v) } },
//        fecharCamada() -> bool (fecha janela/painel aberto), temCamada() -> bool, aoMudar(info), animar?(sentido), win? }
export function criarNavegacao(ctx) {
  const W = ctx.win || window;
  const N = { pilha: [], armado: false, ignorar: false, restaurando: false, yAntes: 0 };
  const topo = () => N.pilha[N.pilha.length - 1];
  const cfg = area => ctx.sub?.[area] || null;
  const lerSub = area => { const c = cfg(area); if (!c) return ''; const v = c.ler(); return v == null ? null : v; };
  const igual = (a, b) => !!a && !!b && a.area === b.area && (a.sub || '') === (b.sub || '');
  const quadro = fn => (W.requestAnimationFrame ? W.requestAnimationFrame(() => W.requestAnimationFrame(fn)) : setTimeout(fn, 0));

  const podeVoltar = () => ctx.temCamada() || N.pilha.length > 1 || ctx.areaAtual() !== ctx.inicio();
  function armar() {
    if (N.armado || N.ignorar || !podeVoltar()) return;
    W.history.pushState({ cpNav: 1 }, '');
    N.armado = true;
  }
  // nada mais para voltar: tira a entrada extra, para o próximo voltar do aparelho sair do app de primeira
  function desarmar() {
    if (!N.armado || N.ignorar || podeVoltar()) return;
    N.ignorar = true;
    W.history.back();
  }
  function mudou() {
    const t = topo(), c = t && cfg(t.area);
    const emSub = !!(c && t.sub && t.sub !== c.padrao);
    ctx.aoMudar?.({ area: t?.area, sub: emSub ? t.sub : '', nomeSub: emSub ? c.nome?.(t.sub) || '' : '', seta: N.pilha.length > 1 });
    if (podeVoltar()) armar(); else desarmar();
  }

  // irPara avisa antes de trocar de área. modo: 'raiz' (barra de baixo / abertura), 'mais' (folha Mais), '' (de dentro de uma tela)
  function antesDeIr(area, modo = '') {
    if (N.restaurando) return;
    const t = topo();
    if (t) t.y = W.scrollY || 0;
    const nova = { area, sub: null, mais: modo === 'mais' };
    if (modo === 'raiz' || !t) N.pilha = [nova];
    else if (t.area === area) return;
    else if (modo === 'mais' && t.mais && N.pilha.length > 1) N.pilha[N.pilha.length - 1] = nova;
    else N.pilha.push(nova);
  }
  // depois que a tela foi desenhada
  function depoisDeIr(area, modo = '') {
    if (N.restaurando) return;
    const c = cfg(area);
    // tocar na barra leva ao começo da seção (ex.: Fluxo de caixa volta para a Visão geral)
    if (modo === 'raiz' && c) { const v = c.ler(); if (v != null && v !== c.padrao) { N.restaurando = true; try { c.ir(c.padrao); } finally { N.restaurando = false; } } }
    sincronizar();
    mudou();
  }

  // confere a sub-tela atual contra a pilha (chamado antes e depois de cada toque)
  function sincronizar() {
    if (N.restaurando) return false;
    const t = topo(), area = ctx.areaAtual();
    if (!t || t.area !== area) return false;
    const s = lerSub(area);
    if (s == null) return false; // a tela ainda não desenhou as abas
    if (t.sub == null) { t.sub = s; return false; }
    if (s === t.sub) return false;
    const c = cfg(area);
    if (c && t.sub && t.sub !== c.padrao) t.sub = s; // troca entre sub-telas: substitui
    else { t.y = N.yAntes; N.pilha.push({ area, sub: s }); }
    while (N.pilha.length > 1 && igual(topo(), N.pilha[N.pilha.length - 2])) N.pilha.pop();
    return true;
  }

  function restaurar(e, sentido = 'volta') {
    N.restaurando = true;
    try {
      if (ctx.areaAtual() !== e.area) ctx.irPara(e.area);
      const c = cfg(e.area);
      if (c && e.sub != null && c.ler() !== e.sub) c.ir(e.sub);
    } finally { N.restaurando = false; }
    ctx.animar?.(sentido);
    const y = e.y || 0;
    quadro(() => W.scrollTo(0, y));
    mudou();
  }

  function voltar() {
    if (ctx.fecharCamada()) { mudou(); return true; }
    if (N.pilha.length > 1) { N.pilha.pop(); restaurar(topo()); return true; }
    const ini = ctx.inicio();
    if (ctx.areaAtual() !== ini) { N.pilha = [{ area: ini, sub: null }]; restaurar(topo()); return true; }
    return false;
  }

  W.addEventListener('popstate', () => {
    if (N.ignorar) { N.ignorar = false; N.armado = false; armar(); return; }
    if (!N.armado) return;
    N.armado = false;
    voltar();
    armar();
  });
  // antes do toque: guarda a rolagem e confere a sub-tela; depois do toque: vê se a tela mudou
  W.document.addEventListener('click', () => { N.yAntes = W.scrollY || 0; sincronizar(); }, true);
  W.document.addEventListener('click', () => setTimeout(() => { if (sincronizar()) { ctx.animar?.('vai'); mudou(); } }, 0));

  return {
    antesDeIr, depoisDeIr, mudou, armar,
    // seta do topo: usa o histórico quando está armado, para o voltar do aparelho continuar certo
    voltarTopo() { if (N.armado && !N.ignorar) W.history.back(); else voltar(); },
    voltar, pilha: () => N.pilha.map(e => ({ ...e })),
  };
}
