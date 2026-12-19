// RotinaBC: a importação inteira de um arquivo, igual no chat (node, atualizar.js) e na página do painel (aba Rotina).
// Função pura: recebe o arquivo já lido e o banco em memória e devolve o que gravar, o que conferir e o que sobra para análise.
// 1) ignora toda linha que o painel já conhece (chave do movimento); 2) baixa previsto cujo dia chegou; 3) propõe só as linhas novas,
// com as regras do dono; 4) grava em `chaves` as linhas que cada lançamento cobre; 5) confere saldo ou total com o arquivo.
const RotinaBC = (() => {
  const node = typeof module !== "undefined" && typeof require !== "undefined";
  const IMP = node ? require("./importar.js").ImportarBC : ImportarBC;
  const REL = node ? require("./relatorios.js").RelatoriosBC : RelatoriosBC;
  const CH = node ? require("./chaves.js").ChavesBC : ChavesBC;
  const cent = (v) => Math.round(Number(v) * 100);
  const brl = (c) => "R$ " + (c / 100).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const semAc = (t) => String(t || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const ORDEM = ["ofx", "fatura", "fatura-itau", "pagarme-recebiveis", "pagarme-movimentacoes", "mp-liberacao", "mp-vendas", "mp-conta"];
  const NOMES = { ofx: "Extrato Sicredi", fatura: "Fatura Cartão Sicredi", "fatura-itau": "Fatura Itaú", "pagarme-recebiveis": "Pagar.me, recebíveis", "pagarme-movimentacoes": "Pagar.me, movimentações", "mp-liberacao": "Mercado Pago, liberações", "mp-vendas": "Mercado Pago, vendas", "mp-conta": "Mercado Pago, extrato de conta" };

  // bytes do arquivo -> arq. `linhas` = matriz de células quando o arquivo é xlsx (na página o zip é aberto antes; no node, aqui).
  function ler(nome, bytes, linhas, contas) {
    let txt = new TextDecoder("utf-8").decode(bytes);
    if (/CHARSET:\s*1252/i.test(txt.slice(0, 400))) txt = new TextDecoder("windows-1252").decode(bytes);
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b; let arq = null;
    if (zip) { if (!linhas && node) { try { linhas = REL.lerXlsx(bytes); } catch (e) { linhas = null; } } if (linhas) arq = REL.lerLinhas(linhas) || CH.lerItau(linhas) || CH.lerMpConta(linhas); }
    else { arq = IMP.ler(nome, txt); if (!arq) { const l = REL.linhasCsv(txt); if (l) arq = REL.lerLinhas(l); } }
    if (arq && arq.formato === "fatura") { arq.conta = "cartao-sicredi"; arq.resumo = CH.resumoFaturaSicredi(txt); }
    if (arq && arq.formato === "fatura-itau" && contas) arq.conta = CH.contaItau(arq, contas);
    return arq;
  }

  // Pix recebido no Sicredi: assinante no Pix (config/regras.offline), assinante que paga por Pix (importacao.pixAssinantes),
  // cliente B2B conhecido (importacao.clientesB2B); Pix de pessoa física com valor fora da tabela não é assinatura
  function regraPix(m, r, ctx) {
    const { docs, R, precos } = ctx, memo = semAc(m.memo), I = R.importacao || {};
    // orçamento do assinante: o mês em aberto mais antigo (até 2 meses atrás); se todos estiverem quitados, o do mês do Pix
    const orcAberto = (suf) => { const ym = m.data.slice(0, 7), de = mesAntes(m.data, 2); const c = [...docs].filter(([k, d]) => k.endsWith("-" + suf) && d.orcamento != null && String(d.data).slice(0, 7) >= de && String(d.data).slice(0, 7) <= ym).sort((a, b) => (a[1].data < b[1].data ? -1 : 1)); const ab = c.find(([, d]) => cent(d.valor) > 0) || c.find(([, d]) => String(d.data).slice(0, 7) === ym); return ab ? ab[0] : ""; };
    for (const o of R.offline || []) {
      if (o.conta !== "sicredi") continue;
      const sobrenome = semAc(o.cliente).split(/\s+/).filter((w) => w.length >= 4).pop();
      if (sobrenome && memo.includes(sobrenome) && cent(precos[o.plano] || 0) === m.c) return { categoria: "assinaturas", contraparte: o.cliente, descricao: "Assinatura por Pix, " + o.cliente + " (" + o.plano + ")", orcamentoId: orcAberto(o.sufixo), obs: "Assinante no Pix: mesmo valor do plano e sobrenome igual." };
    }
    for (const p of I.pixAssinantes || []) { let ok = false; try { ok = new RegExp(p.padrao, "i").test(memo); } catch (e) {} if (ok && (!p.valor || cent(p.valor) === m.c)) return { categoria: "assinaturas", contraparte: p.cliente, descricao: "Assinatura paga por Pix (" + p.cliente + ")", orcamento: p.orcamento, obs: p.obs || "Assinante que paga a mensalidade por Pix na conta." }; }
    for (const c of I.clientesB2B || []) { let ok = false; try { ok = new RegExp(c.padrao, "i").test(memo); } catch (e) {} if (ok) return { categoria: "vendas-b2b", contraparte: c.cliente, descricao: "Venda B2B, Pix de " + c.cliente, obs: "Cliente B2B conhecido." }; }
    if (r && r.categoria === "assinaturas" && !new Set(Object.values(precos).map(cent)).has(m.c)) return { categoria: "a-classificar-entrada", descricao: m.memo.slice(0, 80), obs: "Pix de pessoa física com valor fora da tabela de assinaturas: venda avulsa ou B2B? Confirmar com o dono." };
    return null;
  }
  const mesAntes = (data, n) => { const [y, mo] = data.split("-").map(Number); const d = new Date(y, mo - 1 - n, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };

  // ctx: { docs: Map (é alterado com o resultado), contas: Map, R, planos, legado, hoje, agora, nome, esc }
  // texto da linha com as chaves em ordem fixa: o coletor relê a mesma janela e a mesma linha tem de dar o mesmo texto,
  // senão a nota volta a cada leitura em Pendentes (o fluxo.js descarta só nota repetida igual)
  const fixo = (o) => JSON.stringify(o && typeof o === "object" && !Array.isArray(o) ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]])) : o);
  function processar(arq, ctx) {
    const { docs, contas, R, hoje, agora, nome } = ctx, legado = ctx.legado || null, esc = ctx.esc || {}, precos = (ctx.planos && ctx.planos.precos) || {};
    const originais = new Map(docs), escrever = [], perguntas = [], analisar = [];
    const aplica = (w) => { for (const x of w) { escrever.push(x); docs.set(x.id, x.depois); } };
    const saldoPainel = (conta, ate) => { const c = contas.get(conta) || {}, lim = ate && ate < hoje ? ate : hoje; let s = cent(c.saldoInicial || 0); for (const [, d] of docs) { if (d.status !== "realizado" || d.pulado === true || d.data > lim || d.data < (c.dataSaldo || "1900-01-01")) continue; const v = cent(d.valor); if (d.conta === conta) s += d.tipo === "entrada" ? v : -v; if (d.tipo === "transferencia" && d.contaDestino === conta) s += v; } return s; };
    const poeChave = (id, ks) => { const a = docs.get(id); if (!a) return; const faltam = ks.filter((k) => !(a.chaves || []).includes(k)); if (faltam.length) aplica([{ id, antes: originais.get(id) || null, depois: Object.assign({}, a, { chaves: (a.chaves || []).concat(faltam) }) }]); };
    const f = CH.filtrar(arq, docs, legado), novo = f.resto, fmt = arq.formato;
    const imp = { arquivo: nome, formato: fmt, rotulo: NOMES[fmt] || fmt, conta: arq.conta || null, lidas: f.lidas, jaExistiam: f.jaExistiam, novas: f.novas.length, semEfeito: f.fora.length };
    const chaveDaLinha = new Map(f.novas.map((x) => [x.row, x.k]));
    let w = [], extratoAte = null, prop = null;
    aplica(CH.realizarVistas(arq, f.vistas, { docs, hoje, agora, vendas: ctx.vendas || null })); const baixadas = escrever.length;
    if (fmt === "ofx" || fmt === "fatura" || fmt === "fatura-itau") {
      const ehFatura = fmt !== "ofx";
      if (ehFatura) { imp.vencimentoArquivo = arq.venc; const vp = CH.vencNoPainel(f.vistas, docs); if (vp && arq.venc && Math.abs(new Date(vp) - new Date(arq.venc)) < 12 * 864e5) novo.venc = vp;
        // fatura do Itaú sem nenhuma linha conhecida: vale o dia em que o painel já guarda as parcelas previstas dessa fatura
        // (vencimento em fim de semana passa para o dia útil seguinte no arquivo: 10/01/2027 veio como 11/01/2027)
        else if (!vp && fmt === "fatura-itau" && arq.venc) { const vd = CH.vencPrevisto(docs, arq.conta, arq.venc); if (vd) novo.venc = vd; }
        imp.vencimento = novo.venc; }
      // com a chave de cada linha, linha desconhecida é nova mesmo com data anterior à última conciliação
      const contasP = new Map([...contas].map(([k, v]) => [k, Object.assign({}, v, { extratoAte: "" })]));
      prop = fmt === "fatura-itau" && !arq.conta ? { erro: "Não reconheci de qual cartão do Itaú é esta fatura (" + (arq.cartao || "final " + arq.final) + "). Nada foi importado dela." }
        : IMP.propor(Object.assign({}, novo, { formato: ehFatura ? "fatura" : "ofx", itau: fmt === "fatura-itau" }), { docs, R, hoje, contas: contasP });
      if (prop.erro) imp.erro = prop.erro;
      else {
        const some = ehFatura ? CH.sumidos(arq, docs, legado, novo.venc) : [];
        prop.itens.forEach((it, i) => {
          if (ehFatura && it.acao === "novo") { const c = some.filter((s) => s.d.dataCompra === it.mov.dataCompra && s.d.tipo === it.mov.tipo && Math.abs(cent(s.d.valor) - it.mov.c) <= Math.max(300, it.mov.c * 0.15)); if (c.length) { it.acao = "revisar"; it.cands = c.map((s) => s.id); it.nota = "Parece a mesma compra já lançada, com valor diferente no arquivo."; } }
          if (!ehFatura && it.acao === "novo" && it.mov.tipo === "entrada" && !(it.regra && it.regra.transferencia)) {
            const g = regraPix(it.mov, it.regra, { docs, R, precos });
            if (g) { it.regra = g; if (g.orcamentoId) it.orcamentoId = g.orcamentoId; }
          }
          const e = esc[i] || esc[it.mov.id] || (it.acao === "revisar" ? "perguntar" : it.acao);
          if (e === "perguntar") { it.acao = "ignorar"; perguntas.push({ indice: i, data: it.mov.data, dataCompra: it.mov.dataCompra, memo: it.mov.memo, valor: brl(it.mov.c), tipo: it.mov.tipo, nota: it.nota, candidatos: (it.cands || []).map((id) => ({ id, desc: docs.get(id).descricao, valor: docs.get(id).valor, data: docs.get(id).data })), combos: it.combos || [], opcoes: "c:<id> (baixa no previsto; na fatura, troca o valor), k:<n> (repasse), novo, novo-ac (A classificar), ignorar" }); return; }
          if (e === "novo-ac") { it.acao = "novo"; it.categoria = it.mov.tipo === "entrada" ? "a-classificar-entrada" : "a-classificar-saida"; it.regra = null; }
          else if (e.startsWith("c:") && ehFatura) { const id = e.slice(2), a = docs.get(id); it.acao = "ignorar"; it.oculto = true; if (a) aplica([{ id, antes: originais.get(id) || null, depois: Object.assign({}, a, { valor: it.mov.c / 100, alteradoEm: agora, obs: ((a.obs ? a.obs + " " : "") + "Valor ajustado de " + brl(cent(a.valor)) + " para " + brl(it.mov.c) + " pela fatura (" + nome + ").").trim() }) }]); }
          else if (e.startsWith("c:")) { it.acao = "conciliar-com"; it.escolhido = e.slice(2); }
          else if (e.startsWith("k:")) { it.acao = "repasse"; it.combo = it.combos[Number(e.slice(2))]; }
          else it.acao = e;
        });
        w = IMP.montar(prop, { docs, R, agora, contas }, nome);
        // Pix de assinante: liga ao orçamento do próprio assinante (o do mês em aberto mais antigo)
        for (const it of prop.itens) if (it.orcamentoId) { const x = w.find((y) => !y.antes && y.depois.extrato && y.depois.extrato.id === it.mov.id); if (x) x.depois.orcamentoDe = it.orcamentoId; }
        aplica(w);
        if (fmt === "ofx") {
          for (const it of prop.itens) if (it.dup && it.alvo && chaveDaLinha.has(it.mov)) poeChave(it.alvo, [chaveDaLinha.get(it.mov)]);
          extratoAte = arq.movs.reduce((a, m) => (m.data > a ? m.data : a), ""); const s = saldoPainel(prop.conta, arq.saldoData); imp.conta = prop.conta; imp.saldoArquivo = arq.saldo; imp.saldoPainel = s;
          // o número pronto do banco (LEDGERBAL do OFX), para a conferência automática comparar depois, sem passar por esta conta
          // o Sicredi põe no DTASOF o fim do período pedido (ex.: 31/12), não o dia do saldo: a data vai, no máximo, até o dia da
          // importação ou até o último movimento do arquivo, o que for depois (Pix de sábado vem com a data de segunda)
          // (Adriano, 19/12/2026: a diferença de R$ 557,65 era o saldo do arquivo de 13/12 comparado em 31/12)
          const dataSaldo = arq.saldoData || extratoAte, lim = hoje && extratoAte > hoje ? extratoAte : hoje;
          if (arq.saldo != null && dataSaldo) imp.fonte = { tipo: "saldo", conta: prop.conta, valor: arq.saldo, data: lim && dataSaldo > lim ? lim : dataSaldo, ate: extratoAte || "", arquivo: nome };
        } else {
          imp.sumiram = some.map((s) => [s.id, s.d.dataCompra || "", s.d.valor, s.d.descricao].join(" | "));
          for (const s of some) analisar.push((NOMES[fmt]) + ": a compra " + s.id + " (" + s.d.descricao + ", " + brl(cent(s.d.valor)) + ") não aparece mais no arquivo.");
          const rs = arq.resumo || (fmt === "fatura-itau" && (arq.situacao === "paga" || arq.situacao === "fechada") ? { fechada: true, total: arq.total, encargos: 0 } : {}), encId = "fatura-" + (arq.venc || "").slice(0, 7) + "-encargos";
          const novoC = () => { let id = "", n = 1; do { id = novo.venc.replace(/-/g, "") + "-c" + String(n++).padStart(3, "0"); } while (docs.has(id)); return id; };
          if (rs.fechada && rs.encargos > 0 && ![...docs.values()].some((d) => d.extrato && d.extrato.id === encId)) {
            const enc = [{ id: novoC(), antes: null, depois: { tipo: "saida", data: novo.venc, valor: rs.encargos / 100, conta: arq.conta, categoria: "tarifas-bancarias", contraparte: "Sicredi", descricao: "Encargos da fatura do cartão Sicredi", forma: "cartao-credito", status: "previsto", origem: "extrato", criadoEm: agora, obs: "Fatura fechada de " + arq.venc.split("-").reverse().join("/") + ": (+) Encargos no resumo (" + nome + ").", extrato: { arquivo: nome, em: agora, id: encId } } }];
            aplica(enc); w = w.concat(enc);
          }
          const tot = CH.totalFatura(docs, arq.conta, novo.venc), ref = rs.total != null ? rs.total : fmt === "fatura-itau" ? arq.total : arq.parcial;
          imp.totalPainel = tot; imp.totalArquivo = ref != null ? ref : null;
          // o total que o banco imprime na fatura, para a conferência automática. Sicredi: "(=) Total desta fatura". Itaú: o valor
          // do topo da planilha; a fatura paga com saldo vem com zero no topo, e aí vale a soma das linhas (impresso: false)
          // (o topo do Itaú só vale quando fecha com a soma das linhas: se vier líquido de um pagamento adiantado, vale a soma)
          { const topo = fmt === "fatura-itau" ? (arq.parcial > 0 && arq.parcial === arq.total ? arq.parcial : null) : (rs.total != null ? rs.total : null), total = topo != null ? topo : ref;
            if (total != null && arq.conta && novo.venc) imp.fonte = { tipo: "fatura", conta: arq.conta, venc: novo.venc, vencArquivo: arq.venc || "", total, impresso: topo != null, linhas: fmt === "fatura-itau" ? arq.total : null, situacao: arq.situacao || (rs.fechada ? "fechada" : "aberta"), arquivo: nome }; }
          // fatura fechada: o pagamento (conta que paga -> cartão) fica previsto com o total, se ainda não existir
          const cc = contas.get(arq.conta) || {};
          if (rs.fechada && rs.total > 0 && cc.pagaPor) {
            const pg = [...docs].filter(([, d]) => d.tipo === "transferencia" && d.contaDestino === arq.conta && Math.abs(new Date(d.data) - new Date(novo.venc)) <= 6 * 864e5);
            if (!pg.length) { const id = novo.venc.replace(/-/g, "") + "-pg" + (arq.conta === "cartao-sicredi" ? "cs" : arq.conta === "cartao-itau" ? "it" : "bk"); if (!docs.has(id)) { const t = [{ id, antes: null, depois: { tipo: "transferencia", data: novo.venc, valor: rs.total / 100, conta: cc.pagaPor, contaDestino: arq.conta, descricao: "Pagamento da fatura do cartão, vencimento " + arq.venc.slice(8) + "/" + arq.venc.slice(5, 7), forma: "debito-automatico", status: "previsto", origem: "extrato", criadoEm: agora, obs: "Criado pela importação da fatura fechada (" + nome + "): total da fatura." } }]; aplica(t); w = w.concat(t); } }
            else if (pg.length === 1 && pg[0][1].status === "previsto" && cent(pg[0][1].valor) !== rs.total) { const a = pg[0][1]; aplica([{ id: pg[0][0], antes: originais.get(pg[0][0]) || null, depois: Object.assign({}, a, { valor: rs.total / 100, alteradoEm: agora, obs: ((a.obs ? a.obs + " " : "") + "Valor ajustado para o total da fatura fechada (" + brl(rs.total) + ").").trim() }) }]); }
          }
          // fatura paga do Itaú (o arquivo diz "Fatura Paga"): as compras dessa fatura e o pagamento dela passam para realizado
          if (fmt === "fatura-itau" && arq.situacao === "paga") {
            const pagas = [];
            for (const [id, d] of docs) {
              if (!d || d.status !== "previsto") continue;
              const compra = d.conta === arq.conta && d.data === novo.venc && d.tipo !== "transferencia" && d.orcamento == null && !d.regra;
              const pagto = d.tipo === "transferencia" && d.contaDestino === arq.conta && Math.abs(new Date(d.data) - new Date(novo.venc)) <= 6 * 864e5;
              if (compra || pagto) pagas.push({ id, antes: originais.get(id) || null, depois: Object.assign({}, d, { status: "realizado", alteradoEm: agora }) });
            }
            aplica(pagas);
          }
        }
      }
    } else if (fmt === "mp-conta") {
      const jaMp = new Set(); for (const [k, id] of CH.conhecidas(docs, legado)) if (k.startsWith("mpl|")) jaMp.add(id);
      prop = CH.proporConta(novo, { docs, ligados: jaMp, devolvidas: ctx.devolvidas || null, classificar: (tipo, memo) => IMP.classificar(R, arq.conta, tipo, memo) });
      prop.itens.forEach((it, i) => { const e = esc[i]; if (e) it.acao = e; else if (it.acao === "revisar") { perguntas.push({ indice: i, data: it.mov.data, resumo: fixo(it.mov), nota: it.nota, opcoes: "novo, ignorar" }); it.acao = "ignorar"; } });
      w = CH.montarConta(prop, { docs, agora, hoje }, nome); aplica(w);
      imp.saldoArquivo = arq.saldo; imp.saldoPainel = saldoPainel(arq.conta);
    } else if (fmt === "pagarme-recebiveis") {
      const r = CH.proporPagarme(novo, arq, { docs, hoje, agora, precos, arquivo: nome, vendas: ctx.vendas || null });
      w = r.out; aplica(w); analisar.push(...r.analisar); prop = { itens: [] };
    } else {
      prop = REL.propor(novo, { docs, R, hoje, contas, legado });
      if (prop.erro) imp.erro = prop.erro;
      else {
        prop.itens.forEach((it, i) => {
          const e = esc[i] || (it.acao === "revisar" ? "perguntar" : it.acao);
          if (e === "perguntar") { it.acao = "ignorar"; perguntas.push({ indice: i, data: it.mov.data || it.mov.liberacaoEstimada, resumo: fixo(it.mov).slice(0, 400), nota: it.nota, candidatos: (it.cands || []).map((id) => ({ id, desc: docs.get(id).descricao, valor: docs.get(id).valor, data: docs.get(id).data })), opcoes: "c:<id>[,<id>] (baixa nos previstos), novo, ignorar" }); return; }
          if (e.startsWith("c:")) { it.acao = "conciliar"; it.alvos = e.slice(2).split(","); } else it.acao = e;
        });
        w = REL.montar(prop, { docs, R, agora, hoje }, nome, fmt); aplica(w); imp.avisos = prop.avisos;
      }
    }
    if (!imp.erro) {
      // liga cada linha nova ao lançamento que a cobre (criado agora, baixado agora ou feito à mão antes)
      const car = CH.carimbar(novo, docs, legado); for (const [id, ks] of car.add) poeChave(id, ks);
      const con = CH.conhecidas(docs, legado);
      for (const x of CH.chavesDe(novo)) if (x.classe === "mov" && !con.has(x.k)) analisar.push((NOMES[fmt] || fmt) + ": linha nova sem lançamento | " + x.k + " | " + fixo(x.row).slice(0, 200));
      for (const x of w) if (!x.antes && /^a-classificar/.test(x.depois.categoria || "")) analisar.push("A classificar | " + [x.id, x.depois.data, brl(cent(x.depois.valor)), x.depois.descricao].join(" | "));
      // entrada nova que parece um a receber ainda aberto: avisa para ligar (o mesmo dinheiro não conta duas vezes)
      const dmy = (t) => String(t).slice(8) + "/" + String(t).slice(5, 7);
      for (const x of w) {
        const n = x.depois; if (x.antes || !n || n.tipo !== "entrada" || n.status !== "realizado" || n.orcamentoDe || n.ligadoA || !CH.previstosParecidos) continue;
        for (const p of CH.previstosParecidos(x.id, n, docs)) analisar.push("Pode ser o mesmo dinheiro | " + n.descricao + " (" + dmy(n.data) + ", " + brl(cent(n.valor)) + ") parece o a receber \"" + p.d.descricao + "\" de " + dmy(p.d.data) + " (" + brl(cent(p.d.valor)) + "). Se for, em A pagar e receber toque Recebido nele e escolha \"É este\".");
      }
      for (const q of perguntas) analisar.push((NOMES[fmt] || fmt) + ": " + (q.nota || "conferir") + " | " + (q.memo || q.resumo || "") + (q.valor ? " | " + q.valor : "") + (q.candidatos && q.candidatos.length ? " | candidatos: " + q.candidatos.map((c) => c.id).join(", ") : ""));
      if (imp.saldoArquivo != null && imp.saldoPainel != null && imp.saldoArquivo !== imp.saldoPainel) analisar.push((NOMES[fmt] || fmt) + ": saldo do painel " + brl(imp.saldoPainel) + " diferente do arquivo " + brl(imp.saldoArquivo) + ".");
      if (imp.totalArquivo != null && imp.totalPainel !== imp.totalArquivo) analisar.push((NOMES[fmt] || fmt) + ": total da fatura no painel " + brl(imp.totalPainel) + " diferente do arquivo " + brl(imp.totalArquivo) + ".");
    } else analisar.push((NOMES[fmt] || fmt) + ": " + imp.erro);
    // orçamentos ligados a lançamentos desta importação: saldo = orçamento menos tudo o que está ligado (como faz o "Ver ajustes")
    const orcs = new Set(); for (const x of escrever) if (x.depois && x.depois.orcamentoDe) orcs.add(x.depois.orcamentoDe);
    for (const oid of orcs) {
      const o = docs.get(oid); if (!o || o.orcamento == null || o.fixo === true || o.status !== "previsto") continue;
      let usado = 0; for (const [, d] of docs) if (d && d.orcamentoDe === oid) usado += cent(d.valor);
      const v = Math.max(0, cent(o.orcamento) - usado) / 100; if (cent(v) !== cent(o.valor)) aplica([{ id: oid, antes: originais.get(oid) || null, depois: Object.assign({}, o, { valor: v, alteradoEm: agora }) }]);
    }
    // um item por lançamento, com o antes original
    const vistos = new Map(); for (const x of escrever) { const ant = vistos.get(x.id); vistos.set(x.id, { id: x.id, antes: ant ? ant.antes : x.antes, depois: x.depois }); }
    const finais = [...vistos.values()].filter((x) => JSON.stringify(x.antes) !== JSON.stringify(x.depois));
    imp.criados = finais.filter((x) => !x.antes).length; imp.baixados = finais.filter((x) => x.antes && x.antes.status === "previsto" && x.depois.status === "realizado").length; imp.alterados = finais.length - imp.criados - imp.baixados;
    return { imp, perguntas, analisar, itens: finais, extratoAte, vistasBaixadas: baixadas };
  }
  return { ler, processar, ORDEM, NOMES, brl };
})();
if (typeof module !== "undefined") module.exports = { RotinaBC };
