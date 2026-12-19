// Fluxo de caixa: o painel Fluxo de Caixa BLOOMING trazido para o sistema novo.
// Mesmas contas, categorias, regras e o mesmo cálculo (fluxo/calculo.js); a importação de extratos usa o mesmo código
// do painel (fluxo/importar.js, relatorios.js, chaves.js, rotina.js, motor.js), carregado só quando esta tela abre.
// Dados no Firebase em fluxo/banco/{lancamentos|contas|categorias|config|registro}: só quem tem financeiro: true lê e grava.
// O app só registra e lê dinheiro: nunca paga nem transfere nada.
// Conciliação automática: o coletor grava os recebíveis do Pagar.me linha a linha (financeiro/fluxo_pagarme); ao abrir esta
// tela, o que é novo entra sozinho (cada linha tem uma chave, nada entra duas vezes) e fica no registro para desfazer.
// O que não bate vai para Pendentes. Pagamento a sócio sempre pergunta antes de classificar. Nada é separado por sócio.

import {
  addDays, monthOf, addMonths, validDate, cent, dm, mesNome, mesCurto, MES_CURTO, MES_LONGO, money, FORMAS,
  montarEstado, calcular, resultadoMes, aClassificar, marcarSocios, lerCopia, iso,
  diaNoMes, planoRepeticoes, repeticoesVirtuais, normLanc, vencendoAte, atrasadosDe, noMes, faturasDosCartoes, saldosPorGrupo, resumoDoMes,
} from './fluxo/calculo.js';
import { desejadosVendas, desejadosPedidosBetalabs, planoIntegracao, assinaturasBetalabs, planoAssinaturasMes } from './fluxo/integra.js';
import { diretasDe, clientesParecidos, mesmoNome, CONTAS as CONTAS_VENDA, marcasDoLancamento, indicePorMarca, idsPorMarcas, pagarmePorTransacao } from './vendas-modelo.js';
import { colunas, legenda, ligarDicas, realCompacto, cliqueColunas } from './graficos.js';
import { montarDre, mapaEfetivo } from './fluxo/dre.js';
import { conferirNoApp, juntar, htmlConferencia, notaResolvida, dataDoSaldo } from './fluxo/conferencia.js';
import { htmlTaxas } from './fluxo/taxas-tela.js';
import * as ASSIN from './assinaturas-modelo.js';
import { custoDoClube, mediasDoCafe } from './fluxo/projetado.js';
import { ORIGENS, grupoDe, agrupar, assinatura, situacao, lapide, reviver, mesesDoGrupo, regrasSemSerie, parteDaRegra, regrasDeVolta, regrasComValor, aplicarRevisaoAssinaturas, sidDe, mudaValorSerie, excluiSerie, soConferir, chaveSemelhante, viaApi } from './fluxo/revisao.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hojeISO = () => iso(new Date());
const NOMES_COL = ['lancamentos', 'contas', 'categorias', 'config', 'registro'];
// Código de um lançamento feito à mão: dia + ordem do dia + 3 letras sorteadas (ex.: 20261209-n004k7q).
// A ordem sozinha (n001, n002...) era calculada em cada aparelho: dois aparelhos lançando no mesmo dia, antes de um
// receber o lançamento do outro (ou sem internet), tiravam o mesmo código e o segundo apagava o primeiro sem aviso.
// As letras sorteadas tornam o código único por aparelho; a ordem continua na frente, para a lista do dia manter a sequência.
// ids = os códigos que já existem (do banco e os reservados nesta gravação).
export function idLancamentoNovo(data, ids, sorteio = () => Math.random().toString(36).slice(2, 5).padEnd(3, '0')) {
  const dia = data.replace(/-/g, ''), prefixo = `${dia}-n`, ocupados = new Set();
  for (const id of ids) if (id.startsWith(prefixo)) ocupados.add(id.slice(0, prefixo.length + 3));
  for (let i = 1; i < 1000; i++) { const base = prefixo + String(i).padStart(3, '0'); if (!ocupados.has(base)) return base + sorteio(); }
  return `${prefixo}${Date.now()}${sorteio()}`;
}
// Coleta atrasada: o coletor roda a cada 2 horas das 7h às 21h e uma vez às 3h (horário de Brasília; README do gestao-coletor).
// De dia, mais de 5 horas sem coleta é atraso (duas rodadas perdidas); de noite e de manhã cedo, mais de 9 (o intervalo normal chega a 6).
export function coletaAtrasada(isoHora, agora = new Date()) {
  const t = new Date(isoHora); if (!isoHora || isNaN(t)) return false;
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(agora));
  return (agora - t) / 3600000 > (h >= 10 && h <= 22 ? 5 : 9);
}
function haQuantoColeta(isoHora, agora = new Date()) {
  const t = new Date(isoHora), min = Math.round((agora - t) / 60000);
  if (min < 2) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 24 * 60) return `há ${Math.round(min / 60)} h`;
  return `desde ${t.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${t.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}
const novoIdVenda = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
// última escolha de empresa e conta da venda (mesma memória da antiga tela Venda direta)
const LS_VENDA = 'cp_venda_direta_ultima';
const lembrarVenda = () => { try { return JSON.parse(localStorage.getItem(LS_VENDA)) || {}; } catch { return {}; } };
const guardarVenda = o => { try { localStorage.setItem(LS_VENDA, JSON.stringify({ ...lembrarVenda(), ...o })); } catch {} };
// até onde mostrar o planejado (escolha na tela, guardada no aparelho): sem limite de 24 meses
const HORIZ = [[6, '6 meses'], [12, '1 ano'], [24, '2 anos'], [36, '3 anos'], [60, '5 anos'], [120, '10 anos']];
const lerHoriz = () => { try { const n = Number(localStorage.getItem('fx-horizonte')); return HORIZ.some(([m]) => m === n) ? n : 12; } catch { return 12; } };
// "Personalizado": a pessoa escolhe o mês e o ano em que termina (guardado como AAAA-MM), até 10 anos à frente como a maior opção
const HORIZ_MAX = 120;
const lerHorizFim = () => { try { const v = localStorage.getItem('fx-horizonte-fim') || ''; return /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : ''; } catch { return ''; } };
const mesesEntre = (de, ate) => (Number(ate.slice(0, 4)) - Number(de.slice(0, 4))) * 12 + Number(ate.slice(5, 7)) - Number(de.slice(5, 7));
const ABAS = [['hoje', 'Resumo'], ['mes', 'Mês'], ['cart', 'Cartões'], ['agenda', 'A pagar e receber'], ['taxas', 'Taxas por venda'], ['proj', 'Projeção'], ['lanc', 'Lançamentos'], ['rev', 'Revisar previstos'], ['importar', 'Importar'], ['pend', 'Pendentes']];

// ---------- motor de importação do painel (scripts clássicos, carregados uma vez) ----------
export const VERSAO_MOTOR = '';
const MOTOR = ['fluxo/importar.js', 'fluxo/relatorios.js', 'fluxo/chaves.js', 'fluxo/rotina.js', 'fluxo/motor.js'];
const motor = () => ({
  R: typeof RotinaBC !== 'undefined' ? RotinaBC : null, // eslint-disable-line no-undef
  G: typeof RegrasBC !== 'undefined' ? RegrasBC : null, // eslint-disable-line no-undef
  X: typeof RelatoriosBC !== 'undefined' ? RelatoriosBC : null, // eslint-disable-line no-undef
  C: typeof ChavesBC !== 'undefined' ? ChavesBC : null, // eslint-disable-line no-undef
});
let motorP = null;
function carregarMotor() {
  if (motor().R && motor().G) return Promise.resolve();
  if (!motorP) motorP = MOTOR.reduce((p, src) => p.then(() => new Promise((ok, erro) => {
    const s = document.createElement('script'); s.src = src + VERSAO_MOTOR; s.onload = ok;
    s.onerror = () => { motorP = null; erro(new Error('motor')); };
    document.head.appendChild(s);
  })), Promise.resolve());
  return motorP;
}

// xlsx: abre o zip no navegador (mesmo código do painel)
async function inflar(bytes) {
  const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(); w.write(bytes); w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}
async function abrirXlsx(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let e = -1;
  for (let i = bytes.length - 22; i >= 0 && i > bytes.length - 70000; i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('zip');
  const n = dv.getUint16(e + 10, true), dec = new TextDecoder('utf-8'), z = {}; let p = dv.getUint32(e + 16, true);
  for (let i = 0; i < n; i++) {
    const met = dv.getUint16(p + 10, true), cs = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const nome = dec.decode(bytes.subarray(p + 46, p + 46 + nl));
    if (/^xl\/(worksheets\/[^/]+\.xml|sharedStrings\.xml)$/.test(nome)) { const ini = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), dados = bytes.subarray(ini, ini + cs); z[nome] = dec.decode(met === 8 ? await inflar(dados) : dados); }
    p += 46 + nl + el + cl;
  }
  const folha = z['xl/worksheets/sheet1.xml'] || z[Object.keys(z).find(k => /worksheets/.test(k))];
  if (!folha) throw new Error('xlsx');
  return motor().X.xmlParaLinhas(folha, z['xl/sharedStrings.xml'] || '');
}

// ---------- gráfico do saldo (linha: realizado cheio, projeção tracejada) ----------
function escala(lo, hi, marcas = 4) {
  if (hi <= lo) hi = lo + 1;
  const bruto = (hi - lo) / marcas, pot = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map(m => m * pot).find(p => p >= bruto);
  const a = Math.floor(lo / passo) * passo, b = Math.ceil(hi / passo) * passo;
  const passos = []; for (let v = a; v <= b + passo / 2; v += passo) passos.push(Math.round(v * 100) / 100);
  return { a, b, passos };
}
const eixo = v => (Math.abs(v) >= 1e3 ? `${(v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : v.toLocaleString('pt-BR'));
export function graficoSaldo(serie, { largura = 640, altura = 220, reserva = 0, hoje = '' } = {}) {
  if (!serie.length) return '';
  const esq = 56, dir = 10, topo = 12, base = 24, W = Math.max(280, largura), H = altura, pw = W - esq - dir, ph = H - topo - base;
  const vals = serie.map(p => p.c / 100), res = reserva / 100;
  const { a, b, passos } = escala(Math.min(0, res, ...vals), Math.max(res, ...vals));
  const x = i => esq + (serie.length === 1 ? pw / 2 : (i / (serie.length - 1)) * pw), y = v => topo + ph - ((v - a) / (b - a)) * ph;
  let s = `<svg class="g-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-hidden="true">`;
  for (const p of passos) s += `<line class="g-grade${p === 0 ? ' g-zero' : ''}" x1="${esq}" x2="${W - dir}" y1="${y(p)}" y2="${y(p)}"/><text class="g-eixo" x="${esq - 8}" y="${y(p) + 4}" text-anchor="end">${esc(eixo(p))}</text>`;
  if (res > 0) s += `<line class="fx-reserva" x1="${esq}" x2="${W - dir}" y1="${y(res)}" y2="${y(res)}"/>`;
  let ultimoMes = '';
  serie.forEach((p, i) => { const m = p.data.slice(0, 7); if (p.data.slice(8) === '01' && m !== ultimoMes) { ultimoMes = m; s += `<text class="g-eixo" x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(mesCurto(m))}</text>`; } });
  const iHoje = serie.findIndex(p => p.data === hoje);
  const caminho = pts => pts.map(([i, v], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const pass = [], fut = [];
  serie.forEach((p, i) => { if (!p.fut) pass.push([i, vals[i]]); if (p.fut || i === iHoje) fut.push([i, vals[i]]); });
  if (fut.length > 1) s += `<path class="fx-linha fx-futuro" d="${caminho(fut)}"/>`;
  if (pass.length > 1) s += `<path class="fx-linha" d="${caminho(pass)}"/>`;
  if (iHoje >= 0) s += `<line class="fx-hoje" x1="${x(iHoje)}" x2="${x(iHoje)}" y1="${topo}" y2="${topo + ph}"/><circle class="fx-ponto" cx="${x(iHoje)}" cy="${y(vals[iHoje])}" r="4"/>`;
  const passo = pw / Math.max(1, serie.length - 1);
  serie.forEach((p, i) => {
    s += `<rect class="g-alvo" x="${(x(i) - passo / 2).toFixed(1)}" y="${topo}" width="${Math.max(1, passo).toFixed(1)}" height="${ph}" tabindex="-1" data-tip="${esc(JSON.stringify([[dm(p.data) + (p.data === hoje ? ' (hoje)' : ''), p.fut ? 'previsto' : 'realizado', 'titulo'], ['Saldo', money(p.c), p.fut ? 'futuro' : 'saldo']]))}"/>`;
  });
  return s + '</svg>';
}

// ---------- tela ----------
export function criarFluxo(ctx) {
  // ctx: { store, pode, toast, quem, hoje?, empresas?, clientesParaVenda? ([{ id: código na Betalabs, nome }]), abrirPedido? }
  const area = $('#areaFluxo');
  const S = { col: {}, pg: undefined, mp: undefined, receb: null, vendas: undefined, diretas: undefined, erro: null, aba: 'hoje', mes: '', mesLanc: '', filtroConta: '', filtroTipo: '', filtroStatus: '', filtroCat: '', fatAberta: '', agAbertos: null, busca: '', imp: null, ocupado: false, auto: '', armado: null, baixaPerg: null, versao: 0, soReal: false, horiz: lerHoriz(), horizFim: lerHorizFim(),
    rv: { tipo: 'entrada', per: 12, sit: 'conferir', origem: '', conta: '', busca: '', armado: '', abertos: new Set(), desde: {} } };
  const hoje = () => (ctx.hoje ? ctx.hoje() : hojeISO());
  const visivel = () => area && !area.hidden;
  let memo = null, memoConf = null;

  function conectar() {
    S.col = {}; S.pg = undefined; S.mp = undefined; S.receb = null; S.confDoc = null; S.erro = null; S.imp = null; memo = null; memoConf = null;
    S.vendas = undefined; S.diretas = undefined;
    const s = ctx.store();
    if (!ctx.pode() || !s?.onFluxo) return [];
    let tMudou = 0;
    const re = () => { memo = null; memoConf = null; S.versao++; if (visivel()) render(); clearTimeout(tMudou); tMudou = setTimeout(() => ctx.aoMudar?.(), 400); };
    const fins = NOMES_COL.map(n => s.onFluxo(n, m => { S.col[n] = m; re(); }, err => { S.erro = err; re(); }));
    if (s.onFluxoPagarme) fins.push(s.onFluxoPagarme(d => { S.pg = d; re(); }, () => { S.pg = null; re(); }));
    if (s.onFluxoMercadoPago) fins.push(s.onFluxoMercadoPago(d => { S.mp = d; re(); }, () => { S.mp = null; re(); }));
    if (s.onFinanceiro) fins.push(s.onFinanceiro(d => { S.receb = d; re(); }, () => {}));
    // conferência diária do coletor (financeiro/conferencia): o app só lê
    if (s.onConferencia) fins.push(s.onConferencia(d => { S.confDoc = d; re(); }, () => {}));
    // as outras frentes: Betalabs (assinaturas e pedidos) e vendas diretas entram no fluxo sozinhas (a Produção é um controle à parte)
    if (s.onVendas) fins.push(s.onVendas(d => { S.vendas = d; re(); }, () => { S.vendas = null; re(); }));
    if (s.onColecao) fins.push(s.onColecao('vendasDiretas', l => { S.diretas = l; re(); }, () => { S.diretas = null; re(); }));
    return fins;
  }
  const carregado = () => NOMES_COL.every(n => S.col[n] !== undefined);
  const cfg = id => S.col.config?.get(id) || {};
  const nomeConta = id => S.col.contas?.get(id)?.nome || id || 'sem conta';
  const nomeCat = id => S.col.categorias?.get(id)?.nome || (id ? id : 'Sem categoria');

  // Duas visões: a principal mostra tudo (realizado + planejado); o botão "Só realizado" deixa só o que já entrou e saiu.
  // O planejado vai até onde a pessoa escolher em "Ver até": o que passa da janela gravada no banco (regras e repetições)
  // é calculado aqui, na hora de mostrar, e nunca gravado.
  const noBanco = () => Math.max(1, Math.min(36, Number(cfg('regras').mesesAFrente) || 24));
  const fimHoriz = () => addDays(addMonths(monthOf(hoje()), S.horiz + 1) + '-01', -1);
  // no Personalizado, os meses contam de hoje até o mês escolhido (refeito a cada abertura, porque o mês atual muda)
  const ajustarHoriz = () => { if (S.horizFim) S.horiz = Math.max(0, Math.min(HORIZ_MAX, mesesEntre(monthOf(hoje()), S.horizFim))); };
  const guardarHoriz = () => { try {
    if (S.horizFim) localStorage.setItem('fx-horizonte-fim', S.horizFim);
    else { localStorage.removeItem('fx-horizonte-fim'); localStorage.setItem('fx-horizonte', String(S.horiz)); }
  } catch { /* sem guardar */ } };
  function htmlHoriz() {
    const pers = !!S.horizFim, ini = monthOf(hoje()), ult = addMonths(ini, HORIZ_MAX), fim = addMonths(ini, S.horiz), ano = fim.slice(0, 4);
    const sel = `<select data-fx-horiz aria-label="Até quando mostrar o planejado">${HORIZ.map(([m, t]) => `<option value="${m}"${!pers && m === S.horiz ? ' selected' : ''}>${t}</option>`).join('')}<option value="p"${pers ? ' selected' : ''}>Personalizado</option></select>`;
    if (!pers) return `<label class="fx-horiz">Planejado até ${sel}</label>`;
    const anos = []; for (let a = Number(ini.slice(0, 4)); a <= Number(ult.slice(0, 4)); a++) anos.push(String(a));
    const meses = MES_LONGO.map((nome, i) => { const mm = String(i + 1).padStart(2, '0'), ym = `${ano}-${mm}`, fora = ym < ini || ym > ult;
      return `<option value="${mm}"${ym === fim ? ' selected' : ''}${fora ? ' disabled' : ''}>${nome}</option>`; }).join('');
    return `<label class="fx-horiz">Planejado até ${sel}</label><span class="fx-horiz fx-horiz-pers">
      <select data-fx-horiz-mes aria-label="Mês em que termina o planejado">${meses}</select>
      <select data-fx-horiz-ano aria-label="Ano em que termina o planejado">${anos.map(a => `<option value="${a}"${a === ano ? ' selected' : ''}>${a}</option>`).join('')}</select></span>`;
  }
  const dataLonga = t => `${dm(t)}/${t.slice(0, 4)}`;
  function virtuais() {
    const docs = S.col.lancamentos, h = hoje(), fim = fimHoriz(), limite = addMonths(monthOf(h), noBanco());
    const out = repeticoesVirtuais(docs, { deMes: limite, ateData: fim });
    const { G } = motor();
    if (G && S.horiz > noBanco()) {
      try {
        const p = G.planejar(docs, cfg('regras'), cfg('planos'), h, assinaturasBL(), { meses: S.horiz });
        for (const [id, v] of p.desejado || []) if (v.data.slice(0, 7) > limite && v.data <= fim && !docs.has(id) && cent(v.valor) > 0) out.set(id, { ...v, virtual: 'regras' });
      } catch { /* sem as regras além da janela: fica o que está gravado */ }
    }
    return out;
  }
  // "Já realizado" é uma escolha da Projeção: nas outras telas o realizado e o previsto aparecem sempre, em colunas separadas
  const soReal = () => S.soReal && S.aba === 'proj';
  function modelo() {
    const chave = `${hoje()}|${S.horiz}|${soReal()}|${!!motor().G}`;
    if (memo && memo.chave === chave) return memo;
    const V = soReal() ? new Map() : virtuais();
    const docs = V.size ? new Map([...S.col.lancamentos, ...V]) : S.col.lancamentos;
    const geral = { ...cfg('geral'), horizonteFim: soReal() ? hoje() : fimHoriz() };
    const E = montarEstado({ contas: S.col.contas, categorias: S.col.categorias, docs, config: { geral } });
    if (soReal()) E.lancs = E.lancs.filter(l => l.status === 'realizado');
    memo = { chave, E, V, M: calcular(E, hoje()) };
    return memo;
  }
  // lançamento gravado ou, se não está no banco, a vez calculada (repetição ou regra além da janela)
  const docDe = id => S.col.lancamentos.get(id) || modelo().V.get(id) || null;

  // ---------- gravação com registro (para desfazer) ----------
  const ridNovo = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '') + '-' + Math.random().toString(36).slice(2, 6);
  async function gravarLote(titulo, tipo, itens, extra = {}) {
    const s = ctx.store(), agora = new Date().toISOString(), rid = ridNovo();
    const enxuto = itens.map(x => ({ id: x.id, antes: x.antes || null, depois: x.depois || null }));
    await s.gravarFluxo('registro', [{ id: rid, dados: { em: agora, titulo, tipo, n: itens.length, itens: enxuto, por: ctx.quem?.() || '', ...extra } }]);
    // configuração junto (revisão dos previstos: regras e revisão), antes dos lançamentos, para as regras não refazerem
    // o que acabou de sair; fica no registro com o antes e o depois, e o Desfazer devolve
    const S0 = S.regrasRodando; S.regrasRodando = true;
    try {
      if ((extra.config || []).length) await s.gravarFluxo('config', extra.config.map(c => ({ id: c.id, dados: c.depois || null })));
      if (itens.length) await s.gravarFluxo('lancamentos', itens.map(x => ({ id: x.id, dados: x.depois || null })));
    } finally { S.regrasRodando = S0; }
    return rid;
  }
  function idNovo(data, usados = new Set()) {
    const id = idLancamentoNovo(data, [...S.col.lancamentos.keys(), ...usados]);
    usados.add(id); return id;
  }
  const erroGravar = e => (e?.code === 'permission-denied' ? 'Sem permissão para gravar no fluxo de caixa.' : 'Não consegui gravar. Confira a internet e tente de novo.');

  // ---------- conciliação automática (Pagar.me e Mercado Pago) ----------
  // O coletor grava a cada 2 horas durante o dia o que cada conta tem a liberar e o que já liberou; quando chega uma leitura nova,
  // o app concilia sozinho com o mesmo motor da importação: linha já conhecida é ignorada, previsto cujo dia chegou vira
  // realizado, linha nova vira lançamento (no futuro fica previsto) e o que foge do padrão vai para Pendentes.
  const FONTES = {
    pagarme: { nome: 'Pagar.me', conta: 'pagarme', dado: () => S.pg,
      // saques (TED) para o banco, com a tarifa, e cobranças de tarifa: o coletor lê do histórico de saldo da Pagar.me
      // (v109; antes o saque só entrava quando o extrato do Sicredi era importado)
      arquivos: d => [
        ...(d.itens?.length ? [{ formato: 'pagarme-recebiveis', conta: 'pagarme', itens: d.itens }] : []),
        ...(d.movimentos?.ok && d.movimentos.itens?.length ? [{ formato: 'pagarme-movimentacoes', conta: 'pagarme', itens: d.movimentos.itens }] : []),
      ] },
    mercadopago: { nome: 'Mercado Pago', conta: 'mercado-pago', dado: () => S.mp,
      // venda com dia de liberação já passado e ainda retida (entrega, mediação) não conta como liberada: espera a liberação
      arquivos: d => [
        { formato: 'mp-liberacao', conta: 'mercado-pago', itens: (d.liberacoes || []).filter(r => r.liberado || r.liberacao > hoje()) },
        { formato: 'mp-conta', conta: 'mercado-pago', itens: d.compras || [] },
        // relatório de liberações (uma vez por dia): saques, taxa de antecipação, devoluções e o saldo real do Mercado Pago até o fim do dia "ate"
        ...(d.extrato?.itens?.length ? [{ formato: 'mp-conta', conta: 'mercado-pago', itens: d.extrato.itens, saldo: d.extrato.saldo ?? undefined, hoje: d.extrato.ate }] : []),
      ].filter(a => a.itens.length),
      avisos: avisosMercadoPago },
  };
  // venda cancelada ou devolvida que ainda está no fluxo (prevista ou já liberada): vai para Pendentes
  function avisosMercadoPago(d, docs) {
    const out = [];
    for (const c of d.canceladas || []) {
      const achou = [...docs].filter(([, x]) => x && x.pulado !== true && x.conta === 'mercado-pago' && x.tipo === 'entrada' && x.categoria !== 'devolucoes' && [x.obs, x.descricao, x.extrato?.id].some(t => String(t || '').includes(c.pagamentoId)));
      for (const [id, x] of achou) out.push(x.status === 'previsto'
        ? `Mercado Pago: a venda ${c.pagamentoId} de ${dm(c.dataVenda)} foi ${c.status === 'refunded' ? 'devolvida' : 'cancelada'}, mas ainda está prevista em ${id} (${x.descricao}). Tirar do previsto.`
        : `Mercado Pago: a venda ${c.pagamentoId} de ${dm(c.dataVenda)} foi ${c.status === 'refunded' ? 'devolvida' : 'cancelada'} depois de entrar em ${id}. Conferir se a devolução saiu do saldo.`);
    }
    return out;
  }
  const pendenteAuto = k => {
    const F = FONTES[k], d = F.dado(), auto = cfg('auto');
    // a Pagar.me espera Vendas chegar (é Vendas que diz se a cobrança é venda da loja ou do Clube)
    if (k === 'pagarme' && S.vendas === undefined && ctx.store()?.onVendas) return false;
    return !S.auto && carregado() && !!d && S.col.contas.has(F.conta) && F.arquivos(d).length > 0
      && !(d.atualizadoEm && d.atualizadoEm <= (auto[k + 'Em'] || ''));
  };
  const algumPendente = () => Object.keys(FONTES).some(pendenteAuto);
  // saldo do Mercado Pago pelo relatório de liberações x saldo do fluxo no mesmo dia
  function saldoMP(x) {
    if (!x) return '';
    const igual = x.conta === x.fluxo;
    return `<p class="ge-nota"><b>Saldo no Mercado Pago em ${esc(dm(x.ate))}:</b> ${money(x.conta)}${igual ? ', igual ao fluxo.' : `; no fluxo, ${money(x.fluxo)}. A diferença está em Pendentes.`}</p>`;
  }
  async function conciliarAuto() {
    const fila = Object.keys(FONTES).filter(pendenteAuto); if (!fila.length) return false;
    S.auto = 'rodando'; let feitos = 0;
    try {
      await carregarMotor();
      const { R, C } = motor();
      // Vendas manda na classificação da cobrança da Pagar.me (venda da loja nunca vira adesão)
      const vendasPg = S.vendas ? pagarmePorTransacao(S.vendas) : null;
      for (const k of fila) {
        const F = FONTES[k], d = F.dado(), agora = new Date().toISOString(), data = (d.atualizadoEm || agora).slice(0, 10);
        const docs0 = new Map(S.col.lancamentos), docs = new Map(docs0), porId = new Map(), analisarTodos = [];
        let lidas = 0, novas = 0, saldoConf = null, devolvidas = null;
        // Mercado Pago: venda devolvida sai do a liberar e previsto com vendas de dias diferentes se separa (v132, chaves.js acertarMP)
        if (k === 'mercadopago' && C?.acertarMP) { const a = C.acertarMP(d, docs, { hoje: hoje(), agora }); devolvidas = a.devolvidas; for (const x of a.itens) porId.set(x.id, true); }
        for (const arq of F.arquivos(d)) {
          // rede de segurança: linha que já está no fluxo lançada à mão, sem chave (pelo id da transação ou do pagamento,
          // como faz o painel), não vira lançamento de novo
          const car = C ? C.carimbar(arq, new Map(docs), null).add : new Map();
          const antes = new Map(docs);
          const r = R.processar(arq, { docs, contas: new Map(S.col.contas), R: cfg('regras'), planos: cfg('planos'), vendas: vendasPg, legado: car.size ? { lancamentos: Object.fromEntries(car) } : null, devolvidas, hoje: arq.hoje && arq.hoje < hoje() ? arq.hoje : hoje(), agora, nome: `${F.nome} pelo coletor (${dm(data)})` });
          if (r.imp?.saldoArquivo != null && r.imp?.saldoPainel != null) saldoConf = { conta: r.imp.saldoArquivo, fluxo: r.imp.saldoPainel, ate: arq.hoje || data };
          for (const [id, ks] of car) {
            const base = docs.get(id); if (!base) continue;
            const chaves = [...new Set([...(base.chaves || []), ...ks])];
            if (chaves.length !== (base.chaves || []).length) { docs.set(id, { ...base, chaves }); if (!r.itens.some(i => i.id === id)) r.itens.push({ id, antes: antes.get(id), depois: null }); }
          }
          for (const x of r.itens) porId.set(x.id, true);
          analisarTodos.push(...r.analisar); lidas += r.imp?.lidas || 0; novas += r.imp?.novas || 0;
        }
        // um item por lançamento: como estava antes da rodada e como ficou no fim
        const itens = [...porId.keys()].map(id => ({ id, antes: docs0.get(id) || null, depois: docs.get(id) || null }))
          .filter(x => JSON.stringify(x.antes) !== JSON.stringify(x.depois));
        marcarSocios(itens);
        if (F.avisos) analisarTodos.push(...F.avisos(d, docs));
        // o coletor relê a mesma janela a cada hora: o que já foi para Pendentes não volta a cada leitura
        const ja = new Set(); for (const [, g] of S.col.registro) if (g && !g.desfeito) for (const a of g.analisar || []) ja.add(a);
        const analisar = [...new Set(analisarTodos)].filter(a => !ja.has(a));
        const resumo = { lidas, novas, gravados: itens.length, analisar: analisar.length, ...(saldoConf ? { saldo: saldoConf } : cfg('auto')?.[k]?.saldo ? { saldo: cfg('auto')[k].saldo } : {}) };
        if (itens.length || analisar.length) await gravarLote(`${F.nome} automático (${itens.length} ${itens.length === 1 ? 'lançamento' : 'lançamentos'})`, 'automatico', itens, { analisar: analisar.slice(0, 40), fonte: k });
        await ctx.store().gravarFluxo('config', [{ id: 'auto', dados: { ...cfg('auto'), [k + 'Em']: d.atualizadoEm || agora, [k + 'RodouEm']: agora, [k]: resumo } }]);
        if (itens.length && visivel()) ctx.toast?.(`${F.nome}: ${itens.length} ${itens.length === 1 ? 'lançamento conciliado' : 'lançamentos conciliados'}`);
        feitos++;
      }
      S.auto = '';
      return feitos > 0;
    } catch (e) {
      S.auto = 'erro'; console.warn('conciliação automática', e); return false;
    }
  }

  // ---------- última coleta de cada fonte ----------
  // Fonte atrasada vira aviso no alto de todas as abas; com tudo em dia, só uma linha discreta na Visão geral.
  function htmlColeta() {
    const fontes = [['Pagar.me', S.pg?.atualizadoEm], ['Mercado Pago', S.mp?.atualizadoEm], ['Betalabs', S.vendas?.assinaturas_betalabs?.atualizado]].filter(f => f[1]);
    if (!fontes.length) return '';
    const agora = new Date(), atrasadas = fontes.filter(f => coletaAtrasada(f[1], agora));
    if (atrasadas.length) return `<div class="dre-aviso" role="status"><p><b>Coleta atrasada.</b> ${atrasadas.map(f => `${esc(f[0])}: última leitura ${esc(haQuantoColeta(f[1], agora))}`).join('; ')}. O que entrou ou saiu depois disso ainda não aparece aqui.</p></div>`;
    return S.aba === 'hoje' ? `<p class="ge-nota fx-nota-topo">Última coleta: ${fontes.map(f => `${esc(f[0])} ${esc(haQuantoColeta(f[1], agora))}`).join(' · ')}.</p>` : '';
  }

  // ---------- pedaços de tela ----------
  const cartao = (titulo, corpo, { sub = '', acao = '', classe = '' } = {}) => `
    <section class="ge-cartao ${classe}"><header><div><h3>${esc(titulo)}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${acao}</header>${corpo}</section>`;
  const tile = (rot, val, extra = '') => `<div class="ge-tile"><span>${esc(rot)}</span><strong>${val}</strong>${extra}</div>`;
  // número que leva ao que o gerou (o mês com as categorias, a agenda, os lançamentos)
  const tileIr = (rot, val, extra, attrs, titulo) => `<button type="button" class="ge-tile ge-clicavel" ${attrs} title="${esc(titulo)}"><span>${esc(rot)}</span><strong>${val}</strong>${extra}</button>`;
  const sinal = (l, c = l.c) => `<span class="fx-v ${l.tipo === 'entrada' ? 'fx-ent' : l.tipo === 'saida' ? 'fx-sai' : ''}">${l.tipo === 'entrada' ? '+ ' : l.tipo === 'saida' ? '− ' : ''}${esc(money(c).replace('−', ''))}</span>`;
  function pendentes() {
    if (!carregado()) return { lista: [], notas: [], n: 0 };
    const lista = aClassificar(S.col.lancamentos);
    const notas = [];
    // o que já se resolveu sozinho (lançamento classificado, linha já lançada, saldo que já bate) sai da lista (v134)
    const chaves = new Set(); for (const [, d] of S.col.lancamentos) for (const k of d?.chaves || []) chaves.add(k);
    const ultima = new Map(); for (const [, r] of S.col.registro) if (r?.fonte && !r.desfeito && (!ultima.has(r.fonte) || r.em > ultima.get(r.fonte))) ultima.set(r.fonte, r.em);
    const auto = cfg('auto');
    for (const [id, r] of S.col.registro) {
      if (!(r.analisar || []).length || r.conferido || r.desfeito) continue;
      const sa = auto?.[r.fonte]?.saldo, ctxN = { docs: S.col.lancamentos, chaves, maisNova: !r.fonte || ultima.get(r.fonte) === r.em, saldoOk: !!sa && sa.conta === sa.fluxo };
      const analisar = r.analisar.filter(a => !notaResolvida(a, ctxN));
      if (analisar.length) notas.push({ id, r, analisar });
    }
    notas.sort((a, b) => (a.r.em < b.r.em ? 1 : -1));
    return { lista, notas, n: lista.length + notas.reduce((t, x) => t + x.analisar.length, 0) };
  }

  function abas() {
    const n = pendentes().n;
    // o "Planejado até" só aparece onde ele vale: A pagar e receber, Projeção e Revisar previstos. Resumo, Mês e Cartões têm período fixo.
    const visao = S.aba === 'proj' ? `<div class="ge-filtros fx-visao"><div class="ge-segmento" role="radiogroup" aria-label="O que mostrar">
        <button type="button" role="radio" aria-checked="${!S.soReal}" data-fx-real="0">Daqui para frente</button>
        <button type="button" role="radio" aria-checked="${S.soReal}" data-fx-real="1">Já realizado</button></div>
      ${S.soReal ? '<span class="fx-visao-nota">Só o que já entrou e saiu, nos últimos 12 meses.</span>' : htmlHoriz()}</div>`
      : S.aba === 'agenda' || S.aba === 'rev' ? `<div class="ge-filtros fx-visao">${htmlHoriz()}</div>` : '';
    return `<div class="ge-filtros fx-abas" role="toolbar" aria-label="Telas do fluxo de caixa"><div class="ge-segmento" role="radiogroup" aria-label="Tela">
      ${ABAS.map(([id, nome]) => `<button type="button" role="radio" aria-checked="${S.aba === id}" data-fx-aba="${id}">${esc(nome)}${id === 'pend' && n ? ` <b class="fx-badge">${n}</b>` : ''}</button>`).join('')}
    </div><button type="button" class="btn btn-primary ge-acao-venda" data-fx="novo">+ Lançamento</button></div>${visao}`;
  }

  // ---------- Resumo (tela inicial) ----------
  // Só o agora, sempre no mesmo período: o saldo de hoje por tipo de conta, este mês e o próximo lado a lado (o que já aconteceu
  // separado do que falta), as contas, os atrasados e os próximos 7 dias. Os gráficos de longo prazo ficam na Projeção.
  // (Adriano, 10/12/2026: "as telas se misturam com as projeções, alguns dashboards mostram um período, o outro mostra outro,
  // preciso ter uma visão do mês e do próximo mês".) Todo número leva ao que o gerou.
  const TIPO_CONTA = { banco: 'Banco', cartao: 'Cartão', carteira: 'Carteira', caixa: 'Dinheiro', investimento: 'Investimento' };
  const fimDoMes = ym => addDays(addMonths(ym, 1) + '-01', -1);
  const mesSo = ym => MES_LONGO[Number(ym.slice(5, 7)) - 1];
  const cartoes = () => faturasDosCartoes(modelo().E, hoje());
  // faturas de um cartão num mês: { c, n, abertas, primeira }
  function faturaDoMes(C, ym) {
    const fs = C.faturas.filter(f => f.ym === ym), ab = fs.filter(f => !f.paga);
    return { fs, c: fs.reduce((t, f) => t + f.c, 0), aberto: ab.reduce((t, f) => t + f.c, 0), abertas: ab.length, primeira: (ab[0] || fs[0] || null) };
  }
  function ultimoMovimento() {
    const { E } = modelo(), h = hoje(), ult = new Map();
    for (const l of E.lancs) {
      if (l.status !== 'realizado' || l.data > h) continue;
      for (const c of [l.conta, l.contaDestino]) if (c && (!ult.has(c) || l.data > ult.get(c))) ult.set(c, l.data);
    }
    return ult;
  }
  // Até quando o saldo de cada conta foi conferido com a origem (v94, revisão de 09/12/2026: o saldo do Sicredi era o do último
  // extrato importado e aparecia como o de hoje). Pagar.me: saldo disponível lido pelo coletor. Mercado Pago: saldo do relatório
  // de liberações, no dia dele. Banco por arquivo: o dia do último lançamento ligado ao extrato (a mesma regra da importação).
  function conferencia(c, M) {
    const h = hoje();
    if (c.id === 'pagarme') {
      const f = S.receb?.fontes?.pagarme, sd = f?.saldo?.disponivel;
      if (sd != null) { const la = Math.round(sd * 100), dif = (M.saldos.get(c.id) || 0) - la; return dif ? { ruim: true, txt: `na Pagar.me: ${money(la)} (diferença de ${money(Math.abs(dif))})` } : { txt: `confere com a Pagar.me${f.dadosDe ? `, ${quando(f.dadosDe)}` : ''}` }; }
    }
    if (c.id === 'mercado-pago') {
      const x = cfg('auto')?.mercadopago?.saldo;
      if (x && x.ate) return x.conta === x.fluxo ? { txt: `confere com o Mercado Pago até ${dm(x.ate)}` } : { ruim: true, txt: `em ${dm(x.ate)}, no Mercado Pago: ${money(x.conta)}; no fluxo: ${money(x.fluxo)}` };
    }
    if (c.tipo === 'cartao' || c.gestao === 'relatorio') return null;
    let ate = '';
    for (const [, d] of S.col.lancamentos) {
      if (!d || d.status !== 'realizado' || (d.conta !== c.id && d.contaDestino !== c.id) || !(d.data > ate) || d.data > h) continue;
      const eid = String(d.extrato?.id || ''), doMP = eid && (d.chaves || []).includes('mpl|' + eid.replace(/-[a-z]+$/, ''));
      if ((/^\d{8,}/.test(eid) && !doMP) || (d.chaves || []).some(k => k.startsWith('ofx|'))) ate = d.data;
    }
    if (!ate) return null;
    const dias = Math.round((Date.parse(h + 'T12:00:00Z') - Date.parse(ate + 'T12:00:00Z')) / 864e5);
    return { ruim: dias > 3, txt: `conferido com o extrato até ${dm(ate)}${dias > 3 ? ` (há ${dias} dias: importe o extrato)` : ''}` };
  }
  // Conferência automática: a do coletor (3h) junto com a da tela (agora). Ver fluxo/conferencia.js.
  function conferenciaJunta() {
    if (memoConf) return memoConf;
    let vivos = [];
    if (!carregado()) return juntar(S.confDoc, [], hoje());
    try {
      const v = S.vendas || null; let ativasTela = null, ativasFonte = null;
      if (v && v.assinaturas_betalabs?.resumo?.porStatus) {
        ativasFonte = v.assinaturas_betalabs.resumo.porStatus.active || 0;
        ativasTela = ASSIN.resumo(ASSIN.montar(ASSIN.lerAssinaturas(v), ASSIN.pedidosDeAssinatura(v), hoje()), hoje()).ativas;
      }
      const pronto = S.auto !== 'rodando' && !Object.keys(FONTES).some(pendenteAuto);
      const V = modelo().V, docs = V.size ? new Map([...S.col.lancamentos, ...V]) : S.col.lancamentos; // os mesmos lançamentos da tela
      vivos = conferirNoApp({ contas: S.col.contas, categorias: S.col.categorias, docs, config: Object.fromEntries(S.col.config || []), receb: S.receb, mp: S.mp, ativasTela, ativasFonte, hoje: hoje(), pronto });
    } catch (e) { vivos = []; }
    return (memoConf = juntar(S.confDoc, vivos, hoje()));
  }
  // vendas já feitas que ainda vão cair em cada conta, de todo o período (M.aLiberar em fluxo/calculo.js). Adriano, 13/12/2026:
  // "coloca junto a previsão de entrada já realizada"; 14/12: "o valor a liberar ou receber de todo o periodo, pois é a tela de
  // resumo" (até a v126 seguia o "Planejado até" e só olhava Pagar.me e Mercado Pago).
  const aLiberar = (M, id) => Math.max(0, M.aLiberar.get(id) || 0);
  function blocoContas(M) {
    const ult = ultimoMovimento(), CS = new Map(cartoes().map(c => [c.conta, c])), ym = monthOf(hoje());
    const linhas = M.contas.map(c => {
      const tipo = TIPO_CONTA[c.tipo] || 'Conta';
      if (c.tipo === 'cartao') {
        // cartão não tem saldo: mostra a fatura do mês e a seguinte (o saldo da conta fica sempre em zero)
        const C = CS.get(c.id), F = C ? faturaDoMes(C, ym) : null, prox = C ? C.faturas.find(f => !f.paga && f.ym > ym) : null;
        const valor = F && F.abertas ? F.aberto : prox ? prox.c : 0;
        const rot = F && F.abertas ? `fatura de ${MES_CURTO[Number(ym.slice(5, 7)) - 1]}, vence ${dm(F.primeira.data)}` : F && F.fs.length ? `fatura de ${MES_CURTO[Number(ym.slice(5, 7)) - 1]} paga${prox ? `; a próxima vence ${dm(prox.data)}` : ''}` : prox ? `próxima fatura, vence ${dm(prox.data)}` : 'sem fatura em aberto';
        const depois = C && C.aVencer ? `tudo que falta pagar: ${money(C.aVencer)} em ${C.nAVencer} ${C.nAVencer === 1 ? 'fatura' : 'faturas'}` : 'nada a vencer';
        return `<button type="button" class="fx-conta" data-fx-ir-cartao="${esc(c.id)}">
          <span class="fx-conta-nome">${esc(c.nome)}<small>${esc(tipo)} · ${esc(rot)}</small></span>
          <strong>${esc(money(valor))}</strong>
          <small class="fx-conta-ult">${esc(depois)}</small></button>`;
      }
      const v = M.saldos.get(c.id) || 0, u = ult.get(c.id), k = conferencia(c, M), lib = aLiberar(M, c.id);
      return `<button type="button" class="fx-conta" data-fx-ir-conta="${esc(c.id)}">
        <span class="fx-conta-nome">${esc(c.nome)}<small>${esc(tipo)}</small></span>
        <strong class="${v < 0 ? 'fx-neg' : ''}">${esc(money(v))}</strong>
        ${lib ? `<small class="fx-conta-lib">+ ${esc(money(lib))} a ${c.gestao === 'relatorio' ? 'liberar' : 'receber'}, de vendas já feitas</small>` : ''}
        <small class="fx-conta-ult${k?.ruim ? ' fx-neg' : ''}">${k ? esc(k.txt) : u ? `sem conferência automática; último lançamento ${esc(dm(u))}` : 'sem lançamentos'}</small></button>`;
    }).join('');
    return `<section class="ge-cartao fx-contas-cartao"><header><div><h3>Contas e cartões</h3><p>Nas contas, o que já entrou e saiu até hoje, com a data até onde foi conferido. Nos cartões, a fatura do mês. Toque para ver os lançamentos ou as faturas.</p></div></header>
      <div class="fx-contas">${linhas}</div></section>`;
  }
  // meses da Projeção: daqui para frente, o mês atual e os próximos até o fim do "Planejado até" (no máximo 36 no quadro);
  // em "Já realizado", os 12 últimos. Nunca mistura meses passados com futuros no mesmo quadro.
  const PROJ_MAX = 36;
  function mesesPainel(M) {
    const atual = monthOf(hoje()), lista = [], so = soReal();
    const [de, ate] = so ? [-11, 0] : [0, Math.max(1, Math.min(PROJ_MAX, S.horiz))];
    for (let k = de; k <= ate; k++) lista.push(addMonths(atual, k));
    const fim = new Map(M.mensal.map(p => [p.ym, p.c]));
    return lista.map(ym => {
      const a = M.meses.get(ym) || { ent: 0, sai: 0, entP: 0, saiP: 0, receita: 0, custo: 0, despesa: 0 };
      const entP = so ? 0 : a.entP, saiP = so ? 0 : a.saiP;
      return { ym, fut: ym > atual, atual: ym === atual, ent: a.ent, sai: a.sai, entP, saiP, entra: a.ent + entP, sai2: a.sai + saiP,
        sobra: a.ent + entP - a.sai - saiP, saldoFim: fim.has(ym) ? fim.get(ym) : null, resultado: a.receita - a.custo - a.despesa };
    });
  }
  function tabelaMeses(ms) {
    const cel = (v, cls = '') => `<td class="num ${cls}">${v ? esc(money(v)) : '<span class="ge-fraco">–</span>'}</td>`;
    return `<div class="ge-tabela-caixa"><table class="ge-tabela fx-tab-meses"><thead><tr><th>Mês</th><th class="num">Entra</th><th class="num">Sai</th><th class="num">Sobra do mês</th><th class="num">Saldo no fim</th></tr></thead><tbody>
      ${ms.map(m => `<tr class="ge-tabela-clique${m.atual ? ' fx-mes-atual' : ''}${m.fut ? ' fx-mes-fut' : ''}" data-fx-ir-mes="${m.ym}" tabindex="0">
          <td>${esc(mesCurto(m.ym))}${m.fut ? ' <span class="ge-selo">previsto</span>' : m.atual ? ' <span class="ge-selo">atual</span>' : ''}</td>
          ${cel(m.entra, 'fx-ent')}${cel(m.sai2)}<td class="num ${m.sobra < 0 ? 'fx-neg' : 'fx-ent'}">${m.entra || m.sai2 ? `${m.sobra > 0 ? '+ ' : ''}${esc(money(m.sobra))}` : '<span class="ge-fraco">–</span>'}</td>
          <td class="num"><b class="${m.saldoFim < 0 ? 'fx-neg' : ''}">${m.saldoFim == null ? '<span class="ge-fraco">–</span>' : esc(money(m.saldoFim))}</b></td></tr>`).join('')}</tbody></table></div>`;
  }
  // número que abre os lançamentos que o formam: mês | tipo | realizado ou previsto | categoria
  const numIr = (c, ym, tipo, status, cat = '', cls = '') => (c ? `<button type="button" class="fx-num-ir ${cls}" data-fx-ir-lanc="${ym}|${tipo}|${status}|${esc(cat)}" title="Ver os lançamentos">${esc(money(c))}</button>` : '<span class="ge-fraco">–</span>');
  // um mês em três colunas: o que já aconteceu, o que falta e o total. O mesmo quadro para este mês e para o próximo.
  function quadroMes(X, titulo) {
    const ym = X.ym, G = saldosPorGrupo(modelo().E, modelo().M, fimDoMes(ym));
    const sobraR = X.ent - X.sai, sobraP = X.entP - X.saiP;
    const sob = v => `<b class="${v < 0 ? 'fx-neg' : 'fx-ent'}">${v > 0 ? '+ ' : ''}${esc(money(v))}</b>`;
    const corpo = `<div class="ge-tabela-caixa"><table class="ge-tabela fx-tab-quadro"><thead><tr><th></th><th class="num">Já aconteceu</th><th class="num">Falta</th><th class="num">Total do mês</th></tr></thead><tbody>
        <tr><td>Entradas</td><td class="num">${numIr(X.ent, ym, 'entrada', 'realizado', '', 'fx-ent')}</td><td class="num">${numIr(X.entP, ym, 'entrada', 'previsto')}</td><td class="num"><b>${esc(money(X.ent + X.entP))}</b></td></tr>
        <tr><td>Saídas</td><td class="num">${numIr(X.sai, ym, 'saida', 'realizado')}</td><td class="num">${numIr(X.saiP, ym, 'saida', 'previsto')}</td><td class="num"><b>${esc(money(X.sai + X.saiP))}</b></td></tr>
        <tr class="fx-linha-total"><td>Sobra do mês</td><td class="num">${sob(sobraR)}</td><td class="num">${sob(sobraP)}</td><td class="num">${sob(sobraR + sobraP)}</td></tr></tbody></table></div>
      <dl class="fx-saldos-mes"><div><dt>Saldo no início</dt><dd>${X.ini == null ? '–' : esc(money(X.ini))}</dd></div>
        <div><dt>Saldo previsto no fim</dt><dd class="${X.fim < 0 ? 'fx-neg' : ''}"><b>${X.fim == null ? '–' : esc(money(X.fim))}</b></dd></div></dl>
      <p class="ge-nota">No fim do mês: ${esc(money(G.disponivel))} disponível${G.carteira ? ` e ${esc(money(G.carteira))} na carteira` : ''}.${X.faturasP > 0 ? ` Das saídas que faltam, <button type="button" class="ge-link fx-link-texto" data-fx-aba="cart">${esc(money(X.faturasP))} são faturas de cartão</button>.` : ''}</p>`;
    return cartao(titulo, corpo, { sub: `${esc(mesNome(ym))}. Toque num número para ver os lançamentos dele.`, acao: `<button type="button" class="ge-link" data-fx-ir-mes="${ym}">Abrir o mês →</button>` });
  }
  // saldo de todas as contas abaixo do caixa mínimo (ou negativo, quando não há mínimo definido), hoje ou no previsto
  function avisoCaixa(M) {
    if (!M.abaixo) return '';
    const onde = M.abaixo.agora ? 'Somando todas as contas, o saldo de hoje está' : 'Somando todas as contas, o saldo previsto fica';
    return `<p class="fin-aviso">${onde} ${M.reserva ? `abaixo do caixa mínimo (${esc(money(M.reserva))})` : 'negativo'}${M.abaixo.agora ? '' : ` em ${dm(M.abaixo.data)}`}: ${esc(money(M.abaixo.c))}.</p>`;
  }
  function htmlHoje() {
    const { M, E } = modelo(), h = hoje(), ym = monthOf(h), prox = addMonths(ym, 1);
    const G = saldosPorGrupo(E, M), P7 = vencendoAte(M, addDays(h, 7)), AT = atrasadosDe(M);
    recortes = new Map(P7.linhas.concat(AT.linhas).filter(l => l.parcial).map(l => [l.id, l]));
    const totais = r => `A receber ${esc(money(r.receber))} · a pagar ${esc(money(r.pagar))}.`;
    const alerta = avisoCaixa(M);
    const auto = cfg('auto');
    return `
      ${alerta}${(() => { try { return htmlConferencia(conferenciaJunta(), esc); } catch { return ''; } })()}
      <div class="ge-grade ge-topo fx-topo-so">
        <div class="ge-hero"><span>Disponível hoje · banco, Pagar.me e Mercado Pago</span><strong>${esc(money(G.disponivel))}</strong><small class="ge-delta">já realizado até ${esc(dm(h))}${G.carteira ? `. Com a carteira, todas as contas somam ${esc(money(G.total))}` : ''}</small></div>
      </div>
      ${blocoContas(M)}
      <div class="ge-grade ge-2 fx-dois-meses">${quadroMes(resumoDoMes(E, M, ym), 'Este mês')}${quadroMes(resumoDoMes(E, M, prox), 'Próximo mês')}</div>
      <div class="ge-grade ge-2">
        ${cartao('Próximos 7 dias', P7.linhas.length ? `<ul class="fx-lista">${P7.linhas.slice(0, 10).map(linhaAgenda).join('')}</ul>${P7.linhas.length > 10 ? `<p class="ge-nota">Mais ${P7.linhas.length - 10} em A pagar e receber.</p>` : ''}` : '<p class="ge-vazio">Nada a pagar ou receber nos próximos 7 dias.</p>', { sub: `${totais(P7)} Sem os atrasados, que ficam ao lado.`, acao: '<button type="button" class="ge-link" data-fx-aba="agenda">Tudo →</button>' })}
        ${cartao('Atrasados', AT.linhas.length ? `<ul class="fx-lista">${AT.linhas.slice(0, 10).map(linhaAgenda).join('')}</ul>${AT.linhas.length > 10 ? `<p class="ge-nota">Mais ${AT.linhas.length - 10} em A pagar e receber.</p>` : ''}` : '<p class="ge-vazio">Nada atrasado.</p>', { sub: `${AT.linhas.length ? totais(AT) + ' ' : ''}Previstos com a data passada e sem baixa. Contam no saldo previsto como se fossem entrar ou sair hoje: confira cada um.`, acao: '<button type="button" class="ge-link" data-fx-aba="agenda">Tudo →</button>' })}
      </div>
      <p class="ge-rodape">${auto.pagarmeRodouEm ? `Pagar.me conciliado sozinho pela última vez ${esc(quando(auto.pagarmeRodouEm))}. ` : ''}${M.semCat ? `${M.semCat} ${M.semCat === 1 ? 'lançamento está' : 'lançamentos estão'} sem categoria (veja Pendentes). ` : ''}Regime de caixa: o que conta é a data em que o dinheiro entra ou sai. Compra no cartão conta no dia da fatura. Os gráficos dos próximos meses estão em <button type="button" class="ge-link fx-link-texto" data-fx-aba="proj">Projeção</button>.</p>`;
  }

  // ---------- Projeção ----------
  // Os gráficos de vários meses, num lugar só e com um período só: "Daqui para frente" (o mês atual e os próximos, até onde
  // vai o "Planejado até") ou "Já realizado" (os 12 últimos meses). Passado e futuro não aparecem juntos.
  function htmlProj() {
    const { M } = modelo(), so = soReal(), ms = mesesPainel(M), ult = ms[ms.length - 1];
    // o menor saldo dentro dos meses do quadro (o mesmo período de tudo nesta tela)
    let menor = null; for (const q of M.serie) if (q.fut && q.data <= fimDoMes(ult.ym) && (!menor || q.c < menor.c)) menor = q;
    const alerta = so ? '' : avisoCaixa(M);
    const topo = so ? '' : `<div class="ge-grade ge-topo">
        <div class="ge-hero"><span>Saldo previsto no fim de ${esc(mesCurto(ult.ym))} · todas as contas</span><strong>${ult.saldoFim == null ? '–' : esc(money(ult.saldoFim))}</strong><small class="ge-delta">hoje: ${esc(money(M.saldoHoje))}</small></div>
        ${menor ? tile('Menor saldo previsto', `<span class="${menor.c < 0 ? 'fx-neg' : ''}">${esc(money(menor.c))}</span>`, `<small class="ge-delta neutro">em ${esc(dataLonga(menor.data))}</small>`) : ''}
        ${tile('Entradas previstas', esc(money(ms.reduce((t, m) => t + m.entP, 0))), `<small class="ge-delta neutro">de ${esc(mesCurto(ms[0].ym))} a ${esc(mesCurto(ult.ym))}</small>`)}
        ${tile('Saídas previstas', esc(money(ms.reduce((t, m) => t + m.saiP, 0))), `<small class="ge-delta neutro">de ${esc(mesCurto(ms[0].ym))} a ${esc(mesCurto(ult.ym))}</small>`)}
      </div>`;
    return `${alerta}${topo}
      ${cartao('Fluxo mês a mês', `<div class="ge-g fx-g" data-fx-g="meses"></div>${legenda([{ id: 'fx-ent', nome: 'Entra' }, { id: 'fx-sai', nome: 'Sai' }])}${tabelaMeses(ms)}`,
        { sub: `${so ? 'Últimos 12 meses, só o que já entrou e saiu' : `De ${esc(mesCurto(ms[0].ym))} a ${esc(mesCurto(ult.ym))}. O mês atual soma o que já aconteceu com o que falta; os próximos são só previsão`}. Toque num mês para abrir. Transferências entre contas não contam.` })}
      ${cartao('Saldo dia a dia', `<div class="ge-g fx-g" data-fx-g="saldo"></div>
          <ul class="g-legenda"><li><i class="g-chave-linha fx-k-saldo"></i>Realizado</li>${so ? '' : `<li><i class="g-chave-linha fx-k-futuro"></i>Previsto</li>${M.reserva ? '<li><i class="g-chave-linha fx-k-reserva"></i>Caixa mínimo</li>' : ''}`}</ul>`,
          { sub: so ? 'Todas as contas juntas. Últimos 30 dias, só o realizado.' : `Todas as contas juntas. Últimos 30 dias e o planejado até ${esc(dataLonga(M.fim))}.` })}
      <p class="ge-rodape">A receita prevista é só a do Clube e o que já foi vendido e falta receber; a despesa prevista é o custo do Clube, as contas fixas e as parcelas já assumidas.</p>`;
  }

  // ---------- Cartões ----------
  // A fatura de cada cartão, mês a mês: a do mês, as próximas e as compras de cada uma (o saldo do cartão é sempre zero).
  function htmlCart() {
    const { M } = modelo(), h = hoje(), atual = monthOf(h), CS = cartoes();
    if (!CS.length) return '<div class="ge-vazio-grande"><h2>Nenhum cartão</h2><p>Não há conta do tipo cartão no fluxo.</p></div>';
    const meses = []; for (let k = 0; k < 6; k++) meses.push(addMonths(atual, k));
    const ultimo = meses[meses.length - 1];
    const cel = (C, ym) => { const F = faturaDoMes(C, ym); if (!F.fs.length) return '<td class="num"><span class="ge-fraco">–</span></td>';
      return `<td class="num"><button type="button" class="fx-num-ir" data-fx-ver-fat="${esc(F.primeira.id)}" title="Ver as compras desta fatura">${esc(money(F.c))}</button>${F.abertas ? '' : ' <span class="ge-selo">paga</span>'}</td>`; };
    const depois = C => C.faturas.filter(f => !f.paga && f.ym > ultimo).reduce((t, f) => t + f.c, 0);
    const totalMes = ym => CS.reduce((t, C) => t + faturaDoMes(C, ym).c, 0);
    const vencidas = CS.reduce((t, C) => t + C.faturas.filter(f => f.vencida && f.ym < atual).reduce((s, f) => s + f.c, 0), 0);
    const quadro = `<div class="ge-tabela-caixa"><table class="ge-tabela fx-tab-cart"><thead><tr><th>Fatura de</th>${CS.map(C => `<th class="num">${esc(C.nome.replace(/^Cartão /, ''))}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>
      ${meses.map(ym => `<tr class="${ym === atual ? 'fx-mes-atual' : ''}"><td>${esc(mesCurto(ym))}${ym === atual ? ' <span class="ge-selo">este mês</span>' : ''}</td>${CS.map(C => cel(C, ym)).join('')}<td class="num"><b>${esc(money(totalMes(ym)))}</b></td></tr>`).join('')}
      <tr><td>Depois de ${esc(mesCurto(ultimo))}</td>${CS.map(C => `<td class="num">${depois(C) ? esc(money(depois(C))) : '<span class="ge-fraco">–</span>'}</td>`).join('')}<td class="num"><b>${esc(money(CS.reduce((t, C) => t + depois(C), 0)))}</b></td></tr>
      <tr class="fx-linha-total"><td>Tudo que falta pagar</td>${CS.map(C => `<td class="num"><b>${esc(money(C.aVencer))}</b></td>`).join('')}<td class="num"><b>${esc(money(CS.reduce((t, C) => t + C.aVencer, 0)))}</b></td></tr></tbody></table></div>`;
    const situ = f => (f.paga ? '<span class="ge-selo">paga</span>' : f.vencida ? '<span class="ge-selo fx-atraso">vencida</span>' : f.data === h ? '<span class="ge-selo fx-atraso">vence hoje</span>' : '<span class="ge-selo">em aberto</span>');
    const umCartao = C => {
      // a última paga, para comparar, e as em aberto (até 12 meses à frente); as mais distantes viram uma linha
      const pagas = C.faturas.filter(f => f.paga), lim = addMonths(atual, 12);
      const lista = pagas.slice(-1).concat(C.faturas.filter(f => !f.paga && f.ym <= lim)), longe = C.faturas.filter(f => !f.paga && f.ym > lim);
      const abertaNoBanco = (C.faturas.find(f => !f.paga) || {}).id; // só a primeira fatura em aberto existe no banco; as seguintes são parcelas projetadas (v111)
      const linhas = lista.map(f => {
        const aberto = S.fatAberta === f.id, noPagar = !f.paga && f.c > 0 && f.ym <= atual && M.pagar.some(l => l.id === f.id);
        const dif = f.dif ? `<p class="ge-nota fx-alerta">O pagamento previsto desta fatura (${esc(money(f.pagPrev))}) é diferente da soma das compras lançadas (${esc(money(f.c))}): ${f.dif > 0 ? 'faltam compras' : 'sobram compras'} de ${esc(money(Math.abs(f.dif)))}. Importe a fatura do banco para acertar.</p>` : '';
        const entrar = f.id === abertaNoBanco && f.nBanco > 0 && f.aEntrar > 0 && f.aEntrar < f.c ? `<p class="ge-nota">No banco esta fatura aparece com ${esc(money(f.c - f.aEntrar))}. Os outros ${esc(money(f.aEntrar))} são ${f.nAEntrar === 1 ? 'uma despesa do mês que ainda vai ser cobrada' : `${f.nAEntrar} despesas do mês que ainda vão ser cobradas`} no cartão.</p>` : '';
        return `<details class="fx-grupo fx-fatura" data-fx-fat="${esc(f.id)}"${aberto ? ' open' : ''}><summary><span>${esc(mesNome(f.ym))}<small> · vence ${esc(dm(f.data))} · ${f.n} ${f.n === 1 ? 'compra' : 'compras'}${entrar ? ` · no banco ${esc(money(f.c - f.aEntrar))}` : ''}</small> ${situ(f)}</span><b>${esc(money(f.c))}</b></summary>
          ${aberto ? `${dif}${entrar}<ul class="fx-lista fx-compras">${f.itens.map(l => `<li class="fx-item"><button type="button" class="fx-item-corpo" data-fx-abrir="${esc(l.id)}"><span class="fx-data">${dm(l.raw.dataCompra || l.data)}</span><span class="fx-desc">${esc(l.descricao || 'Sem descrição')}<small>${esc(nomeCat(l.categoria))}</small></span>${sinal(l)}</button></li>`).join('')}</ul>
            ${noPagar ? `<div class="vd-botoes"><span class="espaco"></span><button type="button" class="btn fx-mini" data-fx-fatura="${esc(f.id)}">${S.armado === f.id ? 'Confirmar?' : 'Fatura paga'}</button></div>` : ''}` : ''}</details>`;
      }).join('');
      const F = faturaDoMes(C, atual), prox = C.faturas.find(f => !f.paga && f.ym > atual);
      const sub = [C.dia ? `Vence todo dia ${C.dia}` : '', C.pagaPor ? `paga por ${nomeConta(C.pagaPor)}` : '', C.final ? `final ${C.final}` : ''].filter(Boolean).join(' · ');
      return `<section class="ge-cartao fx-cartao-credito" data-fx-cartao="${esc(C.conta)}"><header><div><h3>${esc(C.nome)}</h3><p>${esc(sub)}</p></div></header>
        <div class="ge-grade fx-tiles-cart">
          ${tile(`Fatura de ${mesSo(atual)}`, esc(money(F.c)), `<small class="ge-delta neutro">${F.fs.length ? (F.abertas ? `em aberto, vence ${dm(F.primeira.data)}` : 'paga') : 'sem fatura neste mês'}</small>`)}
          ${tile('Próxima fatura', esc(money(prox ? prox.c : 0)), `<small class="ge-delta neutro">${prox ? `${mesSo(prox.ym)}, vence ${dm(prox.data)}` : 'nada lançado'}</small>`)}
          ${tile('Tudo que falta pagar', esc(money(C.aVencer)), `<small class="ge-delta neutro">${C.nAVencer} ${C.nAVencer === 1 ? 'fatura' : 'faturas'}, com as parcelas</small>`)}
        </div>
        ${linhas || '<p class="ge-vazio">Sem faturas.</p>'}
        ${longe.length ? `<p class="ge-nota">Mais ${longe.length} ${longe.length === 1 ? 'fatura' : 'faturas'} depois de ${esc(mesCurto(lim))}, somando ${esc(money(longe.reduce((t, f) => t + f.c, 0)))}.</p>` : ''}</section>`;
    };
    return `${vencidas ? `<p class="fin-aviso">Há ${esc(money(vencidas))} em faturas de meses anteriores ainda em aberto. Se já foram pagas, abra a fatura e toque em "Fatura paga".</p>` : ''}
      ${cartao('Faturas por mês', quadro, { sub: 'O valor de cada fatura no mês em que ela vence: as compras já lançadas e as parcelas. Toque num valor para ver as compras.' })}
      ${CS.map(umCartao).join('')}
      <p class="ge-rodape">O cartão não tem saldo: cada compra conta no dia do vencimento da fatura, e o pagamento sai da conta que paga o cartão. Compra nova entra quando a fatura é importada (Importar) ou lançada em "+ Lançamento".</p>`;
  }
  function quando(isoHora) {
    const t = new Date(isoHora); if (isNaN(t)) return '';
    const min = Math.round((Date.now() - t) / 60000);
    if (min < 2) return 'agora'; if (min < 60) return `há ${min} min`; if (min < 1440) return `há ${Math.round(min / 60)} h`;
    return `em ${t.toLocaleDateString('pt-BR')}`;
  }

  // linha de A pagar e receber (também no Resumo)
  function linhaAgenda(l) {
    const atraso = l.atraso > 0 ? `<span class="ge-selo fx-atraso">${l.tipo === 'entrada' ? 'atrasado' : 'vencido'} há ${l.atraso} d</span>` : '';
    const meta = [nomeConta(l.conta), l.fatura ? `${l.itens.length} compras` : l.relatorio ? `${l.itens.length} ${l.itens.length === 1 ? "lançamento" : "lançamentos"}, baixa automática` : nomeCat(l.categoria)].filter(Boolean).join(' · ');
    const acao = l.relatorio ? '' : l.fatura ? (l.tipo === 'saida' ? `<button type="button" class="btn fx-mini" data-fx-fatura="${esc(l.id)}">${S.armado === l.id ? 'Confirmar?' : 'Fatura paga'}</button>` : '')
      : `<button type="button" class="btn fx-mini" data-fx-baixa="${esc(l.id)}">${l.tipo === 'entrada' ? 'Recebido' : 'Pago'}</button>`;
    return `<li class="fx-item"><button type="button" class="fx-item-corpo" ${l.fatura || l.relatorio ? `data-fx-grupo="${esc(l.id)}"` : `data-fx-abrir="${esc(l.id)}"`}>
      <span class="fx-data">${dm(l.data)}</span><span class="fx-desc">${esc(l.descricao || l.contraparte || 'Sem descrição')}${atraso}<small>${esc(meta)}</small></span>${sinal(l)}</button>${acao}${htmlPergBaixa(l)}</li>`;
  }
  // ---------- A pagar e receber ----------
  // Separado por mês: os atrasados, este mês, o próximo e os seguintes, cada um com o total a receber e a pagar.
  function htmlAgenda() {
    const { M } = modelo(), atual = monthOf(hoje()), ultimo = monthOf(M.fim), AT = atrasadosDe(M);
    if (!S.agAbertos) S.agAbertos = new Set(['atr', atual, addMonths(atual, 1)]);
    const blocos = [{ k: 'atr', nome: 'Atrasados', r: AT, selo: '' }];
    for (let ym = atual, i = 0; ym <= ultimo && i <= HORIZ_MAX; ym = addMonths(ym, 1), i++) blocos.push({ k: ym, nome: mesNome(ym), r: noMes(M, ym), selo: ym === atual ? 'este mês' : i === 1 ? 'próximo mês' : '' });
    recortes = new Map();
    const lista = (titulo, ls, total) => `<div class="fx-ag-col"><h4>${esc(titulo)} <b>${esc(money(total))}</b></h4>${ls.length ? `<ul class="fx-lista">${ls.map(linhaAgenda).join('')}</ul>` : '<p class="ge-vazio">Nada.</p>'}</div>`;
    const html = blocos.filter(b => b.k !== 'atr' || b.r.n).map(b => {
      const aberto = S.agAbertos.has(b.k), sobra = b.r.receber - b.r.pagar;
      if (aberto) for (const l of b.r.linhas) if (l.parcial) recortes.set(l.id, l);
      return `<details class="ge-cartao fx-ag-mes${b.k === 'atr' ? ' fx-ag-atr' : ''}" data-fx-ag="${b.k}"${aberto ? ' open' : ''}><summary><span class="fx-ag-nome">${esc(b.nome)}${b.selo ? ` <span class="ge-selo">${b.selo}</span>` : ''}<small>${b.r.n} ${b.r.n === 1 ? 'linha' : 'linhas'}</small></span>
          <span class="fx-ag-tot"><span>a receber <b class="fx-ent">${esc(money(b.r.receber))}</b></span><span>a pagar <b>${esc(money(b.r.pagar))}</b></span>${b.k === 'atr' ? '' : `<span>sobra <b class="${sobra < 0 ? 'fx-neg' : 'fx-ent'}">${esc(money(sobra))}</b></span>`}</span></summary>
        ${aberto ? `<div class="ge-grade fx-2">${lista('A receber', b.r.linhas.filter(l => l.tipo === 'entrada'), b.r.receber)}${lista('A pagar', b.r.linhas.filter(l => l.tipo !== 'entrada'), b.r.pagar)}</div>
          ${b.k === 'atr' ? '<p class="ge-nota">Previstos com a data passada e sem baixa. Contam no saldo previsto como se fossem entrar ou sair hoje.</p>' : `<p class="ge-nota"><button type="button" class="ge-link fx-link-texto" data-fx-ir-mes="${b.k}">Ver ${esc(mesSo(b.k))} por categoria →</button></p>`}` : ''}</details>`;
    }).join('');
    return `${html}
      <p class="ge-rodape">Mostra o que vence até ${esc(dataLonga(M.fim))} (mude em "Planejado até"). Cartões: as compras com o mesmo vencimento viram uma fatura (o detalhe está em Cartões). Pagar.me e Mercado Pago: o que está a liberar aparece numa linha só por mês e a baixa vem da conciliação. "Pago" e "Recebido" só registram aqui: o app nunca paga nem transfere.</p>`;
  }
  let recortes = new Map(); // linhas de grupo cortadas pelo prazo (só os itens do recorte)
  function grupoPorId(id) { const { M } = modelo(); return recortes.get(id) || M.pagar.concat(M.receber).find(l => l.id === id); }

  // ---------- Lançamentos ----------
  // O que já aconteceu e o que está previsto ficam em duas listas. Previsto vencido aparece no mês em que conta (hoje).
  function htmlLanc() {
    const { M, E } = modelo(), mes = S.mesLanc || monthOf(hoje());
    const q = S.busca.trim().toLowerCase();
    const cats = E.cats.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const lista = E.lancs.filter(l => monthOf(l.ref || l.data) === mes && (!S.filtroConta || l.conta === S.filtroConta || l.contaDestino === S.filtroConta) && (!S.filtroTipo || l.tipo === S.filtroTipo)
      && (!S.filtroStatus || l.status === S.filtroStatus) && (!S.filtroCat || (l.tipo !== 'transferencia' && (l.categoria || '-') === S.filtroCat))
      && (!q || [l.descricao, l.contraparte, l.obs, nomeCat(l.categoria)].join(' ').toLowerCase().includes(q)))
      .sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : a.id < b.id ? 1 : -1));
    const soma = (ls, t) => ls.filter(l => l.tipo === t).reduce((s, l) => s + l.c, 0);
    const linha = l => `<li class="fx-item"><button type="button" class="fx-item-corpo" data-fx-abrir="${esc(l.id)}">
          <span class="fx-data">${dm(l.data)}</span><span class="fx-desc">${esc(l.descricao || l.contraparte || 'Sem descrição')}${l.atraso > 0 ? ` <span class="ge-selo fx-atraso">${l.tipo === 'entrada' ? 'atrasado' : 'vencido'} há ${l.atraso} d</span>` : ''}<small>${esc(l.tipo === 'transferencia' ? `${nomeConta(l.conta)} → ${nomeConta(l.contaDestino)}` : `${nomeConta(l.conta)} · ${nomeCat(l.categoria)}`)}</small></span>${sinal(l)}</button></li>`;
    const bloco = (titulo, ls, vazio) => cartao(`${titulo} · ${ls.length} ${ls.length === 1 ? 'lançamento' : 'lançamentos'}`, ls.length ? `<ul class="fx-lista">${ls.map(linha).join('')}</ul>` : `<p class="ge-vazio">${vazio}</p>`,
      { sub: `Entradas ${esc(money(soma(ls, 'entrada')))} · saídas ${esc(money(soma(ls, 'saida')))} (transferências não contam).` });
    const real = lista.filter(l => l.status === 'realizado'), prev = lista.filter(l => l.status === 'previsto');
    const filtrado = S.filtroConta || S.filtroTipo || S.filtroStatus || S.filtroCat || q;
    return `
      <div class="ge-filtros">
        <div class="vd-meses"><button type="button" class="icon-btn" data-fx-mesl="${addMonths(mes, -1)}" aria-label="Mês anterior">‹</button><strong>${esc(mesNome(mes))}</strong><button type="button" class="icon-btn" data-fx-mesl="${addMonths(mes, 1)}" aria-label="Próximo mês">›</button></div>
        <select data-fx-status aria-label="Realizado ou previsto"><option value="">Realizado e previsto</option><option value="realizado"${S.filtroStatus === 'realizado' ? ' selected' : ''}>Só o que já aconteceu</option><option value="previsto"${S.filtroStatus === 'previsto' ? ' selected' : ''}>Só o previsto</option></select>
        <select data-fx-conta aria-label="Conta"><option value="">Todas as contas</option>${M.contas.map(c => `<option value="${esc(c.id)}"${S.filtroConta === c.id ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select>
        <select data-fx-tipo aria-label="Tipo"><option value="">Entradas e saídas</option><option value="entrada"${S.filtroTipo === 'entrada' ? ' selected' : ''}>Só entradas</option><option value="saida"${S.filtroTipo === 'saida' ? ' selected' : ''}>Só saídas</option><option value="transferencia"${S.filtroTipo === 'transferencia' ? ' selected' : ''}>Só transferências</option></select>
        <select data-fx-filtro-cat aria-label="Categoria"><option value="">Todas as categorias</option>${cats.map(c => `<option value="${esc(c.id)}"${S.filtroCat === c.id ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}<option value="-"${S.filtroCat === '-' ? ' selected' : ''}>Sem categoria</option></select>
        <input type="search" class="fx-busca" data-fx-busca placeholder="Buscar" value="${esc(S.busca)}" aria-label="Buscar lançamento">
        ${filtrado ? '<button type="button" class="ge-link" data-fx-limpar>Limpar filtros</button>' : ''}
      </div>
      ${S.filtroStatus === 'previsto' ? '' : bloco('Já aconteceu', real, 'Nada realizado neste mês com esse filtro.')}
      ${S.filtroStatus === 'realizado' ? '' : bloco('Previsto', prev, 'Nada previsto neste mês com esse filtro.')}
      <p class="ge-rodape"><button type="button" class="ge-link fx-link-texto" data-fx-ir-mes="${mes}">Ver ${esc(mesSo(mes))} por categoria →</button></p>`;
  }

  // ---------- Revisar previstos ----------
  // Os previstos agrupados por série (regras, assinaturas, repetições, parcelas) ou um a um, para o dono conferir, ajustar
  // ou excluir (Adriano, 08/12/2026: "me traz em uma lista dinâmica para que eu a avalie se esta certo, se precisar excluir
  // ou ajustar"). Excluir vira lápide (valor 0, fixo): não volta com as regras, o coletor nem a integração, e fica em
  // Excluídos com Voltar. "Está certo" fica em config/revisao; série encerrada em config/revisao-series; assinatura da
  // Betalabs tirada da previsão ou com outro valor em config/revisao-assinaturas (a Betalabs nunca é alterada).
  const PER_REV = [[0, 'Este mês e os atrasados'], [3, 'Até 3 meses'], [6, 'Até 6 meses'], [12, 'Até 12 meses'], [-1, 'Até o fim do planejado']];
  const SIT_REV = [['conferir', 'A conferir'], ['certo', 'Conferidos'], ['todos', 'Todos'], ['excl', 'Excluídos']];
  const TIPO_REV = [['entrada', 'Receitas'], ['saida', 'Despesas'], ['transferencia', 'Transferências']];
  const AJUDA_REV = {
    fixa: 'Conta fixa das regras. Excluir a série encerra a regra; mudar o valor vale deste mês em diante.',
    offline: 'Assinatura paga por fora, das regras. O valor vem do plano ou da Betalabs.',
    bl: 'Assinatura da Betalabs paga por Pix ou outra forma: um previsto por mês com o valor da última cobrança. Mudar aqui vale só para a previsão do fluxo; a Betalabs não é alterada.',
    agregada: 'Soma das assinaturas ativas na Betalabs nesta forma de pagamento, recalculada sozinha. Para tirar uma assinatura da conta, use "Quem compõe".',
    orc: 'Calculado pelas regras: é estimativa e o valor muda sozinho.',
    assmes: 'Cobrança deste mês de uma assinatura da Betalabs. Sai sozinha quando o dinheiro entra.',
    pedido: 'Pedido da Betalabs ainda não recebido. Sai sozinho quando o dinheiro entra.',
    venda: 'Venda direta com data futura.',
    rep: 'Repete sozinho. Mudar o valor vale deste mês em diante.',
    par: 'Parcelas lançadas de uma vez.',
    rel: 'Vem do relatório e sai sozinho quando libera. Aqui só se confere.',
    fatura: 'Compra no cartão que veio da fatura.',
    pgfatura: 'Pagamento da fatura do cartão: o valor é a soma das compras da fatura.',
    importado: 'Veio de extrato ou fatura.',
    manual: 'Lançado à mão no app, pelo "+ Lançamento".',
    painel: 'Já estava no painel antigo (Fluxo de Caixa BLOOMING) e veio junto na mudança para o app em 07/12. Não se repete nem muda sozinho: confira, ajuste ou exclua.',
  };
  const AJUDA_ORC = { cafo: 'Café das assinaturas ativas: gramas de cada tipo de assinatura × custo do grama (compras de café ÷ café que saiu nos últimos 3 meses).', fbor: 'Orçamento de anúncios do mês: o valor é o orçamento menos o que já foi cobrado.',
    frto: 'Frete das assinaturas ativas: envios do mês × frete padrão por envio (tela Custos > Assinaturas).', das1: 'Estimativa do DAS sobre o faturamento do mês anterior.',
    astx: 'Taxa estimada da Pagar.me sobre as assinaturas no cartão e no boleto.', emba: 'Embalagens das assinaturas ativas: envios do mês × embalagem de cada tipo de assinatura (tela Custos). As compras de embalagem do mês descontam.',
    aspt: 'Taxa da Safe2Pay sobre as assinaturas pagas por Pix. As taxas do mês lançadas no Sicredi descontam.' };
  const FORMAS_AGR = { asct: ['cartao'], asbl: ['boleto'], asdp: ['deposito'] };
  const quemSou = () => ctx.quem?.() || '';
  const opRev = () => ({ R: cfg('regras'), rel: id => { const c = S.col.contas.get(id); return !!c && c.gestao === 'relatorio' && c.tipo !== 'cartao'; }, cartao: id => S.col.contas.get(id)?.tipo === 'cartao' });
  function gruposRev() {
    const { E } = modelo(), ym = monthOf(hoje()), rv = S.rv;
    const fimP = rv.per < 0 ? fimHoriz() : addDays(addMonths(ym, rv.per + 1) + '-01', -1), fim = fimP < fimHoriz() ? fimP : fimHoriz();
    const todos = agrupar(E.lancs.filter(l => l.status === 'previsto' && l.data <= fim), opRev());
    for (const g of todos) if (g.kind === 'rel') g.rotulo = `${nomeConta(g.itens[0].conta)}: a liberar em ${mesNome(monthOf(g.data))}`;
    return { todos, fim, cortado: fimP > fimHoriz() };
  }
  const grupoRev = key => gruposRev().todos.find(g => g.key === key) || null;
  function armarRv(k) { S.rv.armado = k; render(); setTimeout(() => { if (S.rv.armado === k) { S.rv.armado = ''; render(); } }, 7000); }
  // o lançamento gravado de uma série (fora os excluídos), de um mês em diante
  function docsDaSerie(key, desde) {
    const op = opRev(), out = [];
    if (key.startsWith('s|')) { // mesma receita ou despesa em vários meses, sem marca de série: os lançamentos do grupo
      for (const [id, d] of S.col.lancamentos) {
        if (!d || d.status !== 'previsto' || d.excluido || d.pulado || String(d.data || '').slice(0, 7) < desde) continue;
        const l = normLanc(id, d); if (l && chaveSemelhante(grupoDe(id, d, op).kind, l) === key) out.push([id, d]);
      }
      return out;
    }
    for (const [id, d] of S.col.lancamentos) {
      if (!d || d.status !== 'previsto' || d.excluido || d.pulado || String(d.data || '').slice(0, 7) < desde) continue;
      if (grupoDe(id, d, op).key === key) out.push([id, d]);
    }
    return out;
  }
  // assinaturas da Betalabs sem as mudanças da revisão (para "Quem compõe")
  const blBruto = () => { assinaturasBL(); return blMemo?.bruto || null; };
  function linhaRev(l, g) {
    const ex = S.rv.armado === `ex|${l.id}`, atr = l.data < hoje();
    const botoes = soConferir(g) ? '' : `<span class="fx-rv-acoes"><button type="button" class="btn fx-mini" data-rv-aj="${esc(l.id)}">Ajustar</button><button type="button" class="btn fx-mini${ex ? ' btn-perigo' : ''}" data-rv-ex="${esc(l.id)}">${ex ? 'Confirmar: excluir' : 'Excluir'}</button></span>`;
    return `<li class="fx-item"><div class="fx-item-corpo"><span class="fx-data">${dm(l.data)}${l.data.slice(0, 4) !== hoje().slice(0, 4) ? `<small>${l.data.slice(0, 4)}</small>` : ''}</span><span class="fx-desc">${esc(l.descricao || l.contraparte || 'Sem descrição')}${atr ? ' <span class="ge-selo fx-atraso">em atraso</span>' : ''}${l.raw.virtual ? ' <span class="ge-selo">calculado</span>' : ''}${l.raw.fixo ? ' <span class="ge-selo">ajustado à mão</span>' : ''}<small>${esc(l.tipo === 'transferencia' ? `${nomeConta(l.conta)} → ${nomeConta(l.contaDestino)}` : `${nomeConta(l.conta)} · ${nomeCat(l.categoria)}`)}</small></span>${sinal(l)}</div>${botoes}</li>`;
  }
  function compRev(g) {
    const v = blBruto(); if (!v) return '';
    const rev = cfg('revisao-assinaturas'), formas = FORMAS_AGR[g.regra], prox = addMonths(monthOf(hoje()), 1);
    const lista = v.lista.filter(a => (formas ? formas.includes(a.forma) : !['cartao', 'boleto', 'deposito'].includes(a.forma)));
    if (!lista.length) return '';
    const linhas = lista.sort((a, b) => String(a.cliente || '').localeCompare(String(b.cliente || ''), 'pt-BR')).map(a => {
      const o = rev[sidDe(a.id)] || {}, fora = !!o.ate && o.ate < prox, vC = o.valor > 0 ? cent(o.valor) : a.valorC;
      return `<li class="fx-item"><div class="fx-item-corpo"><span class="fx-desc">${esc(a.cliente || 'Sem nome')}${fora ? ' <span class="ge-selo">fora da previsão</span>' : ''}<small>${esc(a.plano || '')} · assinatura ${esc(String(a.id))}${a.ate ? ` · termina em ${esc(mesCurto(a.ate))}` : ''}</small></span><span class="fx-v">${esc(money(vC))}</span></div>
        <span class="fx-rv-acoes"><button type="button" class="btn fx-mini" data-rv-ass="${esc(sidDe(a.id))}" data-rv-ass-volta="${fora ? '1' : ''}">${fora ? 'Voltar à previsão' : 'Tirar da previsão'}</button></span></li>`;
    }).join('');
    const total = lista.reduce((t, a) => { const o = rev[sidDe(a.id)] || {}; return t + (o.ate && o.ate < prox ? 0 : o.valor > 0 ? cent(o.valor) : a.valorC); }, 0);
    return `<details class="fx-grupo fx-rv-comp"><summary><span>Quem compõe (${lista.length} ${lista.length === 1 ? 'assinatura' : 'assinaturas'}, ${esc(money(total))} por mês)</span></summary>
      <p class="ge-nota">Tirar da previsão vale do mês que vem em diante e não mexe na Betalabs.</p><ul class="fx-lista">${linhas}</ul></details>`;
  }
  function corpoRev(g) {
    const conf = cfg('revisao').conferidos || {}, sit = situacao(g, conf), meses = mesesDoGrupo(g), k = g.key;
    const ajuda = (g.sugerida ? 'Sugerida porque saiu quase todo mês no realizado. Se está certa, toque em Está certo; se não é fixa, Excluir a série. ' : '') + (g.kind === 'orc' ? AJUDA_ORC[g.regra] || AJUDA_REV.orc : AJUDA_REV[g.kind] || '') + (g.semelhantes ? ' Juntei os meses com a mesma descrição, conta e categoria: as ações valem para todos eles (ou para um só, na linha do mês).' : '');
    const serie = excluiSerie(g) && !soConferir(g), armS = S.rv.armado === `sr|${k}`;
    const desde = S.rv.desde[k] && meses.includes(S.rv.desde[k]) ? S.rv.desde[k] : meses[0];
    const blocoSerie = serie ? `<div class="fx-rv-linha"><label>Excluir a série a partir de <select data-rv-desde="${esc(k)}">${meses.map(m => `<option value="${m}"${m === desde ? ' selected' : ''}>${esc(mesCurto(m))}</option>`).join('')}</select></label>
      <button type="button" class="btn fx-mini${armS ? ' btn-perigo' : ''}" data-rv-serie="${esc(k)}">${armS ? 'Confirmar: excluir a série' : 'Excluir a série'}</button></div>` : '';
    const valorAtual = g.itens.find(l => monthOf(l.data) >= monthOf(hoje()))?.raw;
    const vRef = valorAtual ? (valorAtual.orcamento != null ? valorAtual.orcamento : valorAtual.valor) : g.itens[0].raw.valor;
    const blocoValor = mudaValorSerie(g) ? `<div class="fx-rv-linha"><label>Valor de cada mês (R$) <input data-rv-novo="${esc(k)}" inputmode="decimal" autocomplete="off" value="${esc(String(vRef ?? '').replace('.', ','))}"></label>
      <button type="button" class="btn fx-mini" data-rv-valor="${esc(k)}">Mudar deste mês em diante</button></div>` : '';
    return `<div class="fx-rv-corpo">${ajuda ? `<p class="ge-nota">${esc(ajuda)}</p>` : ''}
      ${sit === 'api' ? `<p class="ge-nota">${g.kind === 'orc' ? 'Calculado sozinho pelo sistema (tela Custos, assinaturas ativas e regras): não precisa conferir.' : g.kind === 'fatura' || g.kind === 'pgfatura' ? 'Já está na fatura do cartão: não precisa conferir.' : 'Vem sozinho da integração e se atualiza a cada coleta: não precisa conferir.'}</p>` : `<div class="fx-rv-linha"><button type="button" class="btn ${sit === 'certo' ? '' : 'btn-primary'} fx-mini" data-rv-ok="${esc(k)}">${sit === 'certo' ? 'Desmarcar "Está certo"' : 'Está certo'}</button></div>`}
      ${blocoValor}${blocoSerie}${g.kind === 'agregada' ? compRev(g) : ''}
      <ul class="fx-lista">${g.itens.map(l => linhaRev(l, g)).join('')}</ul></div>`;
  }
  function linhaGrupoRev(g, conf) {
    const sit = situacao(g, conf), n = g.itens.length, atr = g.itens.filter(l => l.data < hoje()).length;
    const valor = g.min === g.max ? money(g.min) : `${money(g.min)} a ${money(g.max)}`;
    const quando = n === 1 ? dataLonga(g.data) : `${n} ${g.kind === 'par' ? 'parcelas' : 'vezes'}, de ${mesCurto(monthOf(g.data))} a ${mesCurto(monthOf(g.ultima))}`;
    const selo = sit === 'certo' ? ' <span class="ge-selo fx-rv-ok">certo</span>' : sit === 'mudou' ? ' <span class="ge-selo fx-atraso">mudou depois de conferido</span>' : sit === 'api' ? ' <span class="ge-selo">automático</span>' : '';
    const sub = [g.sugerida ? 'Conta fixa sugerida pelo realizado' : ORIGENS[g.kind], [...g.contas].map(nomeConta).join(', '), g.tipo === 'transferencia' ? '' : [...g.cats].map(nomeCat).join(', ')].filter(Boolean).join(' · ');
    return `<li class="fx-rv"><details class="fx-grupo" data-rv-g="${esc(g.key)}"${S.rv.abertos.has(g.key) ? ' open' : ''}><summary>
      <span class="fx-desc">${esc(g.rotulo)}${selo}${atr ? ` <span class="ge-selo fx-atraso">${atr} em atraso</span>` : ''}<small>${esc(quando)}</small><small>${esc(sub)}</small></span>
      <span class="fx-rv-val">${sinal(g, n === 1 ? g.c : g.max)}${n > 1 ? `<small>${g.min === g.max ? 'cada' : `${esc(valor)}`} · total ${esc(money(g.c))}</small>` : ''}</span></summary>
      ${S.rv.abertos.has(g.key) ? corpoRev(g) : ''}</details></li>`;
  }
  function htmlExcluidos() {
    const tipo = S.rv.tipo, series = Object.entries(cfg('revisao-series').excluidas || {}).filter(([, x]) => x.tipo === tipo);
    const um = [...S.col.lancamentos].filter(([, d]) => d?.excluido && !d.excluido.serie && d.tipo === tipo).sort((a, b) => (a[1].data < b[1].data ? -1 : 1));
    const nSerie = {}; for (const [, d] of S.col.lancamentos) if (d?.excluido?.serie) nSerie[d.excluido.serie] = (nSerie[d.excluido.serie] || 0) + 1;
    const ls = series.map(([k, x]) => `<li class="fx-item"><div class="fx-item-corpo"><span class="fx-desc">${esc(x.rotulo || k)} <span class="ge-selo">série</span><small>Fora da previsão desde ${esc(mesNome(x.desde))}${nSerie[k] ? ` · ${nSerie[k]} ${nSerie[k] === 1 ? 'mês gravado' : 'meses gravados'} guardados` : ''} · ${esc(quando(x.em))}</small></span></div>
      <span class="fx-rv-acoes"><button type="button" class="btn fx-mini" data-rv-volta-serie="${esc(k)}">Voltar a série</button></span></li>`).join('');
    const lu = um.map(([id, d]) => `<li class="fx-item"><div class="fx-item-corpo"><span class="fx-data">${dm(d.data)}<small>${d.data.slice(0, 4)}</small></span><span class="fx-desc">${esc(d.descricao || d.contraparte || 'Sem descrição')}<small>${esc(nomeConta(d.conta))} · era ${esc(money(cent(d.excluido.valor || 0)))} · ${esc(quando(d.excluido.em))}</small></span></div>
      <span class="fx-rv-acoes"><button type="button" class="btn fx-mini" data-rv-volta="${esc(id)}">Voltar</button></span></li>`).join('');
    return cartao('Excluídos da previsão', ls || lu ? `<ul class="fx-lista">${ls}${lu}</ul>` : '<p class="ge-vazio">Nada excluído aqui.</p>',
      { sub: 'O que saiu da previsão pela revisão. Voltar põe de novo, como estava.' });
  }
  function htmlRev() {
    if (!S.rv.abertos) S.rv.abertos = new Set();
    const rv = S.rv, { todos, fim, cortado } = gruposRev(), conf = cfg('revisao').conferidos || {};
    const doTipo = todos.filter(g => g.tipo === rv.tipo);
    const q = rv.busca.trim().toLowerCase();
    const filtrados = doTipo.filter(g => (!rv.origem || g.kind === rv.origem) && (!rv.conta || g.contas.has(rv.conta))
      && (!q || [g.rotulo, ...g.itens.slice(0, 3).flatMap(l => [l.descricao, l.contraparte]), ...[...g.cats].map(nomeCat)].join(' ').toLowerCase().includes(q)));
    const st = g => situacao(g, conf);
    const lista = rv.sit === 'todos' ? filtrados : rv.sit === 'certo' ? filtrados.filter(g => st(g) === 'certo') : filtrados.filter(g => st(g) !== 'certo' && st(g) !== 'api');
    lista.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.rotulo.localeCompare(b.rotulo, 'pt-BR')));
    const nApi = doTipo.filter(viaApi).length, nConf = doTipo.filter(g => st(g) !== 'certo' && st(g) !== 'api'), vConf = nConf.reduce((t, g) => t + g.c, 0), certos = doTipo.length - nApi - nConf.length;
    const atr = doTipo.flatMap(g => g.itens).filter(l => l.data < hoje()), vAtr = atr.reduce((t, l) => t + l.c, 0), total = doTipo.reduce((t, g) => t + g.c, 0);
    const origens = [...new Set(doTipo.map(g => g.kind))];
    const contasR = [...new Set(doTipo.flatMap(g => [...g.contas]))].sort((a, b) => nomeConta(a).localeCompare(nomeConta(b), 'pt-BR'));
    const u = ultimoRegistro();
    const nome = TIPO_REV.find(t => t[0] === rv.tipo)[1].toLowerCase();
    return `
      <div class="ge-filtros"><div class="ge-segmento" role="radiogroup" aria-label="O que revisar">${TIPO_REV.map(([id, n]) => `<button type="button" role="radio" aria-checked="${rv.tipo === id}" data-rv-tipo="${id}">${esc(n)}</button>`).join('')}</div>
        <select data-rv-per aria-label="Até quando">${PER_REV.map(([m, t]) => `<option value="${m}"${rv.per === m ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
        <select data-rv-sit aria-label="Situação">${SIT_REV.map(([id, t]) => `<option value="${id}"${rv.sit === id ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      ${rv.sit === 'excl' ? htmlExcluidos() : `
      <div class="ge-filtros"><select data-rv-origem aria-label="Origem"><option value="">Todas as origens</option>${origens.map(o => `<option value="${o}"${rv.origem === o ? ' selected' : ''}>${esc(ORIGENS[o])}</option>`).join('')}</select>
        <select data-rv-conta aria-label="Conta"><option value="">Todas as contas</option>${contasR.map(c => `<option value="${esc(c)}"${rv.conta === c ? ' selected' : ''}>${esc(nomeConta(c))}</option>`).join('')}</select>
        <input type="search" class="fx-busca" data-rv-busca placeholder="Buscar" value="${esc(rv.busca)}" aria-label="Buscar previsto"></div>
      <div class="ge-grade fx-rv-tiles">${tile(`${TIPO_REV.find(t => t[0] === rv.tipo)[1]} previstas`, esc(money(total)), `<small>até ${esc(dataLonga(fim))}</small>`)}${tile('A conferir', `${nConf.length}`, `<small>${esc(money(vConf))}</small>`)}${tile('Conferidos', `${certos}`, `<small>de ${doTipo.length - nApi}${nApi ? ` · ${nApi} ${nApi === 1 ? 'automático' : 'automáticos'} fora` : ''}</small>`)}${tile('Em atraso', `${atr.length}`, `<small>${esc(money(vAtr))}</small>`)}</div>
      ${cartao(`${lista.length} ${lista.length === 1 ? 'grupo' : 'grupos'} de ${nome} previstas`, lista.length ? `<ul class="fx-lista fx-rv-lista">${lista.map(g => linhaGrupoRev(g, conf)).join('')}</ul>`
        : `<p class="ge-vazio">${rv.sit === 'conferir' && doTipo.length ? 'Tudo conferido com esse filtro.' : 'Nada previsto com esse filtro.'}</p>`,
        { sub: `Toque num grupo para ver os meses. O que vem sozinho não entra em "A conferir" (aparece em "Todos", como automático): Betalabs, Pagar.me, Mercado Pago, o que o sistema calcula (custo do Clube pela tela Custos, DAS, taxas, anúncios) e as compras que já estão na fatura do cartão. "Está certo" marca como conferido; se o valor, a conta ou a categoria mudarem depois, volta a pedir conferência. Excluir tira da previsão e não volta com as regras nem com o coletor (fica em Excluídos, com Voltar). Nada muda na Betalabs, na Pagar.me nem no Mercado Pago.${cortado ? ` O planejado vai até ${dataLonga(fimHoriz())}: para ver mais, mude em "Planejado até".` : ''}` })}`}
      ${u ? `<div class="vd-botoes"><span class="espaco"></span><button type="button" class="btn" data-fx="desfazer">${S.armado === 'desfazer' ? 'Confirmar: desfazer' : `Desfazer: ${esc(u.r.titulo.slice(0, 60))}`}</button></div>` : ''}`;
  }

  async function rvConferir(key) {
    const g = grupoRev(key); if (!g) return;
    const R = cfg('revisao'), conf = { ...(R.conferidos || {}) };
    if (situacao(g, conf) === 'certo') delete conf[key]; else conf[key] = { em: new Date().toISOString(), por: quemSou(), sig: assinatura(g), rotulo: g.rotulo };
    try { await gravarConfig('revisao', { ...R, conferidos: conf }); } catch (e) { ctx.toast?.(erroGravar(e)); }
  }
  async function rvExcluirUm(id) {
    const k = `ex|${id}`; if (S.rv.armado !== k) { armarRv(k); return; }
    S.rv.armado = '';
    const antes = S.col.lancamentos.get(id) || null, d = antes || modelo().V.get(id); if (!d) return;
    const depois = lapide(d, { agora: new Date().toISOString(), por: quemSou() });
    if (!antes) depois.excluido.calculado = true; // calculado além da janela: a lápide guarda o lugar
    try { await gravarLote(`Excluído da previsão: ${d.descricao || id}`, 'revisao', [{ id, antes, depois }]); ctx.toast?.('Saiu da previsão. Fica em Excluídos, com Voltar.'); }
    catch (e) { ctx.toast?.(erroGravar(e)); }
  }
  async function rvVoltarUm(id) {
    const antes = S.col.lancamentos.get(id); if (!antes?.excluido) return;
    // lápide de um calculado (sem documento antes da exclusão): voltar = apagar a lápide, e a regra põe de novo
    const depois = antes.excluido.calculado ? null : reviver(antes, { agora: new Date().toISOString() });
    try { await gravarLote(`Voltou à previsão: ${antes.descricao || id}`, 'revisao', [{ id, antes, depois }]); ctx.toast?.('Voltou à previsão'); }
    catch (e) { ctx.toast?.(erroGravar(e)); }
  }
  async function rvExcluirSerie(key, desde) {
    const k = `sr|${key}`; if (S.rv.armado !== k) { armarRv(k); return; }
    S.rv.armado = '';
    const g = grupoRev(key); if (!g || !desde) return;
    const agora = new Date().toISOString(), por = quemSou(), ate = addMonths(desde, -1), config = [];
    const itens = docsDaSerie(key, desde).map(([id, d]) => ({ id, antes: d, depois: lapide(d, { agora, por, serie: key }) }));
    const rec = { desde, em: agora, por, rotulo: g.rotulo, kind: g.kind, tipo: g.tipo, ...(g.regra ? { regra: g.regra } : {}) };
    if (g.regra && g.kind !== 'bl') {
      const R = cfg('regras'), N = regrasSemSerie(R, g.regra, desde);
      rec.parte = parteDaRegra(R, g.regra);
      if (N) config.push({ id: 'regras', antes: R, depois: N });
    } else if (g.kind === 'bl') {
      const A = cfg('revisao-assinaturas'), sid = g.regra.slice(1), o = A[sid] || {};
      rec.ateAntes = o.ate ?? null; rec.sid = sid;
      config.push({ id: 'revisao-assinaturas', antes: A, depois: { ...A, [sid]: { ...o, ate, em: agora, por } } });
    } else if (g.kind === 'rep') {
      const B = S.col.lancamentos.get(g.base);
      if (B?.repete) {
        rec.ateAntes = B.repete.ate ?? null; rec.base = g.base;
        const i = itens.findIndex(x => x.id === g.base), atual = i >= 0 ? itens[i].depois : B;
        const nb = { ...atual, repete: { ...B.repete, ate }, alteradoEm: agora };
        if (i >= 0) itens[i].depois = nb; else itens.push({ id: g.base, antes: B, depois: nb });
      }
    }
    if (!itens.length && !config.length) { ctx.toast?.('Nada a excluir a partir desse mês'); return; }
    const S2 = cfg('revisao-series');
    config.push({ id: 'revisao-series', antes: S2, depois: { ...S2, excluidas: { ...(S2.excluidas || {}), [key]: rec } } });
    try { await gravarLote(`Série fora da previsão desde ${mesCurto(desde)}: ${g.rotulo}`, 'revisao', itens, { config }); ctx.toast?.('A série saiu da previsão. Fica em Excluídos, com Voltar.'); }
    catch (e) { ctx.toast?.(erroGravar(e)); }
  }
  async function rvVoltarSerie(key) {
    const S2 = cfg('revisao-series'), rec = (S2.excluidas || {})[key]; if (!rec) return;
    const agora = new Date().toISOString(), config = [], itens = [];
    for (const [id, d] of S.col.lancamentos) if (d?.excluido?.serie === key) itens.push({ id, antes: d, depois: reviver(d, { agora }) });
    if (rec.parte && rec.regra) { const R = cfg('regras'); config.push({ id: 'regras', antes: R, depois: regrasDeVolta(R, rec.regra, rec.parte) }); }
    if (rec.kind === 'bl' && rec.sid) {
      const A = cfg('revisao-assinaturas'), o = { ...(A[rec.sid] || {}) };
      if (rec.ateAntes == null) delete o.ate; else o.ate = rec.ateAntes;
      const N = { ...A }; if (Object.keys(o).filter(x => !['em', 'por'].includes(x)).length) N[rec.sid] = o; else delete N[rec.sid];
      config.push({ id: 'revisao-assinaturas', antes: A, depois: N });
    }
    if (rec.kind === 'rep' && rec.base) {
      const i = itens.findIndex(x => x.id === rec.base), B = i >= 0 ? itens[i].depois : S.col.lancamentos.get(rec.base);
      if (B?.repete) {
        const r = { ...B.repete }; if (rec.ateAntes == null) delete r.ate; else r.ate = rec.ateAntes;
        const nb = { ...B, repete: r, alteradoEm: agora };
        if (i >= 0) itens[i].depois = nb; else itens.push({ id: rec.base, antes: B, depois: nb });
      }
    }
    const ex = { ...(S2.excluidas || {}) }; delete ex[key];
    config.push({ id: 'revisao-series', antes: S2, depois: { ...S2, excluidas: ex } });
    try { await gravarLote(`Série de volta à previsão: ${rec.rotulo || key}`, 'revisao', itens, { config }); ctx.toast?.('A série voltou à previsão'); }
    catch (e) { ctx.toast?.(erroGravar(e)); }
  }
  async function rvValor(key, txt) {
    const g = grupoRev(key), valor = lerValor(txt); if (!g) return;
    if (!(valor > 0)) { ctx.toast?.('Escreva o valor novo'); return; }
    const agora = new Date().toISOString(), por = quemSou(), mes = monthOf(hoje()), config = [], itens = [];
    if (g.kind === 'fixa' || g.kind === 'orc') { const R = cfg('regras'), N = regrasComValor(R, g.regra, valor); if (N) config.push({ id: 'regras', antes: R, depois: N }); }
    if (g.kind === 'bl') { const A = cfg('revisao-assinaturas'), sid = g.regra.slice(1); config.push({ id: 'revisao-assinaturas', antes: A, depois: { ...A, [sid]: { ...(A[sid] || {}), valor, em: agora, por } } }); }
    const consumo = new Map(); for (const [, d] of S.col.lancamentos) if (d?.orcamentoDe) consumo.set(d.orcamentoDe, (consumo.get(d.orcamentoDe) || 0) + cent(d.valor));
    let manuais = 0;
    for (const [id, d] of docsDaSerie(key, mes)) {
      if ((d.fixo === true || d.manual) && !g.semelhantes) { manuais++; continue; }
      const novo = { ...d, alteradoEm: agora };
      if (d.repete) novo.repete = { ...d.repete, valor };
      if (d.orcamento != null) { novo.orcamento = valor; novo.valor = Math.max(0, cent(valor) - (consumo.get(id) || 0)) / 100; } else novo.valor = valor;
      itens.push({ id, antes: d, depois: novo });
    }
    if (g.kind === 'rep' && !itens.some(x => x.id === g.base)) {
      const B = S.col.lancamentos.get(g.base);
      if (B?.repete) itens.push({ id: g.base, antes: B, depois: { ...B, repete: { ...B.repete, valor }, alteradoEm: agora } });
    }
    if (!itens.length && !config.length) { ctx.toast?.('Nada a mudar'); return; }
    try {
      await gravarLote(`Valor previsto de ${g.rotulo}: ${money(cent(valor))} deste mês em diante`, 'revisao', itens, config.length ? { config } : {});
      ctx.toast?.(`Valor mudado${manuais ? `; ${manuais} ${manuais === 1 ? 'mês ajustado' : 'meses ajustados'} à mão ficaram como estavam` : ''}`);
    } catch (e) { ctx.toast?.(erroGravar(e)); }
  }
  async function rvAssinatura(sid, voltar) {
    const A = cfg('revisao-assinaturas'), o = { ...(A[sid] || {}) }, agora = new Date().toISOString();
    if (voltar) delete o.ate; else o.ate = monthOf(hoje());
    o.em = agora; o.por = quemSou();
    const N = { ...A }; if (Object.keys(o).filter(x => !['em', 'por'].includes(x)).length) N[sid] = o; else delete N[sid];
    const a = (blBruto()?.lista || []).find(x => sidDe(x.id) === sid);
    try { await gravarLote(`${voltar ? 'Voltou à previsão' : 'Fora da previsão'}: assinatura de ${a?.cliente || sid}`, 'revisao', [], { config: [{ id: 'revisao-assinaturas', antes: A, depois: N }] }); ctx.toast?.(voltar ? 'Voltou à previsão' : 'Sai da previsão do mês que vem em diante'); }
    catch (e) { ctx.toast?.(erroGravar(e)); }
  }
  function ligarRev() {
    if (S.aba !== 'rev') return;
    $$('[data-rv-tipo]', area).forEach(b => b.addEventListener('click', () => { S.rv.tipo = b.dataset.rvTipo; S.rv.origem = ''; S.rv.conta = ''; S.rv.armado = ''; render(); }));
    $('[data-rv-per]', area)?.addEventListener('change', e => { S.rv.per = Number(e.target.value); render(); });
    $('[data-rv-sit]', area)?.addEventListener('change', e => { S.rv.sit = e.target.value; render(); });
    $('[data-rv-origem]', area)?.addEventListener('change', e => { S.rv.origem = e.target.value; render(); });
    $('[data-rv-conta]', area)?.addEventListener('change', e => { S.rv.conta = e.target.value; render(); });
    const busca = $('[data-rv-busca]', area);
    busca?.addEventListener('input', e => { S.rv.busca = e.target.value; clearTimeout(S.tBusca); S.tBusca = setTimeout(() => { render(); const b = $('[data-rv-busca]', area); if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } }, 250); });
    $$('[data-rv-g]', area).forEach(d => d.addEventListener('toggle', () => {
      const k = d.dataset.rvG;
      if (d.open) { if (!S.rv.abertos.has(k)) { S.rv.abertos.add(k); const g = grupoRev(k); if (g) { d.insertAdjacentHTML('beforeend', corpoRev(g)); ligarCorpoRev(d); } } }
      else { S.rv.abertos.delete(k); d.querySelector('.fx-rv-corpo')?.remove(); }
    }));
    $$('[data-rv-g]', area).forEach(ligarCorpoRev);
    $$('[data-rv-volta]', area).forEach(b => b.addEventListener('click', () => { b.disabled = true; rvVoltarUm(b.dataset.rvVolta); }));
    $$('[data-rv-volta-serie]', area).forEach(b => b.addEventListener('click', () => { b.disabled = true; rvVoltarSerie(b.dataset.rvVoltaSerie); }));
  }
  function ligarCorpoRev(d) {
    const corpo = d.querySelector('.fx-rv-corpo'); if (!corpo || corpo.dataset.ligado) return; corpo.dataset.ligado = '1';
    $$('[data-rv-ok]', corpo).forEach(b => b.addEventListener('click', () => { b.disabled = true; rvConferir(b.dataset.rvOk); }));
    $$('[data-rv-aj]', corpo).forEach(b => b.addEventListener('click', () => abrirForm(b.dataset.rvAj)));
    $$('[data-rv-ex]', corpo).forEach(b => b.addEventListener('click', () => rvExcluirUm(b.dataset.rvEx)));
    $$('[data-rv-desde]', corpo).forEach(s => s.addEventListener('change', () => { S.rv.desde[s.dataset.rvDesde] = s.value; }));
    $$('[data-rv-serie]', corpo).forEach(b => b.addEventListener('click', () => { const k = b.dataset.rvSerie, s = $(`[data-rv-desde="${CSS.escape(k)}"]`, corpo); rvExcluirSerie(k, s?.value || ''); }));
    $$('[data-rv-valor]', corpo).forEach(b => b.addEventListener('click', () => { const k = b.dataset.rvValor, i = $(`[data-rv-novo="${CSS.escape(k)}"]`, corpo); b.disabled = true; rvValor(k, i?.value || ''); }));
    $$('[data-rv-ass]', corpo).forEach(b => b.addEventListener('click', () => { b.disabled = true; rvAssinatura(b.dataset.rvAss, !!b.dataset.rvAssVolta); }));
  }

  // Resultado do mês = Resultado líquido da DRE, só realizado (um número só no sistema; Adriano, 08/12/2026: "porque o saldo
  // final ou o lucro não é igual da dre e do fluxo de caixa"). Linhas e mapa das categorias: os da DRE (Ajustes > Linhas da DRE).
  function dreMes(E, ym) {
    const D = montarDre(E.lancs.filter(l => l.status === 'realizado'), new Map(E.cats.map(c => [c.id, c])), E.contas, { mapa: mapaEfetivo(cfg('dre').mapa), soReal: true, hoje: hoje(), de: ym, ate: ym });
    const v = id => (D.meses.includes(ym) ? D.blocos.get(id).mes.get(ym) || 0 : 0);
    const rb = v('rb'), custos = v('de') + v('cmv'), despesas = v('dv') + v('dp') + v('da'), outros = v('rf') + v('no') + v('nc');
    return { rb, custos, despesas, outros, resultado: rb + custos + despesas + outros, fora: v('fo') };
  }

  // ---------- Mês ----------
  // Um mês inteiro numa tela: saldo no início e no fim, e cada categoria com o realizado separado do previsto.
  // Tocar num número abre os lançamentos dele. Atalhos para este mês e o próximo.
  function htmlMes() {
    const { M, E } = modelo(), atual = monthOf(hoje()), prox = addMonths(atual, 1), ym = S.mes || atual;
    const R = resultadoMes(M, ym), Dm = dreMes(E, ym), X = resumoDoMes(E, M, ym), pass = X.passado;
    const G = pass ? null : saldosPorGrupo(E, M, fimDoMes(ym));
    const nCol = pass ? 2 : 4;
    const linhaCat = k => `<tr><td class="fx-cat">${esc(k.nome)}</td><td class="num">${numIr(k.real, ym, k.tipo, 'realizado', k.id || '-')}</td>${pass ? '' : `<td class="num">${numIr(k.prev, ym, k.tipo, 'previsto', k.id || '-')}</td><td class="num">${esc(money(k.real + k.prev))}</td>`}</tr>`;
    const linhaGrupo = g => `<tr class="fx-linha-grupo"><td>${esc(g.nome)}</td><td class="num">${g.real ? esc(money(g.real)) : '<span class="ge-fraco">–</span>'}</td>${pass ? '' : `<td class="num">${g.prev ? esc(money(g.prev)) : '<span class="ge-fraco">–</span>'}</td><td class="num">${esc(money(g.real + g.prev))}</td>`}</tr>${g.cats.length > 1 || g.cats[0]?.nome !== g.nome ? g.cats.map(linhaCat).join('') : ''}`;
    // grupo de uma categoria só com o mesmo nome: a linha do grupo já é a da categoria (com os links)
    const linhaG = g => (g.cats.length === 1 && g.cats[0].nome === g.nome ? linhaCat(g.cats[0]).replace('<tr>', '<tr class="fx-linha-grupo">').replace('class="fx-cat"', '') : linhaGrupo(g));
    const parte = (tipo, titulo, real, prev) => { const gs = R.grupos.filter(g => g.tipo === tipo);
      return `<tr class="fx-linha-secao"><th colspan="${nCol}">${titulo}</th></tr>${gs.map(linhaG).join('') || `<tr><td colspan="${nCol}"><span class="ge-fraco">Nada neste mês.</span></td></tr>`}
        <tr class="fx-linha-total"><td>Total de ${titulo.toLowerCase()}</td><td class="num">${numIr(real, ym, tipo, 'realizado')}</td>${pass ? '' : `<td class="num">${numIr(prev, ym, tipo, 'previsto')}</td><td class="num"><b>${esc(money(real + prev))}</b></td>`}</tr>`; };
    const sobraR = X.ent - X.sai, sobraP = X.entP - X.saiP;
    const sob = v => `<b class="${v < 0 ? 'fx-neg' : 'fx-ent'}">${v > 0 ? '+ ' : ''}${esc(money(v))}</b>`;
    const tabela = `<div class="ge-tabela-caixa"><table class="ge-tabela fx-tab-mes"><thead><tr><th>Categoria</th><th class="num">${pass ? 'Realizado' : 'Já aconteceu'}</th>${pass ? '' : '<th class="num">Falta (previsto)</th><th class="num">Total do mês</th>'}</tr></thead><tbody>
      ${parte('entrada', 'Entradas', X.ent, X.entP)}${parte('saida', 'Saídas', X.sai, X.saiP)}
      <tr class="fx-linha-total fx-linha-sobra"><td>Sobra do mês</td><td class="num">${sob(sobraR)}</td>${pass ? '' : `<td class="num">${sob(sobraP)}</td><td class="num">${sob(sobraR + sobraP)}</td>`}</tr></tbody></table></div>`;
    const fats = cartoes().flatMap(C => C.faturas.filter(f => f.ym === ym).map(f => ({ C, f })));
    const quadroFat = fats.length ? cartao(`Faturas de cartão em ${mesSo(ym)}`, `<ul class="fx-lista">${fats.map(({ C, f }) => `<li class="fx-item"><button type="button" class="fx-item-corpo" data-fx-ver-fat="${esc(f.id)}"><span class="fx-data">${dm(f.data)}</span><span class="fx-desc">${esc(C.nome)} <span class="ge-selo${f.vencida ? ' fx-atraso' : ''}">${f.paga ? 'paga' : f.vencida ? 'vencida' : 'em aberto'}</span><small>${f.n} ${f.n === 1 ? 'compra' : 'compras'}${C.pagaPor ? ` · paga por ${esc(nomeConta(C.pagaPor))}` : ''}</small></span><span class="fx-v fx-sai">− ${esc(money(f.c))}</span></button></li>`).join('')}</ul>`,
      { sub: `Total ${esc(money(fats.reduce((t, x) => t + x.f.c, 0)))}. As compras já estão nas categorias acima; aqui é só para ver por cartão.`, acao: '<button type="button" class="ge-link" data-fx-aba="cart">Cartões →</button>' }) : '';
    return `
      <div class="ge-filtros"><div class="vd-meses"><button type="button" class="icon-btn" data-fx-mes="${addMonths(ym, -1)}" aria-label="Mês anterior">‹</button><strong>${esc(mesNome(ym))}</strong><button type="button" class="icon-btn" data-fx-mes="${addMonths(ym, 1)}" aria-label="Próximo mês">›</button></div>
        <div class="ge-segmento" role="radiogroup" aria-label="Atalho de mês"><button type="button" role="radio" aria-checked="${ym === atual}" data-fx-mes="${atual}">Este mês</button><button type="button" role="radio" aria-checked="${ym === prox}" data-fx-mes="${prox}">Próximo mês</button></div></div>
      <div class="ge-grade ge-topo">
        <div class="ge-hero"><span>${pass ? 'Saldo no fim do mês' : 'Saldo previsto no fim do mês'} · todas as contas</span><strong>${X.fim == null ? '–' : esc(money(X.fim))}</strong><small class="ge-delta">${X.ini == null ? '' : `começou o mês em ${esc(money(X.ini))}`}${G ? `. No fim: ${esc(money(G.disponivel))} disponível${G.carteira ? ` e ${esc(money(G.carteira))} na carteira` : ''}` : ''}</small></div>
        ${tile('Entradas', esc(money(X.ent + X.entP)), pass ? '' : `<small class="ge-delta neutro">${esc(money(X.ent))} já entrou · falta ${esc(money(X.entP))}</small>`)}
        ${tile('Saídas', esc(money(X.sai + X.saiP)), pass ? '' : `<small class="ge-delta neutro">${esc(money(X.sai))} já saiu · falta ${esc(money(X.saiP))}</small>`)}
        ${tile('Sobra do mês', `<span class="${sobraR + sobraP < 0 ? 'fx-neg' : ''}">${esc(money(sobraR + sobraP))}</span>`, pass ? '' : `<small class="ge-delta neutro">até agora ${esc(money(sobraR))}</small>`)}
      </div>
      ${cartao('Entradas e saídas por categoria', tabela, { sub: pass ? 'Mês fechado: só o que entrou e saiu. Toque num número para ver os lançamentos.' : 'O que já aconteceu separado do que ainda está previsto. Toque num número para ver os lançamentos dele.' })}
      ${quadroFat}
      <p class="ge-rodape">Resultado do mês (o resultado líquido da DRE, só com o realizado): ${esc(money(Dm.resultado))}. Fora do resultado (aporte, retirada de sócio, empréstimo e cota capital): ${esc(money(Dm.fora))}. Detalhe linha a linha na DRE. Transferências entre contas não contam em entradas e saídas.</p>`;
  }

  // ---------- Importar ----------
  function htmlImportar() {
    const I = S.imp;
    const ultimo = ultimoRegistro();
    const res = I ? `
      ${cartao(I.feito ? 'Importação gravada' : 'Confira e grave', `
        <ul class="fx-arqs">${I.res.map(x => `<li><b>${esc(x.rotulo)}</b><small class="${x.ruim ? 'fx-alerta' : ''}">${esc(x.nota)}</small></li>`).join('')}</ul>
        <p class="fx-resumo">${esc(I.feito || I.resumo)}</p>
        ${I.itens.length && !I.feito ? `<details class="fx-grupo"><summary><span>Ver ${I.itens.length} ${I.itens.length === 1 ? 'lançamento' : 'lançamentos'}</span></summary><ul class="fx-lista">${I.itens.map(x => {
          const d = x.depois; return `<li class="fx-item"><div class="fx-item-corpo"><span class="fx-data">${dm(d.data)}</span><span class="fx-desc">${esc(d.descricao || '')}<small>${esc([x.antes ? (x.antes.status === 'previsto' && d.status === 'realizado' ? 'Baixa do previsto' : 'Ajuste') : 'Novo', nomeConta(d.conta), nomeCat(d.categoria), d.perguntaSocio ? 'pagamento a sócio: vai para Pendentes' : ''].filter(Boolean).join(' · '))}</small></span>${sinal({ tipo: d.tipo }, cent(d.valor))}</div></li>`;
        }).join('')}</ul></details>` : ''}
        ${I.analisar.length ? `<details class="fx-grupo"><summary><span>Para conferir (${I.analisar.length})</span></summary><ul class="fx-notas">${I.analisar.map(a => `<li>${esc(a)}</li>`).join('')}</ul></details>` : ''}
        <p class="erro" id="fxImpErro" role="alert"></p>
        <div class="vd-botoes"><span class="espaco"></span><button type="button" class="btn" data-fx="imp-fechar">${I.feito ? 'Fechar' : 'Agora não'}</button>${I.feito ? '' : `<button type="button" class="btn btn-primary" data-fx="imp-gravar">${I.itens.length ? `Gravar ${I.itens.length} ${I.itens.length === 1 ? 'lançamento' : 'lançamentos'}` : 'Guardar o que conferir'}</button>`}</div>`)}` : '';
    const auto = cfg('auto');
    return `
      ${res}
      <div class="ge-grade ge-2-1">
        ${cartao('Importar extratos e relatórios', `
          <p class="ge-nota fx-nota-topo">Extrato do Sicredi (OFX) e faturas do cartão Sicredi e do Itaú. Relatórios do Pagar.me e do Mercado Pago (xlsx ou csv) também entram, se um dia precisar. O que já está no fluxo é ignorado; só o que é novo entra, e nada é gravado antes do seu toque em Gravar.</p>
          <label class="btn btn-primary fx-arquivo">${S.ocupado ? 'Lendo…' : 'Escolher arquivos'}<input type="file" multiple data-fx-arquivos accept=".ofx,.OFX,.csv,.CSV,.xlsx,.XLSX,.txt,.TXT"${S.ocupado ? ' disabled' : ''}></label>
          <p class="erro" id="fxArqErro" role="alert"></p>`)}
        ${cartao('Automático', `
          <ul class="ge-lista-canais">
            <li><span>Pagar.me (pelo coletor)</span><b>${auto.pagarmeRodouEm ? esc(quando(auto.pagarmeRodouEm)) : S.pg ? 'ao abrir' : 'aguardando'}</b></li>
            <li><span>Mercado Pago e Mercado Livre (pelo coletor)</span><b>${auto.mercadopagoRodouEm ? esc(quando(auto.mercadopagoRodouEm)) : S.mp ? 'ao abrir' : 'aguardando'}</b></li>
          </ul>
          <p class="ge-nota">Pagar.me e Mercado Pago entram sozinhos: o coletor lê as duas contas a cada 2 horas durante o dia e o que é novo vira lançamento (o que libera no futuro fica previsto e vira realizado no dia). O saque do Mercado Pago para o Sicredi entra como transferência (pelo relatório de liberações do Mercado Pago ou pelo extrato do Sicredi, o que chegar primeiro), e a taxa de antecipação entra como despesa. O saque da Pagar.me para o Sicredi, a tarifa dele e a cobrança mensal de gateway também entram sozinhos, lidos da própria Pagar.me.${S.pg && S.pg.movimentos && S.pg.movimentos.ok === false ? ' <b>Na última leitura a Pagar.me não informou os saques e tarifas:</b> até ela voltar a informar, o saque só entra pelo extrato do Sicredi.' : ''}${auto.pagarme ? ` Pagar.me na última rodada: ${auto.pagarme.lidas} linhas lidas, ${auto.pagarme.gravados} gravados.` : ''}${auto.mercadopago ? ` Mercado Pago: ${auto.mercadopago.lidas} linhas lidas, ${auto.mercadopago.gravados} gravados.` : ''}</p>${saldoMP(auto.mercadopago?.saldo)}`)}
      </div>
      ${ultimo ? cartao('Última gravação', `<p class="ge-nota fx-nota-topo">${esc(ultimo.r.titulo)} · ${esc(quando(ultimo.r.em))}${ultimo.r.por ? ` · ${esc(ultimo.r.por)}` : ''}</p>
        <div class="vd-botoes"><span class="espaco"></span><button type="button" class="btn" data-fx="desfazer">${S.armado === 'desfazer' ? `Confirmar: desfazer ${ultimo.r.n} ${ultimo.r.n === 1 ? 'alteração' : 'alterações'}` : 'Desfazer'}</button></div>`) : ''}`;
  }
  function ultimoRegistro() {
    let u = null;
    for (const [id, r] of S.col.registro || []) if (!r.desfeito && ((r.itens || []).length || (r.config || []).length) && (!u || r.em > u.r.em)) u = { id, r };
    return u;
  }

  async function lerArquivos(files) {
    const erro = $('#fxArqErro', area);
    if (!files.length || S.ocupado) return;
    S.ocupado = true; render();
    try {
      await carregarMotor();
      const { R } = motor(), contas = new Map(S.col.contas), lidos = [];
      for (const f of files) {
        let arq = null, falha = '';
        try {
          const b = new Uint8Array(await f.arrayBuffer()), zip = b[0] === 0x50 && b[1] === 0x4b;
          let linhas = null; if (zip) { try { linhas = await abrirXlsx(b); } catch { linhas = null; } }
          arq = R.ler(f.name, b, linhas, contas);
        } catch { falha = 'não consegui abrir o arquivo'; }
        lidos.push({ nome: f.name, arq, falha });
      }
      const ordem = x => { const i = x.arq ? R.ORDEM.indexOf(x.arq.formato) : 99; return i < 0 ? 98 : i; };
      lidos.sort((a, b) => ordem(a) - ordem(b) || String(a.arq?.venc || '').localeCompare(String(b.arq?.venc || ''))); // faturas: a mais antiga primeiro
      const docs = new Map(S.col.lancamentos), agora = new Date().toISOString(), porId = new Map(), res = [], analisar = [], fontesImp = []; let extratoAte = null, contaOfx = '';
      for (const x of lidos) {
        if (!x.arq) { res.push({ rotulo: x.nome, nota: `Não importado: ${x.falha || 'formato que o fluxo ainda não lê'}.`, ruim: true }); continue; }
        let r;
        try { r = R.processar(x.arq, { docs, contas, R: cfg('regras'), planos: cfg('planos'), vendas: S.vendas ? pagarmePorTransacao(S.vendas) : null, legado: null, hoje: hoje(), agora, nome: x.nome }); }
        catch (e) { res.push({ rotulo: x.nome, nota: `Erro ao importar (${String(e?.message || e).slice(0, 80)}).`, ruim: true }); continue; }
        for (const it of r.itens) { const ja = porId.get(it.id); if (ja) ja.depois = it.depois; else porId.set(it.id, { id: it.id, antes: it.antes, depois: it.depois }); }
        if (r.extratoAte) { extratoAte = r.extratoAte; contaOfx = x.arq.conta; }
        analisar.push(...r.analisar);
        if (r.imp?.fonte && !r.imp.erro) fontesImp.push(r.imp.fonte);
        const i = r.imp, p = [`${i.lidas} ${i.lidas === 1 ? 'linha' : 'linhas'}`, `${i.jaExistiam} já ${i.jaExistiam === 1 ? 'estava' : 'estavam'} no fluxo`, `${i.novas} ${i.novas === 1 ? 'nova' : 'novas'}`];
        let ruim = !!i.erro; if (i.erro) p.push(i.erro);
        else if (i.saldoArquivo != null) { if (i.saldoArquivo === i.saldoPainel) p.push(`saldo confere: ${money(i.saldoArquivo)}`); else { p.push(`saldo no fluxo ${money(i.saldoPainel)}, no arquivo ${money(i.saldoArquivo)}`); ruim = true; } }
        else if (i.totalArquivo != null) { if (i.totalArquivo === i.totalPainel) p.push(`total confere: ${money(i.totalArquivo)}`); else { p.push(`total no fluxo ${money(i.totalPainel)}, no arquivo ${money(i.totalArquivo)}`); ruim = true; } }
        res.push({ rotulo: `${i.rotulo}${i.vencimentoArquivo ? `, vencimento ${dm(i.vencimentoArquivo)}` : ''}`, nota: `${p.join(' · ')}.`, ruim });
      }
      const itens = marcarSocios([...porId.values()].sort((a, b) => (a.depois.data < b.depois.data ? -1 : a.depois.data > b.depois.data ? 1 : a.id < b.id ? -1 : 1)));
      const cri = itens.filter(x => !x.antes).length, bx = itens.filter(x => x.antes && x.antes.status === 'previsto' && x.depois.status === 'realizado').length, aj = itens.length - cri - bx;
      const partes = []; if (cri) partes.push(`${cri} ${cri === 1 ? 'lançamento novo' : 'lançamentos novos'}`); if (bx) partes.push(`${bx} ${bx === 1 ? 'previsto baixado' : 'previstos baixados'}`); if (aj) partes.push(`${aj} ${aj === 1 ? 'ajustado' : 'ajustados'}`);
      const resumo = (itens.length ? `${partes.join(', ')}.` : 'Nada novo: tudo o que está nesses arquivos já estava no fluxo.') + (analisar.length ? ` ${analisar.length} ${analisar.length === 1 ? 'item vai' : 'itens vão'} para Pendentes, para conferir.` : '');
      S.imp = { res, itens, analisar, fontes: fontesImp, extratoAte, contaOfx, resumo, feito: '', versao: S.versao, arquivos: lidos.filter(x => x.arq).length };
    } catch (e) {
      if (erro) erro.textContent = e?.message === 'motor' ? 'A importação não carregou. Confira a internet e recarregue.' : `A leitura falhou (${String(e?.message || e).slice(0, 80)}).`;
    }
    S.ocupado = false; render();
  }
  async function gravarImportacao() {
    const I = S.imp, err = $('#fxImpErro', area); if (!I || I.feito) return;
    try {
      if (I.itens.length || I.analisar.length) {
        const cs = I.contaOfx ? S.col.contas.get(I.contaOfx) : null;
        await gravarLote(`Importação de ${I.arquivos} ${I.arquivos === 1 ? 'arquivo' : 'arquivos'}`, 'importacao', I.itens, { analisar: I.analisar.slice(0, 60), ...(cs ? { conta: I.contaOfx, extratoAteAntes: cs.extratoAte || '' } : {}) });
        if (cs && I.extratoAte && I.extratoAte > (cs.extratoAte || '')) await ctx.store().gravarFluxo('contas', [{ id: I.contaOfx, dados: { ...cs, extratoAte: I.extratoAte } }]);
      }
      // o número pronto do banco (saldo final do extrato, total impresso da fatura) fica guardado para a conferência automática,
      // mesmo quando o arquivo não trouxe nada novo
      if ((I.fontes || []).length) {
        const F = cfg('fontes'), saldos = { ...(F.saldos || {}) }, faturas = { ...(F.faturas || {}) }, em = new Date().toISOString();
        for (const f of I.fontes) {
          if (f.tipo === 'saldo') { const a = saldos[f.conta]; if (!a || !(dataDoSaldo(a) > f.data)) saldos[f.conta] = { valor: f.valor, data: f.data, ate: f.ate || '', arquivo: f.arquivo, em }; }
          else if (f.tipo === 'fatura') faturas[`${f.conta}|${f.venc}`] = { total: f.total, impresso: f.impresso, linhas: f.linhas, situacao: f.situacao, vencArquivo: f.vencArquivo, arquivo: f.arquivo, em };
        }
        await gravarConfig('fontes', { ...F, saldos, faturas });
      }
      I.feito = `${I.itens.length ? `${I.itens.length} ${I.itens.length === 1 ? 'lançamento gravado' : 'lançamentos gravados'}.` : 'Nada para gravar.'}${I.analisar.length ? ' O que precisa de conferência está em Pendentes.' : ''}${I.itens.length ? ' Para voltar atrás, use Desfazer.' : ''}`;
      render();
    } catch (e) { if (err) err.textContent = erroGravar(e); }
  }
  // texto de um documento com as chaves em ordem (o banco pode devolver os campos em outra ordem)
  const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(c => [c, x[c]])) : x));
  async function desfazer() {
    const u = ultimoRegistro(); if (!u) return;
    if (S.armado !== 'desfazer') { S.armado = 'desfazer'; render(); setTimeout(() => { if (S.armado === 'desfazer') { S.armado = null; render(); } }, 8000); return; }
    S.armado = null;
    const docs = S.col.lancamentos, mesmo = (a, b) => !!a && !!b && ['valor', 'status', 'data', 'conta', 'categoria', 'tipo'].every(k => String(a[k] ?? '') === String(b[k] ?? ''));
    const ops = []; let pulados = 0;
    for (const x of u.r.itens.slice().reverse()) {
      const cur = docs.get(x.id);
      if (x.depois ? !mesmo(cur, x.depois) : !!cur) { pulados++; continue; }
      ops.push({ id: x.id, dados: x.antes || null });
    }
    // configuração (revisão dos previstos): volta só se ninguém mexeu nela depois
    const cfgOps = [];
    for (const c of (u.r.config || []).slice().reverse()) {
      if (canon(S.col.config.get(c.id) || null) !== canon(c.depois || null)) { pulados++; continue; }
      cfgOps.push({ id: c.id, dados: c.antes || null });
    }
    try {
      if (cfgOps.length) await ctx.store().gravarFluxo('config', cfgOps);
      if (ops.length) await ctx.store().gravarFluxo('lancamentos', ops);
      if (u.r.tipo === 'importacao' && u.r.conta && 'extratoAteAntes' in u.r) { const c = S.col.contas.get(u.r.conta); if (c) await ctx.store().gravarFluxo('contas', [{ id: u.r.conta, dados: { ...c, extratoAte: u.r.extratoAteAntes || null } }]); }
      await ctx.store().gravarFluxo('registro', [{ id: u.id, dados: { ...u.r, desfeito: true, desfeitoEm: new Date().toISOString(), desfeitos: ops.length + cfgOps.length, pulados } }]);
      ctx.toast?.(pulados ? `Desfeito, menos ${pulados} alterado${pulados > 1 ? 's' : ''} depois` : 'Desfeito');
    } catch (e) { ctx.toast?.(erroGravar(e)); }
  }

  // ---------- Pendentes ----------
  function opcoesCat(tipo, atual = '') {
    const cats = [...S.col.categorias].map(([id, d]) => ({ id, ...d })).filter(c => (c.tipo === 'entrada' ? 'entrada' : 'saida') === tipo && !/^a-classificar/.test(c.id))
      .sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0));
    const grupos = new Map(); for (const c of cats) { const g = c.grupo || 'Outras'; if (!grupos.has(g)) grupos.set(g, []); grupos.get(g).push(c); }
    return `<option value="">Escolha a categoria</option>${[...grupos].map(([g, cs]) => `<optgroup label="${esc(g)}">${cs.map(c => `<option value="${esc(c.id)}"${c.id === atual ? ' selected' : ''}>${esc(c.nome || c.id)}</option>`).join('')}</optgroup>`).join('')}`;
  }
  function htmlPend() {
    const { lista, notas } = pendentes();
    const regras = ajustesRegras(), venc = regrasVencidas(regras);
    const itens = lista.map(({ id, d, socio }) => `
      <li class="fx-pend" data-fx-pend="${esc(id)}">
        <div class="fx-item-corpo"><span class="fx-data">${dm(d.data)}</span><span class="fx-desc">${esc(d.descricao || d.contraparte || 'Sem descrição')}<small>${esc([nomeConta(d.conta), d.contraparte].filter(Boolean).join(' · '))}</small></span>${sinal({ tipo: d.tipo }, cent(d.valor))}</div>
        ${socio ? `<p class="fx-pergunta">Pagamento a sócio: é retirada, reembolso de uma despesa da empresa ou outra coisa?</p>
          <div class="fx-opcoes"><button type="button" class="btn" data-fx-socio="retirada">Retirada de sócio</button><button type="button" class="btn" data-fx-socio="reembolso">Reembolso</button><button type="button" class="btn" data-fx-socio="outra">Outra coisa</button></div>` : ''}
        <div class="fx-classificar"${socio ? ' hidden' : ''}><select data-fx-cat aria-label="Categoria">${opcoesCat(d.tipo)}</select><button type="button" class="btn btn-primary" data-fx-classificar>Salvar</button></div>
      </li>`).join('');
    return `
      ${cartao('A classificar', lista.length ? `<ul class="fx-lista fx-pends">${itens}</ul>` : '<p class="ge-vazio">Tudo classificado.</p>', { sub: 'Lançamentos sem categoria e pagamentos a sócio que esperam a sua resposta.' })}
      ${notas.length ? cartao('Para conferir', notas.map(({ id, r, analisar }) => `<div class="fx-nota-reg"><p><b>${esc(r.titulo)}</b> · ${esc(quando(r.em))}</p><ul class="fx-notas">${analisar.map(a => `<li>${esc(a)}</li>`).join('')}</ul>
        <div class="vd-botoes"><span class="espaco"></span><button type="button" class="btn" data-fx-conferido="${esc(id)}">Conferido</button></div></div>`).join(''), { sub: 'Linhas dos extratos que o fluxo não conseguiu casar sozinho. Confira e lance pelo botão + Lançamento, se faltar.' }) : ''}
      ${regras ? cartao('Previstos das regras', (venc.length ? `<p class="ge-nota fx-nota-topo">${venc.length} ${venc.length === 1 ? 'previsto vencido precisa' : 'previstos vencidos precisam'} de ajuste pelas regras (assinaturas, contas fixas, orçamentos). Os de hoje em diante entram sozinhos; os vencidos esperam o seu toque. Nunca mexe em realizado.</p>
        <details class="fx-grupo"><summary><span>Ver os ajustes</span></summary><ul class="fx-lista">${venc.slice(0, 80).map(m => { const d = m.depois || m.antes; return `<li class="fx-item"><div class="fx-item-corpo"><span class="fx-data">${dm(d.data)}</span><span class="fx-desc">${esc(d.descricao || '')}<small>${m.op === 'criar' ? 'Novo' : m.op === 'apagar' ? 'Sai' : `Ajuste${m.antes && Number(m.antes.valor) !== Number(d.valor) ? ` de ${esc(money(cent(m.antes.valor)))}` : ''}`}</small></span>${sinal({ tipo: d.tipo }, cent(d.valor))}</div></li>`; }).join('')}</ul></details>
        <div class="vd-botoes"><span class="espaco"></span><button type="button" class="btn btn-primary" data-fx="regras">Aplicar ${venc.length}</button></div>` : '<p class="ge-vazio">Em dia. Os previstos das regras entram sozinhos ao abrir o fluxo.</p>')
        + (regras.avisos.length ? `<ul class="fx-notas">${[...new Set(regras.avisos)].map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : ''), { sub: assinaturasBL() ? 'Assinaturas direto da Betalabs (uma a uma), contas fixas e orçamentos.' : 'Assinaturas, contas fixas e orçamentos, como no painel.' }) : ''}`;
  }
  // assinaturas da Betalabs (o coletor grava vendas/assinaturas_betalabs_pN e os pedidos em vendas/betalabs_AAAA-MM)
  let blMemo = null;
  function assinaturasBL() {
    const planosCfg = S.col.config?.get('planos'), revAss = S.col.config?.get('revisao-assinaturas'), C = lerCustosClube();
    if (blMemo && blMemo.vendas === S.vendas && blMemo.planos === planosCfg && blMemo.rev === revAss && blMemo.C === C && blMemo.ver === S.versao) return blMemo.v;
    const V = S.vendas; let v = null;
    if (V && V.assinaturas_betalabs?.partes) {
      const subs = []; for (let i = 1; i <= V.assinaturas_betalabs.partes; i++) subs.push(...(V[`assinaturas_betalabs_p${i}`]?.assinaturas || []));
      const pedidos = Object.keys(V).filter(id => /^betalabs_\d{4}-\d{2}$/.test(id)).flatMap(id => V[id]?.pedidos || []);
      v = assinaturasBetalabs(subs, pedidos, cfg('planos').gramasCafe || {});
      const fora = subs.filter(a => ['overdue', 'paused'].includes(a.status));
      if (fora.length) v.avisos.unshift(`${fora.length} ${fora.length === 1 ? 'assinatura pausada ou em atraso fica' : 'assinaturas pausadas ou em atraso ficam'} fora da receita prevista; volta${fora.length === 1 ? '' : 'm'} sozinha${fora.length === 1 ? '' : 's'} quando a Betalabs disser que está${fora.length === 1 ? '' : 'ão'} ativa${fora.length === 1 ? '' : 's'}.`);
      if (!v.lista.length) v = null;
    }
    // revisão dos previstos: assinatura tirada da previsão ou com outro valor (só no fluxo; a Betalabs não muda)
    // projetado refeito: o custo de cada assinatura (café, embalagem, frete, taxas) vai junto para as regras (fluxo/projetado.js)
    const M = v ? mediasDoCafe({ docs: S.col.lancamentos, ...fontesVendas(), C: C || {}, hoje: hoje() }) : null;
    const vr = aplicarRevisaoAssinaturas(v, revAss || {});
    blMemo = { v: vr ? custoDoClube(vr, { C: C || {}, M, R: cfg('regras') }) : vr, bruto: v, M, vendas: S.vendas, planos: planosCfg, rev: revAss, C, ver: S.versao }; return blMemo.v;
  }
  // assinaturas, pedidos da Betalabs e vendas do Mercado Livre (o que o coletor gravou), para as médias do café
  function fontesVendas() {
    const V = S.vendas || {}, n = V.assinaturas_betalabs?.partes || 0, subs = [];
    for (let i = 1; i <= n; i++) subs.push(...(V[`assinaturas_betalabs_p${i}`]?.assinaturas || []));
    const pedidos = Object.keys(V).filter(id => /^betalabs_\d{4}-\d{2}$/.test(id)).flatMap(id => V[id]?.pedidos || []);
    const ml = Object.keys(V).filter(id => /^mercadopago_\d{4}-\d{2}$/.test(id)).flatMap(id => (V[id]?.pagamentos || []).filter(p => p.canal === 'mercadolivre'));
    return { subs, pedidos, ml };
  }
  // Configuração das assinaturas (gramas de café, gramas do mês quando a box varia, embalagem e frete por envio, custo à mão):
  // quem define é a tela Custos; o fluxo só lê, por aqui. Formato: { configs: { [nome do plano]: { gramas, porMes, embalagem,
  // frete, cafeMao } }, produtos: { [nome]: gramas }, sache, custoKgMao, taxaBoleto, taxaPix, embalagem: { dia, conta } }.
  // Sem nada salvo: gramas pelo nome do plano e as médias dos últimos 3 meses.
  const lerCustosClube = () => S.col.config?.get('clube') || null;
  let regrasMemo = null;
  function ajustesRegras() {
    const { G } = motor(); if (!G) return null;
    if (regrasMemo && regrasMemo.v === S.versao) return regrasMemo.p;
    let p = null; try { p = G.planejar(new Map(S.col.lancamentos), cfg('regras'), cfg('planos'), hoje(), assinaturasBL()); } catch (e) { p = { mudancas: [], avisos: [`As regras não rodaram (${String(e?.message || e).slice(0, 60)}).`] }; }
    regrasMemo = { v: S.versao, p }; return p;
  }
  async function aplicarRegras() {
    const p = ajustesRegras(); if (!p?.mudancas.length) return;
    const agora = new Date().toISOString();
    const itens = regrasVencidas(p).map(paraItem(agora)); if (!itens.length) return;
    try { await gravarLote(`Previstos das regras (${itens.length})`, 'regras', itens); ctx.toast?.(`${itens.length} previstos ajustados`); }
    catch (e) { ctx.toast?.(erroGravar(e)); }
  }
  // Previstos das regras entram sozinhos (escolha do Adriano, 07/12/2026: "Entrar sozinhos"): ao abrir o fluxo, cria e
  // atualiza os previstos de hoje em diante. Nunca mexe em realizado, em lançamento fixo nem em previsto vencido (esses
  // ficam em Pendentes, com o botão Aplicar). Cada rodada fica no registro e pode ser desfeita em Importar.
  let regrasAutoV = -1;
  const paraItem = agora => m => ({ id: m.id, antes: m.antes || null, depois: m.op === 'apagar' ? null : { ...m.depois, ...(m.op === 'criar' ? { criadoEm: agora } : { alteradoEm: agora }) } });
  const regrasAutoLista = p => { const h = hoje(); return (p?.mudancas || []).filter(m => (m.op === 'apagar' || m.depois?.data >= h) && (!m.antes || m.antes.data >= h)); };
  const regrasVencidas = p => { const auto = new Set(regrasAutoLista(p)); return (p?.mudancas || []).filter(m => !auto.has(m)); };
  async function regrasAuto() {
    if (S.regrasRodando || regrasAutoV === S.versao || !ctx.pode()) return false;
    // espera Vendas chegar: sem as assinaturas da Betalabs as regras caem no cálculo antigo e regravam os previstos do Clube,
    // que voltam na leitura seguinte (16/12/2026: 168 previstos gravados e desfeitos em 2 segundos ao abrir o Fluxo)
    if (S.vendas === undefined && ctx.store()?.onVendas) return false;
    regrasAutoV = S.versao;
    try { await carregarMotor(); } catch { return false; }
    const agora = new Date().toISOString();
    // repetições (todo mês, todo ano): as próximas vezes ficam gravadas só dentro da janela do banco, como as regras
    const reps = planoRepeticoes(S.col.lancamentos, { hoje: hoje(), ateMes: addMonths(monthOf(hoje()), noBanco()), agora });
    const lista = regrasAutoLista(ajustesRegras()); if (!lista.length && !reps.length) return false;
    S.regrasRodando = true;
    const itens = lista.map(paraItem(agora)).concat(reps);
    const titulo = lista.length && reps.length ? 'Previstos das regras e repetições' : reps.length ? 'Repetições' : 'Previstos das regras';
    try { await gravarLote(`${titulo}, automático (${itens.length})`, 'regras', itens); return true; }
    catch { return false; }
    finally { S.regrasRodando = false; }
  }
  // ---------- vendas diretas entram sozinhas ----------
  // Venda direta: entrada realizada na conta onde o dinheiro caiu, uma vez só (chave int|...); o que foi lançado à mão é
  // ligado, não duplicado; previsto lançado à mão nunca recebe baixa sozinho (vai para Pendentes). Fica no registro e pode
  // ser desfeito em Importar.
  let intV = -1;
  function planoVendas() {
    if (S.diretas === undefined || !carregado()) return null;
    const diretas = S.diretas || [];
    // pedidos da Betalabs (fora as assinaturas): a receber no Sicredi; cartão, boleto e o Pix do site (desde 08/12/2026) vêm pelo recebível da Pagar.me
    const V = S.vendas, pedidosBL = V ? Object.keys(V).filter(id => /^betalabs_\d{4}-\d{2}$/.test(id)).flatMap(id => V[id]?.pedidos || []) : [];
    const pedidosPG = V ? Object.keys(V).filter(id => /^pagarme_\d{4}-\d{2}$/.test(id)).flatMap(id => V[id]?.pedidos || []) : [];
    const vds = diretasDe(diretas);
    const desejados = desejadosVendas({ diretas: vds, hoje: hoje(), ...(cfg('auto').vendasDesde ? { desde: cfg('auto').vendasDesde } : {}) })
      .concat(desejadosPedidosBetalabs({ pedidos: pedidosBL, pagarme: pedidosPG, diretas: vds, ...(cfg('auto').pedidosBetalabsDesde ? { desde: cfg('auto').pedidosBetalabsDesde } : {}) }))
      .filter(x => S.col.contas.has(x.doc.conta)); // conta que não existe no fluxo: fica de fora
    // só apaga o que veio de uma fonte que foi lida de verdade (lista vazia pode ser leitura sem internet)
    // só mexe no que veio de venda direta ou da Betalabs lida de verdade; o que veio da Produção antes de 08/12/2026 fica como está
    const fontes = k => (/^vd-/.test(k) && diretas.length > 0) || (/^bl-/.test(k) && pedidosBL.length > 0);
    const agora = new Date().toISOString(), taxaSafe2Pay = Number(cfg('regras').importacao?.taxaSafe2Pay) || 0;
    const p = planoIntegracao(desejados, new Map(S.col.lancamentos), { hoje: hoje(), agora, fontes, taxaSafe2Pay });
    // assinaturas do mês corrente, uma a uma (v79): cobrança refeita fora do lote, negadas que faltam, troca de forma no mês,
    // Pix de assinatura sem previsto e repasse da Safe2Pay; roda sobre o banco já com o resultado acima
    const subs = []; for (let i = 1; i <= (V?.assinaturas_betalabs?.partes || 0); i++) subs.push(...(V[`assinaturas_betalabs_p${i}`]?.assinaturas || []));
    const docs = new Map(S.col.lancamentos); for (const x of p.itens) x.depois ? docs.set(x.id, x.depois) : docs.delete(x.id);
    const a = planoAssinaturasMes({ subs, pedidos: pedidosBL, docs, hoje: hoje(), agora, taxaSafe2Pay, pagarme: pedidosPG });
    const porId = new Map(p.itens.map(x => [x.id, x]));
    for (const x of a.itens) { const y = porId.get(x.id); if (y) y.depois = x.depois; else { p.itens.push(x); porId.set(x.id, x); } }
    return { itens: p.itens, analisar: [...p.analisar, ...a.analisar] };
  }
  async function integracaoAuto() {
    if (S.intRodando || intV === S.versao || !ctx.pode()) return false;
    intV = S.versao;
    const p = planoVendas(); if (!p) return false;
    const ja = new Set(); for (const [, g] of S.col.registro) if (g && !g.desfeito) for (const a of g.analisar || []) ja.add(a);
    const analisar = [...new Set(p.analisar)].filter(a => !ja.has(a));
    if (!p.itens.length && !analisar.length) return false;
    S.intRodando = true;
    try { await gravarLote(`Vendas e pedidos, automático (${p.itens.length} ${p.itens.length === 1 ? 'lançamento' : 'lançamentos'})`, 'automatico', p.itens, { analisar: analisar.slice(0, 40), fonte: 'vendas' }); return true; }
    catch { return false; }
    finally { S.intRodando = false; }
  }
  async function classificar(id, categoria, nota = '') {
    const d = S.col.lancamentos.get(id); if (!d || !categoria) return;
    const depois = { ...d, categoria, alteradoEm: new Date().toISOString() };
    delete depois.perguntaSocio;
    if (nota) depois.obs = `${(d.obs || '').replace(/\s*Pagamento a sócio: retirada, reembolso ou outra coisa\? Confirmar antes de classificar\./, '')} ${nota}`.trim();
    try { await gravarLote(`Classificado: ${d.descricao || id}`, 'classificar', [{ id, antes: d, depois }]); ctx.toast?.(`Classificado como ${nomeCat(categoria)}`); }
    catch (e) { ctx.toast?.(erroGravar(e)); }
  }

  // ---------- baixa e fatura ----------
  // "Recebido"/"Pago": antes de marcar, confere se o mesmo dinheiro já entrou (ou saiu) por outro lançamento (extrato,
  // Pagar.me, Mercado Pago, lançado à mão) e se a data não é de um mês ainda por vir. Se houver, pergunta na própria linha.
  async function darBaixa(id, decidido = false) {
    const d = docDe(id); if (!d) return;
    if (!decidido) {
      try { await carregarMotor(); } catch { /* sem o motor: segue sem procurar parecidos */ }
      const C = motor().C, cands = C?.parecidos ? C.parecidos(id, d, S.col.lancamentos, hoje()) : [];
      const futuro = d.data > addDays(hoje(), 7);
      if (cands.length || futuro) { S.baixaPerg = { id, cands, futuro }; render(); return; }
    }
    S.baixaPerg = null;
    const guardado = S.col.lancamentos.get(id);
    const depois = { ...d, status: 'realizado', alteradoEm: new Date().toISOString() };
    delete depois.virtual;
    if (d.data > hoje()) depois.data = hoje();
    try {
      const rid = await gravarLote(`${d.tipo === 'entrada' ? 'Recebido' : 'Pago'}: ${d.descricao || id}`, 'baixa', [{ id, antes: guardado || null, depois }]);
      ctx.toast?.(`${d.tipo === 'entrada' ? 'Recebido' : 'Pago'}: ${money(cent(d.valor))}`, { texto: 'Desfazer', fn: () => desfazerUm(rid, id, guardado || null) });
    } catch (e) { ctx.toast?.(erroGravar(e)); }
  }
  // "É este": o previsto sai (valor zero, fica guardado e ligado) e o lançamento real passa a dizer de qual previsto ele é.
  // Fixo para as regras e a Produção não o recriarem. Desfazível como qualquer alteração.
  async function ligarPrevisto(id, rid) {
    const d = docDe(id), r = S.col.lancamentos.get(rid); if (!d || !r) return;
    S.baixaPerg = null;
    const agora = new Date().toISOString(), guardado = S.col.lancamentos.get(id) || null;
    const quem = d.tipo === 'entrada' ? 'Recebido' : 'Pago';
    const prev = { ...d, valor: 0, fixo: true, ligadoA: rid, alteradoEm: agora,
      obs: `${d.obs || ''} ${quem} em ${dm(r.data)} no lançamento "${r.descricao || rid}" (${money(cent(r.valor))}, ${nomeConta(r.conta)}); ligado no app em ${dm(hoje())}. Valor previsto era ${money(cent(d.valor))}.`.trim() };
    if (d.orcamento == null) prev.orcamento = d.valor;
    delete prev.virtual;
    const real = { ...r, ligadoA: id, alteradoEm: agora, obs: `${r.obs || ''} É o ${quem.toLowerCase()} do previsto "${d.descricao || id}" de ${dm(d.data)} (${money(cent(d.valor))}).`.trim() };
    const itens = [{ id, antes: guardado, depois: prev }, { id: rid, antes: r, depois: real }];
    // pedido da Betalabs que chegou menor (taxa da Safe2Pay ou do banco): a entrada fica pelo bruto do pedido e a diferença vira taxa
    // (só diferença pequena, até 4% ou R$ 4: mais que isso não é taxa e fica como está)
    const dif = cent(d.valor) - cent(r.valor), taxa = d.fonte === 'betalabs-pedido' && d.tipo === 'entrada' && r.tipo === 'entrada' && dif > 0 && dif <= Math.max(Math.round(cent(d.valor) * 0.04), 400) ? dif : 0;
    const tid = `${rid}-taxa`;
    if (taxa > 0 && !S.col.lancamentos.has(tid)) {
      Object.assign(real, { valor: d.valor, categoria: d.categoria || r.categoria, ...(d.contraparte ? { contraparte: d.contraparte } : {}), descricao: d.descricao || r.descricao,
        obs: `${real.obs} Valor bruto do pedido; creditados ${money(cent(r.valor))}, a diferença está em "Taxa".` });
      itens.push({ id: tid, antes: null, depois: { tipo: 'saida', categoria: 'taxas-pagamento', conta: r.conta, valor: taxa / 100, data: r.data, status: 'realizado', forma: 'outro',
        contraparte: /safe2pay/i.test(`${r.contraparte || ''} ${r.descricao || ''} ${r.obs || ''}`) ? 'Safe2Pay' : 'Sicredi', descricao: `Taxa do recebimento: ${d.descricao || id}`,
        origem: 'app', obs: `Diferença entre o pedido (${money(cent(d.valor))}) e o creditado (${money(cent(r.valor))}).`, criadoEm: agora } });
    }
    try {
      const reg = await gravarLote(`Ligado: ${d.descricao || id} = ${r.descricao || rid}`, 'baixa', itens);
      ctx.toast?.('Ligado, sem contar duas vezes', { texto: 'Desfazer', fn: async () => { if (itens[2]) await desfazerUm(reg, tid, null); await desfazerUm(reg, rid, r); await desfazerUm(reg, id, guardado); } });
    } catch (e) { ctx.toast?.(erroGravar(e)); }
  }
  function htmlPergBaixa(l) {
    const P = S.baixaPerg; if (!P || P.id !== l.id) return '';
    const ent = l.tipo === 'entrada', marca = ent ? 'recebido' : 'pago';
    const futuro = P.futuro ? `<p>Este é de <b>${esc(dataLonga(l.data))}</b>, ainda não chegou. Marcar como ${marca} hoje?</p>` : '';
    const lista = P.cands.length ? `<p>Já ${ent ? 'entrou' : 'saiu'} algo parecido. Se for o mesmo dinheiro, toque em "É este" para não contar duas vezes:</p>
      <ul class="fx-lista">${P.cands.map(c => `<li class="fx-item"><span class="fx-item-corpo"><span class="fx-data">${dm(c.d.data)}</span><span class="fx-desc">${esc(c.d.descricao || 'Sem descrição')}<small>${esc(nomeConta(c.d.conta))}</small></span><b>${esc(money(cent(c.d.valor)))}</b></span><button type="button" class="btn fx-mini" data-fx-ligar="${esc(c.id)}">É este</button></li>`).join('')}</ul>` : '';
    return `<div class="fx-perg">${futuro}${lista}<div class="vd-botoes"><span class="espaco"></span><button type="button" class="btn" data-fx-baixa-nao>Cancelar</button><button type="button" class="btn btn-primary" data-fx-baixa-ok="${esc(l.id)}">${P.cands.length ? `É outro, marcar ${marca}` : `Marcar ${marca}`}</button></div></div>`;
  }
  async function desfazerUm(rid, id, antes) {
    const s = ctx.store(), r = S.col.registro.get(rid);
    await s.gravarFluxo('lancamentos', [{ id, dados: antes }]);
    if (r) await s.gravarFluxo('registro', [{ id: rid, dados: { ...r, desfeito: true, desfeitoEm: new Date().toISOString() } }]);
  }
  async function confirmarFatura(fid) {
    const f = grupoPorId(fid); if (!f?.fatura) return;
    if (S.armado !== fid) { S.armado = fid; render(); setTimeout(() => { if (S.armado === fid) { S.armado = null; render(); } }, 8000); return; }
    S.armado = null;
    const agora = new Date().toISOString(), itens = [];
    const conta = S.col.contas.get(f.conta), de = conta?.pagaPor ? { id: conta.pagaPor, ...S.col.contas.get(conta.pagaPor) } : null;
    const pagFeito = modelo().E.lancs.some(l => l.tipo === 'transferencia' && l.status !== 'previsto' && l.contaDestino === f.conta && l.data === f.data);
    if (!f.pag.length && !pagFeito && f.c > 0 && de?.nome) {
      const id = idNovo(f.data);
      itens.push({ id, antes: null, depois: { tipo: 'transferencia', conta: de.id, contaDestino: f.conta, data: f.data, valor: f.c / 100, status: 'realizado', forma: 'outro', origem: 'app', criadoEm: agora,
        descricao: `Pagamento da ${f.descricao.replace(/^F/, 'f')}, vencimento ${dm(f.data)}`, obs: `Criado ao confirmar a fatura no app: total das compras (${money(f.c)}), saindo de ${de.nome}.` } });
    }
    for (const l of f.itens.concat(f.pag)) itens.push({ id: l.id, antes: l.raw, depois: { ...l.raw, status: 'realizado', alteradoEm: agora } });
    try { await gravarLote(`Fatura confirmada: ${f.descricao}`, 'fatura', itens); ctx.toast?.(`Fatura confirmada: ${itens.length} lançamentos`); }
    catch (e) { ctx.toast?.(erroGravar(e)); }
  }

  // ---------- formulário do lançamento ----------
  // Tela única de lançamento: o mesmo formulário lança e edita a venda (Vendas) e o lançamento do fluxo, de uma vez.
  // Entrada marcada como "É uma venda" grava a venda (coleção vendasDiretas) e o lançamento ligado a ela (chave int|vd-...),
  // pela mesma regra da integração automática: a venda conta uma vez em Vendas e uma vez no fluxo.
  let dlg = null, editando = null, apagarArmado = false, vendaEd = null, origemAberta = null;
  function montarDialogo() {
    if (dlg) return dlg;
    dlg = document.createElement('dialog'); dlg.className = 'sheet'; dlg.id = 'dlgFluxo';
    dlg.innerHTML = `<form method="dialog" novalidate id="formFluxo">
      <div class="sheet-topo"><h2 id="fxTitulo">Lançamento</h2><button type="button" class="icon-btn" data-fechar aria-label="Fechar"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M6.7 5.3a1 1 0 0 0-1.4 1.4L10.6 12l-5.3 5.3a1 1 0 1 0 1.4 1.4l5.3-5.3 5.3 5.3a1 1 0 0 0 1.4-1.4L13.4 12l5.3-5.3a1 1 0 0 0-1.4-1.4L12 10.6 6.7 5.3Z"/></svg></button></div>
      <div class="sheet-corpo fx-form">
        <fieldset id="fxCampoTipo"><legend>Tipo</legend><div class="segmentado"><label><input type="radio" name="tipo" value="saida"><span>Saída</span></label><label><input type="radio" name="tipo" value="entrada"><span>Entrada</span></label><label><input type="radio" name="tipo" value="transferencia"><span>Transferência</span></label></div></fieldset>
        <label class="fx-ehvenda" id="fxCampoVenda"><input type="checkbox" name="ehVenda"><span><b>É uma venda</b><small>Entra também em Vendas, contada uma vez só.</small></span></label>
        <fieldset id="fxCampoStatus"><legend>Situação</legend><div class="segmentado"><label><input type="radio" name="status" value="realizado"><span id="fxRotReal">Já pago</span></label><label><input type="radio" name="status" value="previsto"><span id="fxRotPrev">A pagar</span></label></div></fieldset>
        <div class="grid2"><label><span id="fxRotValor">Valor (R$)</span><input name="valor" inputmode="decimal" autocomplete="off" placeholder="0,00"></label><label><span id="fxRotData">Data</span><input type="date" name="data"></label></div>
        <div id="fxVenda" class="fx-venda" hidden>
          <fieldset id="fxVendaEmp"><legend>Empresa</legend><div class="segmentado" id="fxVendaEmpOp"></div></fieldset>
          <label>Cliente<input name="vCliente" autocomplete="off" placeholder="Digite para buscar no cadastro da Betalabs"></label>
          <div class="vd-botoes fx-sug" id="fxSugCli" hidden></div>
          <p class="ge-nota" id="fxCliNota"></p>
          <label>O que vendeu<input name="vDescricao" autocomplete="off" placeholder="Ex.: 2 cafés 250 g, 50 drips"></label>
          <label class="fx-ehvenda"><input type="checkbox" name="vNotaBL"><span><b>Será emitida nota na Betalabs</b><small>O pedido que você cadastrar lá para a nota não conta de novo: o app acha pelo valor e pelo nome, em qualquer data.</small></span></label>
          <fieldset><legend>Onde o dinheiro caiu</legend><div class="segmentado quebra" id="fxVendaConta"></div></fieldset>
          <p class="ge-nota" id="fxVendaNota"></p>
        </div>
        <div id="fxNormal">
        <label>Descrição<input name="descricao" autocomplete="off"></label>
        <div class="grid2"><label><span id="fxRotConta">Sai da conta</span><select name="conta"></select></label><label id="fxCampoDestino">Para a conta<select name="contaDestino"></select></label><label id="fxCampoCat">Categoria<select name="categoria"></select></label></div>
        <div class="grid2"><label>Quem (empresa ou pessoa)<input name="contraparte" autocomplete="off"></label><label>Forma<select name="forma"><option value="">—</option>${Object.entries(FORMAS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label></div>
        <div class="grid2" id="fxRepete"><label>Repetir<select name="repete"><option value="">Não repete</option><option value="mensal">Todo mês</option><option value="anual">Todo ano</option><option value="parcelas">Em parcelas</option></select></label>
          <label id="fxCampoParc">Número de parcelas<input name="nparc" inputmode="numeric" autocomplete="off" placeholder="12"></label><label id="fxCampoAte">Até (opcional)<input type="month" name="ate"></label></div>
        <p class="ge-nota" id="fxNotaRep" hidden></p>
        <div class="grid2"><label>Competência (opcional)<input type="month" name="competencia"></label><span></span></div>
        </div>
        <div class="fx-origem" id="fxOrigem" hidden><p class="ge-nota" id="fxOrigemTxt"></p><button type="button" class="btn" data-fx-origem>Abrir</button></div>
        <div class="fx-origem" id="fxLigado" hidden><p class="ge-nota" id="fxLigadoTxt"></p><div class="vd-botoes" id="fxLigadoBotoes"></div></div>
        <label>Observação<input name="obs" autocomplete="off"></label>
        <p class="erro" id="fxErro" role="alert"></p>
      </div>
      <div class="sheet-rodape"><button type="button" class="btn btn-perigo" data-fx-apagar hidden>Apagar</button><span class="espaco"></span><button type="button" class="btn" data-fechar>Cancelar</button><button type="submit" class="btn btn-primary" id="fxSalvar">Salvar</button></div>
    </form>`;
    document.body.appendChild(dlg);
    const f = $('#formFluxo', dlg);
    $$('[data-fechar]', dlg).forEach(b => b.addEventListener('click', () => dlg.close()));
    f.addEventListener('change', e => { if (e.target.name === 'tipo') { montarCats(); ajustar(); } if (['status', 'repete', 'ehVenda'].includes(e.target.name)) ajustar(); });
    f.addEventListener('submit', e => { e.preventDefault(); if (modoVenda()) salvarVenda(); else salvarForm(); });
    // cliente da venda (Adriano, 17/12/2026): sugere os clientes da Betalabs de nome parecido enquanto digita; escolhido, a venda
    // fica ligada ao cadastro; sem cadastro, salva só o nome como "cliente sem dados"
    campo('vCliente').addEventListener('input', () => { cliEscolhido = null; sugerirCliente(); });
    $('#fxSugCli', dlg).addEventListener('click', e => {
      const b = e.target.closest('[data-cli]'); if (!b) return;
      const c = clientesBL().find(x => x.id === b.dataset.cli); if (!c) return;
      cliEscolhido = c; campo('vCliente').value = c.nome; sugerirCliente();
    });
    $('[data-fx-origem]', dlg).addEventListener('click', () => { const o = origemAberta; if (!o) return; dlg.close(); o.abrir(); });
    $('[data-fx-apagar]', dlg).addEventListener('click', () => (modoVenda() ? apagarVenda() : apagarForm()));
    return dlg;
  }
  const campo = n => $('#formFluxo', dlg).elements.namedItem(n);
  let cliEscolhido = null;
  const clientesBL = () => ctx.clientesParaVenda?.() || [];
  // escolhido na lista, ou nome igual ao de um único cliente da Betalabs
  function clienteDoCampo() {
    if (cliEscolhido && mesmoNome(cliEscolhido.nome, campo('vCliente').value)) return cliEscolhido;
    const iguais = clientesBL().filter(c => mesmoNome(c.nome, campo('vCliente').value));
    return iguais.length === 1 ? iguais[0] : null;
  }
  function sugerirCliente() {
    const txt = campo('vCliente').value.trim(), achado = clienteDoCampo();
    const sug = achado ? [] : clientesParecidos(txt, clientesBL());
    const caixa = $('#fxSugCli', dlg);
    caixa.innerHTML = sug.map(c => `<button type="button" class="btn" data-cli="${esc(c.id)}">${esc(c.nome)}</button>`).join('');
    caixa.hidden = !sug.length;
    $('#fxCliNota', dlg).textContent = !txt ? 'Digite o nome: o app mostra os clientes parecidos do cadastro da Betalabs.'
      : achado ? 'Cliente do cadastro da Betalabs.'
      : sug.length ? 'É um destes? Toque para escolher. Se não for, siga com o nome digitado: fica como cliente sem dados (só o nome).'
      : 'Não está no cadastro da Betalabs: fica como cliente sem dados (só o nome).';
  }
  const valorRadio = n => [...$('#formFluxo', dlg).querySelectorAll(`input[name="${n}"]`)].find(i => i.checked)?.value || '';
  const marcarRadio = (n, v) => $$(`#formFluxo input[name="${n}"]`, dlg).forEach(i => { i.checked = i.value === v; });
  function montarCats(atual = '') { const t = valorRadio('tipo'); if (t !== 'transferencia') campo('categoria').innerHTML = opcoesCat(t, atual).replace('Escolha a categoria', 'A classificar'); }
  const modoVenda = () => valorRadio('tipo') === 'entrada' && !!campo('ehVenda')?.checked;
  function ajustar() {
    const t = valorRadio('tipo'), prev = valorRadio('status') === 'previsto', ent = t === 'entrada', tr = t === 'transferencia';
    const venda = modoVenda();
    $('#fxCampoVenda', dlg).hidden = !ent || (!!editando && !vendaEd) || !!vendaEd;
    $('#fxCampoTipo', dlg).hidden = !!vendaEd;
    $('#fxVenda', dlg).hidden = !venda; $('#fxNormal', dlg).hidden = venda; $('#fxCampoStatus', dlg).hidden = venda;
    if (venda) { $('#fxRotValor', dlg).textContent = 'Valor da venda (R$)'; $('#fxRotData', dlg).textContent = 'Data do pagamento'; return; }
    $('#fxCampoDestino', dlg).hidden = !tr; $('#fxCampoCat', dlg).hidden = tr;
    $('#fxRotConta', dlg).textContent = ent ? 'Entra na conta' : 'Sai da conta';
    $('#fxRotData', dlg).textContent = prev ? (ent ? 'Previsto para' : tr ? 'Agendada para' : 'Vencimento') : 'Data';
    $('#fxRotReal', dlg).textContent = ent ? 'Já recebido' : tr ? 'Já feita' : 'Já pago';
    $('#fxRotPrev', dlg).textContent = ent ? 'A receber' : tr ? 'Agendada' : 'A pagar';
    const r = campo('repete').value;
    $('#fxCampoParc', dlg).hidden = r !== 'parcelas'; $('#fxCampoAte', dlg).hidden = !['mensal', 'anual'].includes(r);
    $('#fxRotValor', dlg).textContent = r === 'parcelas' ? 'Valor de cada parcela (R$)' : 'Valor (R$)';
  }
  // venda ligada a um lançamento do fluxo (chave int|vd-...), e pedido da Produção (int|pd-... ou int|pr-...)
  const chaveInt = d => (d?.chaves || []).find(k => k.startsWith('int|'))?.slice(4) || '';
  const vendaDoc = vid => (S.diretas || []).find(x => x.id === vid) || null;
  const lancDaVenda = vid => { for (const [id, d] of S.col.lancamentos || []) if ((d?.chaves || []).includes(`int|vd-${vid}`)) return [id, d]; return null; };
  // previsto que nasceu sozinho: das regras (gravado ou calculado) ou da integração (vendas e pedidos)
  const autoPrev = d => !!d && d.status === 'previsto' && !d.repeteDe && (d.origem === 'regras' || d.origem === 'integracao' || d.virtual === 'regras');
  // de onde veio o dinheiro: a venda (ou as vendas) e a assinatura que o lançamento traz (Adriano, 14/12/2026: "tudo precisa
  // estar interligado"). Quem acha é o Painel (ctx.ligacoes), pelas mesmas marcas que a integração grava no lançamento.
  function mostrarLigacoes(d) {
    const box = $('#fxLigado', dlg), bot = $('#fxLigadoBotoes', dlg);
    let L = null;
    try { L = d && ctx.ligacoes ? ctx.ligacoes(comIrmaos(d)) : null; } catch { L = null; }
    const vs = L?.vendas || [], subs = L?.assinaturas || [];
    box.hidden = !vs.length && !subs.length;
    if (box.hidden) { bot.innerHTML = ''; return; }
    const nomeV = v => `${(v.itens || [])[0]?.nome || 'Venda'}${v.cliente?.nome ? `, ${v.cliente.nome}` : ''}`;
    $('#fxLigadoTxt', dlg).textContent = vs.length > 1 ? `Este lançamento junta ${vs.length} vendas (${money(vs.reduce((t, v) => t + (Number(v.valor) || 0), 0))}).`
      : vs.length ? `Venda: ${nomeV(vs[0])}, ${money(vs[0].valor)}.` : 'Veio de uma assinatura do Clube.';
    const botoes = [];
    if (vs.length === 1) botoes.push(['Ver a venda', () => ctx.abrirVenda(vs[0].id)]);
    else if (vs.length > 1) botoes.push([`Ver as ${vs.length} vendas`, () => ctx.abrirVendasDe(vs.map(v => v.id), `${dm(d.data)} · ${d.descricao || 'lançamento'}`)]);
    for (const sid of subs.slice(0, 2)) botoes.push([subs.length > 1 ? `Assinatura ${sid}` : 'Ver a assinatura', () => ctx.abrirAssinatura(sid)]);
    bot.innerHTML = botoes.map((b, i) => `<button type="button" class="btn" data-fx-ligado="${i}">${esc(b[0])}</button>`).join('');
    $$('[data-fx-ligado]', bot).forEach(b => b.addEventListener('click', () => { dlg.close(); botoes[Number(b.dataset.fxLigado)][1](); }));
  }
  // as taxas da liberação da Pagar.me (extrato.id "pagarme-AAAA-MM-DD") não trazem as transações: são as das entradas do mesmo
  // dia (extrato.id "pagarme-AAAA-MM-DD-lote" ou "-0611"). O lançamento das taxas leva as marcas delas, e a venda acha as taxas.
  const diaPagarme = d => (/^pagarme-(\d{4}-\d{2}-\d{2})(?:-|$)/.exec(String(d?.extrato?.id || '')) || [])[1] || '';
  const ehTaxaDoDia = d => /^pagarme-\d{4}-\d{2}-\d{2}$/.test(String(d?.extrato?.id || '')) && d.tipo === 'saida';
  function comIrmaos(d) {
    if (!ehTaxaDoDia(d) || !carregado()) return d;
    const dia = diaPagarme(d), chaves = [...(d.chaves || [])];
    for (const [, x] of S.col.lancamentos) if (x && x !== d && x.tipo === 'entrada' && diaPagarme(x) === dia) chaves.push(...(x.chaves || []));
    return { ...d, chaves };
  }
  // o caminho de volta: os lançamentos que trazem uma venda (marcas de marcasDaVenda), para a ficha da venda
  let ixLanc = null;
  const linhaLanc = ([id, d]) => ({ id, data: d.data, descricao: d.descricao || '', valor: Number(d.valor) || 0, tipo: d.tipo, status: d.status, conta: nomeConta(d.conta),
    vendas: [...marcasDoLancamento(d)].filter(m => /^(pg|mp|bl|vd):/.test(m)).length });
  // lançamentos que passam no teste (ex.: Recebíveis, um dia de uma conta), na ordem da data
  function lancamentosOnde(teste) {
    if (!carregado()) return null;
    return [...S.col.lancamentos].filter(([id, d]) => d && !d.excluido && !d.pulado && teste(d, id))
      .sort(([, a], [, b]) => (a.data || '').localeCompare(b.data || '')).map(linhaLanc);
  }
  function lancamentosDaVenda(marcas) {
    if (!carregado()) return null;
    if (!ixLanc || ixLanc.versao !== S.versao) {
      const vivos = [...S.col.lancamentos].filter(([, d]) => d && !d.excluido && !d.pulado);
      ixLanc = { versao: S.versao, ix: indicePorMarca(vivos, marcasDoLancamento) };
    }
    const ids = new Set(idsPorMarcas(marcas, ixLanc.ix));
    const dias = new Set([...ids].map(id => S.col.lancamentos.get(id)).filter(d => d?.conta === 'pagarme' && d.tipo === 'entrada').map(diaPagarme).filter(Boolean));
    if (dias.size) for (const [id, d] of S.col.lancamentos) if (d && !d.excluido && ehTaxaDoDia(d) && dias.has(diaPagarme(d))) ids.add(id);
    return [...ids].map(id => [id, S.col.lancamentos.get(id)]).filter(([, d]) => d)
      .sort(([, a], [, b]) => (a.data || '').localeCompare(b.data || '')).map(linhaLanc);
  }
  function abrirForm(id = null, op = {}) {
    montarDialogo();
    let d = id ? docDe(id) : null;
    // lançamento que veio de uma venda: abre a venda (um formulário só para os dois)
    const k = chaveInt(d);
    vendaEd = op.vd || (k.startsWith('vd-') ? vendaDoc(k.slice(3)) : null);
    if (vendaEd && !d) { const l = lancDaVenda(vendaEd.id); if (l) { id = l[0]; d = l[1]; } }
    const virt = d?.virtual || '';
    editando = d ? id : null; apagarArmado = false;
    const f = $('#formFluxo', dlg); f.reset(); $('#fxErro', dlg).textContent = '';
    $('#fxTitulo', dlg).textContent = vendaEd ? 'Editar venda' : op.venda ? 'Lançar venda' : d ? 'Editar lançamento' : 'Novo lançamento';
    const bA = $('[data-fx-apagar]', dlg); bA.hidden = !d && !vendaEd; bA.textContent = d?.repeteDe ? 'Tirar este mês' : autoPrev(d) ? 'Excluir da previsão' : 'Apagar';
    // de onde veio: pedido da Produção (muda no pedido) ou venda
    const pid = /^(pd|pr)-/.test(k) ? k.slice(3) : '';
    origemAberta = pid && ctx.abrirPedido ? { abrir: () => ctx.abrirPedido(pid) } : null;
    $('#fxOrigem', dlg).hidden = !pid;
    $('#fxOrigemTxt', dlg).textContent = pid ? 'Este lançamento entrou sozinho de um pedido da Produção. Para mudar, mude o pedido: o fluxo acompanha.' : '';
    $('[data-fx-origem]', dlg).hidden = !origemAberta; $('[data-fx-origem]', dlg).textContent = 'Abrir o pedido';
    $('#fxSalvar', dlg).hidden = !!pid; bA.hidden = bA.hidden || !!pid;
    mostrarLigacoes(d);
    // repetir: no lançamento novo (todo mês, todo ano ou em parcelas) e no lançamento-base de uma repetição
    const vez = !!d?.repeteDe, nota = $('#fxNotaRep', dlg);
    $('#fxRepete', dlg).hidden = vez || !!d?.parcelas || virt === 'regras' || (!!d && d.status === 'realizado' && !d.repete);
    $('option[value="parcelas"]', campo('repete')).hidden = !!d; $('option[value="parcelas"]', campo('repete')).disabled = !!d;
    campo('repete').value = d?.repete?.freq || ''; campo('ate').value = d?.repete?.ate || ''; campo('nparc').value = '';
    nota.hidden = !(vez || virt === 'regras' || d?.repete || autoPrev(d));
    nota.textContent = vez ? 'Este mês faz parte de uma repetição: a mudança vale só para ele.' : autoPrev(d) ? 'Previsto que entrou sozinho (regras, assinaturas ou pedidos). Salvo aqui, fica como você deixou e as próximas leituras não mudam mais. Excluir tira da previsão sem voltar (Fluxo > Revisar previstos > Excluídos tem o Voltar).'
      : d?.repete ? 'Mudar valor, conta ou categoria aqui vale para as próximas vezes também. Para parar, escolha "Não repete" ou um mês em "Até".' : '';
    const contas = carregado() && S.col.contas.size ? modelo().M.contas : [], opc = contas.map(c => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('');
    campo('conta').innerHTML = opc; campo('contaDestino').innerHTML = opc;
    marcarRadio('tipo', d?.tipo || 'saida'); marcarRadio('status', d?.status === 'previsto' ? 'previsto' : 'realizado');
    campo('valor').value = d ? String(d.valor).replace('.', ',') : '';
    campo('data').value = d?.data || hoje();
    campo('descricao').value = d?.descricao || ''; campo('contraparte').value = d?.contraparte || ''; campo('obs').value = d?.obs || '';
    campo('forma').value = d?.forma && FORMAS[d.forma] ? d.forma : '';
    campo('competencia').value = d?.competencia || '';
    if (d?.conta) { if (!contas.some(c => c.id === d.conta)) campo('conta').insertAdjacentHTML('beforeend', `<option value="${esc(d.conta)}">${esc(d.conta)}</option>`); campo('conta').value = d.conta; }
    campo('contaDestino').value = d?.contaDestino || contas[1]?.id || '';
    if (carregado()) montarCats(d?.categoria || '');
    if (d?.categoria && /^a-classificar/.test(d.categoria)) campo('categoria').value = '';
    // venda: empresa, cliente, o que vendeu e onde o dinheiro caiu (sem venda, o quadro fica escondido)
    const v = vendaEd, u = lembrarVenda(), emp = (ctx.empresas?.() || []).filter(Boolean);
    campo('ehVenda').checked = !!(v || op.venda);
    if (v || op.venda) { marcarRadio('tipo', 'entrada'); marcarRadio('status', 'realizado'); }
    const empresa = v?.empresa || (emp.includes(u.empresa) ? u.empresa : emp[0] || '');
    $('#fxVendaEmp', dlg).hidden = emp.length < 2;
    $('#fxVendaEmpOp', dlg).innerHTML = emp.map(e => `<label><input type="radio" name="vEmpresa" value="${esc(e)}"${e === empresa ? ' checked' : ''}><span>${esc(e)}</span></label>`).join('');
    const contaV = v?.conta || u.conta || 'sicredi';
    $('#fxVendaConta', dlg).innerHTML = CONTAS_VENDA.map(c => `<label><input type="radio" name="vConta" value="${esc(c.id)}"${c.id === contaV ? ' checked' : ''}><span>${esc(c.nome)}</span></label>`).join('');
    campo('vCliente').value = v?.cliente || ''; cliEscolhido = v?.clienteBL ? { id: String(v.clienteBL), nome: v.cliente || '' } : null; sugerirCliente(); campo('vDescricao').value = v?.descricao || ''; campo('vNotaBL').checked = !!v?.notaBetalabs;
    if (v) { campo('valor').value = String(v.valor).replace('.', ','); campo('data').value = v.data || hoje(); campo('obs').value = v.obs || ''; }
    $('#fxVendaNota', dlg).textContent = v && !v.noFluxo && !d ? 'Venda de antes do fluxo integrado: o fluxo já tem este dinheiro pelo extrato. Aqui muda só em Vendas.'
      : 'Grava a venda em Vendas e a entrada no fluxo de caixa de uma vez. Data depois de hoje entra como a receber. Pix no Sicredi fica a receber até o extrato do banco mostrar o dinheiro.';
    ajustar();
    dlg.showModal();
  }
  // grava a venda e, junto, o lançamento dela no fluxo (mesma regra da integração automática; nada conta duas vezes)
  async function gravarFluxoDaVenda(vd, titulo) {
    if (!carregado() || !S.col.contas.size || !vd.noFluxo) return 0;
    const des = desejadosVendas({ diretas: diretasDe([vd]), hoje: hoje(), desde: '' }).filter(x => S.col.contas.has(x.doc.conta));
    const p = planoIntegracao(des, new Map(S.col.lancamentos), { hoje: hoje(), agora: new Date().toISOString(), fontes: () => false });
    if (!p.itens.length) return 0;
    await gravarLote(titulo, 'manual', p.itens, { fonte: 'vendas' });
    return p.itens.length;
  }
  async function salvarVenda() {
    const erro = $('#fxErro', dlg);
    const cliente = campo('vCliente').value.trim(), descricao = campo('vDescricao').value.trim();
    const valor = lerValor(campo('valor').value), data = campo('data').value;
    if (!cliente) { erro.textContent = 'Preencha o nome do cliente.'; campo('vCliente').focus(); return; }
    if (!(valor > 0)) { erro.textContent = 'Preencha o valor da venda.'; campo('valor').focus(); return; }
    if (!validDate(data)) { erro.textContent = 'Preencha a data.'; campo('data').focus(); return; }
    const antes = vendaEd, emp = valorRadio('vEmpresa'), conta = valorRadio('vConta') || 'sicredi';
    const vd = {
      id: antes?.id || novoIdVenda(), data, cliente, descricao, valor,
      empresa: emp || antes?.empresa || '', conta, obs: campo('obs').value.trim(),
      criadoEm: antes?.criadoEm || new Date().toISOString(), criadoPor: antes?.criadoPor || ctx.quem?.() || '',
      // nova venda (ou já lançada assim): entra no fluxo em qualquer data; venda antiga, de antes do fluxo integrado, não
      ...(!antes || antes.noFluxo || lancDaVenda(antes.id) ? { noFluxo: true } : {}),
    };
    if (campo('vNotaBL').checked) vd.notaBetalabs = true;
    const cli = clienteDoCampo(); if (cli) vd.clienteBL = String(cli.id);
    if (!vd.empresa) delete vd.empresa;
    guardarVenda({ empresa: vd.empresa || '', conta });
    try { await ctx.store().salvarDoc('vendasDiretas', vd); }
    catch { erro.textContent = 'Não consegui gravar. Confira a internet e tente de novo.'; return; }
    S.diretas = [...(S.diretas || []).filter(x => x.id !== vd.id), vd];
    let noFluxo = 0;
    try { noFluxo = await gravarFluxoDaVenda(vd, `${antes ? 'Venda editada' : 'Venda lançada'}: ${cliente}`); }
    catch { /* a integração automática completa depois */ }
    dlg.close();
    ctx.toast?.(antes ? 'Venda salva em Vendas e no fluxo' : `Venda de ${money(cent(valor))} lançada em Vendas e no fluxo`,
      antes ? null : { texto: 'Desfazer', fn: () => apagarVendaDoc(vd, true) });
    ctx.aoLancar?.(vd, noFluxo);
  }
  async function apagarVendaDoc(vd, silencio = false) {
    await ctx.store().excluirDoc('vendasDiretas', vd.id);
    S.diretas = (S.diretas || []).filter(x => x.id !== vd.id);
    const l = lancDaVenda(vd.id);
    let ficou = false;
    if (l && l[1]?.origem === 'integracao') {
      const a = l[1];
      if (a.extrato?.id || (a.chaves || []).some(c => /^ofx\|/.test(c)) || a.fixo === true) ficou = true;
      else await gravarLote(`Venda apagada: ${vd.cliente || ''}`.trim(), 'manual', [{ id: l[0], antes: a, depois: null }], { fonte: 'vendas' });
    }
    if (!silencio) ctx.toast?.(ficou ? 'Venda apagada. A entrada no fluxo já foi conferida com o extrato e ficou: veja em Pendentes.' : 'Venda apagada de Vendas e do fluxo',
      { texto: 'Desfazer', fn: () => ctx.store().salvarDoc('vendasDiretas', vd) });
  }
  async function apagarVenda() {
    const v = vendaEd; if (!v) return;
    const b = $('[data-fx-apagar]', dlg);
    if (!apagarArmado) { apagarArmado = true; b.textContent = 'Confirmar: apagar'; setTimeout(() => { apagarArmado = false; b.textContent = 'Apagar'; }, 6000); return; }
    try { await apagarVendaDoc(v); } catch (e) { $('#fxErro', dlg).textContent = erroGravar(e); return; }
    dlg.close();
  }
  // abre a venda pelo id da coleção vendasDiretas (vem de Vendas, Venda direta ou do Painel)
  function editarVenda(vid) {
    const v = vendaDoc(vid);
    if (!v) { ctx.toast?.(S.diretas === undefined ? 'Ainda carregando as vendas. Tente de novo em instantes.' : 'Não achei essa venda.'); return; }
    abrirForm(null, { vd: v });
  }
  // números do caixa para o Painel (null enquanto o fluxo não carregou)
  function caixa() {
    if (!carregado() || !S.col.contas?.size) return null;
    const { M } = modelo(), lim7 = addDays(hoje(), 7);
    // só o que vence nos 7 dias, sem os atrasados (v94; antes a linha "Pagar.me: a liberar" entrava inteira, com meses de previsão)
    const P7 = vencendoAte(M, lim7), AT = atrasadosDe(M);
    return { saldo: M.saldoHoje / 100, pagar7: P7.pagar / 100, receber7: P7.receber / 100, atrasados: AT.n, atrasadosReceber: AT.receber / 100, atrasadosPagar: AT.pagar / 100 };
  }
  function lerValor(txt) {
    let s = String(txt ?? '').replace(/[^\d,.-]/g, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(s); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
  }
  async function salvarForm() {
    const erro = $('#fxErro', dlg), tipo = valorRadio('tipo'), status = valorRadio('status');
    const valor = lerValor(campo('valor').value), data = campo('data').value, conta = campo('conta').value;
    if (!(valor > 0)) { erro.textContent = 'Preencha o valor.'; campo('valor').focus(); return; }
    if (!validDate(data)) { erro.textContent = 'Preencha a data.'; campo('data').focus(); return; }
    if (!conta) { erro.textContent = 'Escolha a conta.'; return; }
    if (tipo === 'transferencia' && campo('contaDestino').value === conta) { erro.textContent = 'A conta de destino tem de ser outra.'; return; }
    const antes = editando ? S.col.lancamentos.get(editando) || null : null, agora = new Date().toISOString();
    const virt = editando && !antes ? modelo().V.get(editando) : null, rep = campo('repete').value, ate = campo('ate').value;
    const depois = { ...(antes || virt || {}), tipo, status, valor, data, conta, descricao: campo('descricao').value.trim(), contraparte: campo('contraparte').value.trim(), forma: campo('forma').value, obs: campo('obs').value.trim() };
    if (tipo === 'transferencia') { depois.contaDestino = campo('contaDestino').value; delete depois.categoria; }
    else { depois.categoria = campo('categoria').value || (tipo === 'entrada' ? 'a-classificar-entrada' : 'a-classificar-saida'); delete depois.contaDestino; }
    const comp = campo('competencia').value; if (comp && comp !== data.slice(0, 7)) depois.competencia = comp; else delete depois.competencia;
    if (antes) depois.alteradoEm = agora; else { depois.origem = 'app'; depois.criadoEm = agora; }
    if (antes?.perguntaSocio && depois.categoria && !/^a-classificar/.test(depois.categoria)) delete depois.perguntaSocio;
    delete depois.virtual;
    if (virt && !antes) { delete depois.alteradoEm; depois.criadoEm = agora; }
    // previsto que nasceu sozinho (regras ou integração): ajustado à mão fica como está (fixo), senão a próxima leitura desfaz
    if (status === 'previsto' && !depois.repeteDe && (depois.origem === 'regras' || depois.origem === 'integracao')) depois.fixo = true;
    // repetição: a vez editada à mão fica como está; o lançamento-base guarda a regra (as próximas vezes seguem sozinhas)
    if (depois.repeteDe) depois.manual = true;
    else if (rep === 'mensal' || rep === 'anual') {
      if (ate && ate < data.slice(0, 7)) { erro.textContent = 'O mês em "Até" tem de ser depois da data.'; return; }
      depois.repete = { freq: rep, desde: data.slice(0, 7), dia: Number(data.slice(8)), valor, ...(ate ? { ate } : {}) };
    } else delete depois.repete;
    if (rep === 'parcelas' && !editando) {
      const n = Math.round(Number(String(campo('nparc').value).replace(/\D/g, '')));
      if (!(n >= 2 && n <= 360)) { erro.textContent = 'Número de parcelas: de 2 a 360.'; campo('nparc').focus(); return; }
      const usados = new Set(), itens = [], desc = depois.descricao || 'Parcela';
      let de = '';
      for (let k = 1; k <= n; k++) {
        const dk = k === 1 ? data : diaNoMes(addMonths(data.slice(0, 7), k - 1), Number(data.slice(8)));
        const idk = idNovo(dk, usados); if (k === 1) de = idk;
        const doc = { ...depois, data: dk, status: k === 1 ? status : 'previsto', descricao: `${desc}, parcela ${k} de ${n}`, parcelas: { de, k, n } };
        if (k > 1) delete doc.competencia;
        itens.push({ id: idk, antes: null, depois: doc });
      }
      try { await gravarLote(`Lançado em ${n} parcelas: ${desc}`, 'manual', itens); }
      catch (e) { erro.textContent = erroGravar(e); return; }
      dlg.close(); ctx.toast?.(`${n} parcelas de ${money(cent(valor))} gravadas`); return;
    }
    const id = editando || idNovo(data);
    try { await gravarLote(`${antes ? 'Editado' : 'Lançado'}: ${depois.descricao || money(cent(valor))}`, 'manual', [{ id, antes, depois }]); }
    catch (e) { erro.textContent = erroGravar(e); return; }
    dlg.close(); ctx.toast?.(antes || virt ? 'Lançamento salvo' : depois.repete ? `Lançamento de ${money(cent(valor))} gravado: repete ${depois.repete.freq === 'anual' ? 'todo ano' : 'todo mês'}` : `Lançamento de ${money(cent(valor))} gravado`);
  }
  async function apagarForm() {
    if (!apagarArmado) { const t = b.textContent; apagarArmado = true; b.textContent = `Confirmar: ${t.toLowerCase()}`; setTimeout(() => { apagarArmado = false; b.textContent = t; }, 6000); return; }
    const antes = S.col.lancamentos.get(editando) || null, d = antes || modelo().V.get(editando);
    if (!d) return;
    // previsto que nasceu sozinho: vira lápide (valor 0, fixo), senão as regras ou a integração o põem de novo
    if (autoPrev(d)) {
      const depois = lapide(d, { agora: new Date().toISOString(), por: ctx.quem?.() || '' }); if (!antes) depois.excluido.calculado = true;
      try { await gravarLote(`Excluído da previsão: ${d.descricao || editando}`, 'revisao', [{ id: editando, antes, depois }]); }
      catch (e) { $('#fxErro', dlg).textContent = erroGravar(e); return; }
      dlg.close(); ctx.toast?.('Saiu da previsão e não volta sozinho (Revisar previstos > Excluídos tem o Voltar)'); return;
    }
    // uma vez de uma repetição: fica marcada como pulada (senão voltaria sozinha)
    const depois = d.repeteDe ? { pulado: true, repeteDe: d.repeteDe, data: d.data, descricao: d.descricao || '', alteradoEm: new Date().toISOString() } : null;
    try { await gravarLote(`${depois ? 'Mês tirado' : 'Apagado'}: ${d.descricao || editando}`, 'manual', [{ id: editando, antes, depois }]); }
    catch (e) { $('#fxErro', dlg).textContent = erroGravar(e); return; }
    dlg.close(); ctx.toast?.(depois ? 'Este mês saiu da repetição (dá para desfazer em Importar)' : d.repete ? 'Lançamento apagado: as próximas vezes também saem (dá para desfazer em Importar)' : 'Lançamento apagado (dá para desfazer em Importar)');
  }

  // ---------- migração: cópia do painel antigo ----------
  function htmlMigrar() {
    return `<div class="ge-grade ge-2-1">
      ${cartao('Trazer o fluxo de caixa do painel antigo', `
        <p class="ge-nota fx-nota-topo">O fluxo de caixa ainda está vazio aqui. Escolha o arquivo da cópia de segurança do painel Fluxo de Caixa BLOOMING: as contas, as 39 categorias, as regras e todos os lançamentos entram de uma vez. O painel antigo não muda.</p>
        <label class="btn btn-primary fx-arquivo">${S.ocupado ? 'Trazendo…' : 'Escolher o arquivo da cópia'}<input type="file" data-fx-copia accept=".json,application/json"${S.ocupado ? ' disabled' : ''}></label>
        ${window.__PREVIA?.fluxoCopia ? '<button type="button" class="btn" data-fx="copia-previa">Usar a cópia de exemplo (prévia)</button>' : ''}
        <p class="erro" id="fxCopiaErro" role="alert"></p>`)}
      ${cartao('Como fica', `<ul class="fx-notas"><li>Mesmas contas, categorias e regras do painel.</li><li>Pagar.me concilia sozinho, a cada coleta.</li><li>Extratos do Sicredi, faturas e relatórios entram pela tela Importar, com a mesma proteção contra lançamento repetido.</li><li>Pagamento a sócio sempre pergunta antes de classificar.</li><li>O app só registra: nunca paga nem transfere.</li></ul>`)}
    </div>`;
  }
  async function copiaPrevia() {
    let texto = null;
    try { const r = await fetch(window.__PREVIA.fluxoCopia); if (r.ok) texto = await r.text(); } catch {}
    if (texto == null) { render(); const e = $('#fxCopiaErro', area); if (e) e.textContent = 'Não consegui abrir a cópia da prévia.'; return; }
    await migrar(texto);
    if (!S.col.contas?.size && !S.ocupado) render();
  }
  async function migrar(texto) {
    const erro = $('#fxCopiaErro', area);
    let j; try { j = JSON.parse(texto); } catch { if (erro) erro.textContent = 'Este arquivo não é a cópia do painel (não abriu como JSON).'; return; }
    const c = lerCopia(j, j.legado || window.__PREVIA?.fluxoLegado || null);
    if (c.erro) { if (erro) erro.textContent = c.erro; return; }
    if (S.col.contas?.size) { if (erro) erro.textContent = 'O fluxo já tem contas: a cópia não foi trazida de novo.'; return; }
    S.ocupado = true; render();
    try {
      const s = ctx.store(), agora = new Date().toISOString();
      await s.gravarFluxo('categorias', Object.entries(c.categorias).map(([id, dados]) => ({ id, dados })));
      await s.gravarFluxo('config', Object.entries(c.config).map(([id, dados]) => ({ id, dados })).concat([{ id: 'migracao', dados: { em: agora, copiaFeitaEm: c.feitaEm, ...c.resumo, por: ctx.quem?.() || '' } }]));
      await s.gravarFluxo('lancamentos', Object.entries(c.lancamentos).map(([id, dados]) => ({ id, dados })));
      await s.gravarFluxo('registro', [{ id: ridNovo(), dados: { em: agora, titulo: `Trazido do painel antigo: ${c.resumo.lancamentos} lançamentos (cópia de ${c.feitaEm ? new Date(c.feitaEm).toLocaleDateString('pt-BR') : 'data desconhecida'})`, tipo: 'migracao', n: c.resumo.lancamentos, itens: [], por: ctx.quem?.() || '' } }]);
      await s.gravarFluxo('contas', Object.entries(c.contas).map(([id, dados]) => ({ id, dados }))); // contas por último: a tela só sai da migração quando tudo entrou
      ctx.toast?.(`Fluxo trazido: ${c.resumo.lancamentos} lançamentos, ${c.resumo.contas} contas, ${c.resumo.categorias} categorias`);
    } catch (e) { if (erro) erro.textContent = erroGravar(e); }
    S.ocupado = false; render();
  }

  // ---------- render ----------
  function render() {
    if (!area) return;
    ajustarHoriz();
    if (!ctx.pode()) { area.innerHTML = '<div class="ge-pagina"><div class="ge-vazio-grande"><h2>Sem acesso</h2><p>Esta área aparece só para os sócios.</p></div></div>'; return; }
    if (S.erro) {
      const msg = S.erro?.code === 'permission-denied' ? 'Sem permissão para ler o fluxo de caixa. As regras de acesso do fluxo ainda não foram publicadas no Firebase, ou a sua conta não tem o Financeiro ligado.' : 'Não foi possível carregar o fluxo de caixa agora. Verifique a internet.';
      area.innerHTML = `<div class="ge-pagina"><div class="ge-vazio-grande"><h2>Ops</h2><p>${esc(msg)}</p></div></div>`; return;
    }
    if (!carregado()) { area.innerHTML = '<div class="ge-pagina"><p class="ge-carregando">Carregando o fluxo de caixa…</p></div>'; return; }
    if (!S.col.contas.size) {
      // prévia: a cópia de exemplo entra sozinha, para a Visão geral abrir já com os dados
      if (window.__PREVIA?.fluxoCopia && !S.copiaAuto && !S.ocupado) { S.copiaAuto = true; area.innerHTML = '<div class="ge-pagina"><p class="ge-carregando">Carregando o fluxo de caixa de exemplo…</p></div>'; copiaPrevia(); return; }
      area.innerHTML = `<div class="ge-pagina">${htmlMigrar()}</div>`; ligar(); return;
    }
    // uma rodada por vez: Pagar.me e Mercado Pago, depois vendas e pedidos, depois os previstos das regras
    // prévia com a cópia de segurança do dia (fluxoSemRotinas): mostra o fluxo como ele está no ar, sem rodar as rotinas
    // automáticas em cima dos dados de exemplo das integrações
    if (window.__PREVIA?.fluxoSemRotinas) { /* nada a rodar */ }
    else if (algumPendente()) conciliarAuto().then(feito => { if (feito && visivel()) render(); });
    else integracaoAuto().then(feito => feito ? (visivel() && render()) : regrasAuto().then(f => { if (f && visivel()) render(); }));
    if (!motor().G && !soReal() && S.horiz > noBanco()) carregarMotor().then(() => { if (visivel()) render(); }).catch(() => {});
    if (S.aba === 'pend' && !motor().G) carregarMotor().then(() => { if (visivel() && S.aba === 'pend') render(); }).catch(() => {});
    const corpo = { hoje: htmlHoje, mes: htmlMes, taxas: () => htmlTaxas({ V: S.vendas, docs: S.col.lancamentos, ym: S.mes || monthOf(hoje()), hoje: hoje(), filtro: S.tx || {}, esc, cartao, nomeConta }), cart: htmlCart, agenda: htmlAgenda, proj: htmlProj, rev: htmlRev, lanc: htmlLanc, importar: htmlImportar, pend: htmlPend }[S.aba] || htmlHoje;
    const y = window.scrollY;
    area.innerHTML = `<div class="ge-pagina">${abas()}${htmlColeta()}${corpo()}</div>`;
    ligar();
    if (y) window.scrollTo?.({ top: y });
  }
  const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(es => es.forEach(e => desenhar(e.target))) : null;
  function desenhar(el) {
    const w = Math.floor(el.clientWidth); if (!w || !carregado() || !S.col.contas.size) return;
    const { M } = modelo();
    if (el.dataset.fxG === 'meses') {
      const ms = mesesPainel(M), alt = w < 520 ? 200 : 230;
      const cats = ms.map(m => ({ rotulo: mesCurto(m.ym), dica: mesNome(m.ym) + (m.fut ? ' (previsto)' : m.atual ? ' (até agora + previsto)' : '') }));
      el.innerHTML = colunas({ largura: w, altura: alt, ladoALado: true, rotuloTopo: false, formato: realCompacto, categorias: cats,
        series: [{ id: 'fx-ent', nome: 'Entra', valores: ms.map(m => m.entra / 100) }, { id: 'fx-sai', nome: 'Sai', valores: ms.map(m => m.sai2 / 100) }] });
      return;
    }
    el.innerHTML = graficoSaldo(M.serie, { largura: w, altura: w < 520 ? 200 : 240, reserva: M.reserva, hoje: M.hoje });
  }
  function ligar() {
    $$('[data-fx-aba]', area).forEach(b => b.addEventListener('click', () => { S.aba = b.dataset.fxAba; S.armado = null; render(); window.scrollTo?.({ top: 0 }); }));
    $$('[data-fx-g]', area).forEach(el => { desenhar(el); obs?.observe(el); });
    // fluxo mês a mês: tocar numa coluna abre aquele mês
    $$('[data-fx-g="meses"]', area).forEach(el => cliqueColunas(el, i => { const m = mesesPainel(modelo().M)[i]; if (!m) return; S.mes = m.ym; S.aba = 'mes'; render(); window.scrollTo?.({ top: 0 }); }));
    ligarDicas();
    $$('[data-fx-ir-conta]', area).forEach(b => b.addEventListener('click', () => { S.filtroConta = b.dataset.fxIrConta; S.filtroTipo = ''; S.filtroStatus = ''; S.filtroCat = ''; S.mesLanc = monthOf(hoje()); S.busca = ''; S.aba = 'lanc'; render(); window.scrollTo?.({ top: 0 }); }));
    // cartão ou fatura: abre a tela Cartões já na fatura (a do mês, quando vem do cartão)
    const irFatura = (fid, conta) => { S.fatAberta = fid || ''; S.aba = 'cart'; S.armado = null; render();
      const alvo = fid ? $$('[data-fx-fat]', area).find(d => d.dataset.fxFat === fid) : $$('[data-fx-cartao]', area).find(d => d.dataset.fxCartao === conta);
      if (alvo?.scrollIntoView) alvo.scrollIntoView({ block: 'start' }); else window.scrollTo?.({ top: 0 }); };
    $$('[data-fx-ir-cartao]', area).forEach(b => b.addEventListener('click', () => { const C = cartoes().find(c => c.conta === b.dataset.fxIrCartao), f = C?.faturas.find(x => !x.paga); irFatura(f?.id, b.dataset.fxIrCartao); }));
    $$('[data-fx-ver-fat]', area).forEach(b => b.addEventListener('click', () => irFatura(b.dataset.fxVerFat)));
    $$('[data-fx-fat] > summary', area).forEach(sm => sm.addEventListener('click', e => { e.preventDefault(); const id = sm.parentElement.dataset.fxFat; S.fatAberta = S.fatAberta === id ? '' : id; S.armado = null; render(); }));
    $$('[data-fx-ag] > summary', area).forEach(sm => sm.addEventListener('click', e => { e.preventDefault(); const k = sm.parentElement.dataset.fxAg; if (S.agAbertos.has(k)) S.agAbertos.delete(k); else S.agAbertos.add(k); render(); }));
    $$('[data-fx-ir-mes]', area).forEach(b => { const ir = () => { S.mes = b.dataset.fxIrMes; S.aba = 'mes'; render(); window.scrollTo?.({ top: 0 }); };
      b.addEventListener('click', ir); if (b.tagName === 'TR') b.addEventListener('keydown', e => { if (e.key === 'Enter') ir(); }); });
    $$('[data-fx-abrir]', area).forEach(b => b.addEventListener('click', () => abrirForm(b.dataset.fxAbrir)));
    $$('[data-fx-baixa]', area).forEach(b => b.addEventListener('click', () => darBaixa(b.dataset.fxBaixa)));
    $$('[data-fx-baixa-ok]', area).forEach(b => b.addEventListener('click', () => darBaixa(b.dataset.fxBaixaOk, true)));
    $$('[data-fx-baixa-nao]', area).forEach(b => b.addEventListener('click', () => { S.baixaPerg = null; render(); }));
    $$('[data-fx-ligar]', area).forEach(b => b.addEventListener('click', () => S.baixaPerg && ligarPrevisto(S.baixaPerg.id, b.dataset.fxLigar)));
    $$('[data-fx-fatura]', area).forEach(b => b.addEventListener('click', () => confirmarFatura(b.dataset.fxFatura)));
    $$('[data-fx-grupo]', area).forEach(b => b.addEventListener('click', () => { const li = b.closest('li'); const g = grupoPorId(b.dataset.fxGrupo); if (!g || li.querySelector('.fx-sub')) { li.querySelector('.fx-sub')?.remove(); return; }
      li.insertAdjacentHTML('beforeend', `<ul class="fx-sub">${g.itens.concat(g.pag || []).map(l => `<li><button type="button" class="fx-item-corpo" data-fx-abrir2="${esc(l.id)}"><span class="fx-data">${dm(l.raw.dataCompra || l.data)}</span><span class="fx-desc">${esc(l.descricao || '')}</span>${sinal(l)}</button></li>`).join('')}</ul>`);
      $$('[data-fx-abrir2]', li).forEach(x => x.addEventListener('click', () => abrirForm(x.dataset.fxAbrir2))); }));
    $$('[data-fx-real]', area).forEach(b => b.addEventListener('click', () => { S.soReal = b.dataset.fxReal === '1'; render(); }));
    $('[data-fx-horiz]', area)?.addEventListener('change', e => {
      // Personalizado começa no mês em que o planejado já terminava; depois a pessoa troca o mês e o ano ao lado
      if (e.target.value === 'p') S.horizFim = addMonths(monthOf(hoje()), S.horiz);
      else { S.horiz = Number(e.target.value) || 12; S.horizFim = ''; }
      guardarHoriz(); render();
    });
    const mudarFimHoriz = () => {
      const ini = monthOf(hoje()), ult = addMonths(ini, HORIZ_MAX);
      let ym = `${$('[data-fx-horiz-ano]', area).value}-${$('[data-fx-horiz-mes]', area).value}`;
      if (ym < ini) ym = ini; if (ym > ult) ym = ult;
      S.horizFim = ym; guardarHoriz(); render();
    };
    $('[data-fx-horiz-mes]', area)?.addEventListener('change', mudarFimHoriz);
    $('[data-fx-horiz-ano]', area)?.addEventListener('change', mudarFimHoriz);
    $$('[data-fx-mes]', area).forEach(b => b.addEventListener('click', () => { S.mes = b.dataset.fxMes; render(); }));
    // Taxas por venda: canal|tipo filtra a lista de vendas (vazio = todas)
    $$('[data-fx-tx]', area).forEach(b => b.addEventListener('click', () => { const [canal, tipo] = b.dataset.fxTx.split('|'); S.tx = { canal: canal || '', tipo: tipo || '' }; render(); }));
    $$('[data-fx-mesl]', area).forEach(b => b.addEventListener('click', () => { S.mesLanc = b.dataset.fxMesl; render(); }));
    $('[data-fx-conta]', area)?.addEventListener('change', e => { S.filtroConta = e.target.value; render(); });
    $('[data-fx-tipo]', area)?.addEventListener('change', e => { S.filtroTipo = e.target.value; render(); });
    $('[data-fx-status]', area)?.addEventListener('change', e => { S.filtroStatus = e.target.value; render(); });
    $('[data-fx-filtro-cat]', area)?.addEventListener('change', e => { S.filtroCat = e.target.value; render(); });
    $('[data-fx-limpar]', area)?.addEventListener('click', () => { S.filtroConta = ''; S.filtroTipo = ''; S.filtroStatus = ''; S.filtroCat = ''; S.busca = ''; render(); });
    $$('[data-fx-ir-lanc]', area).forEach(b => b.addEventListener('click', () => { const [m, t, st, cat] = b.dataset.fxIrLanc.split('|'); S.mesLanc = m; S.filtroTipo = t || ''; S.filtroStatus = st || ''; S.filtroCat = cat || ''; S.filtroConta = ''; S.busca = ''; S.aba = 'lanc'; render(); window.scrollTo?.({ top: 0 }); }));
    const busca = $('[data-fx-busca]', area);
    busca?.addEventListener('input', e => { S.busca = e.target.value; clearTimeout(S.tBusca); S.tBusca = setTimeout(() => { render(); const b = $('[data-fx-busca]', area); if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } }, 250); });
    $('[data-fx-arquivos]', area)?.addEventListener('change', e => lerArquivos([...e.target.files]));
    $('[data-fx-copia]', area)?.addEventListener('change', async e => { const f = e.target.files[0]; if (f) migrar(await f.text()); });
    $$('[data-fx]', area).forEach(b => b.addEventListener('click', async () => {
      const a = b.dataset.fx;
      if (a === 'novo') abrirForm();
      else if (a === 'imp-fechar') { S.imp = null; render(); }
      else if (a === 'imp-gravar') { b.disabled = true; b.textContent = 'Gravando…'; await gravarImportacao(); }
      else if (a === 'desfazer') desfazer();
      else if (a === 'regras') { b.disabled = true; aplicarRegras(); }
      else if (a === 'copia-previa') { b.disabled = true; copiaPrevia(); }
    }));
    $$('[data-fx-pend]', area).forEach(li => {
      const id = li.dataset.fxPend, sel = $('[data-fx-cat]', li);
      $('[data-fx-classificar]', li)?.addEventListener('click', () => { if (!sel.value) { sel.focus(); return; } classificar(id, sel.value, li.dataset.nota || ''); });
      $$('[data-fx-socio]', li).forEach(b => b.addEventListener('click', () => {
        const op = b.dataset.fxSocio;
        if (op === 'retirada') { classificar(id, 'retiradas-socios', 'Confirmado: retirada de sócio.'); return; }
        li.dataset.nota = op === 'reembolso' ? 'Confirmado: reembolso de despesa da empresa paga pelo sócio.' : 'Confirmado: não é retirada de sócio.';
        $('.fx-classificar', li).hidden = false; $$('[data-fx-socio]', li).forEach(x => x.setAttribute('aria-pressed', String(x === b))); sel.focus();
      }));
    });
    ligarRev();
    $$('[data-fx-conferido]', area).forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.fxConferido, r = S.col.registro.get(id); if (!r) return;
      try { await ctx.store().gravarFluxo('registro', [{ id, dados: { ...r, conferido: true, conferidoEm: new Date().toISOString(), conferidoPor: ctx.quem?.() || '' } }]); } catch (e) { ctx.toast?.(erroGravar(e)); }
    }));
  }

  // lançamentos (só leitura) para a aba Assinaturas saber se o Pix de uma assinatura já entrou; null enquanto não carregou
  const lancamentos = () => (carregado() ? S.col.lancamentos : null);
  // para a DRE: as coleções do fluxo (só leitura), gravar a configuração dela e abrir uma aba
  const dados = () => (carregado() ? { lancamentos: S.col.lancamentos, categorias: S.col.categorias, contas: S.col.contas, config: S.col.config, vendas: S.vendas || null } : null);
  const gravarConfig = (id, d) => ctx.store().gravarFluxo('config', [{ id, dados: d }]);
  const irAba = (aba, ym) => { S.aba = aba; S.armado = null; if (/^\d{4}-\d{2}$/.test(ym || '')) { S.mes = ym; S.tx = {}; } };
  // prévia: a cópia de exemplo entra também quando a primeira tela aberta é a DRE
  const garantirDados = () => { if (carregado() && !S.col.contas.size && window.__PREVIA?.fluxoCopia && !S.copiaAuto && !S.ocupado) { S.copiaAuto = true; copiaPrevia(); } };
  return { conectar, render, conferencia: conferenciaJunta, pendentes: () => pendentes().n, abrirForm, lancamentosDaVenda, lancamentosOnde, lancarVenda: () => abrirForm(null, { venda: true }), editarVenda, caixa, lancamentos, dados, gravarConfig, irAba, garantirDados };
}
