// ---------- relatórios em xlsx: Pagar.me (recebíveis e movimentações) e Mercado Pago (conciliação por liberação e por vendas) ----------
// Função pura, sem bibliotecas: abre o xlsx (zip + XML), reconhece o formato pelo cabeçalho e propõe lançamentos
// nas contas de gestão por relatório (pagarme, mercado-pago). Nada é gravado aqui.
const RelatoriosBC = (() => {
  const zlib = typeof require !== "undefined" ? require("zlib") : null; // na página o zip é aberto antes (DecompressionStream) e chega como linhas
  const cent = (v) => Math.round(Number(v) * 100);
  const pad = (n) => String(n).padStart(2, "0");
  const brData = (t) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(String(t || "")); if (m) return m[3] + "-" + m[2] + "-" + m[1]; const i = /(\d{4})-(\d{2})-(\d{2})/.exec(String(t || "")); return i ? i[1] + "-" + i[2] + "-" + i[3] : ""; };
  const dm = (t) => t.slice(8) + "/" + t.slice(5, 7);
  // aceita número (xlsx), "1.234,56" (BR) e "1234.56" (csv da Pagar.me, ponto decimal sem separador de milhar)
  const valor = (v) => { if (v == null || v === "" || v === "-") return 0; if (typeof v === "number") return Math.round(v * 100); const s = String(v).replace(/R\$|\s/g, ""); const n = s.includes(",") ? parseFloat(s.replace(/\./g, "").replace(",", ".")) : parseFloat(s); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
  const diff = (a, b) => Math.round((new Date(a + "T12:00:00") - new Date(b + "T12:00:00")) / 864e5);
  const reais = (c) => c / 100;
  const brl = (c) => (c / 100).toFixed(2).replace(".", ",");

  // ----- xlsx mínimo: lê o diretório central do zip, inflaciona sheet1.xml e sharedStrings.xml e devolve linhas (matriz) -----
  function zipEntries(buf) {
    const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (eocd < 0) throw new Error("zip sem diretório central");
    const n = buf.readUInt16LE(eocd + 10), cd = buf.readUInt32LE(eocd + 16);
    const out = {}; let p = cd;
    for (let i = 0; i < n; i++) {
      const metodo = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
      const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
      const nome = buf.slice(p + 46, p + 46 + nlen).toString("utf8");
      const lnlen = buf.readUInt16LE(off + 26), lelen = buf.readUInt16LE(off + 28), ini = off + 30 + lnlen + lelen;
      const dados = buf.slice(ini, ini + csize);
      out[nome] = metodo === 8 ? zlib.inflateRawSync(dados) : dados.slice(0, usize);
      p += 46 + nlen + elen + clen;
    }
    return out;
  }
  const desXml = (t) => String(t).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  const colNum = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  function lerXlsx(buf) {
    const z = zipEntries(buf);
    const nomeSheet = Object.keys(z).find((k) => /^xl\/worksheets\/sheet1\.xml$/.test(k)) || Object.keys(z).find((k) => /^xl\/worksheets\/.*\.xml$/.test(k));
    if (!nomeSheet) throw new Error("xlsx sem planilha");
    return xmlParaLinhas(z[nomeSheet].toString("utf8"), z["xl/sharedStrings.xml"] ? z["xl/sharedStrings.xml"].toString("utf8") : "");
  }
  function xmlParaLinhas(xml, xmlShared) {
    const shared = []; if (xmlShared) for (const m of xmlShared.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(desXml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join("")));
    const linhas = [];
    for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const c of r[1].matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const col = colNum(c[1]), attrs = c[2] || "", corpo = c[3] || "";
        const t = (/t="(\w+)"/.exec(attrs) || [])[1] || ""; let v = null;
        if (t === "inlineStr") { v = desXml([...corpo.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join("")); }
        else { const m = /<v>([\s\S]*?)<\/v>/.exec(corpo); if (m) v = t === "s" ? shared[Number(m[1])] : t === "str" || t === "b" ? desXml(m[1]) : Number(m[1]); }
        cells[col] = v;
      }
      linhas.push(cells);
    }
    return linhas;
  }
  const cabecalho = (linhas, chave) => { for (let i = 0; i < Math.min(linhas.length, 6); i++) { const h = (linhas[i] || []).map((x) => String(x || "").trim()); if (h.some((x) => x === chave)) return { i, idx: (nome) => h.indexOf(nome) }; } return null; };

  // ----- leitura: devolve {formato, conta, itens} -----
  // ----- csv (mesmas colunas do xlsx; separador vírgula ou ponto e vírgula, campos entre aspas) -----
  function lerCsv(txt) {
    const t = txt.replace(/^﻿/, ""); const primeira = t.split(/\r?\n/)[0] || "";
    const sep = (primeira.match(/;/g) || []).length > (primeira.match(/,/g) || []).length ? ";" : ",";
    const linhas = []; let linha = [], campo = "", aspas = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (aspas) { if (ch === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += ch; }
      else if (ch === '"') aspas = true;
      else if (ch === sep) { linha.push(campo); campo = ""; }
      else if (ch === "\n") { linha.push(campo); linhas.push(linha); linha = []; campo = ""; }
      else if (ch !== "\r") campo += ch;
    }
    if (campo !== "" || linha.length) { linha.push(campo); linhas.push(linha); }
    return linhas.filter((l) => l.some((x) => String(x).trim() !== ""));
  }
  function ler(nome, buf) {
    let linhas;
    if (buf[0] === 0x50 && buf[1] === 0x4b) { try { linhas = lerXlsx(buf); } catch (e) { return null; } }
    else { linhas = linhasCsv(new TextDecoder("utf-8").decode(buf)); if (!linhas) return null; }
    return lerLinhas(linhas);
  }
  const linhasCsv = (txt) => (/Data de pagamento|Data da opera|Data da libera|Data da venda/i.test(txt.slice(0, 2000)) ? lerCsv(txt) : null);
  // reconhece o relatório pelas colunas (linhas = matriz de células, do xlsx ou do csv)
  function lerLinhas(linhas) {
    let h;
    if ((h = cabecalho(linhas, "Data de pagamento")) && h.idx("Descrição da Operação") >= 0) {
      const itens = [];
      for (const l of linhas.slice(h.i + 1)) {
        const pg = brData(l[h.idx("Data de pagamento")]); if (!pg) continue;
        const mp = String(l[h.idx("Método de Pagamento")] || ""), metodo = /boleto/i.test(mp) ? "boleto" : /pix/i.test(mp) ? "pix" : "cartao";
        itens.push({ pagamento: pg, criacao: brData(l[h.idx("Data de criação")]), tipo: String(l[h.idx("Descrição da Operação")] || ""), transacao: String(l[h.idx("ID da Transação")] || ""), metodo,
          bruto: valor(l[h.idx("Entrada")]) + valor(l[h.idx("Saída")]), taxa: -valor(l[h.idx("Taxa total da operação")]), liquido: valor(l[h.idx("Entrada líquida")]) + valor(l[h.idx("Saida líquida")]) });
      }
      return { formato: "pagarme-recebiveis", conta: "pagarme", itens };
    }
    if ((h = cabecalho(linhas, "Data da operação")) && h.idx("Tipo da operação") >= 0 && h.idx("Entrada bruta") >= 0) {
      const itens = [];
      for (const l of linhas.slice(h.i + 1)) {
        const d = brData(l[h.idx("Data da operação")]); if (!d) continue;
        itens.push({ data: d, tipo: String(l[h.idx("Tipo da operação")] || ""), id: String(l[h.idx("Id da operação")] || ""), descricao: String(l[h.idx("Descrição da operação")] || ""), metodo: String(l[h.idx("Método de pagamento")] || ""),
          entrada: valor(l[h.idx("Entrada bruta")]), saida: valor(l[h.idx("Saída bruta")]), taxa: valor(l[h.idx("Taxa total da operação")]), liquido: valor(l[h.idx("Entrada líquida")]) + valor(l[h.idx("Saída líquida")]) });
      }
      return { formato: "pagarme-movimentacoes", conta: "pagarme", itens };
    }
    if ((h = cabecalho(linhas, "Data da liberação")) && h.idx("Número da liberação") >= 0) {
      const itens = [];
      for (const l of linhas.slice(h.i + 1)) {
        const d = brData(l[h.idx("Data da liberação")]); if (!d) continue;
        const pg = String(l[h.idx("Detalhes de pagamento")] || ""), metodo = (/Método de pagamento:\s*([^;]+)/.exec(pg) || [])[1] || "";
        itens.push({ liberacao: d, pagamentoId: String(l[h.idx("Número da liberação")] || ""), operacao: String(l[h.idx("Número da operação")] || ""), dataVenda: brData(l[h.idx("Data da operação")]), status: String(l[h.idx("Status da operação")] || ""),
          bruto: valor(l[h.idx("Valor bruto (=)")]), tarifas: valor(l[h.idx("Valor total de tarifas (desconto já aplicado)")]), liquido: valor(l[h.idx("Valor líquido após tarifas")]), metodo: metodo.trim() });
      }
      return { formato: "mp-liberacao", conta: "mercado-pago", itens };
    }
    if ((h = cabecalho(linhas, "Data da venda")) && h.idx("Data estimada de liberação") >= 0) {
      const itens = [];
      for (const l of linhas.slice(h.i + 1)) {
        const tipo = String(l[h.idx("Tipo de operação")] || ""); if (tipo !== "Venda") continue;
        const pg = String(l[h.idx("Detalhes de pagamento")] || ""), pid = (/ID:\s*(\d+)/.exec(pg) || [])[1] || "";
        itens.push({ dataVenda: brData(l[h.idx("Data da venda")]), dataOperacao: brData(l[h.idx("Data da operação")]), operacao: String(l[h.idx("Número da operação")] || ""), status: String(l[h.idx("Status da operação")] || ""), pagamentoId: pid,
          bruto: valor(l[h.idx("Valor bruto (=)")]), tarifas: valor(l[h.idx("Valor total de tarifas (desconto já aplicado)")]), liquido: valor(l[h.idx("Valor líquido após tarifas")]), liberacaoEstimada: brData(l[h.idx("Data estimada de liberação")]) });
      }
      return { formato: "mp-vendas", conta: "mercado-pago", itens };
    }
    return null;
  }

  // ----- apoio -----
  const docsDaConta = (docs, conta) => [...docs].filter(([, d]) => d && (d.conta === conta || d.contaDestino === conta));
  const temId = (d, id) => id && ((d.obs || "").includes(id) || (d.descricao || "").includes(id));
  const proximoId = (docs, data, suf, ids) => { const dia = data.replace(/-/g, ""); let id = dia + "-" + suf; let k = 2; while (docs.has(id) || ids.has(id)) { id = dia + "-" + suf.slice(0, 3) + k; k++; } ids.add(id); return id; };
  const proximoP = (docs, data, ids) => { const dia = data.replace(/-/g, ""); for (let i = 1; i < 100; i++) { const id = dia + "-p" + pad(i).padStart(3, "0"); if (!docs.has(id) && !ids.has(id)) { ids.add(id); return id; } } return dia + "-p" + Date.now(); };
  const orcamentoAss = (docs, forma, data) => { const suf = forma === "boleto" ? "asbl" : "asct"; for (const [id, d] of docs) if (id.endsWith("-" + suf) && String(d.data || "").slice(0, 7) === data.slice(0, 7) && d.orcamento != null) return id; return ""; };

  // ----- proposta -----
  function propor(arq, ctx) {
    const { docs, hoje } = ctx; const itens = [], avisos = [];
    const conta = arq.conta; const daConta = docsDaConta(docs, conta);
    if (arq.formato === "pagarme-recebiveis") {
      const grupos = new Map();
      for (const it of arq.itens) { const g = grupos.get(it.pagamento) || { data: it.pagamento, bruto: 0, taxas: 0, liquido: 0, n: 0, transacoes: [], boleto: 0, pix: 0, estornos: 0, criacoes: [] }; g.bruto += it.bruto; g.taxas += it.taxa; g.liquido += it.liquido; if (it.tipo === "Estorno") g.estornos++; else g.n++; if (it.metodo === "boleto") g.boleto += it.bruto; if (it.metodo === "pix") g.pix += it.bruto; if (!g.transacoes.includes(it.transacao + (it.tipo === "Estorno" ? " (estorno)" : ""))) g.transacoes.push(it.transacao + (it.tipo === "Estorno" ? " (estorno)" : "")); if (it.criacao && !g.criacoes.includes(it.criacao)) g.criacoes.push(it.criacao); grupos.set(it.pagamento, g); }
      for (const g of [...grupos.values()].sort((a, b) => (a.data < b.data ? -1 : 1))) {
        const it = { mov: { data: g.data, bruto: g.bruto, taxas: g.taxas, liquido: g.liquido, n: g.n, estornos: g.estornos, transacoes: g.transacoes, boleto: g.boleto, pix: g.pix, criacoes: g.criacoes, lote: g.criacoes.length > 0 && g.criacoes.every((c) => c.slice(8) === "05") }, conta, acao: "novo", cands: [], nota: "" };
        if (g.bruto === 0) { it.acao = "ignorar"; it.nota = "Cobranças estornadas no mesmo dia (" + g.transacoes.join(", ") + "): sem efeito no caixa" + (g.liquido ? " (resíduo de antecipação de R$ " + brl(-g.liquido) + " que não aparece no extrato de movimentações)" : "") + "."; itens.push(it); continue; }
        const mesmoDia = daConta.filter(([, d]) => d.data === g.data && d.tipo !== "transferencia");
        let entradas = mesmoDia.filter(([, d]) => d.tipo === "entrada" && cent(d.valor) === g.bruto).slice(0, 1), taxas = mesmoDia.filter(([, d]) => d.tipo === "saida" && d.categoria === "taxas-pagamento" && cent(d.valor) === g.taxas).slice(0, 1);
        // sem lançamento único igual: vale a soma do dia (a entrada pode estar dividida por competência ou cliente)
        const soma = (l) => l.reduce((s, [, d]) => s + cent(d.valor), 0);
        const todasE = mesmoDia.filter(([, d]) => d.tipo === "entrada"), todasT = mesmoDia.filter(([, d]) => d.tipo === "saida" && d.categoria === "taxas-pagamento");
        if (!entradas.length && todasE.length && soma(todasE) === g.bruto) entradas = todasE;
        if (!taxas.length && todasT.length && soma(todasT) === g.taxas) taxas = todasT;
        const entrada = entradas[0], taxa = taxas[0];
        if (entrada && (!g.taxas || taxa)) {
          const prev = entradas.concat(taxas).filter(([, d]) => d.status === "previsto").map(([id]) => id);
          if (!prev.length) { it.acao = "ignorar"; it.nota = "Já lançado: " + entradas.map(([, d]) => d.descricao).join("; ") + "."; it.dup = true; }
          else if (g.data <= hoje) { it.acao = "conciliar"; it.alvos = prev; }
          else { it.acao = "ignorar"; it.nota = "Já previsto para " + dm(g.data) + "."; }
          itens.push(it); continue;
        }
        if (mesmoDia.length) { it.acao = "revisar"; it.cands = mesmoDia.map(([id]) => id); it.nota = "Há lançamentos na Pagar.me nesta data com valores diferentes (bruto " + brl(g.bruto) + ", taxas " + brl(g.taxas) + "): confira."; }
        itens.push(it);
      }
      return { conta, itens, avisos };
    }
    if (arq.formato === "pagarme-movimentacoes") {
      // lançamento que já é de outra operação da Pagar.me não serve para esta (dois saques de mesmo valor em dias próximos,
      // duas tarifas no mesmo dia); e cada lançamento cobre uma linha só
      // (ctx.legado: linhas desta mesma leitura que o carimbo acabou de ligar a lançamentos já existentes)
      const ligadas = (ctx.legado && ctx.legado.lancamentos) || {};
      const deOutra = (d, id, doc) => { const e = String((d.extrato && d.extrato.id) || ""); return (e.indexOf("pagarme-") === 0 && e !== "pagarme-" + id && e !== "pagarme-" + id + "-tarifa") || (d.chaves || []).concat(ligadas[doc] || []).some((k) => k.indexOf("pgm|") === 0 && k !== "pgm|" + id && k !== "pgm|" + id + "-tarifa"); };
      const usadosPg = new Set(), inicio = ((ctx.contas && ctx.contas.get && ctx.contas.get(conta)) || {}).dataSaldo || "";
      for (const m of arq.itens) {
        if (inicio && m.data < inicio) continue; // anterior ao saldo inicial da conta: já está dentro dele
        if (m.tipo === "Transferência") {
          const v = -m.saida, tarifa = -m.taxa;
          const it = { mov: { data: m.data, valor: v, tarifa, id: m.id, descricao: m.descricao }, conta, acao: "novo", cands: [], nota: "" };
          const transf = [...docs].find(([id, d]) => d && !usadosPg.has(id) && !deOutra(d, m.id, id) && d.tipo === "transferencia" && d.conta === "pagarme" && cent(d.valor) === v && Math.abs(diff(d.data, m.data)) <= 3);
          if (transf) usadosPg.add(transf[0]);
          const tar = daConta.find(([, d]) => d.tipo === "saida" && d.categoria === "taxas-pagamento" && cent(d.valor) === tarifa && d.data === m.data && /TED/i.test(d.descricao || ""));
          it.transferencia = transf ? transf[0] : null; it.tarifaDoc = tar ? tar[0] : null;
          if (transf && (tar || !tarifa)) { it.acao = "ignorar"; it.nota = "Já lançado: " + transf[1].descricao + "."; it.dup = true; }
          else if (transf && transf[1].status === "previsto") { it.acao = "conciliar"; }
          itens.push(it);
        } else if (m.tipo === "Cobrança de tarifa") {
          // tarifa que a Pagar.me desconta do saldo (serviços de gateway do mês anterior): dá baixa na estimativa do mês
          // (série -gtwy), com o valor e o dia reais; sem estimativa por perto, vira despesa nova
          const v = -m.saida; if (!(v > 0)) continue;
          const it = { mov: { data: m.data, valor: v, id: m.id, descricao: m.descricao, cobranca: true }, conta, acao: "novo", cands: [], nota: "" };
          const ja = daConta.find(([, d]) => d.tipo === "saida" && ((d.chaves || []).includes("pgm|" + m.id) || (d.extrato && d.extrato.id === "pagarme-" + m.id)));
          // só a cobrança de gateway consome a estimativa de gateway, e cada estimativa serve a uma cobrança
          const prev = !/gateway/i.test(m.descricao || "") ? null : daConta.filter(([id, d]) => /-gtwy$/.test(id) && !usadosPg.has(id) && d.tipo === "saida" && d.status === "previsto" && !d.pulado && !d.excluido && Math.abs(diff(d.data, m.data)) <= 20)
            .sort((a, b) => Math.abs(diff(a[1].data, m.data)) - Math.abs(diff(b[1].data, m.data)))[0];
          if (ja) { it.acao = "ignorar"; it.nota = "Já lançado: " + ja[1].descricao + "."; it.dup = true; }
          else if (prev) { it.acao = "conciliar"; it.previsto = prev[0]; usadosPg.add(prev[0]); }
          itens.push(it);
        } else if (m.tipo === "Tarifa de transferência") {
          // tarifa do saque (TED), que o coletor manda em linha própria: entra mesmo quando o saque já veio pelo extrato do banco
          const v = -m.saida; if (!(v > 0)) continue;
          const it = { mov: { data: m.data, valor: v, id: m.id, descricao: m.descricao, cobranca: true, ted: true }, conta, acao: "novo", cands: [], nota: "" };
          const op = String(m.id).replace(/-tarifa$/, "");
          const ja = daConta.find(([id, d]) => !usadosPg.has(id) && d.tipo === "saida" && ((d.extrato && d.extrato.id === "pagarme-" + m.id) || (!deOutra(d, op, id) && cent(d.valor) === v && d.data === m.data && /TED/i.test(d.descricao || ""))));
          if (ja) usadosPg.add(ja[0]);
          if (ja) { it.acao = "ignorar"; it.nota = "Já lançado: " + ja[1].descricao + "."; it.dup = true; }
          itens.push(it);
        } else if (m.tipo === "Liquidação") {
          const liq = daConta.filter(([, d]) => d.data === m.data && d.tipo !== "transferencia").reduce((s, [, d]) => s + (d.tipo === "entrada" ? cent(d.valor) : -cent(d.valor)), 0);
          avisos.push("Liquidação " + dm(m.data) + " " + m.descricao + ": líquido " + brl(m.liquido) + (liq ? " (painel no dia: " + brl(liq) + ")" : " (nada no painel neste dia: use o relatório de recebíveis)"));
        }
      }
      return { conta, itens, avisos };
    }
    if (arq.formato === "mp-liberacao") {
      const grupos = new Map();
      for (const it of arq.itens) { const g = grupos.get(it.liberacao) || { data: it.liberacao, bruto: 0, tarifas: 0, liquido: 0, ids: [], vendas: [] }; g.bruto += it.bruto; g.tarifas += it.tarifas; g.liquido += it.liquido; g.ids.push(it.pagamentoId); g.vendas.push({ id: it.pagamentoId, dataVenda: it.dataVenda, bruto: it.bruto, metodo: it.metodo }); grupos.set(it.liberacao, g); }
      for (const g of [...grupos.values()].sort((a, b) => (a.data < b.data ? -1 : 1))) {
        const it = { mov: g, conta, acao: "novo", cands: [], nota: "" };
        const comIds = daConta.filter(([, d]) => d.tipo === "entrada" && g.ids.some((id) => temId(d, id)));
        const realizados = comIds.filter(([, d]) => d.status === "realizado");
        if (realizados.length && realizados.every(([, d]) => d.data === g.data)) { it.acao = "ignorar"; it.nota = "Já lançado: " + realizados.map(([id]) => id).join(", ") + "."; it.dup = true; itens.push(it); continue; }
        const prevs = comIds.filter(([, d]) => d.status === "previsto");
        if (prevs.length === 1) {
          const [pid, pd] = prevs[0];
          const idsDoPrev = (pd.obs || "").match(/\b\d{12}\b/g) || [];
          const todosNoGrupo = idsDoPrev.every((x) => g.ids.includes(x)) && g.ids.every((x) => idsDoPrev.includes(x));
          const taxaPrev = daConta.find(([id, d]) => d.status === "previsto" && d.tipo === "saida" && d.categoria === "taxas-pagamento" && d.data === pd.data && id !== pid && (id.slice(0, 9) === pid.slice(0, 9)));
          if (todosNoGrupo && cent(pd.valor) === g.bruto) { it.acao = "conciliar"; it.alvos = [pid].concat(taxaPrev ? [taxaPrev[0]] : []); it.taxaPrev = taxaPrev ? taxaPrev[0] : null; }
          else { it.acao = "revisar"; it.cands = [pid]; it.nota = "O previsto " + pid + " agrupa outras vendas (" + idsDoPrev.join(", ") + "); esta liberação tem " + g.ids.join(", ") + ": dividir à mão."; }
        } else if (prevs.length > 1) { it.acao = "revisar"; it.cands = prevs.map(([id]) => id); it.nota = "Mais de um previsto com estas vendas."; }
        itens.push(it);
      }
      return { conta, itens, avisos };
    }
    if (arq.formato === "mp-vendas") {
      const grupos = new Map();
      for (const v of arq.itens) {
        if (v.status !== "Pago" || !v.pagamentoId) { if (v.status === "Cancelado") { const prev = daConta.find(([, d]) => d.status === "previsto" && temId(d, v.pagamentoId)); if (prev) itens.push({ mov: v, conta, acao: "revisar", cands: [prev[0]], nota: "Venda cancelada/reembolsada ainda prevista no painel." }); } continue; }
        if (daConta.some(([, d]) => temId(d, v.pagamentoId))) continue; // já está no painel (prevista ou liberada)
        if (!v.liberacaoEstimada) continue;
        const g = grupos.get(v.liberacaoEstimada) || { data: v.liberacaoEstimada, bruto: 0, tarifas: 0, liquido: 0, ids: [], vendas: [], estimada: true }; g.bruto += v.bruto; g.tarifas += v.tarifas; g.liquido += v.liquido; g.ids.push(v.pagamentoId); g.vendas.push({ id: v.pagamentoId, dataVenda: v.dataVenda, bruto: v.bruto }); grupos.set(v.liberacaoEstimada, g);
      }
      for (const g of grupos.values()) itens.push({ mov: g, conta, acao: g.data <= hoje ? "revisar" : "novo", cands: [], nota: g.data <= hoje ? "Liberação estimada já passou e não apareceu no relatório por liberação: confira." : "" });
      return { conta, itens, avisos };
    }
    return { erro: "Formato não reconhecido." };
  }

  // ----- documentos a gravar -----
  function montar(prop, ctx, arquivo, formato) {
    const { docs, agora, hoje } = ctx, out = [], ids = new Set();
    const marca = { arquivo, em: agora };
    const realizar = (id, extra) => { const a = docs.get(id); out.push({ id, antes: a, depois: Object.assign({}, a, { status: "realizado", alteradoEm: agora }, extra || {}) }); };
    for (const it of prop.itens) {
      if (it.acao === "ignorar") continue;
      const m = it.mov;
      if (formato === "pagarme-recebiveis") {
        if (it.acao === "conciliar" || it.acao === "conciliar-com") { for (const id of it.alvos || it.cands) realizar(id, { obs: ((docs.get(id).obs ? docs.get(id).obs + " " : "") + "Confirmado no extrato de recebíveis da Pagar.me (" + arquivo + ").").trim() }); continue; }
        if (it.acao !== "novo") continue;
        // Pix do site cobrado pela Pagar.me desde 08/12/2026 (liberado no mesmo dia): entra no mesmo lançamento do dia, com a forma no texto
        const status = m.data <= hoje ? "realizado" : "previsto", forma = m.boleto === m.bruto ? "boleto" : m.pix && m.pix === m.bruto ? "pix" : "cartao-credito";
        const obs = "Extrato de recebíveis da Pagar.me (" + arquivo + "): " + m.n + " cobrança(s)" + (m.estornos ? " e " + m.estornos + " estorno(s)" : "") + " de " + (m.criacoes || []).map(dm).join(", ") + ", transações " + m.transacoes.join(", ") + ". Valor bruto; taxas em lançamento próprio." + (m.lote ? "" : " Cobrança fora do lote do dia 5 (assinante nova na adesão ou cobrança avulsa): não liga ao orçamento do mês.");
        const idE = proximoP(docs, m.data, ids); const base = { data: m.data, conta: "pagarme", status, origem: "extrato", criadoEm: agora, extrato: Object.assign({}, marca, { id: "pagarme-" + m.data }) };
        const e = Object.assign({}, base, { tipo: "entrada", categoria: "assinaturas", valor: reais(m.bruto), forma, descricao: (forma === "pix" ? "Pix do site" : (m.n === 1 ? "Assinatura " : "Assinaturas ") + (forma === "boleto" ? "por boleto" : m.pix ? "no cartão e Pix" : "no cartão")) + (m.lote ? ", lote do dia 5" : ", cobrança de " + (m.criacoes || []).map(dm).join(", ")) + ", a liberar na Pagar.me em " + dm(m.data) + " (" + m.n + ")", obs });
        const orc = m.lote ? orcamentoAss(docs, forma, m.data) : ""; if (orc) e.orcamentoDe = orc;
        out.push({ id: idE, antes: null, depois: e });
        if (m.taxas) out.push({ id: proximoP(docs, m.data, ids), antes: null, depois: Object.assign({}, base, { tipo: "saida", categoria: "taxas-pagamento", contraparte: "Pagar.me", forma: "outro", valor: reais(m.taxas), descricao: "Taxas Pagar.me da liquidação de " + dm(m.data), obs: "Operação e antecipação das cobranças liquidadas em " + dm(m.data) + " (" + arquivo + ")." }) });
      }
      if (formato === "pagarme-movimentacoes" && m.cobranca) {
        const ext = Object.assign({}, marca, { id: "pagarme-" + m.id }), desc = m.ted ? "Tarifa da TED Pagar.me para o Sicredi" : "Pagar.me, " + (m.descricao ? m.descricao.charAt(0).toLowerCase() + m.descricao.slice(1) : "cobrança de tarifa");
        const obs = (m.ted ? "Tarifa do saque" : "Cobrança de tarifa") + " descontada do saldo da Pagar.me (" + arquivo + "), operação " + m.id + ".";
        if (it.acao === "conciliar" && it.previsto) { const a = docs.get(it.previsto); realizar(it.previsto, { data: m.data, valor: reais(m.valor), descricao: desc, chaves: (a.chaves || []).concat(["pgm|" + m.id]), extrato: ext, obs: ((a.obs ? a.obs + " " : "") + obs).trim() }); }
        else if (it.acao === "novo") out.push({ id: proximoP(docs, m.data, ids), antes: null, depois: { tipo: "saida", data: m.data, conta: "pagarme", categoria: "taxas-pagamento", contraparte: "Pagar.me", forma: "outro", valor: reais(m.valor), descricao: desc, status: "realizado", origem: "extrato", criadoEm: agora, chaves: ["pgm|" + m.id], obs, extrato: ext } });
        continue;
      }
      if (formato === "pagarme-movimentacoes") {
        if (it.acao === "conciliar" && it.transferencia) { realizar(it.transferencia, { data: m.data }); }
        else if (it.acao === "novo" && !it.transferencia) out.push({ id: proximoP(docs, m.data, ids), antes: null, depois: { tipo: "transferencia", data: m.data, conta: "pagarme", contaDestino: "sicredi", valor: reais(m.valor), descricao: "TED da Pagar.me para o Sicredi", forma: "transferencia", status: m.data <= hoje ? "realizado" : "previsto", origem: "extrato", criadoEm: agora, chaves: ["pgm|" + m.id], obs: "Extrato de movimentações da Pagar.me (" + arquivo + "), operação " + m.id + ".", extrato: Object.assign({}, marca, { id: "pagarme-" + m.id }) } });
        if ((it.acao === "novo" || it.acao === "conciliar") && m.tarifa && !it.tarifaDoc) out.push({ id: proximoP(docs, m.data, ids), antes: null, depois: { tipo: "saida", data: m.data, conta: "pagarme", categoria: "taxas-pagamento", contraparte: "Pagar.me", forma: "outro", valor: reais(m.tarifa), descricao: "Tarifa da TED Pagar.me para o Sicredi", status: "realizado", origem: "extrato", criadoEm: agora, obs: "TED de R$ " + brl(m.valor) + " de " + dm(m.data) + " (" + arquivo + ", operação " + m.id + ").", extrato: Object.assign({}, marca, { id: "pagarme-" + m.id + "-tarifa" }) } });
      }
      if (formato === "mp-liberacao" || formato === "mp-vendas") {
        if (it.acao === "conciliar") { for (const id of it.alvos) realizar(id, { data: m.data, obs: ((docs.get(id).obs ? docs.get(id).obs + " " : "") + "Liberado em " + dm(m.data) + " (relatório de conciliação por liberação, " + arquivo + ").").trim() }); continue; }
        if (it.acao !== "novo") continue;
        const estim = !!m.estimada, status = !estim && m.data <= hoje ? "realizado" : "previsto";
        const comp = [...new Set(m.vendas.map((v) => v.dataVenda.slice(0, 7)))], compet = comp.length === 1 && comp[0] !== m.data.slice(0, 7) ? comp[0] : null;
        const lista = m.vendas.map((v) => v.id + " venda " + dm(v.dataVenda) + " R$ " + brl(v.bruto)).join("; ");
        const base = { data: m.data, conta: "mercado-pago", contraparte: "Mercado Livre", forma: "outro", status, origem: "extrato", criadoEm: agora, extrato: Object.assign({}, marca, { id: "mp-" + m.data + "-" + m.ids.join("+") }) };
        const e = Object.assign({}, base, { tipo: "entrada", categoria: "vendas-mercado-livre", valor: reais(m.bruto), descricao: "Vendas Mercado Livre " + (estim ? "com liberação estimada em " : "liberadas em ") + dm(m.data) + " (" + m.vendas.length + ")", obs: (estim ? "Relatório de conciliação por vendas (" + arquivo + "). DATA ESTIMADA de liberação informada pelo Mercado Pago; ajustar quando aparecer no relatório por liberação. " : "Relatório de conciliação por liberação (" + arquivo + "). ") + "Valor bruto das vendas: " + lista + "." });
        if (compet) e.competencia = compet;
        out.push({ id: proximoId(docs, m.data, "mpvd", ids), antes: null, depois: e });
        if (m.tarifas) out.push({ id: proximoId(docs, m.data, "mptx", ids), antes: null, depois: Object.assign({}, base, { tipo: "saida", categoria: "taxas-pagamento", valor: reais(m.tarifas), descricao: "Tarifas Mercado Livre da liberação de " + dm(m.data), obs: "Tarifas de " + m.vendas.length + " venda(s); líquido " + (estim ? "estimado " : "liberado ") + "R$ " + brl(m.liquido) + " (" + arquivo + ")." }) });
      }
    }
    return out;
  }
  return { ler, lerXlsx, lerLinhas, linhasCsv, xmlParaLinhas, propor, montar };
})();
if (typeof module !== "undefined") module.exports = { RelatoriosBC };
