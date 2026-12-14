// Atendimento: o robô do WhatsApp e do Instagram dentro do app (pedido do Adriano, 12/12/2026).
// Quem cuida do robô é o projeto "Online - Blooming e Drip Coffee Label" (repositório atendimento-ia); aqui só usamos.
// - Números: o coletor (gestao-coletor) lê a API de leitura do robô a cada coleta e grava financeiro/atendimento.
//   O app só lê esse documento (mesma regra do Financeiro: só os sócios).
// - Conversas: "Abrir conversas" pede ao robô (POST /api/v1/sessao, corpo {firebaseToken}, sem cabeçalho Authorization) um
//   link do painel; o robô confere o login do Firebase (projeto producao-blooming-app) e se a pessoa está ativa em membros/{uid},
//   e devolve o link (vale 12 h), que o app abre por cima da tela. Nenhuma chave do robô vem para o app (o repositório é
//   público). Dentro do painel a equipe responde e pausa o robô: isso acontece no robô, não nas fontes do sistema.

import { colunas, legenda, ligarDicas } from './graficos.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => (Number(v) || 0).toLocaleString('pt-BR');

export const ROBO = 'https://atendimento-ia.cafes-a81.workers.dev';
const LS_SESSAO = 'cp_atendimento_sessao';

export const PERIODOS = [{ id: '1', nome: 'Hoje' }, { id: '7', nome: '7 dias' }, { id: '30', nome: '30 dias' }];
export const MOTIVOS = { 'clube-assinante': 'Assinante do Clube', 'clube-novo': 'Quer assinar o Clube', passagem: 'Outros assuntos' };
const MODOS = { ativo: ['Robô atendendo todo mundo', 'ok'], teste: ['Robô em teste (só números de teste)', 'alerta'], desligado: ['Robô desligado', 'erro'] };

function haQuanto(iso) {
  const t = new Date(iso);
  if (isNaN(t)) return '';
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 2) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  return `em ${t.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${t.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}
// de dia a coleta roda a cada 2 h; à noite há um intervalo maior (21h às 3h e 3h às 7h)
function atrasado(iso, agora = new Date()) {
  const h = (agora - new Date(iso)) / 3600000;
  const horaSP = (agora.getUTCHours() + 21) % 24;
  return h > (horaSP >= 8 && horaSP <= 22 ? 5 : 9);
}
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

// Resumo de um período para os cartões (exportado para o teste)
export function resumo(p = {}) {
  const conversas = Number(p.conversas) || 0;
  const passagens = Object.entries(p.passagens || {}).map(([id, n]) => ({ id, nome: MOTIVOS[id] || id, n: Number(n) || 0 })).filter(x => x.n).sort((a, b) => b.n - a.n);
  const pico = (p.porHora || []).reduce((m, n, h) => (n > m.n ? { h, n } : m), { h: -1, n: 0 });
  return {
    conversas, novos: Number(p.novos) || 0,
    robo: Number(p.resolvidasPeloRobo) || 0, roboPct: pct(Number(p.resolvidasPeloRobo) || 0, conversas),
    equipe: Math.max(Number(p.conversasComPassagem) || 0, Number(p.conversasComEquipe) || 0),
    agora: Number(p.comEquipeAgora) || 0, erros: Number(p.erros) || 0,
    passagens, pico: pico.h >= 0 ? `${String(pico.h).padStart(2, '0')}h às ${String((pico.h + 1) % 24).padStart(2, '0')}h` : '',
  };
}

export function criarAtendimento(ctx) {
  // ctx: { store: () => store, pode: () => boolean, tokenLogin: () => Promise<string>, toast(msg), aoDados?() }
  const A = { dados: undefined, erro: null, periodo: '7', abrindo: false };
  const area = $('#areaAtendimento');

  function conectar() {
    A.dados = undefined; A.erro = null;
    const s = ctx.store();
    if (!ctx.pode() || !s?.onAtendimento) return [];
    return [s.onAtendimento(
      d => { A.dados = d; A.erro = null; if (!area.hidden) render(); ctx.aoDados?.(); },
      err => { A.erro = err; if (!area.hidden) render(); })];
  }

  const vazio = (titulo, texto) => `<div class="ge-pagina">${botaoAbrir()}<div class="ge-vazio-grande"><h2>${esc(titulo)}</h2><p>${esc(texto)}</p></div></div>`;
  const botaoAbrir = () => `<div class="at-abrir"><button type="button" class="btn btn-primary" data-at-abrir${A.abrindo ? ' disabled' : ''}>${A.abrindo ? 'Abrindo…' : 'Abrir conversas'}</button><small>Ver, responder, pausar o robô e devolver a conversa a ele.</small></div>`;

  function render() {
    if (!ctx.pode()) { area.innerHTML = `<div class="ge-pagina"><div class="ge-vazio-grande"><h2>Sem acesso</h2><p>O Atendimento aparece só para os sócios.</p></div></div>`; return; }
    if (A.erro) area.innerHTML = vazio('Atendimento', A.erro?.code === 'permission-denied' ? 'Sem permissão para ler os números. Saia e entre de novo com a sua conta.' : 'Não foi possível carregar os números agora. Verifique a internet.');
    else if (A.dados === undefined) area.innerHTML = `<div class="ge-pagina">${botaoAbrir()}<p class="ge-carregando">Carregando…</p></div>`;
    else if (!A.dados?.periodos) area.innerHTML = vazio('Ainda sem números', 'Os números do robô aparecem aqui depois da primeira coleta com a chave do robô. As conversas já podem ser abertas pelo botão acima.');
    else area.innerHTML = pagina(A.dados);
    ligar();
  }

  function pagina(d) {
    const st = d.status || {};
    const p = d.periodos[A.periodo] || {};
    const r = resumo(p);
    const avisos = [];
    if (d.ok === false) avisos.push(`O robô não respondeu na última coleta (${d.erro || 'sem resposta'}); estes são os números da coleta ${haQuanto(d.dadosDe)}.`);
    else if (d.dadosDe && atrasado(d.dadosDe)) avisos.push(`Números da coleta ${haQuanto(d.dadosDe)}: a coleta está atrasada.`);
    if (st.base && !st.base.ok) avisos.push('O robô não está conseguindo ler a base de conhecimento.');
    const [modoTxt, modoCls] = MODOS[st.modo] || [`Robô: ${st.modo || 'situação desconhecida'}`, 'alerta'];
    const selos = [
      `<span class="at-selo at-${modoCls}">${esc(modoTxt)}</span>`,
      `<span class="at-selo at-${st.canais?.whatsapp ? 'ok' : 'erro'}">WhatsApp ${st.canais?.whatsapp ? 'ligado' : 'desligado'}</span>`,
      `<span class="at-selo at-${st.canais?.instagram ? 'ok' : 'neutro'}">Instagram ${st.canais?.instagram ? 'ligado' : 'ainda não ligado'}</span>`,
      r.erros ? `<span class="at-selo at-erro">${num(r.erros)} ${r.erros === 1 ? 'erro' : 'erros'} no período (detalhe embaixo)</span>` : '<span class="at-selo at-ok">Sem erros no período</span>',
    ];
    const comDias = A.periodo !== '1' && (p.porDia || []).length > 1;
    const erros = (st.erros || []).slice(0, 5);
    return `<div class="ge-pagina">
      ${avisos.length ? `<p class="fin-aviso">${avisos.map(esc).join(' ')}</p>` : ''}
      ${botaoAbrir()}
      <div class="at-selos">${selos.join('')}</div>
      <div class="ge-filtros" role="toolbar" aria-label="Período"><div class="ge-segmento" role="radiogroup" aria-label="Período">
        ${PERIODOS.map(x => `<button type="button" role="radio" aria-checked="${A.periodo === x.id}" data-at-periodo="${x.id}">${esc(x.nome)}</button>`).join('')}
      </div></div>
      <div class="ge-grade ge-topo">
        <div class="ge-hero ge-clicavel" role="button" tabindex="0" data-at-conversas title="Abrir as conversas"><span>Conversas ${A.periodo === '1' ? 'hoje' : `nos últimos ${A.periodo} dias`}</span><strong>${num(r.conversas)}</strong><small class="ge-delta">${num(r.novos)} ${r.novos === 1 ? 'contato novo' : 'contatos novos'}</small></div>
        <div class="ge-tile"><span>Resolvidas pelo robô</span><strong>${num(r.robo)}</strong><small class="ge-delta neutro">${r.conversas ? `${r.roboPct}% das conversas` : 'sem conversas'}</small></div>
        <div class="ge-tile"><span>Passaram para a equipe</span><strong>${num(r.equipe)}</strong><small class="ge-delta neutro">conversas com a equipe no período</small></div>
        <div class="ge-tile ge-clicavel${r.agora ? ' pd-alerta' : ''}" role="button" tabindex="0" data-at-conversas title="Abrir as conversas"><span>Com a equipe agora</span><strong>${num(r.agora)}</strong><small class="ge-delta neutro">robô em silêncio nessas conversas</small></div>
      </div>
      ${comDias ? `<section class="ge-cartao"><header><div><h3>Conversas por dia</h3><p>Quantas conversas tiveram mensagem do cliente em cada dia, e quantas passaram para a equipe</p></div></header><div class="ge-g at-g-dias"></div>${legenda([{ id: 'clube', nome: 'Conversas' }, { id: 'ml', nome: 'Passaram para a equipe' }])}</section>` : ''}
      <div class="ge-grade ge-2-1">
        <section class="ge-cartao"><header><div><h3>Horário das mensagens</h3><p>Mensagens dos clientes por hora do dia${r.pico ? `; pico das ${esc(r.pico)}` : ''}</p></div></header><div class="ge-g at-g-horas"></div></section>
        <section class="ge-cartao"><header><div><h3>Por que passou para a equipe</h3><p>Pelo motivo que o robô marcou</p></div></header>
          ${r.passagens.length ? `<ul class="ge-lista-canais">${r.passagens.map(x => `<li><span>${esc(x.nome)}</span><b>${num(x.n)}</b></li>`).join('')}</ul>` : '<p class="ge-vazio">Nenhuma passagem no período.</p>'}
        </section>
      </div>
      ${erros.length ? `<section class="ge-cartao"><header><div><h3>Últimos erros do robô</h3><p>Canal, final do contato e o que aconteceu. Quem resolve é o projeto do robô.</p></div></header>
        <ul class="ge-lista-canais">${erros.map(e => `<li><span>${esc(new Date(e.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))} · ${esc(e.canal === 'instagram' ? 'Instagram' : 'WhatsApp')}${e.final ? ` ·  final ${esc(e.final)}` : ''}</span><b class="at-erro-txt">${esc(e.detalhe)}</b></li>`).join('')}</ul></section>` : ''}
      <p class="ge-rodape">Números da coleta ${esc(haQuanto(d.dadosDe || d.atualizadoEm))}, que roda a cada 2 horas. Só leitura: o app não mexe no robô; o que se faz em "Abrir conversas" acontece no próprio robô.</p>
    </div>`;
  }

  function desenhar() {
    const p = A.dados?.periodos?.[A.periodo];
    if (!p) return;
    const gd = area.querySelector('.at-g-dias');
    if (gd?.clientWidth) {
      const ds = p.porDia || [];
      gd.innerHTML = colunas({ largura: Math.floor(gd.clientWidth), altura: gd.clientWidth < 520 ? 180 : 220, rotuloTopo: false, inteiros: true, ladoALado: true, formato: num,
        categorias: ds.map(x => ({ rotulo: `${x.dia.slice(8)}/${x.dia.slice(5, 7)}`, dica: `${x.dia.slice(8)}/${x.dia.slice(5, 7)}` })),
        series: [{ id: 'clube', nome: 'Conversas', valores: ds.map(x => x.conversas) }, { id: 'ml', nome: 'Passaram para a equipe', valores: ds.map(x => x.passagens) }] });
    }
    const gh = area.querySelector('.at-g-horas');
    if (gh?.clientWidth) {
      const hs = p.porHora || Array(24).fill(0);
      gh.innerHTML = colunas({ largura: Math.floor(gh.clientWidth), altura: 180, rotuloTopo: false, inteiros: true, formato: num,
        categorias: hs.map((_, h) => ({ rotulo: h % 3 === 0 ? `${h}h` : '', dica: `${String(h).padStart(2, '0')}h às ${String((h + 1) % 24).padStart(2, '0')}h` })),
        series: [{ id: 'clube', nome: 'Mensagens', valores: hs }] });
    }
  }
  const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => desenhar()) : null;

  function ligar() {
    ligarDicas();
    area.querySelector('[data-at-abrir]')?.addEventListener('click', abrir);
    // os números das conversas abrem as conversas (o painel do robô)
    area.querySelectorAll('[data-at-conversas]').forEach(b => { b.addEventListener('click', () => { if (!A.abrindo) abrir(); }); b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!A.abrindo) abrir(); } }); });
    area.querySelectorAll('[data-at-periodo]').forEach(b => b.addEventListener('click', () => { A.periodo = b.dataset.atPeriodo; render(); }));
    obs?.disconnect();
    area.querySelectorAll('.ge-g').forEach(g => obs?.observe(g));
    desenhar();
  }

  // ---------- conversas (painel do robô por cima da tela) ----------
  function sessaoGuardada() {
    try {
      const s = JSON.parse(sessionStorage.getItem(LS_SESSAO) || 'null');
      return s && s.url && s.expira - Date.now() > 10 * 60000 ? s : null;
    } catch { return null; }
  }
  async function pedirLink() {
    // o robô só deixa o painel abrir dentro do endereço do app (ERP_ORIGENS no projeto do robô)
    if (location.origin !== 'https://cafes.bloomingclub.com.br') throw new Error('As conversas só abrem no endereço do app: cafes.bloomingclub.com.br.');
    const guardada = sessaoGuardada();
    if (guardada) return guardada.url;
    const token = await ctx.tokenLogin();
    if (!token) throw new Error('Entre de novo no app.');
    let r;
    try { r = await fetch(`${ROBO}/api/v1/sessao`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ firebaseToken: token }) }); }
    catch { throw new Error('Não deu para falar com o atendimento agora. Verifique a internet.'); }
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 || r.status === 403) throw new Error('Acesso ao atendimento não liberado.');
    if (!r.ok || !d.url || !String(d.url).startsWith(`${ROBO}/painel`)) throw new Error(d.erro || `O atendimento não abriu (HTTP ${r.status}).`);
    try { sessionStorage.setItem(LS_SESSAO, JSON.stringify({ url: d.url, expira: d.expira })); } catch {}
    return d.url;
  }
  async function abrir() {
    if (A.abrindo) return;
    A.abrindo = true; render();
    try {
      const url = await pedirLink();
      const dlg = $('#dlgAtendimento');
      const fr = $('#atendimentoQuadro');
      if (fr.getAttribute('src') !== url) fr.setAttribute('src', url);
      dlg.showModal();
    } catch (e) {
      ctx.toast(e.message || 'O atendimento não abriu agora.');
    } finally { A.abrindo = false; if (!area.hidden) render(); }
  }
  $('#fecharAtendimento')?.addEventListener('click', () => $('#dlgAtendimento').close());
  // ao sair da conta, o link guardado vai embora junto
  function esquecer() { try { sessionStorage.removeItem(LS_SESSAO); } catch {} const fr = $('#atendimentoQuadro'); if (fr) fr.removeAttribute('src'); }

  // números curtos para o atalho do Painel (null enquanto não há coleta)
  function rapido() {
    const d = A.dados;
    if (!d?.periodos) return null;
    const h = d.periodos[1] || {};
    return { agora: Number(h.comEquipeAgora) || 0, hoje: Number(h.conversas) || 0, erros: Number(h.erros) || 0, falhou: d.ok === false, modo: d.status?.modo || '' };
  }

  return { conectar, render, abrir, esquecer, rapido };
}
