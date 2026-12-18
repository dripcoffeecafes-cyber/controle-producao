// ChavesBC: identidade de cada movimento dos arquivos (para o mesmo movimento nunca entrar duas vezes,
// qualquer que seja o período do relatório) e leitores dos formatos que faltavam.
// Cada linha de arquivo vira uma chave estável; cada lançamento guarda em `chaves` as linhas que ele cobre.
// Linha com chave já conhecida = já está no painel: é ignorada na importação.
const ChavesBC = (() => {
  const brData = (t) => { const m = /(\d{2})[\/-](\d{2})[\/-](\d{4})/.exec(String(t || "")); if (m) return m[3] + "-" + m[2] + "-" + m[1]; const i = /(\d{4})-(\d{2})-(\d{2})/.exec(String(t || "")); return i ? i[1] + "-" + i[2] + "-" + i[3] : ""; };
  const valor = (v) => { if (v == null || v === "" || v === "-") return 0; if (typeof v === "number") return Math.round(v * 100); const s = String(v).replace(/R\$|\s/g, ""); const n = s.includes(",") ? parseFloat(s.replace(/\./g, "").replace(",", ".")) : parseFloat(s); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
  const cent = (v) => Math.round(Number(v) * 100);
  const brlM = (c) => (c / 100).toFixed(2).replace(".", ",");
  // data de célula de planilha: texto (dd/mm/aaaa ou aaaa-mm-dd) ou número de série do Excel
  const dataCel = (v) => { if (typeof v === "number" && v > 30000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5).toISOString().slice(0, 10); return brData(v); };
  const idNum = (v) => String(v == null ? "" : v).replace(/\.0+$/, "").trim();

  // ----- leitores novos (recebem as linhas já lidas do xlsx: matriz de células) -----
  // fatura do Itaú (xlsx do app ou do site, aberta, fechada ou paga): cabeçalho "Data | Lançamento | Parcelamento | Valor".
  // Modelo oficial: as faturas de dezembro/2026 (paga) e janeiro/2027 (aberta) dos finais 3521 e 5022 (Adriano, 10/12/2026).
  // `situacao` vem do título ("Fatura Paga - Dezembro/2026"); `finais` = todos os números de cartão das linhas (o físico e os
  // virtuais caem na mesma fatura, e o físico pode ter sido trocado: o Black era 4622 e passou a 5022); `total` = soma das
  // linhas sem os pagamentos (é o valor da fatura; na paga o campo "Valor" do topo pode vir zerado).
  function lerItau(linhas) {
    const hi = linhas.findIndex((l) => (l || []).some((c) => String(c || "").trim() === "Lançamento") && (l || []).some((c) => String(c || "").trim() === "Parcelamento"));
    if (hi < 0) return null;
    const h = linhas[hi].map((c) => String(c || "").trim()), ix = (n) => h.indexOf(n);
    let venc = "", parcial = null, final = "", situacao = "", cartao = "";
    for (const l of linhas.slice(0, hi)) for (let i = 0; i < (l || []).length; i++) {
      const c = String(l[i] == null ? "" : l[i]);
      const st = /^\s*Fatura\s+(Paga|Aberta|Fechada)\b/i.exec(c); if (st) situacao = st[1].toLowerCase();
      if (/final\s*\d{2,4}/i.test(c)) { cartao = c.trim(); final = (/final\s*(\d{2,4})/i.exec(c) || [])[1] || ""; const ds = l.map(dataCel).filter(Boolean); if (ds.length) venc = ds[ds.length - 1]; const nums = l.filter((x) => (typeof x === "number" && !dataCel(x)) || /^\d+[.,]\d{2}$/.test(String(x || ""))); if (nums.length) parcial = valor(nums[0]); }
    }
    const movs = [], finais = new Set(final ? [final] : []), iNum = ix("Número do cartão");
    for (const l of linhas.slice(hi + 1)) {
      const dc = dataCel(l[ix("Data")]); if (!dc) continue;
      const v = valor(l[ix("Valor")]); if (!v) continue;
      const memo = String(l[ix("Lançamento")] || "").replace(/\s+/g, " ").trim(), p = /(\d+)\s*de\s*(\d+)/i.exec(String(l[ix("Parcelamento")] || ""));
      const nc = iNum >= 0 ? (/(\d{4})\s*$/.exec(String(l[iNum] || "")) || [])[1] : ""; if (nc) finais.add(nc);
      movs.push({ dataCompra: dc, memo, parcela: p ? [Number(p[1]), Number(p[2])] : null, c: Math.abs(v), tipo: v > 0 ? "saida" : "entrada", pagamento: /^pagamento/i.test(memo), final: nc || final });
    }
    const total = movs.reduce((s, m) => s + (m.pagamento ? 0 : m.tipo === "saida" ? m.c : -m.c), 0);
    return { formato: "fatura-itau", conta: "cartao-itau", venc, parcial, final, finais: [...finais], cartao, situacao, total, movs };
  }
  // De qual cartão do painel é a fatura do Itaú: pelo final do topo; senão pelo nome do cartão (Black, Visa, Mastercard...);
  // senão pelos números de cartão das linhas. Sem resposta única, devolve "" (a importação para e avisa, em vez de jogar a
  // fatura de um cartão dentro do outro, como aconteceu com o final 5022 em 10/12/2026).
  function contaItau(arq, contas) {
    const semAc = (t) => String(t || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const cs = [...(contas || [])].filter(([id, c]) => c && c.tipo === "cartao" && (/ITAU/.test(semAc(c.banco)) || /^cartao-itau/.test(id)));
    if (!cs.length) return arq.conta || "cartao-itau";
    const fin = (c) => [c.final].concat(c.finais || []).filter(Boolean).map(String);
    let m = cs.filter(([, c]) => fin(c).includes(String(arq.final)));
    if (m.length === 1) return m[0][0];
    const MARCAS = ["BLACK", "INFINITE", "VISA", "MASTERCARD", "PLATINUM", "GOLD", "SIGNATURE"], nome = semAc(arq.cartao);
    const pts = cs.map(([id, c]) => [id, MARCAS.filter((w) => nome.includes(w) && semAc(c.nome).includes(w)).length]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
    if (pts.length && (pts.length === 1 || pts[0][1] > pts[1][1])) return pts[0][0];
    m = cs.filter(([, c]) => fin(c).some((f) => (arq.finais || []).includes(f)));
    if (m.length === 1) return m[0][0];
    return cs.length === 1 ? cs[0][0] : "";
  }
  // extrato de conta do Mercado Pago (xlsx): RELEASE_DATE | TRANSACTION_TYPE | REFERENCE_ID | TRANSACTION_NET_AMOUNT | PARTIAL_BALANCE
  function lerMpConta(linhas) {
    const hi = linhas.findIndex((l) => (l || []).some((c) => String(c || "").trim() === "RELEASE_DATE"));
    if (hi < 0) return null;
    const h = linhas[hi].map((c) => String(c || "").trim()), ix = (n) => h.indexOf(n);
    const r0 = linhas.findIndex((l) => (l || []).some((c) => String(c || "").trim() === "INITIAL_BALANCE")), res = r0 >= 0 ? linhas[r0 + 1] || [] : [];
    const itens = [];
    for (const l of linhas.slice(hi + 1)) {
      const d = brData(l[ix("RELEASE_DATE")]); if (!d) continue;
      itens.push({ data: d, tipo: String(l[ix("TRANSACTION_TYPE")] || "").trim(), id: idNum(l[ix("REFERENCE_ID")]), liquido: valor(l[ix("TRANSACTION_NET_AMOUNT")]), saldo: valor(l[ix("PARTIAL_BALANCE")]) });
    }
    return { formato: "mp-conta", conta: "mercado-pago", saldoInicial: valor(res[0]), saldo: valor(res[3]), itens };
  }
  // resumo da fatura fechada do Cartão Sicredi (CSV): total, encargos, vencimento
  function resumoFaturaSicredi(txt) {
    const pega = (re) => { const m = re.exec(txt); return m ? valor(m[1].replace(/"/g, "")) : null; };
    return { fechada: /Situa[cç][aã]o\s*;\s*Fechada/i.test(txt), total: pega(/\(=\) Total desta fatura \(R\$\)\s*;\s*"?(R\$[^;"]+)/i), encargos: pega(/\(\+\) Encargos \(R\$\)\s*;\s*"?(R\$[^;"]+)/i), venc: brData((/Data de Vencimento\s*;\s*([\d\/]+)/i.exec(txt) || [])[1]) };
  }

  // ----- chave de cada linha -----
  // classes: "mov" (vira ou já virou lançamento), "pagamento" (pagamento da fatura anterior: a transferência vem do extrato do banco),
  // "liquidacao" (acerto interno da Pagar.me: os recebíveis já contam), "info" (não mexe em nada).
  // Pagar.me, recebíveis: pg|transação|C ou E|n. Na planilha, n = ordem da linha na transação; o coletor (API) traz o número
  // da parcela, que vale como n (é a mesma ordem quando a planilha tem a transação inteira, e não muda se a janela de datas corta parcelas).
  function chavePg() {
    const occ = new Map(), usadas = new Set();
    return (r) => {
      const b = ["pg", idNum(r.transacao), /estorno/i.test(r.tipo) ? "E" : "C"].join("|"), i = (occ.get(b) || 0) + 1; occ.set(b, i);
      const p = Number(r.parcela); let k = b + "|" + (p > 0 ? p : i);
      if (usadas.has(k)) { let j = 2; while (usadas.has(k + "." + j)) j++; k = k + "." + j; }
      usadas.add(k); return k;
    };
  }
  function chavesDe(arq) {
    const out = [], occ = new Map(), n = (k) => { const i = (occ.get(k) || 0) + 1; occ.set(k, i); return k + "|" + i; };
    const f = arq.formato;
    if (f === "ofx") for (const m of arq.movs) out.push({ k: "ofx|" + m.id, classe: "mov", row: m });
    else if (f === "fatura" || f === "fatura-itau") {
      const pre = f === "fatura" ? "cs" : "it";
      for (const m of arq.movs) {
        const pag = m.pagamento || /^pagamento\b/i.test(m.memo || "");
        const base = [pre, pag ? "pag" : "c", m.dataCompra, m.parcela ? m.parcela.join("/") : "-", m.tipo === "entrada" ? -m.c : m.c].join("|");
        out.push({ k: n(base), classe: pag ? "pagamento" : "mov", row: m });
      }
    } else if (f === "pagarme-recebiveis") { const c = chavePg(); for (const it of arq.itens) out.push({ k: c(it), classe: "mov", row: it }); }
    else if (f === "pagarme-movimentacoes") for (const it of arq.itens) out.push({ k: "pgm|" + idNum(it.id), classe: /liquida/i.test(it.tipo) ? "liquidacao" : "mov", row: it });
    else if (f === "mp-liberacao") for (const it of arq.itens) out.push({ k: "mpl|" + idNum(it.pagamentoId), classe: "mov", row: it });
    else if (f === "mp-conta") for (const it of arq.itens) out.push({ k: "mpl|" + idNum(it.id), classe: "mov", row: it });
    else if (f === "mp-vendas") for (const it of arq.itens) out.push({ k: "mpv|" + idNum(it.pagamentoId || it.operacao), classe: "mov", row: it });
    return out;
  }

  // chaves que o banco já conhece: campo `chaves` de cada lançamento e, no OFX, o `extrato.id` (FITID; "a+b" e sufixos "-taxa", "-estoque")
  // `legado` = documento config/chaves ({lancamentos: {id: [chaves]}}): carimbo das importações feitas antes de existir o campo `chaves`
  function conhecidas(docs, legado) {
    const mapa = new Map();
    for (const [id, ks] of Object.entries((legado && legado.lancamentos) || {})) for (const k of ks) if (!mapa.has(k)) mapa.set(k, id);
    for (const [id, d] of docs) {
      if (!d) continue;
      for (const k of d.chaves || []) if (!mapa.has(k)) mapa.set(k, id);
      const e = d.extrato && d.extrato.id;
      if (e && /^\d{8,}/.test(String(e))) for (const p of String(e).split("+")) { const k = "ofx|" + p.replace(/-[a-z]+$/, ""); if (!mapa.has(k)) mapa.set(k, id); }
    }
    return mapa;
  }

  // separa as linhas do arquivo em já conhecidas e novas; devolve o arquivo só com as novas (para o importador antigo propor)
  function filtrar(arq, docs, legado) {
    const con = conhecidas(docs, legado), ks = chavesDe(arq), novas = [], vistas = [], fora = [];
    for (const x of ks) { if (x.classe !== "mov") fora.push(x); else if (con.has(x.k)) vistas.push(Object.assign({ id: con.get(x.k) }, x)); else novas.push(x); }
    const resto = Object.assign({}, arq); const campo = arq.movs ? "movs" : "itens"; const set = new Set(novas.map((x) => x.row));
    resto[campo] = (arq[campo] || []).filter((r) => set.has(r));
    return { lidas: ks.length, jaExistiam: vistas.length, novas, vistas, fora, resto };
  }

  // ----- carimbo: liga as linhas de um arquivo já importado à mão aos lançamentos que as cobrem -----
  function carimbar(arq, docs, legado) {
    const con = conhecidas(docs, legado), ks = chavesDe(arq), add = new Map(), sem = [];
    const poe = (id, k) => { if (!add.has(id)) add.set(id, []); add.get(id).push(k); con.set(k, id); };
    const usados = new Set();
    const lista = (conta) => [...docs].filter(([, d]) => d && (d.conta === conta || d.contaDestino === conta));
    const tem = (d, s) => !!s && (((d.extrato && d.extrato.id) || "").includes(s) || (d.obs || "").includes(s) || (d.descricao || "").includes(s));
    const pend = [];
    for (const x of ks) {
      if (x.classe !== "mov" || con.has(x.k)) continue;
      const r = x.row, f = arq.formato; let alvo = null;
      if (f === "fatura" || f === "fatura-itau") {
        const conta = arq.conta || "cartao-sicredi";
        const c = lista(conta).filter(([id, d]) => !usados.has(id) && d.tipo === r.tipo && d.dataCompra === r.dataCompra && cent(d.valor) === r.c && (!r.parcela || new RegExp("parcela " + r.parcela[0] + " de " + r.parcela[1] + "\\b").test(d.descricao || "")) && (!arq.venc || !d.data || Math.abs(new Date(d.data) - new Date(arq.venc)) < 12 * 864e5));
        // lançamento antigo sem dataCompra: vale parcela + valor + vencimento
        const c2 = c.length || !r.parcela ? c : lista(conta).filter(([id, d]) => !usados.has(id) && !d.dataCompra && d.tipo === r.tipo && cent(d.valor) === r.c && new RegExp("parcela " + r.parcela[0] + " de " + r.parcela[1] + "\\b").test(d.descricao || "") && (!arq.venc || Math.abs(new Date(d.data) - new Date(arq.venc)) < 12 * 864e5));
        if (c2.length) { alvo = c2[0][0]; usados.add(alvo); } else pend.push(x);
      } else if (f === "pagarme-recebiveis") {
        const tx = idNum(r.transacao), est = /estorno/i.test(r.tipo), dia = lista("pagarme").filter(([, d]) => d.conta === "pagarme" && d.data === r.pagamento && d.tipo !== "transferencia");
        let c = dia.filter(([, d]) => tem(d, tx) && (est ? d.tipo === "saida" : d.tipo === "entrada"));
        if (!c.length) c = dia.filter(([, d]) => tem(d, tx));
        const ddmm = (r.criacao || "").slice(8, 10) + "/" + (r.criacao || "").slice(5, 7);
        if (!c.length && !est) c = dia.filter(([, d]) => d.tipo === "entrada" && cent(d.valor) === r.bruto && !/lote/i.test(d.descricao || "") && (d.descricao || "").includes(ddmm));
        if (!c.length) c = dia.filter(([, d]) => d.tipo === "entrada" && /lote|cobran[cç]a de 0?5\/|\(\d+ assinantes\)|\(\d+ vendas/i.test(d.descricao || ""));
        if (!c.length && r.pagamento < "2026-11-01") c = dia.filter(([, d]) => d.tipo === "entrada");
        if (c.length) alvo = c[0][0];
      } else if (f === "pagarme-movimentacoes") {
        const c = lista("pagarme").filter(([, d]) => tem(d, idNum(r.id)));
        if (c.length) alvo = c[0][0];
        else if (/^transfer/i.test(r.tipo)) {
          // saque já lançado (pelo extrato do banco ou à mão) com o mesmo valor: liga, mas nunca a um lançamento que já é de
          // outra operação da Pagar.me, e cada lançamento a um saque só (dois saques de mesmo valor em dias próximos)
          const rid = idNum(r.id), deOutra = (d) => { const e = String((d.extrato && d.extrato.id) || ""); return (e.indexOf("pagarme-") === 0 && e !== "pagarme-" + rid) || (d.chaves || []).some((k) => k.indexOf("pgm|") === 0 && k !== "pgm|" + rid && k !== "pgm|" + rid + "-tarifa"); };
          const t = lista("pagarme").filter(([id, d]) => !usados.has(id) && !deOutra(d) && d.tipo === "transferencia" && d.conta === "pagarme" && cent(d.valor) === Math.abs(r.saida) && Math.abs(new Date(d.data) - new Date(r.data)) <= 3 * 864e5);
          if (t.length) { alvo = t[0][0]; usados.add(alvo); }
        }
      } else if (f === "mp-liberacao" || f === "mp-conta" || f === "mp-vendas") {
        const curto = (v) => (v.length >= 6 ? v : ""), pid = curto(idNum(r.pagamentoId || r.id)), op = curto(idNum(r.operacao || "")); // número curto bateria por acaso dentro de outro id
        let c = lista("mercado-pago").filter(([, d]) => d.tipo === "entrada" && (tem(d, pid) || tem(d, op)));
        if (!c.length) c = lista("mercado-pago").filter(([, d]) => tem(d, pid) || tem(d, op));
        const liq = r.liquido != null ? r.liquido : r.bruto, dt = r.liberacao || r.data || "";
        if (!c.length && liq < 0) c = lista("mercado-pago").filter(([, d]) => (d.tipo === "transferencia" && d.conta === "mercado-pago" || d.tipo === "saida") && cent(d.valor) === Math.abs(liq) && d.data === dt);
        if (c.length) alvo = c[0][0];
      }
      if (alvo) poe(alvo, x.k); else if (!(f === "fatura" || f === "fatura-itau")) sem.push(x);
    }
    // cartão: duas linhas do mesmo dia que somam um lançamento (compra em dólar + IOF)
    for (let i = 0; i < pend.length; i++) {
      const a = pend[i]; if (!a) continue; let ok = false;
      for (let j = i + 1; j < pend.length && !ok; j++) {
        const b = pend[j]; if (!b || b.row.dataCompra !== a.row.dataCompra) continue;
        const c = lista(arq.conta || "cartao-sicredi").filter(([id, d]) => !usados.has(id) && d.dataCompra === a.row.dataCompra && cent(d.valor) === a.row.c + b.row.c);
        if (c.length) { usados.add(c[0][0]); poe(c[0][0], a.k); poe(c[0][0], b.k); pend[j] = null; ok = true; }
      }
      if (!ok) sem.push(a);
    }
    return { add, sem, lidas: ks.length };
  }


  // ----- extrato de conta do Mercado Pago: só o que não vem pelos relatórios de vendas e de liberação -----
  const dif = (a, b) => Math.round((new Date(a + "T12:00:00") - new Date(b + "T12:00:00")) / 864e5);
  const dm = (t) => t.slice(8) + "/" + t.slice(5, 7);
  function proporConta(arq, ctx) {
    const { docs, classificar } = ctx, itens = [], usados = new Set(ctx.ligados || []); // ligados: lançamentos que já têm linha do Mercado Pago
    const dev = ctx.devolvidas || null; // venda devolvida ou cancelada (acertarMP): as linhas dela são a devolução, não venda nem A classificar
    for (const r of arq.itens) {
      const it = { mov: r, conta: arq.conta, acao: "revisar", nota: "", alvo: null };
      const dv = dev && r.liquido ? devolvidaDe(dev, r.id) : null;
      if (dv) { it.acao = "novo"; it.devolvida = dv; itens.push(it); continue; }
      if (r.liquido < 0) {
        const c = Math.abs(r.liquido);
        const t = [...docs].find(([id, d]) => !usados.has(id) && d.tipo === "transferencia" && d.conta === arq.conta && cent(d.valor) === c && Math.abs(dif(d.data, r.data)) <= 3 && !(d.chaves || []).some((k) => k.startsWith("mpl|")));
        const s = [...docs].find(([id, d]) => !usados.has(id) && d.tipo === "saida" && d.conta === arq.conta && cent(d.valor) === c && Math.abs(dif(d.data, r.data)) <= 3 && !(d.chaves || []).some((k) => k.startsWith("mpl|")));
        if (t || s) { const a = t || s; usados.add(a[0]); it.acao = "ligar"; it.alvo = a[0]; it.nota = "Já lançado: " + a[1].descricao + "."; }
        else if (/transfer|pix enviad|retirada|saque/i.test(r.tipo)) { it.acao = "novo"; it.transferencia = true; }
        else { it.acao = "novo"; it.regra = (classificar ? classificar("saida", r.tipo) : null) || (/^Tarifa/i.test(r.tipo) ? { categoria: "taxas-pagamento", descricao: r.tipo.replace(/ \([^)]*\)$/, "") + " do Mercado Pago", contraparte: "Mercado Pago" } : /^Frete/i.test(r.tipo) ? { categoria: "fretes", descricao: "Frete cobrado pelo Mercado Livre", contraparte: "Mercado Livre" } : null); if (!it.regra) it.nota = "Saída do Mercado Pago sem regra de categoria: ficou em A classificar."; }
      } else if (r.liquido > 0) it.nota = "Entrada no extrato de conta que não está no painel: se for liberação de venda, falta o relatório de conciliação por liberação deste período.";
      else { it.acao = "ignorar"; }
      itens.push(it);
    }
    return { conta: arq.conta, itens, saldoArquivo: arq.saldo };
  }
  function montarConta(prop, ctx, arquivo) {
    const { docs, agora, hoje } = ctx, out = [], ids = new Set(docs.keys());
    const novoId = (data) => { const dia = data.replace(/-/g, ""); for (let i = 1; i < 100; i++) { const id = dia + "-mp" + String(i).padStart(2, "0"); if (!ids.has(id)) { ids.add(id); return id; } } return dia + "-mp" + Date.now(); };
    for (const it of prop.itens) {
      const r = it.mov, k = "mpl|" + idNum(r.id);
      if (it.acao === "ligar") { const a = docs.get(it.alvo); out.push({ id: it.alvo, antes: a, depois: Object.assign({}, a, { chaves: (a.chaves || []).concat([k]), alteradoEm: agora }) }); continue; }
      if (it.acao !== "novo") continue;
      const base = { data: r.data, valor: Math.abs(r.liquido) / 100, conta: prop.conta, status: r.data <= hoje ? "realizado" : "previsto", forma: "outro", origem: "extrato", criadoEm: agora, chaves: [k], extrato: { arquivo, em: agora, id: idNum(r.id) }, obs: "Extrato de conta do Mercado Pago (" + arquivo + "): " + r.tipo + "." };
      if (it.devolvida) {
        const dv = it.devolvida, sai = r.liquido < 0;
        Object.assign(base, { tipo: sai ? "saida" : "entrada", categoria: "devolucoes", contraparte: "Mercado Livre", descricao: "Venda devolvida (" + dv.rotulo + "): " + (sai ? "saída" : "entrada") + " de " + r.tipo.replace(/ \([^)]*\)$/, "").toLowerCase() });
        if (dv.foraDoSaldo) { base.pulado = true; base.obs += " A venda foi devolvida antes de o dinheiro ficar livre: o que entrou e saiu no Mercado Pago se anula, então fica fora do saldo e da DRE."; }
      } else if (it.transferencia) Object.assign(base, { tipo: "transferencia", contaDestino: "sicredi", forma: "pix", descricao: "Transferência do Mercado Pago para o Sicredi (Pix)" });
      else { const g = it.regra || {}; Object.assign(base, { tipo: "saida", categoria: g.categoria || "a-classificar-saida", descricao: g.descricao || r.tipo.slice(0, 80) }); if (g.contraparte) base.contraparte = g.contraparte; }
      out.push({ id: novoId(r.data), antes: null, depois: base });
    }
    return out;
  }

  // ----- Mercado Pago: venda devolvida ou cancelada, e venda que muda de dia dentro de um previsto agrupado -----
  // Adriano, 16/12/2026: "Precisamos achar a diferença da conta do mercado livre". A venda de 13/12 (R$ 179,55) teve reclamação e
  // foi devolvida: o Mercado Pago liberou R$ 123,69, reteve, devolveu a tarifa de R$ 55,86 e reteve de novo (soma zero). O fluxo
  // lançou só as duas retenções (saídas, em A classificar) e deixou a venda no a liberar: R$ 179,55 a menos no saldo e R$ 123,69
  // a mais no a liberar. Agora, a cada leitura do coletor, antes da conciliação:
  //  - venda devolvida/cancelada sai do previsto (sozinha no previsto: ele e a tarifa viram `pulado`; com outras: diminuem);
  //  - as linhas do extrato dessa venda viram "Venda devolvida", categoria Devoluções. Se a venda nunca entrou no saldo e as
  //    linhas somam zero, ficam `pulado` (fora do saldo e da DRE, com as chaves); se a venda já tinha entrado, a saída é real;
  //  - previsto que junta vendas que o Mercado Pago passou a liberar em dias diferentes é separado: cada dia fica com as suas
  //    (até 16/12 o grupo esperava o último dia, e o saldo ficava abaixo do Mercado Pago entre um dia e o outro).
  const mplIds = (d) => (d.chaves || []).filter((k) => /^mpl\|\d+$/.test(k)).map((k) => k.slice(4));
  const devolvidaDe = (dev, id) => { const s = idNum(id); for (const [pid, v] of dev) if (s === pid || s.indexOf(pid + "-") === 0) return v; return null; };
  function acertarMP(d, docs, ctx) {
    const { hoje, agora } = ctx, out = [], devolvidas = new Map();
    const poe = (id, depois) => { out.push({ id, antes: docs.get(id), depois }); docs.set(id, depois); };
    const daConta = () => [...docs].filter(([, x]) => x && x.conta === "mercado-pago" && x.pulado !== true);
    const nota = (x, t) => ((x.obs ? x.obs + " " : "") + t).trim();
    const exSem = (e, pid) => { const m = /^(mp-\d{4}-\d{2}-\d{2}-)(.+)$/.exec(String(e || "")); return m ? m[1] + m[2].split("+").filter((x) => x !== pid).join("+") : e; };
    const par = (id, a) => daConta().find(([tid, t]) => tid !== id && t.status === "previsto" && t.tipo === "saida" && t.categoria === "taxas-pagamento" && t.data === a.data
      && ((a.extrato && a.extrato.id && t.extrato && (t.extrato.id === a.extrato.id || t.extrato.id === a.extrato.id + "-taxa")) || tid === id.replace(/-mpvd$/, "-mptx") || tid === id.replace(/-mpv(\d)$/, "-mpt$1")));
    // tira a venda pid (bruto e tarifa em centavos; tarifa null = proporcional) do previsto id
    function tirar(id, pid, bruto, tarifa, motivo) {
      const a = docs.get(id), t = par(id, a), ids = mplIds(a), curto = "…" + pid.slice(-4);
      if (ids.length <= 1 || cent(a.valor) <= bruto) {
        poe(id, Object.assign({}, a, { pulado: true, alteradoEm: agora, obs: nota(a, motivo + " Saiu do a liberar.") }));
        if (t) poe(t[0], Object.assign({}, t[1], { pulado: true, alteradoEm: agora, obs: nota(t[1], motivo + " A tarifa saiu junto.") }));
        return;
      }
      const resto = ids.filter((x) => x !== pid), tx = tarifa != null ? tarifa : t ? Math.round(cent(t[1].valor) * bruto / cent(a.valor)) : 0;
      const obs = String(a.obs || "").replace(new RegExp(pid + " venda \\d{2}/\\d{2} R\\$ [\\d.,]+(; )?"), "").split(pid).join(curto);
      const ex = a.extrato ? Object.assign({}, a.extrato, { id: exSem(a.extrato.id, pid) }) : a.extrato;
      poe(id, Object.assign({}, a, { valor: (cent(a.valor) - bruto) / 100, chaves: (a.chaves || []).filter((k) => k !== "mpl|" + pid), descricao: String(a.descricao || "").replace(/\(\d+\)$/, "(" + resto.length + ")"), extrato: ex, alteradoEm: agora, obs: (obs + " " + motivo + " Saiu deste previsto (R$ " + brlM(bruto) + ").").trim() }));
      if (t) poe(t[0], Object.assign({}, t[1], { valor: Math.max(0, cent(t[1].valor) - tx) / 100, extrato: t[1].extrato ? Object.assign({}, t[1].extrato, { id: exSem(t[1].extrato.id, pid) }) : t[1].extrato, alteradoEm: agora, obs: nota(t[1], "Tarifa da venda " + curto + " (R$ " + brlM(tx) + ") saiu: " + motivo) }));
    }
    const linhas = (d.extrato && d.extrato.itens) || [];
    for (const c of d.canceladas || []) {
      const pid = idNum(c.pagamentoId); if (pid.length < 6) continue;
      const comVenda = daConta().filter(([, x]) => x.tipo === "entrada" && (mplIds(x).includes(pid) || String((x.extrato && x.extrato.id) || "").split(/[-+]/).includes(pid)));
      const realizada = comVenda.some(([, x]) => x.status === "realizado");
      const soma = linhas.filter((l) => { const s = idNum(l.id); return s === pid || s.indexOf(pid + "-") === 0; }).reduce((s, l) => s + (l.liquido || 0), 0);
      const rotulo = (c.status === "refunded" ? "devolvida" : c.status === "charged_back" ? "contestada" : "cancelada") + " no Mercado Pago, venda …" + pid.slice(-4) + " de " + dm(c.dataVenda || "");
      const v = { realizada, foraDoSaldo: !realizada && soma === 0, rotulo };
      devolvidas.set(pid, v);
      const motivo = "Venda …" + pid.slice(-4) + " de " + dm(c.dataVenda || "") + " " + (c.status === "refunded" ? "devolvida ao comprador" : c.status === "charged_back" ? "contestada" : "cancelada") + " (Mercado Pago).";
      for (const [id, x] of comVenda) if (x.status === "previsto") tirar(id, pid, c.bruto || 0, null, motivo);
      // linhas desta venda lançadas antes desta regra (a retenção da reclamação caía em A classificar)
      for (const [id, x] of daConta()) {
        if (x.status !== "realizado" || x.origem !== "extrato" || x.tipo === "transferencia") continue;
        const ks = (x.chaves || []).filter((k) => k.indexOf("mpl|") === 0);
        if (!ks.length || !ks.every((k) => k.slice(4).indexOf(pid + "-") === 0)) continue;
        if (!v.foraDoSaldo && !/^a-classificar/.test(x.categoria || "")) continue;
        const n = Object.assign({}, x, { categoria: "devolucoes", contraparte: "Mercado Livre", descricao: "Venda devolvida (" + rotulo + "): " + (x.tipo === "saida" ? "saída" : "entrada") + " de " + String(x.descricao || "").replace(/ \([^)]*\)$/, "").toLowerCase(), alteradoEm: agora });
        if (v.foraDoSaldo) { n.pulado = true; n.obs = nota(x, "A venda foi devolvida antes de o dinheiro ficar livre: o que entrou e saiu no Mercado Pago se anula, então fica fora do saldo e da DRE."); }
        poe(id, n);
      }
    }
    // previsto com vendas que agora liberam em dias diferentes: fica com as do último dia; as outras viram lançamento do seu dia
    const rows = new Map(); for (const r of d.liberacoes || []) if (r.liberado || r.liberacao > hoje) rows.set(idNum(r.pagamentoId), r);
    for (const [id, a] of daConta()) {
      if (a.status !== "previsto" || a.tipo !== "entrada" || a.orcamento != null) continue;
      const ids = mplIds(a); if (ids.length < 2) continue;
      const rs = ids.map((x) => rows.get(x)); if (rs.some((r) => !r) || rs.reduce((s, r) => s + (r.bruto || 0), 0) !== cent(a.valor)) continue;
      const ult = rs.reduce((m, r) => (r.liberacao > m ? r.liberacao : m), "");
      for (const r of rs) if (r.liberacao !== ult) tirar(id, idNum(r.pagamentoId), r.bruto || 0, r.tarifas || 0, "A venda …" + idNum(r.pagamentoId).slice(-4) + " passou a liberar em " + dm(r.liberacao) + " (Mercado Pago) e virou lançamento do seu dia.");
    }
    return { itens: out, devolvidas };
  }

  // ----- Pagar.me, extrato de recebíveis: lançamentos das linhas novas, com as regras do dono -----
  // valor de tabela = assinatura (criada no dia 5 = lote do mês, ligado ao orçamento; outro dia = adesão);
  // tabela + frete quebrado = adesão com frete (vai para a lista de análise); o resto = venda B2B, sem cliente;
  // cobrança e estorno que se anulam = só a taxa que sobra; estorno parcial = devolução.
  // Antes de tudo isso vale Vendas (ctx.vendas = pagarmePorTransacao, em vendas-modelo.js): assinatura só vem da Betalabs.
  // A transação que Vendas dá fora do Clube é venda, nunca assinatura: pedido da Betalabs fora do Clube (Adriano, 15/12/2026)
  // e pagamento por link criado direto na Pagar.me, sem pedido nem assinatura na Betalabs (Adriano, 18/12/2026).
  // A regra do valor só separa lote, adesão e cobrança refeita do que Vendas dá como Clube, ou da transação que Vendas ainda não conhece.
  function proporPagarme(novo, inteiro, ctx) {
    const { docs, hoje, agora, precos, arquivo } = ctx, vendas = ctx.vendas || null, out = [], analisar = [], ids = new Set(docs.keys());
    const pId = (data) => { const dia = data.replace(/-/g, ""); for (let i = 1; i < 1000; i++) { const id = dia + "-p" + String(i).padStart(3, "0"); if (!ids.has(id)) { ids.add(id); return id; } } return dia + "-p" + Date.now(); };
    const brl = (c) => (c / 100).toFixed(2).replace(".", ",");
    const tabela = new Map(); for (const [pl, v] of Object.entries(precos || {})) if (!tabela.has(cent(v))) tabela.set(cent(v), pl);
    const orc = (suf, ym) => { for (const [id, d] of docs) if (id.endsWith("-" + suf) && String(d.data || "").slice(0, 7) === ym && d.orcamento != null) return id; return ""; };
    const ehEst = (r) => /estorno/i.test(r.tipo), tx = (r) => idNum(r.transacao);
    const chave = new Map(), cPg = chavePg(); for (const r of inteiro.itens) chave.set(r, cPg(r));
    const novas = new Set(novo.itens), porTx = new Map(); for (const r of inteiro.itens) { if (!porTx.has(tx(r))) porTx.set(tx(r), []); porTx.get(tx(r)).push(r); }
    const base = (data, extra) => Object.assign({ data, conta: "pagarme", status: data <= hoje ? "realizado" : "previsto", origem: "extrato", criadoEm: agora }, extra);
    const marca = (id) => ({ arquivo, em: agora, id });
    const fora = new Set(); // linhas que não entram nos grupos do dia
    const taxas = new Map(); function taxaDia(d, c) { taxas.set(d, (taxas.get(d) || 0) + c); }
    for (const [t, rs] of porTx) {
      const est = rs.filter(ehEst); if (!est.length || !rs.some((r) => novas.has(r))) continue;
      const bruto = rs.reduce((s, r) => s + r.bruto, 0), liq = rs.reduce((s, r) => s + r.liquido, 0), cob = rs.filter((r) => !ehEst(r));
      if (bruto === 0 && rs.every((r) => novas.has(r))) { // par que se anula: sobra a taxa
        rs.forEach((r) => fora.add(r));
        const data = rs.reduce((a, r) => (r.pagamento > a ? r.pagamento : a), "");
        if (liq < 0) out.push({ id: pId(data), antes: null, depois: base(data, { tipo: "saida", categoria: "taxas-pagamento", contraparte: "Pagar.me", forma: "outro", valor: -liq / 100, descricao: "Taxa de cobrança estornada (R$ " + brl(cob.reduce((s, r) => s + r.bruto, 0)) + " de " + dm(cob[0] ? cob[0].criacao : data) + ")", obs: "Transação " + t + ": cobrança e estorno se anulam, mas a Pagar.me fica com a taxa (" + arquivo + ").", chaves: rs.map((r) => chave.get(r)), extrato: marca("pagarme-" + t) }) });
        continue;
      }
      for (const r of est) { // estorno parcial, ou estorno de cobrança que já estava no painel: devolução
        if (!novas.has(r)) continue; fora.add(r);
        out.push({ id: pId(r.pagamento), antes: null, depois: base(r.pagamento, { tipo: "saida", categoria: "devolucoes", forma: "cartao-credito", valor: -r.bruto / 100, descricao: (bruto === 0 ? "Estorno de cobrança" : "Estorno parcial de cobrança") + " (R$ " + brl(-r.bruto) + " de R$ " + brl(cob.reduce((s, x) => s + x.bruto, 0)) + ")", obs: "Extrato de recebíveis da Pagar.me (" + arquivo + "): transação " + t + ", estorno em " + dm(r.criacao || r.pagamento) + ".", chaves: [chave.get(r)], extrato: marca("pagarme-" + t + "-estorno") }) });
        if (r.taxa) taxaDia(r.pagamento, r.taxa);
      }
    }
    // cobranças novas, por dia de pagamento e por transação
    const dias = new Map();
    for (const r of novo.itens) { if (fora.has(r) || ehEst(r)) continue; const k = r.pagamento + "|" + tx(r); const g = dias.get(k) || { data: r.pagamento, t: tx(r), bruto: 0, n: 0, criacao: r.criacao, metodo: r.metodo, rows: [] }; g.bruto += r.bruto; g.n++; g.rows.push(r); dias.set(k, g); taxaDia(r.pagamento, r.taxa); }
    const lotes = new Map(), boletos = new Map(), ligados = new Set();
    for (const g of [...dias.values()].sort((a, b) => (a.data + a.t < b.data + b.t ? -1 : 1))) {
      const ks = g.rows.map((r) => chave.get(r)), comp = g.criacao && g.criacao.slice(0, 7) !== g.data.slice(0, 7) ? g.criacao.slice(0, 7) : null;
      if (g.metodo === "boleto") {
        // boleto de pedido da Betalabs a receber (não de assinatura): liga ao previsto do pedido, pela transação ou, sem ela,
        // por um único previsto de mesmo valor; a taxa fica no lançamento de taxas do dia
        const abertos = [...docs].filter(([id, d]) => d && !ligados.has(id) && d.fonte === "betalabs-pedido" && d.conta === "pagarme" && d.forma === "boleto" && d.status === "previsto" && d.tipo === "entrada");
        const pTx = abertos.filter(([, d]) => d.transacao && idNum(d.transacao) === g.t), pV = abertos.filter(([, d]) => !d.transacao && cent(d.valor) === g.bruto);
        const alvo = pTx.length === 1 ? pTx[0] : pV.length === 1 ? pV[0] : null;
        if (alvo) {
          const [pid, pd] = alvo; ligados.add(pid);
          out.push({ id: pid, antes: pd, depois: Object.assign({}, pd, { data: g.data, status: g.data <= hoje ? "realizado" : "previsto", valor: g.bruto / 100, chaves: (pd.chaves || []).concat(ks), extrato: marca("pagarme-" + g.t),
            obs: (pd.obs ? pd.obs + " " : "") + "Boleto liquidado na Pagar.me (transação " + g.t + ", " + arquivo + "), liberado em " + dm(g.data) + ". Valor bruto; taxa no lançamento de taxas do dia.", alteradoEm: agora }) });
          continue;
        }
        if (pTx.length + pV.length > 1) analisar.push("Pagar.me " + dm(g.data) + ": boleto de R$ " + brl(g.bruto) + " (transação " + g.t + ") pode ser mais de um pedido da Betalabs a receber; lançado como assinatura por boleto. Se for um pedido, ligue em Recebido > \"É este\".");
        const b = boletos.get(g.data) || { c: 0, n: 0, ks: [], ts: [], cri: g.criacao }; b.c += g.bruto; b.n++; b.ks.push(...ks); b.ts.push(g.t); boletos.set(g.data, b); continue; }
      const vd = vendaLoja(vendas, g.t), plano = vd ? null : tabela.get(g.bruto); // vd = venda fora do Clube
      if (plano && (g.criacao || "").slice(8) === "05") { const l = lotes.get(g.data) || { c: 0, n: 0, ks: [], cri: g.criacao }; l.c += g.bruto; l.n++; l.ks.push(...ks); lotes.set(g.data, l); continue; }
      let e;
      if (vd) e = comoVenda(vd, g.metodo, clienteDe(g.rows), g.criacao, g.n);
      else if (plano) e = { categoria: "assinaturas", descricao: "Assinatura no cartão (" + plano + "), cobrança de " + dm(g.criacao) + ", a liberar na Pagar.me em " + dm(g.data), obs: "Valor de tabela fora do lote do dia 5: adesão ou cobrança refeita. Não liga ao orçamento do mês." };
      else {
        const frete = [...tabela].map(([c, pl]) => [g.bruto - c, pl]).filter(([d]) => d >= 1000 && d <= 4500 && d % 100 !== 0).sort((a, b) => a[0] - b[0])[0];
        if (frete) { e = { categoria: "assinaturas", descricao: "Assinatura nova no cartão (" + frete[1] + "), adesão em " + dm(g.criacao) + ", com frete de R$ " + brl(frete[0]), obs: "Valor = tabela + frete: tratado como adesão de assinante. Conferir com o relatório de assinantes." }; analisar.push("Pagar.me " + dm(g.data) + ": R$ " + brl(g.bruto) + " lançado como adesão (" + frete[1] + " + frete R$ " + brl(frete[0]) + "); conferir se não é venda B2B. Transação " + g.t + "."); }
        else { const cli = clienteDe(g.rows); e = { categoria: "vendas-b2b", descricao: "Venda B2B no cartão (Pagar.me)" + (cli ? ": " + cli : "") + ", cobrança de " + dm(g.criacao) + (g.n > 1 ? " em " + g.n + "x" : ""), obs: "Valor fora da tabela de assinaturas: venda B2B (regra do dono, 19/11/2026). " + (cli ? "Cliente pelo pedido da Pagar.me." : "O pedido da Pagar.me não trouxe o cliente.") }; if (cli) e.contraparte = cli; }
      }
      const d = base(g.data, Object.assign({ tipo: "entrada", forma: g.metodo === "pix" ? "pix" : "cartao-credito", valor: g.bruto / 100, chaves: ks, extrato: marca("pagarme-" + g.t) }, e)); d.obs += " Transação " + g.t + " (" + arquivo + "). Valor bruto; taxas em lançamento próprio."; if (comp) d.competencia = comp;
      out.push({ id: pId(g.data), antes: null, depois: d });
    }
    for (const [data, l] of lotes) { const o = orc("asct", data.slice(0, 7)); const d = base(data, { tipo: "entrada", categoria: "assinaturas", forma: "cartao-credito", valor: l.c / 100, chaves: l.ks, descricao: "Assinaturas no cartão, lote do dia 5, a liberar na Pagar.me em " + dm(data) + " (" + l.n + ")", obs: "Extrato de recebíveis da Pagar.me (" + arquivo + "): " + l.n + " cobranças de " + dm(l.cri) + ". Valor bruto; taxas em lançamento próprio.", extrato: marca("pagarme-" + data) }); if (o) d.orcamentoDe = o; out.push({ id: pId(data), antes: null, depois: d }); }
    for (const [data, b] of boletos) { const o = orc("asbl", data.slice(0, 7)); const d = base(data, { tipo: "entrada", categoria: "assinaturas", forma: "boleto", valor: b.c / 100, chaves: b.ks, descricao: (b.n === 1 ? "Assinatura por boleto, liberada" : "Assinaturas por boleto, liberadas") + " na Pagar.me em " + dm(data) + (b.n > 1 ? " (" + b.n + ")" : ""), obs: "Extrato de recebíveis da Pagar.me (" + arquivo + "): transações " + b.ts.join(", ") + ".", extrato: marca("pagarme-" + b.ts[0]) }); if (o) d.orcamentoDe = o; out.push({ id: pId(data), antes: null, depois: d }); }
    for (const [data, c] of taxas) if (c > 0) out.push({ id: pId(data), antes: null, depois: base(data, { tipo: "saida", categoria: "taxas-pagamento", contraparte: "Pagar.me", forma: "outro", valor: c / 100, descricao: "Taxas Pagar.me da liberação de " + dm(data), obs: "Operação e antecipação das cobranças novas liberadas em " + dm(data) + " (" + arquivo + ").", extrato: marca("pagarme-" + data + "-taxas") }) });
    out.sort((a, b) => (a.id < b.id ? -1 : 1));
    return { out, analisar };
  }

  // cliente da venda pelo pedido da Pagar.me (o coletor junta o nome do cliente à linha do recebível; só leitura na Pagar.me)
  const clienteDe = (rows) => String((rows.find((r) => r && r.cliente) || {}).cliente || "").replace(/\s+/g, " ").trim();
  // venda fora do Clube segundo Vendas, pela transação da Pagar.me (ctx.vendas: Map transação -> { clube, pedido, categoria, cliente, link });
  // a transação que Vendas põe no Clube (pedido ou cobrança de assinatura da Betalabs) não é venda: segue a regra do valor
  const vendaLoja = (vendas, t) => { const x = vendas && t && vendas.get ? vendas.get(String(t)) || null : null; return x && !x.clube ? x : null; };
  function comoVenda(vd, metodo, cli0, criacao, n) {
    const cli = vd.cliente || cli0, meio = metodo === "pix" ? "Pix" : "cartão", b2b = vd.categoria === "vendas-b2b", quando = (criacao ? ", de " + dm(criacao) : "") + (n > 1 ? " em " + n + "x" : "");
    if (!vd.pedido) { // pago por link criado direto na Pagar.me, sem pedido nem assinatura na Betalabs
      const e = { categoria: vd.categoria || "vendas-b2b", descricao: "Venda por link da Pagar.me no " + meio + (cli ? ": " + cli : "") + quando,
        obs: "Pagamento por link criado direto na Pagar.me, sem pedido nem assinatura na Betalabs: é venda, nunca assinatura (assinatura só vem da Betalabs; regra do dono, 18/12/2026). Cliente pelo pedido da Pagar.me." };
      if (cli) e.contraparte = cli;
      return e;
    }
    const e = { categoria: vd.categoria, pedidoBetalabs: vd.pedido,
      descricao: (b2b ? "Venda B2B no " : "Venda da loja no ") + meio + " (Pagar.me)" + (cli ? ": " + cli : "") + ", pedido " + vd.pedido + " da Betalabs" + quando,
      obs: "Classificada como em Vendas: pedido " + vd.pedido + " da Betalabs, " + (b2b ? "lançado à mão" : "loja do site") + ", fora do Clube (regra do dono, 15/12/2026)." };
    if (cli) e.contraparte = cli;
    return e;
  }
  // lançamento que a regra do valor já tinha posto como assinatura e que Vendas dá como venda (pedido da loja ou link da Pagar.me): passa a venda
  // (só o que o próprio fluxo criou para uma transação só; o lote do dia 5 e o que o dono editou ficam como estão)
  function pelaVenda(d, rows, vendas) {
    const r = rows.find((x) => x && x.transacao), t = r ? idNum(r.transacao) : "", vd = vendaLoja(vendas, t);
    if (!vd || !d || d.origem !== "extrato" || d.conta !== "pagarme" || d.tipo !== "entrada" || d.categoria !== "assinaturas" || d.fixo === true) return null;
    if (!d.extrato || d.extrato.id !== "pagarme-" + t || !/^Assinatura (nova )?no cartão \(/.test(d.descricao || "")) return null;
    const crit = String(d.descricao).match(/(?:cobrança de|adesão em) (\d\d\/\d\d)/), e = comoVenda(vd, r.metodo, clienteDe(rows), "", 1);
    if (crit) e.descricao += ", de " + crit[1];
    const { orcamentoDe, ...resto } = d;
    return Object.assign(resto, e, { forma: r.metodo === "pix" ? "pix" : d.forma, obs: e.obs + " Antes: " + d.descricao + ". " + String(d.obs || "").replace(/^.*?(Transação )/, "$1") });
  }
  // venda B2B no cartão já lançada sem cliente: o nome entra quando a leitura da Pagar.me o traz (Adriano, 10/12/2026: automatizar)
  function comCliente(d, rows) {
    const cli = clienteDe(rows);
    if (!cli || !d || d.categoria !== "vendas-b2b" || d.conta !== "pagarme" || d.contraparte) return null;
    return Object.assign({}, d, { contraparte: cli, descricao: String(d.descricao || "").replace(/^Venda B2B no cartão \(Pagar\.me\)(?!:)/, "Venda B2B no cartão (Pagar.me): " + cli),
      obs: String(d.obs || "").replace(/\s*Sem nome no extrato; cliente a informar\.|\s*Cliente a informar \(pergunta [^)]*\)\.|\s*Sem nome no extrato; cliente a informar/g, "") + " Cliente pelo pedido da Pagar.me." });
  }
  // linha que o painel já conhece e cujo dia chegou: o previsto vira realizado (e muda de dia, se o arquivo trouxer outro)
  // (e a venda B2B no cartão ganha o cliente, quando a leitura o traz)
  function realizarVistas(arq, vistas, ctx) {
    const { docs, hoje, agora } = ctx, out = [], f = arq.formato; if (f !== "pagarme-recebiveis" && f !== "mp-liberacao") return out;
    if (f === "pagarme-recebiveis") {
      const rowsDe = new Map(); for (const v of vistas) { if (!rowsDe.has(v.id)) rowsDe.set(v.id, []); rowsDe.get(v.id).push(v.row); }
      for (const [id, rows] of rowsDe) { const a = docs.get(id), n = pelaVenda(a, rows, ctx.vendas) || comCliente(a, rows); if (n) { n.alteradoEm = agora; out.push({ id, antes: a, depois: n }); } }
    }
    const feito = new Map(out.map((x) => [x.id, x])); // o nome e a baixa no mesmo lançamento saem numa mudança só
    const pega = (id) => (feito.has(id) ? feito.get(id).depois : docs.get(id));
    const poe = (x) => { const j = feito.get(x.id); if (j) { j.depois = x.depois; } else out.push(x); };
    const porDoc = new Map(); for (const v of vistas) { const d = v.row.pagamento || v.row.liberacao; if (!d) continue; if (!porDoc.has(v.id)) porDoc.set(v.id, new Set()); porDoc.get(v.id).add(d); }
    for (const [id, datas] of porDoc) {
      const a0 = docs.get(id), a = pega(id); if (!a || a.status !== "previsto") continue;
      // previsto que junta vendas liberadas em dias diferentes: vale o último dia (o dinheiro todo só está na conta nele)
      const data = [...datas].sort().pop();
      // taxas e tarifas previstas para o mesmo dia, na mesma conta, acompanham (na baixa e na mudança de dia)
      const taxas = () => [...docs].filter(([tid, t]) => tid !== id && t.conta === a.conta && t.status === "previsto" && t.data === a.data && t.tipo === "saida" && t.categoria === "taxas-pagamento" && !t.orcamentoTaxa && !t.regra && !out.some((x) => x.id === tid));
      if (data > hoje) { if (data !== a.data && a.orcamento == null) { poe({ id, antes: a0, depois: Object.assign({}, a, { data, alteradoEm: agora }) }); if (a.conta === "mercado-pago") for (const [tid, t] of taxas().filter(([tid, t]) => (a.extrato && a.extrato.id && t.extrato && t.extrato.id === a.extrato.id + "-taxa") || tid === id.replace(/-mpvd$/, "-mptx") || tid === id.replace(/-mpv(\d)$/, "-mpt$1"))) out.push({ id: tid, antes: t, depois: Object.assign({}, t, { data, alteradoEm: agora }) }); } continue; }
      // Mercado Pago: se as vendas do grupo somam o bruto previsto, a tarifa do grupo passa a ser a real (a do pagamento já inclui a antecipação, quando houver)
      let txReal = null, txPar = null;
      if (a.conta === "mercado-pago" && f === "mp-liberacao") {
        const rows = vistas.filter((v) => v.id === id).map((v) => v.row), uniq = new Map(rows.map((r) => [idNum(r.pagamentoId), r]));
        const bru = [...uniq.values()].reduce((s, r) => s + (r.bruto || 0), 0);
        if (uniq.size && bru === cent(a.valor)) { txReal = [...uniq.values()].reduce((s, r) => s + (r.tarifas || 0), 0); txPar = (tid, t) => (a.extrato && a.extrato.id && t.extrato && t.extrato.id === a.extrato.id + "-taxa") || tid === id.replace(/-mpvd$/, "-mptx") || tid === id.replace(/-mpv(\d)$/, "-mpt$1"); }
      }
      poe({ id, antes: a0, depois: Object.assign({}, a, { status: "realizado", data, alteradoEm: agora }) });
      for (const [tid, t] of taxas()) {
        const d = Object.assign({}, t, { status: "realizado", data, alteradoEm: agora });
        if (txReal != null && txPar(tid, t) && cent(t.valor) !== txReal) { d.valor = txReal / 100; d.obs = ((t.obs ? t.obs + " " : "") + "Tarifa real do Mercado Pago na liberação: R$ " + (txReal / 100).toFixed(2).replace(".", ",") + " (prevista R$ " + Number(t.valor).toFixed(2).replace(".", ",") + ").").trim(); }
        out.push({ id: tid, antes: t, depois: d });
      }
    }
    return out;
  }

  // ----- fatura de cartão: onde a fatura está no painel, total e linhas que mudaram -----
  // dia em que o painel guarda esta fatura (pode ser o dia útil seguinte ao vencimento): o das linhas já conhecidas
  function vencNoPainel(vistas, docs) {
    const n = new Map(); for (const v of vistas) { const d = docs.get(v.id); if (d && d.data) n.set(d.data, (n.get(d.data) || 0) + 1); }
    let m = "", q = 0; for (const [d, c] of n) if (c > q) { m = d; q = c; } return m;
  }
  // dia em que o painel guarda a fatura quando nenhuma linha dela é conhecida: o dia mais usado pelas compras desse cartão
  // a até 6 dias do vencimento do arquivo (parcelas previstas, compras lançadas antes)
  function vencPrevisto(docs, conta, venc) {
    const n = new Map(); for (const [, d] of docs) if (d && d.conta === conta && d.tipo !== "transferencia" && d.data && Math.abs(new Date(d.data) - new Date(venc)) <= 6 * 864e5) n.set(d.data, (n.get(d.data) || 0) + 1);
    let m = "", q = 0; for (const [d, c] of n) if (c > q || (c === q && d === venc)) { m = d; q = c; } return m;
  }
  // lançamentos desta fatura cujas linhas não estão mais no arquivo (valor em dólar reajustado, compra cancelada): nunca apaga, só avisa
  function sumidos(arq, docs, legado, venc) {
    const noArq = new Set(chavesDe(arq).map((x) => x.k)), pre = arq.formato === "fatura" ? "cs|" : "it|", out = [];
    const doLegado = (legado && legado.lancamentos) || {};
    for (const [id, d] of docs) {
      if (!d || d.conta !== arq.conta || d.tipo === "transferencia" || d.data !== venc) continue;
      const ks = (d.chaves || []).concat(doLegado[id] || []).filter((k) => k.startsWith(pre));
      if (ks.length && !ks.some((k) => noArq.has(k))) out.push({ id, d });
    }
    return out;
  }
  // total das compras reais da fatura (sem orçamentos nem previstos gerados pelas regras, como a média do Leadteam)
  function totalFatura(docs, conta, venc) { let s = 0; for (const [, d] of docs) if (d && d.conta === conta && d.data === venc && d.tipo !== "transferencia" && d.orcamento == null && !d.regra) s += d.tipo === "entrada" ? -cent(d.valor) : cent(d.valor); return s; }

  // ----- a receber (ou a pagar) previsto x o que já entrou (ou saiu) de verdade -----
  // Para o mesmo dinheiro não contar duas vezes. `casa` diz se o realizado r pode ser o previsto p: mesmo tipo, r ainda não
  // ligado a nenhum previsto (ligadoA, orcamentoDe) e não gerado pelas regras; valor de 5% a menos (taxa, desconto) até 5% a
  // mais, ou 25% a mais em venda na Pagar.me e no Mercado Pago (juros do parcelado); mesma categoria (vendas com vendas);
  // os dois da Pagar.me ou do Mercado Pago não (esses casam pela transação). Assinatura só com assinatura da mesma conta e
  // perto do mês dela (10 dias antes a 31 depois); venda de 45 dias antes a 60 depois. Pedido da Betalabs a receber também
  // casa com o repasse da Safe2Pay sem cliente (que entra como assinatura). Devolve a nota (menor = mais parecido).
  const SEM_NOME = new Set(["drip", "drips", "coffee", "coffe", "cafe", "cafes", "personalizado", "personalizados", "venda", "vendas", "pedido", "receber", "recebido", "assinatura", "assinaturas", "clube", "cartao", "pagar", "pagarme", "extrato", "unidades", "kraft", "classico", "premium", "branco", "pacote", "pacotes", "presente", "sicredi", "carteira", "recebimento", "credito", "cobranca", "liberar", "parcela", "parcelas", "orcamento"]);
  const palavras = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z]+/).filter((w) => w.length >= 4 && !SEM_NOME.has(w));
  const diasEntre = (a, b) => Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 864e5);
  const gateway = (d) => (d.chaves || []).some((k) => /^(pg|mpl|mpv)\|/.test(k)); // Pagar.me e Mercado Pago já casam pela transação
  function casa(p, r) {
    if (!p || !r || p.tipo !== r.tipo || r.status !== "realizado" || r.ligadoA || r.orcamentoDe || r.origem === "regras" || r.pulado === true) return null;
    const v = cent(p.valor), c = cent(r.valor); if (!(v > 0 && c > 0) || !p.data || !r.data) return null;
    const ass = p.categoria === "assinaturas", grupo = (c) => (/^vendas/.test(c || "") ? "vendas" : c || "");
    // repasse da Safe2Pay sem cliente (entra como assinatura) pode ser um pedido da Betalabs pago por Pix (dono, 08/12/2026)
    const s2p = p.fonte === "betalabs-pedido" && r.conta === p.conta && /safe2pay/i.test((r.contraparte || "") + " " + (r.descricao || ""));
    if ((!s2p && grupo(p.categoria) !== grupo(r.categoria)) || (ass && r.conta !== p.conta) || (gateway(p) && gateway(r))) return null;
    const juros = !ass && (r.conta === "pagarme" || r.conta === "mercado-pago");
    if (c < v * 0.95 || c > v * (juros ? 1.25 : 1.05)) return null;
    const dd = diasEntre(String(r.data), String(p.data));
    // pedido da Betalabs: o Pix pode cair muitos dias depois (dono, 08/12/2026), então sem limite depois do pedido
    if (dd < (ass ? -10 : -45) || (!(p.fonte === "betalabs-pedido") && dd > (ass ? 31 : 60))) return null;
    const nome = palavras((p.descricao || "") + " " + (p.contraparte || ""));
    const comum = palavras((r.descricao || "") + " " + (r.contraparte || "") + " " + (r.obs || "")).filter((w) => nome.includes(w)).length;
    return { comum, nota: Math.abs(c - v) / v + Math.abs(dd) / 60 - Math.min(comum, 2) * 0.4 };
  }
  // tocou Recebido/Pago num previsto: os realizados que podem ser ele (até hoje)
  function parecidos(prevId, prev, docs, hoje) {
    if (!prev || prev.status === "realizado") return [];
    const out = [];
    for (const [id, d] of docs) { if (id === prevId || String(d && d.data) > hoje) continue; const m = casa(prev, d); if (m) out.push(Object.assign({ id, d }, m)); }
    return out.sort((a, b) => a.nota - b.nota).slice(0, 3);
  }
  // importação: entrada nova que pode ser um a receber ainda aberto
  function previstosParecidos(realId, real, docs) {
    const out = [];
    for (const [id, d] of docs) { if (id === realId || !d || d.status !== "previsto" || d.ligadoA || d.orcamentoTaxa || d.pulado === true) continue; const m = casa(d, real); if (m) out.push(Object.assign({ id, d }, m)); }
    return out.sort((a, b) => a.nota - b.nota).slice(0, 2);
  }

  return { lerItau, contaItau, lerMpConta, resumoFaturaSicredi, chavesDe, conhecidas, filtrar, carimbar, proporConta, montarConta, proporPagarme, acertarMP, realizarVistas, vencNoPainel, vencPrevisto, sumidos, totalFatura, brData, valor, parecidos, previstosParecidos };
})();
if (typeof module !== "undefined") module.exports = { ChavesBC };
