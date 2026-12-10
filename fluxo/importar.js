// ---------- importação de extratos: lê o arquivo e propõe o que fazer com cada movimento ----------
// Função pura. Nada é gravado aqui: o painel mostra a proposta, o dono confere e só então grava.
const ImportarBC = (() => {
  const pad = (n) => String(n).padStart(2, "0");
  const cent = (v) => Math.round(Number(v) * 100);
  const semAc = (t) => String(t || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const diff = (a, b) => Math.round((new Date(a + "T12:00:00") - new Date(b + "T12:00:00")) / 864e5);
  const addM = (data, n) => { const [y, m, d] = data.split("-").map(Number); const x = new Date(y, m - 1 + n, 1); const ult = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate(); return x.getFullYear() + "-" + pad(x.getMonth() + 1) + "-" + pad(Math.min(d, ult)); };
  const brData = (t) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(t).trim()); return m ? m[3] + "-" + m[2] + "-" + m[1] : ""; };
  const valorBR = (t) => { const s = String(t).replace(/R\$|\s|"/g, ""); const neg = /^-|-$/.test(s); const n = Math.round(parseFloat(s.replace(/-/g, "").replace(/\./g, "").replace(",", ".")) * 100); return Number.isFinite(n) ? (neg ? -n : n) : NaN; };
  const palavras = (t) => new Set(semAc(t).split(/[^A-Z0-9]+/).filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !PARADAS.has(w)));
  const PARADAS = new Set(["PAGAMENTO", "RECEBIMENTO", "LIQUIDACAO", "BOLETO", "SICREDI", "LTDA", "PIX_DEB", "PIX_CRE", "PIX_CRED", "COMERCIO", "SERVICOS", "INDUSTRIAL", "VENDA", "ASSINATURA", "PREVISTO", "MENSALIDADE", "CLUBE", "PARCELA", "ORCAMENTO"]);
  const nomeBate = (memo, d) => { const a = palavras(memo); for (const w of palavras((d.contraparte || "") + " " + (d.descricao || ""))) if (a.has(w)) return true; return false; };

  const LOJAS_ITAU = [
    { re: /OPENAI/, categoria: "sistemas", contraparte: "OpenAI", descricao: "OpenAI (ChatGPT), assinatura" },
    { re: /SAMSUNG/, categoria: "equipamentos", contraparte: "Samsung", descricao: "Samsung (equipamentos)" },
    { re: /MAGALU/, categoria: "equipamentos", contraparte: "Magalu", descricao: "Magalu (equipamentos)" },
  ];

  // ----- leitura dos arquivos -----
  function lerOFX(txt) {
    const tag = (bloco, t) => { const m = new RegExp("<" + t + ">([^<\\r\\n]*)", "i").exec(bloco); return m ? m[1].trim() : ""; };
    const data = (t) => (t && t.length >= 8 ? t.slice(0, 4) + "-" + t.slice(4, 6) + "-" + t.slice(6, 8) : "");
    const movs = [];
    for (const m of txt.matchAll(/<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi)) {
      const b = m[1], c = Math.round(parseFloat(tag(b, "TRNAMT").replace(",", ".")) * 100);
      if (!Number.isFinite(c) || c === 0) continue;
      movs.push({ id: tag(b, "FITID") || tag(b, "REFNUM"), data: data(tag(b, "DTPOSTED")), tipo: c > 0 ? "entrada" : "saida", c: Math.abs(c), memo: tag(b, "MEMO").replace(/\s+/g, " ") });
    }
    const bal = /<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]+)/i.exec(txt);
    // data do saldo (DTASOF do LEDGERBAL): extrato de mês passado compara com o fluxo nessa data, não hoje
    const asof = /<LEDGERBAL>[\s\S]*?<DTASOF>(\d{8})/i.exec(txt);
    return { formato: "ofx", banco: tag(txt, "BANKID"), conta: tag(txt, "ACCTID"), movs, saldo: bal ? Math.round(parseFloat(bal[1]) * 100) : null, saldoData: asof ? data(asof[1]) : "" };
  }

  function lerFaturaSicredi(txt) {
    const linhas = txt.replace(/^﻿/, "").split(/\r?\n/);
    let venc = "", final = "";
    const movs = [];
    for (const l of linhas) {
      const cols = l.split(";").map((x) => x.trim());
      if (/^Data de Vencimento/i.test(cols[0])) venc = brData(cols[1]);
      else if (/^Cart[aã]o$/i.test(cols[0]) && /X{2}/.test(cols[1] || "")) final = (cols[1].match(/(\d{4})\s*$/) || [])[1] || "";
      else if (/^\d{2}\/\d{2}\/\d{4}$/.test(cols[0]) && cols.length >= 4) {
        const v = valorBR(cols[3]); if (!Number.isFinite(v) || v === 0) continue;
        const p = /\((\d+)\/(\d+)\)/.exec(cols[2] || "");
        movs.push({ dataCompra: brData(cols[0]), memo: cols[1].replace(/\s+/g, " "), parcela: p ? [Number(p[1]), Number(p[2])] : null, c: Math.abs(v), tipo: v > 0 ? "saida" : "entrada", final });
      }
    }
    return { formato: "fatura", venc, movs };
  }

  function ler(nome, txt) {
    if (/<OFX>/i.test(txt) || /OFXHEADER/i.test(txt)) return lerOFX(txt);
    if (/Data de Vencimento/i.test(txt) && /Hist[oó]rico de Despesas/i.test(txt)) return lerFaturaSicredi(txt);
    return null;
  }

  // ----- classificação por regra do fornecedor -----
  function classificar(R, conta, tipo, memo) {
    const M = semAc(memo);
    for (const r of R.classificacao || []) {
      if (r.conta && r.conta !== conta) continue;
      if (r.tipo && r.tipo !== tipo) continue;
      try { if (new RegExp(r.padrao, "i").test(M)) return r; } catch (e) {}
    }
    return null;
  }
  const budgetDoMes = (docs, suf, ym) => { for (const [id, d] of docs) if (id.endsWith("-" + suf) && String(d.data || "").slice(0, 7) === ym && d.orcamento != null) return id; return ""; };
  const budgetDaData = (docs, suf, data) => { const id = data.replace(/-/g, "") + "-" + suf; return docs.has(id) ? id : budgetDoMes(docs, suf, data.slice(0, 7)); };

  const SAFE2PAY_ASSINATURA = { categoria: "assinaturas", contraparte: "Safe2Pay (assinatura por Pix)", descricao: "Assinatura por Pix pela Safe2Pay (cliente não identificado)",
    obs: "Repasse da Safe2Pay de uma assinatura paga por Pix; o extrato não diz de quem." };

  // combinações de vendas por Pix que, com a taxa do Safe2Pay descontada, dão o valor creditado
  function combinacoes(cands, alvoC, taxa) {
    const out = [], lista = cands.slice(0, 14);
    const rec = (i, soma, esc) => {
      if (out.length > 3) return;
      if (esc.length) { const liq = soma - Math.round(soma * taxa); if (Math.abs(liq - alvoC) <= esc.length) out.push(esc.slice()); }
      for (let j = i; j < lista.length; j++) { if (soma + lista[j].c > alvoC * 1.05 + 100) continue; esc.push(lista[j]); rec(j + 1, soma + lista[j].c, esc); esc.pop(); }
    };
    rec(0, 0, []);
    return out;
  }

  // ----- proposta para cada movimento -----
  function propor(arq, ctx) {
    const { docs, R, hoje, contas } = ctx; // docs: Map id -> dados (todos os lançamentos)
    const itens = [];
    const usados = new Set();
    const cfgI = R.importacao || {};
    if (arq.formato === "ofx") {
      const conta = (cfgI.bancos || {})[arq.banco] || "";
      if (!conta) return { erro: "Este extrato é do banco " + arq.banco + ", que não está ligado a nenhuma conta do painel." };
      const cdoc = contas.get(conta) || {};
      const ate = cdoc.extratoAte || "";
      const fitids = new Set(); for (const [, d] of docs) if (d.extrato && d.extrato.id) fitids.add(String(d.extrato.id));
      const prevs = []; for (const [id, d] of docs) {
        if (d.status !== "previsto" || d.orcamento != null || d.orcamentoTaxa) continue;
        const mexe = d.tipo === "transferencia" ? d.conta === conta || d.contaDestino === conta : d.conta === conta;
        if (mexe) prevs.push({ id, d, c: cent(d.valor), tipoAqui: d.tipo === "transferencia" ? (d.conta === conta ? "saida" : "entrada") : d.tipo });
      }
      // "já lançado" só vale para lançamento que ainda não está ligado a outra linha do banco (senão dois Pix de mesmo valor na mesma semana se confundem)
      // (o saque do Mercado Pago gravado pelo relatório de liberações tem no extrato.id o número do Mercado Pago, não uma linha do banco)
      const doMP = (d) => (d.chaves || []).includes("mpl|" + String(d.extrato.id).replace(/-[a-z]+$/, ""));
      const jaLigado = (d) => (d.extrato && /^\d{8,}/.test(String(d.extrato.id || "")) && !doMP(d)) || (d.chaves || []).some((k) => k.startsWith("ofx|"));
      const reais = []; for (const [id, d] of docs) if (d.status === "realizado" && !jaLigado(d) && (d.conta === conta || d.contaDestino === conta)) reais.push({ id, d, c: cent(d.valor), tipoAqui: d.tipo === "transferencia" ? (d.conta === conta ? "saida" : "entrada") : d.tipo });
      for (const m of arq.movs) {
        const it = { mov: m, conta, acao: "novo", alvo: null, cands: [], nota: "" };
        if (m.id && fitids.has(m.id)) { it.acao = "ignorar"; it.nota = "Já importado antes."; it.oculto = true; itens.push(it); continue; }
        const dup = reais.find((r) => r.tipoAqui === m.tipo && r.c === m.c && Math.abs(diff(r.d.data, m.data)) <= 3 && !usados.has(r.id));
        if (dup) { usados.add(dup.id); it.acao = "ignorar"; it.alvo = dup.id; it.nota = "Já lançado: " + dup.d.descricao + "."; it.dup = true; itens.push(it); continue; }
        if (ate && m.data <= ate) { it.acao = "ignorar"; it.nota = "Data anterior à última conciliação desta conta (" + ate.split("-").reverse().join("/") + ") e sem lançamento igual: confira antes de gravar."; it.antigo = true; }
        // pedido da Betalabs a receber: o Pix pode cair muitos dias depois do pedido (dono, 08/12/2026), então vale qualquer data
        // a partir de 3 dias antes do pedido; com mais de um pedido parecido em aberto, vira pergunta ("É este?")
        const pedidoBL = (p) => p.d.fonte === "betalabs-pedido" && diff(m.data, p.d.data) >= -3;
        const perto = (p) => Math.abs(diff(p.d.data, m.data)) <= 10 || pedidoBL(p);
        const mesmo = prevs.filter((p) => p.tipoAqui === m.tipo && p.c === m.c && perto(p) && !usados.has(p.id));
        const comNome = mesmo.filter((p) => nomeBate(m.memo, p.d));
        let exato = mesmo.length === 1 ? mesmo[0] : comNome.length === 1 ? comNome[0] : null;
        if (exato && !it.antigo) { usados.add(exato.id); it.acao = "conciliar"; it.alvo = exato.id; itens.push(it); continue; }
        if (mesmo.length > 1) it.cands = mesmo.map((p) => p.id);
        // repasse do Safe2Pay: um crédito pode juntar várias vendas por Pix, com a taxa descontada
        if (m.tipo === "entrada" && /SAFE2PAY/.test(semAc(m.memo)) && cfgI.taxaSafe2Pay) {
          const pix = prevs.filter((p) => p.tipoAqui === "entrada" && p.d.conta === conta && !usados.has(p.id) && Math.abs(diff(p.d.data, m.data)) <= 21).sort((a, b) => a.d.data < b.d.data ? -1 : 1);
          const cs = combinacoes(pix, m.c, cfgI.taxaSafe2Pay);
          if (cs.length === 1 && !it.antigo) { it.acao = "repasse"; it.combo = cs[0].map((p) => p.id); cs[0].forEach((p) => usados.add(p.id)); itens.push(it); continue; }
          if (cs.length > 1) { it.combos = cs.map((c) => c.map((p) => p.id)); it.nota = "Repasse do Safe2Pay com mais de uma combinação de vendas possível."; }
        }
        // repasse da Safe2Pay de um pedido da Betalabs a receber: a taxa real varia (2,81% em 02/12/2026), então aceita
        // de 0 a 4% (ou até R$ 4) abaixo do pedido; só liga sozinho se um único pedido servir
        if (it.acao === "novo" && !it.combos && m.tipo === "entrada" && /SAFE2PAY/.test(semAc(m.memo))) {
          const um = prevs.filter((p) => p.tipoAqui === "entrada" && p.d.fonte === "betalabs-pedido" && !usados.has(p.id) && p.c > m.c && p.c - m.c <= Math.max(Math.round(p.c * 0.04), 400) && pedidoBL(p));
          if (um.length === 1 && !it.antigo) { it.acao = "repasse"; it.combo = [um[0].id]; usados.add(um[0].id); itens.push(it); continue; }
          if (um.length > 1 && !it.cands.length) { it.cands = um.map((p) => p.id); it.nota = "Repasse da Safe2Pay que pode ser mais de um pedido da Betalabs: confira."; }
        }
        if (!it.cands.length) {
          const pert = prevs.filter((p) => p.tipoAqui === m.tipo && !usados.has(p.id) && (Math.abs(diff(p.d.data, m.data)) <= 20 || pedidoBL(p)) && nomeBate(m.memo, p.d) && Math.abs(p.c - m.c) <= Math.max(500, p.c * 0.2));
          if (pert.length) { it.cands = pert.map((p) => p.id); if (!it.nota) it.nota = "Previsto parecido (nome igual, valor ou data diferente): confira."; }
        }
        let r = classificar(R, conta, m.tipo, m.memo);
        // Safe2Pay entrando = Pix pago pela Betalabs (dono, 08/12/2026: pode ser de qualquer assinante; também pedido avulso,
        // ligado acima quando um só pedido a receber serve). Sem pedido que feche, entra como assinatura sem cliente e não liga
        // sozinho a nenhum previsto: se um só previsto combinar, a leitura avisa "Pode ser o mesmo dinheiro" e o dono liga
        // em Recebido > "É este".
        if (!r && m.tipo === "entrada" && /SAFE2PAY/.test(semAc(m.memo))) r = SAFE2PAY_ASSINATURA;
        it.regra = r;
        if (it.cands.length || it.combos) it.acao = it.antigo ? "ignorar" : "revisar";
        else if (r && r.transferencia) it.acao = it.antigo ? "ignorar" : "novo";
        itens.push(it);
      }
      // saldo: o que o painel terá nesta conta depois de gravar, para comparar com o banco
      return { conta, itens, saldoBanco: arq.saldo, ultimo: arq.movs.reduce((a, m) => (m.data > a ? m.data : a), "") };
    }
    if (arq.formato === "fatura") {
      const conta = arq.conta || cfgI.faturaSicredi || "cartao-sicredi";
      if (!arq.venc) return { erro: "Não achei a data de vencimento na planilha da fatura." };
      const prevs = []; for (const [id, d] of docs) if (d.conta === conta && d.tipo !== "transferencia" && d.orcamento == null) prevs.push({ id, d, c: cent(d.valor) });
      const ehParcela = (d, p) => new RegExp("parcela " + p[0] + " de " + p[1] + "\\b", "i").test(d.descricao || "");
      const deArquivo = (d) => (d.chaves || []).some((k) => /^(it|cs)\|/.test(k));
      // Itaú: os cartões dividem as regras de classificação (a regra escrita para o cartão principal vale para o outro), e a
      // planilha cola a cidade no nome da loja e usa "*" ("Ebn *Adobecuritibabr", "Google Google*one 05msao Paulobr"): a regra
      // também é testada com o "*" como espaço e sem exigir fim de palavra depois do nome
      const classItau = (c, tipo, memo) => classificar(R, c, tipo, memo) || classificar({ classificacao: (R.classificacao || []).map((r) => Object.assign({}, r, { padrao: String(r.padrao || "").replace(/\\b(?=\||\)|$)/g, "") })) }, c, tipo, String(memo).replace(/\*/g, " "));
      // lojas que o dono classificou ao mandar o modelo (Adriano, 10/12/2026: "OPenAi é assinatura do GPT, Sansung e Magalu são
      // equipamentos"); valem depois das regras de config/regras, que continuam mandando
      const padraoItau = (tipo, memo) => { if (tipo !== "saida") return null; const M = semAc(memo); for (const r of LOJAS_ITAU) if (r.re.test(M)) return { categoria: r.categoria, contraparte: r.contraparte, descricao: r.descricao }; return null; };
      const regraDe = (tipo, memo) => !arq.itau ? classificar(R, conta, tipo, memo) : classItau(conta, tipo, memo) || (conta !== "cartao-itau" ? classItau("cartao-itau", tipo, memo) : null) || padraoItau(tipo, memo);
      // a mesma compra com mais de uma parcela na mesma fatura (parcelas antecipadas, compra cancelada ou contestada):
      // a fatura já traz tudo o que havia para cobrar, então nada é projetado para os meses seguintes
      const grupo = (m) => [m.tipo, m.dataCompra, semAc(m.memo), m.parcela[1]].join("|");
      const noGrupo = new Map(); for (const m of arq.movs) if (m.parcela) { const g = grupo(m); if (!noGrupo.has(g)) noGrupo.set(g, new Set()); noGrupo.get(g).add(m.parcela[0]); }
      for (const m of arq.movs) {
        const it = { mov: Object.assign({ data: arq.venc }, m), conta, acao: "novo", alvo: null, cands: [], nota: "" };
        if (m.parcela && noGrupo.get(grupo(m)).size > 1) it.semProjecao = true;
        // mesmo tipo sempre: o estorno de uma compra tem o mesmo valor e a mesma data dela, e não é "já lançado"
        const ja = prevs.find((p) => !usados.has(p.id) && p.d.tipo === m.tipo && p.d.data === arq.venc && p.c === m.c && (p.d.dataCompra ? p.d.dataCompra === m.dataCompra : !m.parcela || ehParcela(p.d, m.parcela)));
        if (ja) { usados.add(ja.id); it.acao = "ignorar"; it.alvo = ja.id; it.nota = "Já lançado: " + ja.d.descricao + "."; it.dup = true; itens.push(it); continue; }
        // parcela que o fluxo estimou com o valor da primeira: a fatura traz o valor certo (às vezes centavos diferente)
        const est = m.parcela && prevs.find((p) => !usados.has(p.id) && p.d.status === "previsto" && !deArquivo(p.d) && p.d.data === arq.venc && (p.d.dataCompra ? p.d.dataCompra === m.dataCompra : true) && p.d.tipo === m.tipo && Math.abs(p.c - m.c) <= 100 && ehParcela(p.d, m.parcela));
        if (est) { usados.add(est.id); it.acao = "ajustar"; it.alvo = est.id; it.nota = "Parcela estimada; a fatura traz o valor certo."; itens.push(it); continue; }
        // parcela prevista para um mês seguinte que veio nesta fatura (antecipada): o previsto muda para esta fatura, com o valor dela
        const adi = m.parcela && prevs.find((p) => !usados.has(p.id) && p.d.status === "previsto" && !deArquivo(p.d) && p.d.data > arq.venc && (p.d.dataCompra ? p.d.dataCompra === m.dataCompra : true) && p.d.tipo === m.tipo && Math.abs(p.c - m.c) <= 100 && ehParcela(p.d, m.parcela));
        if (adi) { usados.add(adi.id); it.acao = "ajustar"; it.alvo = adi.id; it.antecipada = true; it.nota = "Parcela prevista para " + adi.d.data.slice(5, 7) + "/" + adi.d.data.slice(0, 4) + " que veio nesta fatura."; itens.push(it); continue; }
        const quase = prevs.filter((p) => !usados.has(p.id) && p.d.tipo === m.tipo && p.d.data === arq.venc && p.c === m.c);
        if (quase.length) { it.cands = quase.map((p) => p.id); it.acao = "revisar"; it.nota = "Mesmo valor nesta fatura, com outra data de compra: confira."; }
        // linhas que acompanham uma compra seguem a classificação dela: o IOF da compra em dólar, o cancelamento e qualquer
        // outro crédito da loja (estorno)
        const iof = /^IOF\s+Internacional\s*-\s*(.+)$/i.exec(m.memo), can = /^Canc(?:elamento)?\s+(?:Parcial\s+)?(?:De\s+Compra|(?:De\s+)?Parcela(?:\s+Sem\s+Juros)?)\s*-\s*(.+)$/i.exec(m.memo);
        if (iof || can) {
          const de = (iof || can)[1], r0 = regraDe("saida", de) || {}, nome = r0.descricao || de.slice(0, 60);
          it.regra = iof ? Object.assign({}, r0, { descricao: "IOF internacional, " + nome }) : { categoria: r0.categoria, contraparte: r0.contraparte, descricao: "Estorno, " + nome };
        } else {
          it.regra = regraDe(m.tipo, m.memo);
          if (!it.regra && arq.itau && m.tipo === "entrada") { const r0 = regraDe("saida", m.memo); if (r0) it.regra = { categoria: r0.categoria, contraparte: r0.contraparte, descricao: "Estorno, " + r0.descricao }; }
        }
        if (it.regra) for (const k of Object.keys(it.regra)) if (it.regra[k] == null || it.regra[k] === "") delete it.regra[k];
        itens.push(it);
      }
      // crédito de contestação ("Credito Prov Contestacao"): é o estorno de um pedido cancelado. Liga ao pedido desta fatura
      // cujo total (parcelas que vieram + as que já foram cobradas antes, pelo valor da parcela) bate com o crédito, e fica na
      // categoria dele (Adriano, 10/12/2026: "foram pedidos cancelados então o estorne deve bater com esses valores")
      if (arq.itau) {
        const ped = new Map();
        for (const it of itens) { const m = it.mov; if (!m.parcela || m.tipo !== "saida" || !it.semProjecao) continue; const g = grupo(m); if (!ped.has(g)) ped.set(g, { soma: 0, n: m.parcela[1], ks: new Set(), c: m.c, regra: it.regra, memo: m.memo }); const x = ped.get(g); x.soma += m.c; x.ks.add(m.parcela[0]); x.c = Math.min(x.c, m.c); if (it.regra) x.regra = it.regra; }
        const livres = [...ped.values()];
        for (const it of itens) {
          if (it.acao !== "novo" || it.mov.tipo !== "entrada" || !/CONTESTACAO/.test(semAc(it.mov.memo))) continue;
          const i = livres.findIndex((x) => { const faltam = x.n - x.ks.size; return Math.abs(x.soma + faltam * x.c - it.mov.c) <= Math.max(100, faltam * 100); });
          if (i < 0) { it.regra = { descricao: "Crédito de contestação (pedido cancelado)" }; continue; }
          const x = livres.splice(i, 1)[0], r0 = x.regra || {}, nome = r0.descricao || x.memo.slice(0, 60);
          it.regra = { descricao: "Estorno (pedido cancelado), " + nome }; if (r0.categoria) it.regra.categoria = r0.categoria; if (r0.contraparte) it.regra.contraparte = r0.contraparte;
          it.nota = "Crédito de contestação que fecha com o pedido " + nome + ".";
        }
      }
      return { conta, itens, venc: arq.venc };
    }
    return { erro: "Formato de arquivo não reconhecido." };
  }

  // ----- documentos a gravar, a partir da proposta e das escolhas do dono -----
  function montar(prop, ctx, arquivo) {
    const { docs, R, agora } = ctx, out = []; // [{id, antes, depois}]
    const ids = new Set(docs.keys());
    const novoId = (data, letra) => { const dia = data.replace(/-/g, ""); for (let i = 1; i < 1000; i++) { const id = dia + "-" + letra + pad(i).padStart(3, "0"); if (!ids.has(id)) { ids.add(id); return id; } } return dia + "-" + letra + Date.now(); };
    const dm = (t) => t.slice(8) + "/" + t.slice(5, 7);
    const forma = (memo) => /PIX/.test(semAc(memo)) ? "pix" : /BOLETO/.test(semAc(memo)) ? "boleto" : /^TED|DOC/.test(semAc(memo)) ? "transferencia" : "";
    const marca = { id: "", arquivo, em: agora };
    const futuras = new Set(); // previstos que já cobrem uma parcela futura de alguma linha desta fatura
    for (const it of prop.itens) {
      const m = it.mov;
      if (it.acao === "ignorar") continue;
      if (it.acao === "conciliar" && it.alvo) {
        const a = docs.get(it.alvo), d = Object.assign({}, a, { status: "realizado", data: m.data, valor: m.c / 100, alteradoEm: agora, extrato: Object.assign({}, marca, { id: m.id || "" }) });
        if (a.data !== m.data) d.obs = ((a.obs ? a.obs + " " : "") + "Conciliado com o extrato em " + dm(m.data) + " (previsto para " + dm(a.data) + ").").trim();
        out.push({ id: it.alvo, antes: a, depois: d });
        // pagamento de fatura: as compras previstas dessa fatura também passam para realizado
        if (a.tipo === "transferencia" && ctx.contas.get(a.contaDestino) && ctx.contas.get(a.contaDestino).tipo === "cartao") {
          for (const [id, x] of docs) if (x.conta === a.contaDestino && x.status === "previsto" && x.data === a.data && x.tipo !== "transferencia") out.push({ id, antes: x, depois: Object.assign({}, x, { status: "realizado", alteradoEm: agora }) });
        }
        continue;
      }
      if (it.acao === "repasse" && it.combo) {
        let bruto = 0;
        for (const id of it.combo) { const a = docs.get(id); bruto += Math.round(a.valor * 100); out.push({ id, antes: a, depois: Object.assign({}, a, { status: "realizado", data: m.data, alteradoEm: agora, obs: ((a.obs ? a.obs + " " : "") + "Recebido em " + dm(m.data) + " pelo repasse do Safe2Pay (" + (m.c / 100).toFixed(2).replace(".", ",") + " creditados).").trim(), extrato: Object.assign({}, marca, { id: m.id || "" }) }) }); }
        const taxa = bruto - m.c;
        if (taxa > 0) { const id = novoId(m.data, "i"); out.push({ id, antes: null, depois: { tipo: "saida", data: m.data, valor: taxa / 100, descricao: "Taxa Safe2Pay do repasse de vendas Pix de " + dm(m.data), categoria: "taxas-pagamento", conta: prop.conta, status: "realizado", forma: "outro", contraparte: "Safe2Pay", obs: "Safe2Pay: repasse de vendas Pix. Diferença entre o bruto das vendas e o valor creditado.", origem: "extrato", criadoEm: agora, extrato: Object.assign({}, marca, { id: (m.id || "") + "-taxa" }) } }); }
        continue;
      }
      if (it.acao === "ajustar" && it.alvo) { // parcela estimada: fica com o valor da fatura (e vem para esta fatura, se era de um mês seguinte)
        const a = docs.get(it.alvo), limpa = (a.obs || "").replace(/ ?Parcela estimada com o valor da (primeira|1ª)(; ajustar quando a fatura mostrar o valor certo)?\./, "");
        const d = Object.assign({}, a, { valor: m.c / 100, alteradoEm: agora, obs: (limpa + " Valor da fatura (" + arquivo + ").").trim() });
        if (it.antecipada) { d.data = m.data; d.obs = (limpa + " Estava prevista para " + dm(a.data) + "/" + a.data.slice(0, 4) + " e veio na fatura de " + dm(m.data) + " (" + arquivo + ").").trim(); if (!d.dataCompra && m.dataCompra) d.dataCompra = m.dataCompra; }
        out.push({ id: it.alvo, antes: a, depois: d });
        continue;
      }
      if (it.acao === "conciliar-com" && it.escolhido) { // revisão confirmada pelo dono
        const a = docs.get(it.escolhido);
        // pedido da Betalabs que chegou menor (taxa da Safe2Pay ou do banco): a venda fica pelo bruto e a diferença vira taxa
        // (só diferença pequena, até 4% ou R$ 4: mais que isso não é taxa, e a entrada fica com o valor creditado)
        const difPed = cent(a.valor) - m.c, taxaPed = a.fonte === "betalabs-pedido" && a.tipo === "entrada" && m.tipo === "entrada" && difPed > 0 && difPed <= Math.max(Math.round(cent(a.valor) * 0.04), 400) ? difPed : 0;
        const d = Object.assign({}, a, { status: "realizado", data: m.data, valor: taxaPed ? a.valor : m.c / 100, alteradoEm: agora, extrato: Object.assign({}, marca, { id: m.id || "" }), obs: ((a.obs ? a.obs + " " : "") + "Conciliado com o extrato em " + dm(m.data) + (taxaPed ? " (creditados " + (m.c / 100).toFixed(2).replace(".", ",") + "; a diferença é taxa)" : cent(a.valor) !== m.c ? " (valor previsto " + String(a.valor).replace(".", ",") + ")" : "") + ".").trim() });
        out.push({ id: it.escolhido, antes: a, depois: d });
        if (taxaPed) out.push({ id: novoId(m.data, "i"), antes: null, depois: { tipo: "saida", data: m.data, valor: taxaPed / 100, descricao: "Taxa do recebimento do " + (a.pedidoBetalabs ? "pedido " + a.pedidoBetalabs + " da Betalabs" : a.descricao || "pedido"), categoria: "taxas-pagamento", conta: prop.conta, status: "realizado", forma: "outro", contraparte: /SAFE2PAY/.test(semAc(m.memo)) ? "Safe2Pay" : "Sicredi", obs: "Diferença entre o valor do pedido e o valor creditado (" + m.memo + ").", origem: "extrato", criadoEm: agora, extrato: Object.assign({}, marca, { id: (m.id || "") + "-taxa" }) } });
        continue;
      }
      // novo lançamento
      const r = it.regra || {}, fat = prop.venc;
      const cat = it.categoria || r.categoria || (m.tipo === "entrada" ? "a-classificar-entrada" : "a-classificar-saida");
      const base = { data: m.data, valor: m.c / 100, conta: prop.conta, origem: "extrato", criadoEm: agora };
      if (r.transferencia && !it.categoria) {
        Object.assign(base, { tipo: "transferencia", descricao: r.descricao || "Transferência", status: "realizado" });
        if (m.tipo === "entrada") { base.conta = r.transferencia; base.contaDestino = prop.conta; } else base.contaDestino = r.transferencia;
      } else Object.assign(base, { tipo: m.tipo, categoria: cat, descricao: r.descricao || m.memo.slice(0, 80), status: fat ? "previsto" : "realizado" });
      const f = fat ? (m.tipo === "saida" ? "cartao-credito" : "outro") : forma(m.memo); if (f) base.forma = f;
      if (r.contraparte) base.contraparte = r.contraparte;
      base.obs = fat ? "Planilha da fatura (" + arquivo + ")" + (m.final ? ", cartão final " + m.final : "") + "." : "Extrato: " + m.memo + ".";
      if (r.obs) base.obs += " " + r.obs;
      if (fat) base.dataCompra = m.dataCompra;
      if (!fat) base.extrato = Object.assign({}, marca, { id: m.id || "" });
      if (r.orcamento && base.tipo !== "transferencia") { const b = budgetDaData(docs, r.orcamento, m.data); if (b) base.orcamentoDe = b; }
      if (m.parcela && m.parcela[1] > 1) base.descricao = (r.descricao || m.memo.slice(0, 60)) + ", parcela " + m.parcela[0] + " de " + m.parcela[1];
      const id = novoId(m.data, fat ? "c" : "i");
      out.push({ id, antes: null, depois: base });
      // parcelas dos meses seguintes, estimadas com o valor desta. Não projeta quando a fatura já traz várias parcelas da mesma
      // compra (semProjecao), nem a parcela que o fluxo já tem: cada previsto existente cobre uma linha só (duas compras iguais
      // no mesmo dia continuam sendo duas)
      if (fat && m.parcela && m.parcela[0] < m.parcela[1] && !it.semProjecao) {
        for (let k = m.parcela[0] + 1; k <= m.parcela[1]; k++) {
          const dk = addM(fat, k - m.parcela[0]), re = new RegExp("parcela " + k + " de " + m.parcela[1] + "\\b", "i");
          const ja = [...docs].find(([xid, x]) => !futuras.has(xid) && x.conta === prop.conta && x.tipo === base.tipo && (
            (re.test(x.descricao || "") && Math.abs(cent(x.valor) - m.c) <= 100 && (x.dataCompra ? x.dataCompra === m.dataCompra : String(x.data).slice(0, 7) === dk.slice(0, 7)))
            || (x.data === dk && x.dataCompra === m.dataCompra && cent(x.valor) === m.c)));
          if (ja) { futuras.add(ja[0]); continue; }
          out.push({ id: novoId(dk, "c"), antes: null, depois: Object.assign({}, base, { data: dk, descricao: (r.descricao || m.memo.slice(0, 60)) + ", parcela " + k + " de " + m.parcela[1], obs: base.obs + " Parcela estimada com o valor da primeira; ajustar quando a fatura mostrar o valor certo.", orcamentoDe: undefined }) });
        }
      }
    }
    for (const o of out) if (o.depois) for (const k of Object.keys(o.depois)) if (o.depois[k] === undefined) delete o.depois[k];
    return out;
  }

  return { ler, propor, montar, classificar };
})();
if (typeof module !== "undefined") module.exports = { ImportarBC };
