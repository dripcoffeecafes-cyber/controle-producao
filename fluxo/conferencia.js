// Conferência automática contra as fontes (Adriano, 10/12/2026: "Estou cansado de tanto conferir" e "se ele fez errado vai
// conferir errado"). Duas conferências independentes, uma ao lado da outra:
//   1. a do coletor (gestao-coletor, src/conferencia.js): roda todo dia às 3h, soma os lançamentos com um código que não é
//      o do app e compara com o número pronto da fonte. Chega aqui no documento financeiro/conferencia;
//   2. a deste arquivo: pega o número que a TELA mostra (o cálculo do app) e compara com o mesmo número pronto da fonte.
// Número pronto da fonte = o que o banco, a Pagar.me, o Mercado Pago e a Betalabs informam, sem conta nossa: saldo final do
// extrato (OFX), total impresso na fatura, saldo da API, saldo do relatório de liberações, contagem de assinaturas.
// Funções puras (sem tela e sem banco). Valores em centavos.
import { montarEstado, calcular, faturasDosCartoes, cent, money, dm, validDate } from './calculo.js';

// Dia em que o saldo do extrato vale. O Sicredi grava no DTASOF do OFX o fim do período pedido (ex.: 31/12), não o dia do
// saldo; comparado nessa data, todo lançamento feito depois do arquivo entra na conta e a diferença aparece sem ser erro
// (Adriano, 19/12/2026: "não deveria ter diferença"). O saldo vale, no máximo, até o dia em que o arquivo foi importado (em,
// no dia de Brasília) ou até o último movimento do arquivo (ate), o que for depois: Pix de sábado vem com a data de segunda.
export const dataDoSaldo = f => {
  if (!f) return '';
  const dia = f.em && Number.isFinite(Date.parse(f.em)) ? new Date(Date.parse(f.em) - 3 * 36e5).toISOString().slice(0, 10) : '';
  const lim = dia && f.ate > dia ? f.ate : dia;
  return lim && f.data > lim ? lim : f.data;
};
const diasEntre = (a, b) => Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 864e5);

// O número da tela contra a fonte, agora. `pronto` = as rotinas automáticas (Pagar.me e Mercado Pago) já rodaram nesta abertura.
// contas, categorias, docs, config: os Maps do fluxo; receb: financeiro/recebiveis; mp: financeiro/fluxo_mercadopago.
export function conferirNoApp({ contas, categorias, docs, config = {}, receb = null, mp = null, ativasTela = null, ativasFonte = null, hoje, pronto = true }) {
  const fontes = config.fontes || {}, itens = [];
  const estado = () => montarEstado({ contas, categorias, docs, config });
  const cacheSaldos = new Map();
  // o cálculo do app marca os lançamentos por dentro: cada data usa um estado novo, para não mexer no que a tela usa
  const saldosEm = data => { let s = cacheSaldos.get(data); if (!s) cacheSaldos.set(data, (s = calcular(estado(), data).saldos)); return s; };
  const nome = id => String(contas.get(id)?.nome || id);
  const por = it => { it.dif = it.tela != null && it.fonte != null ? it.tela - it.fonte : null; it.estado = it.dif == null ? 'sem-fonte' : it.dif === 0 ? 'ok' : 'difere'; itens.push(it); return it; };

  for (const [id, f] of Object.entries(fontes.saldos || {})) {
    const c = contas.get(id); if (!c || c.ativa === false || f?.valor == null || !validDate(f.data)) continue;
    const dia = dataDoSaldo(f);
    por({ id: 'saldo:' + id, grupo: 'saldo', nome: nome(id), tela: saldosEm(dia).get(id) ?? null, fonte: f.valor, data: dia, fonteNome: 'saldo do extrato do banco' });
  }
  const pg = receb?.fontes?.pagarme?.saldo?.disponivel;
  if (pronto && pg != null && contas.has('pagarme')) por({ id: 'saldo:pagarme', grupo: 'saldo', nome: nome('pagarme'), tela: saldosEm(hoje).get('pagarme') ?? null, fonte: cent(pg), data: hoje, fonteNome: 'saldo disponível na Pagar.me' });
  const ex = mp?.extrato;
  if (pronto && ex && validDate(ex.ate) && ex.saldo != null && contas.has('mercado-pago')) {
    // o mesmo número que o coletor usa: o saldo do relatório (a ordem das linhas do mesmo dia não é confiável no CSV)
    por({ id: 'saldo:mercado-pago', grupo: 'saldo', nome: nome('mercado-pago'), tela: saldosEm(ex.ate).get('mercado-pago') ?? null, fonte: ex.saldo, data: ex.ate, fonteNome: 'saldo do relatório do Mercado Pago' });
  }
  const fat = Object.entries(fontes.faturas || {});
  if (fat.length) {
    const cartoes = new Map(faturasDosCartoes(estado(), hoje).map(c => [c.conta, c]));
    for (const [k, f] of fat) {
      const [conta, venc] = k.split('|');
      if (!contas.has(conta) || !validDate(venc) || f?.total == null || diasEntre(hoje, venc) > 60) continue;
      const F = cartoes.get(conta)?.faturas.find(x => x.data === venc), fechada = f.situacao === 'paga' || f.situacao === 'fechada';
      // fatura fechada ou paga: tudo o que a tela soma nela. Aberta: só o que veio do arquivo do banco (chave de linha da fatura
      // ou carimbo do arquivo); previsão, orçamento e compra lançada à mão ainda não estão no banco e não são erro
      const doBanco = l => (Array.isArray(l.raw.chaves) && l.raw.chaves.some(c => /^(it|cs)\|/.test(c))) || !!(l.raw.extrato && l.raw.extrato.arquivo);
      const soBanco = F ? F.itens.filter(doBanco).reduce((t, l) => t + (l.tipo === 'saida' ? l.c : -l.c), 0) : 0;
      por({ id: 'fatura:' + k, grupo: 'fatura', nome: `${nome(conta)}, fatura que vence ${dm(venc)}`, tela: F ? (fechada ? F.c : soBanco) : 0, fonte: f.total, data: String(f.em || '').slice(0, 10), fonteNome: f.impresso === false ? 'soma das linhas do arquivo do banco' : 'total impresso na fatura do banco', situacao: f.situacao || 'aberta' });
    }
  }
  // a mesma linha da fonte (mesma chave) em dois lançamentos: refeito ao vivo, para o aviso sair assim que o dobro é apagado
  if (docs && docs.size) {
    const porChave = new Map(); let dobros = 0;
    for (const [id, d] of docs) { if (!d || d.pulado === true || !(cent(d.valor) > 0)) continue; for (const c of new Set(d.chaves || [])) { const a = porChave.get(c); if (a) { if (a.size === 1) dobros++; a.add(id); } else porChave.set(c, new Set([id])); } }
    // quais são (Adriano, 16/12/2026: "não diz qual lançamento"): data, descrição, conta e valor de cada um
    const lista = [...porChave].filter(([, ids]) => ids.size > 1).slice(0, 10).map(([chave, ids]) => ({ chave, itens: [...ids].slice(0, 4).map(id => { const d = docs.get(id); return { id, data: d.data || '', descricao: String(d.descricao || 'Lançamento').slice(0, 70), conta: nome(d.conta), valor: cent(d.valor), status: d.status || '' }; }) }));
    por({ id: 'duplicados', grupo: 'duplicados', nome: 'Lançamentos em dobro', tela: dobros, fonte: 0, unidade: 'n', fonteNome: 'nenhuma linha de extrato repetida', lista });
  }
  if (ativasTela != null && ativasFonte != null) por({ id: 'assinaturas:ativas', grupo: 'assinaturas', nome: 'Assinaturas ativas', tela: ativasTela, fonte: ativasFonte, unidade: 'n', fonteNome: 'contagem da Betalabs' });
  return itens;
}

const CAUSA = {
  duplicados: 'A mesma linha de extrato ou relatório está ligada a dois lançamentos: o mesmo dinheiro pode estar contado duas vezes. Abra os dois e apague o que sobra, ou confira se são movimentos diferentes.',
  saldo: 'Lançamento faltando, sobrando ou em dobro nessa conta.',
  fatura: 'Compra faltando, em dobro ou com valor diferente do arquivo do banco.',
  assinaturas: 'A tela está contando as assinaturas diferente da Betalabs.',
};

// Junta a conferência do coletor (3h) com a do app (agora). Vale o mais novo; a causa vem de quem achou a diferença.
// Devolve { itens, ok, difere, semFonte, feitaEm, atrasada }.
export function juntar(doc, vivos = [], hoje = '') {
  const mapa = new Map();
  for (const it of (doc && Array.isArray(doc.itens) ? doc.itens : [])) if (it && it.id) mapa.set(it.id, { ...it, coletor: it.app ?? null, origem: 'coletor' });
  for (const v of vivos) {
    const d = mapa.get(v.id);
    if (!d) { mapa.set(v.id, { ...v, origem: 'app', causa: v.estado === 'difere' ? CAUSA[v.grupo] || '' : '' }); continue; }
    const mesmaFonte = d.fonte === v.fonte && (d.data || '') === (v.data || '');
    const j = { ...d, ...v, coletor: d.app ?? null, origem: 'os dois' };
    if (v.estado === 'ok') { j.causa = ''; j.pistas = []; if (d.estado !== 'difere') j.aviso = d.aviso || ''; else j.aviso = ''; }
    else if (v.estado === 'difere') {
      // o coletor somou os mesmos lançamentos por outro caminho: se ele bateu e a tela não, o erro é do cálculo da tela
      if (v.grupo === 'duplicados') j.causa = CAUSA.duplicados;
      else if (d.estado === 'ok' && mesmaFonte && v.grupo === 'fatura') j.causa = 'Às 3h essa fatura batia; um lançamento dela mudou hoje. ' + CAUSA.fatura;
      else if (d.estado === 'ok' && mesmaFonte) j.causa = `Às 3h o coletor somou os lançamentos e bateu com a fonte; agora a tela mostra outro número. Ou um lançamento com data até ${dm(v.data || hoje)} mudou hoje, ou o cálculo da tela está errado.`;
      else if (d.estado === 'difere' && d.causa) j.causa = d.causa;
      else j.causa = CAUSA[v.grupo] || '';
    }
    mapa.set(v.id, j);
  }
  const itens = [...mapa.values()];
  const feitaEm = (doc && doc.feitaEm) || '';
  const horas = feitaEm ? (Date.now() - Date.parse(feitaEm)) / 36e5 : null;
  const atrasada = horas == null || horas > 36;
  const n = e => itens.filter(i => i.estado === e).length;
  return { itens, ok: n('ok'), difere: n('difere'), semFonte: n('sem-fonte'), feitaEm, atrasada };
}

// onde está o número pronto, em palavras de quem usa
const naFonte = i => (i.id === 'saldo:pagarme' ? 'na Pagar.me' : i.id === 'saldo:mercado-pago' ? 'no Mercado Pago' : i.grupo === 'saldo' ? 'no banco' : i.grupo === 'fatura' ? 'na fatura do banco' : i.grupo === 'assinaturas' ? 'na Betalabs' : 'na fonte');
const valor = (it, v) => (v == null ? '–' : it.unidade === 'n' ? String(v) : money(v));
const quandoFoi = iso => { if (!iso) return ''; const d = new Date(iso), h = new Date(); const mesmoDia = d.toDateString() === h.toDateString(); return `${mesmoDia ? 'hoje' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`; };

// O aviso que aparece no topo do Painel e do Fluxo. Tudo batendo = uma linha só. esc = função de escape do HTML.
export function htmlConferencia(J, esc, { vazio = false } = {}) {
  if (!J || !Array.isArray(J.itens) || (!J.itens.length && !vazio)) return '';
  const ruins = J.itens.filter(i => i.estado === 'difere'), sem = J.itens.filter(i => i.estado === 'sem-fonte'), bons = J.itens.filter(i => i.estado === 'ok');
  const quando = J.feitaEm ? `Última conferência diária: ${quandoFoi(J.feitaEm)}.` : 'A conferência diária ainda não rodou (roda toda madrugada, às 3h).';
  const atraso = J.atrasada && J.feitaEm ? ' <b>Está atrasada: deveria rodar toda madrugada.</b>' : '';
  const linhaBoa = i => `<li>${esc(i.nome)}: ${esc(valor(i, i.fonte ?? i.tela ?? i.app))}${i.data && i.grupo === 'saldo' ? ` em ${esc(dm(i.data))}` : ''} <span class="ge-fraco">(${esc(i.fonteNome || 'fonte')})</span>${i.aviso ? `<br><small>${esc(i.aviso)}</small>` : ''}</li>`;
  const linhaSem = i => `<li>${esc(i.nome)}${i.app != null ? `: ${esc(valor(i, i.app))} no sistema` : ''}<br><small>${esc(i.falta || 'Sem número da fonte para comparar.')}</small></li>`;
  const linhaRuim = i => {
    const sis = i.tela ?? i.coletor ?? i.app, pistas = (i.pistas || []).map(p => `${p.data ? dm(p.data) + ' ' : ''}${p.descricao || ''}${p.status === 'previsto' ? ' (previsto)' : ''}`).join('; ');
    // em dobro: cada grupo numa linha, com data, descrição, conta e valor de cada lançamento (o do app); o do coletor só traz ids
    const umLanc = x => `${x.data ? dm(x.data) + ' ' : ''}${x.descricao || x.id}${x.conta ? ` (${x.conta})` : ''}${x.valor ? ' ' + money(x.valor) : ''}${x.status === 'previsto' ? ', previsto' : ''}`;
    const grupos = i.grupo === 'duplicados' ? (i.lista || []).map(x => x.itens ? x.itens.map(umLanc).join(' e ') : `${x.data ? dm(x.data) + ' ' : ''}${x.valor ? money(x.valor) + ' ' : ''}(${(x.ids || []).join(' e ')})`) : [];
    const extra = grupos.length ? '' : (i.lista || []).map(x => `${x.data ? dm(x.data) + ' ' : ''}${x.valor ? money(x.valor) : ''} (${(x.ids || []).join(' e ')})`).join('; ') || (i.foraDoBanco || []).map(x => `${x.descricao} ${money(x.valor)}`).join('; ');
    return `<li><b>${esc(i.nome)}</b>${i.fonte != null && i.grupo !== 'duplicados' ? `: no sistema ${esc(valor(i, sis))}, ${naFonte(i)} ${esc(valor(i, i.fonte))}${i.data && i.grupo === 'saldo' ? ` (em ${esc(dm(i.data))})` : ''}. Diferença: ${esc(valor(i, Math.abs(sis - i.fonte)))}.` : '.'}
      ${i.causa ? `<br><small>Causa provável: ${esc(i.causa)}</small>` : ''}${pistas ? `<br><small>Olhar: ${esc(pistas)}</small>` : ''}${extra ? `<br><small>${esc(extra)}</small>` : ''}${grupos.length ? `<ul class="fx-conf-dobro">${grupos.map(g => `<li><small>${esc(g)}</small></li>`).join('')}</ul>` : ''}</li>`;
  };
  const detalhes = `${bons.length ? `<details class="fx-conf-det"><summary>${bons.length === 1 ? '1 item confere' : `${bons.length} itens conferem`}</summary><ul>${bons.map(linhaBoa).join('')}</ul></details>` : ''}
    ${sem.length ? `<details class="fx-conf-det"><summary>${sem.length === 1 ? '1 item que ainda não dá para conferir (falta o arquivo do banco)' : `${sem.length} itens que ainda não dá para conferir (falta o arquivo do banco)`}</summary><ul>${sem.map(linhaSem).join('')}</ul></details>` : ''}`;
  if (!ruins.length) {
    return `<section class="fx-conf fx-conf-ok" aria-label="Conferência automática"><p><b>Conferência automática: ${bons.length ? `nada fora do lugar${sem.length ? ' no que dá para conferir' : ''}.` : 'nada para comparar ainda.'}</b> ${esc(quando)}${atraso}</p>${detalhes}</section>`;
  }
  return `<section class="fx-conf fx-conf-ruim" aria-label="Conferência automática"><p><b>Conferência automática: ${ruins.length === 1 ? '1 número não bate' : `${ruins.length} números não batem`}.</b> ${esc(quando)}${atraso}</p>
    <ul class="fx-conf-lista">${ruins.map(linhaRuim).join('')}</ul>${detalhes}</section>`;
}

// "Para conferir" (Pendentes): o que a leitura automática anotou e que já se resolveu sozinho sai da lista
// (Adriano, 16/12/2026: "por que isso ainda aparece pra mim conferir"). A nota fica no registro; só não aparece mais.
//  - "A classificar | <id> | ...": o lançamento já tem categoria, foi apagado ou está fora do saldo;
//  - "linha nova sem lançamento | <chave> | ..." e "Entrada no extrato de conta que não está no painel ... {"id":...}":
//    a chave já está num lançamento;
//  - "saldo do painel ... diferente do arquivo ...": a leitura mais nova da mesma fonte já bateu (ou não é a mais nova);
//  - "Pagar.me dd/mm: ... lançado como adesão ... Transação N.": a transação já não está como adesão.
// docs: Map dos lançamentos; chaves: Set de todas as chaves; maisNova: esta é a última leitura automática desta fonte;
// saldoOk: a última leitura da fonte bateu o saldo.
export function notaResolvida(a, { docs, chaves, maisNova = true, saldoOk = false }) {
  const t = String(a || '');
  let m = /^A classificar \| ([^ |]+) \|/.exec(t);
  if (m) { const d = docs.get(m[1]); return !d || d.pulado === true || !/^a-classificar/.test(d.categoria || ''); }
  m = /linha nova sem lançamento \| (\S+) \|/.exec(t);
  if (m) return chaves.has(m[1]);
  m = /não está no painel.*"id":"([^"]+)"/.exec(t);
  if (m) return chaves.has('mpl|' + m[1]);
  if (/saldo do painel .* diferente do arquivo/.test(t)) return !maisNova || saldoOk;
  m = /lançado como adesão.*Transação (\d+)\./.exec(t);
  if (m) { for (const [, d] of docs) if (d && d.pulado !== true && /adesão/i.test(d.descricao || '') && `${d.obs || ''} ${d.descricao || ''} ${(d.chaves || []).join(' ')} ${d.extrato?.id || ''}`.includes(m[1])) return false; return true; }
  return false;
}
