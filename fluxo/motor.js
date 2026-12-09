// ---------- regras automáticas: previstos que o painel gera e mantém sozinho ----------
// Função pura: recebe os documentos do banco (id -> dados) e o config/regras e devolve a lista de mudanças.
// Nunca mexe em lançamento realizado, nem em lançamento marcado com fixo: true, e nunca apaga nada.
const RegrasBC = (() => {
  const pad = (n) => String(n).padStart(2, "0");
  const addM = (ym, n) => { const [y, m] = ym.split("-").map(Number); const d = new Date(y, m - 1 + n, 1); return d.getFullYear() + "-" + pad(d.getMonth() + 1); };
  const cent = (v) => Math.round(Number(v) * 100);
  const reais = (c) => c / 100;
  const brl = (c) => "R$ " + (c / 100).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const pct = (x) => String(Math.round(Number(x) * 10000) / 100).replace(".", ",") + "%";
  const mesBR = (ym) => ym.slice(5, 7) + "/" + ym.slice(0, 4);
  const idDe = (ym, dia, suf) => ym.replace("-", "") + pad(dia) + "-" + suf;
  const dataDe = (ym, dia) => ym + "-" + pad(dia);

  // competência de uma venda: campo competencia (AAAA-MM) quando a venda é de um mês e o dinheiro cai em outro
  const compDe = (d) => (typeof d.competencia === "string" && /^\d{4}-\d{2}$/.test(d.competencia) ? d.competencia : String(d.data || "").slice(0, 7));

  function assinantesDoMes(R, ym) {
    const out = {};
    for (const forma in R.assinantes || {}) { out[forma] = Object.assign({}, R.assinantes[forma]); }
    for (const a of R.ajustes || []) {
      if (a.desde && ym < a.desde) continue;
      if (a.ate && ym > a.ate) continue;
      const f = (out[a.forma] = out[a.forma] || {});
      f[a.plano] = Math.max(0, (f[a.plano] || 0) + Number(a.qtd || 0));
    }
    return out;
  }

  // B (opcional): assinaturas direto da Betalabs, uma a uma ({ lista: [{ id, cliente, plano, forma, valorC, gramas, ate }], avisos }).
  // Com B, a receita das assinaturas sai da Betalabs (valor real da última cobrança de cada assinatura, forma de pagamento,
  // prazo do plano) em vez da contagem por plano × preço de tabela. Cartão, boleto e depósito somam nas séries de sempre;
  // Pix e as demais formas viram um previsto por assinatura. Quem está nas regras como off-line e também na Betalabs usa
  // o dia e a conta da regra off-line (mesmo lançamento de sempre) com o valor da Betalabs; quem não está continua como era.
  const semAc = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter(Boolean);
  const mesmoNome = (a, b) => { const x = semAc(a), y = semAc(b); return x.length > 0 && y.length > 0 && (x.every((w) => y.includes(w)) || y.every((w) => x.includes(w)) || (x.length >= 2 && y.includes(x[0]) && y.includes(x[x.length - 1]))); };
  const SERIE_DA_FORMA = { cartao: "asct", boleto: "asbl", deposito: "asdp" };

  // meses à frente que ficam gravados no banco (o resto é calculado na hora de mostrar, sem limite)
  const mesesNoBanco = (R) => Math.max(1, Math.min(36, Number((R || {}).mesesAFrente) || 24));

  // opts.meses: quantos meses calcular (para mostrar além do que fica no banco); sem ele, a janela do banco
  function planejar(docs, R, planos, hoje, B, opts) {
    const P = R.parametros || {}, S = R.series || {};
    const precos = (planos && planos.precos) || {}, gramas = (planos && planos.gramasCafe) || {};
    const mesAtual = hoje.slice(0, 7), N = opts && Number(opts.meses) > 0 ? Math.round(Number(opts.meses)) : mesesNoBanco(R);
    const meses = []; for (let i = 1; i <= N; i++) meses.push(addM(mesAtual, i));
    const desejado = new Map(); // id -> doc completo desejado
    const avisos = [];
    const precoC = (plano) => { const p = precos[plano]; if (p == null) avisos.push("Plano sem preço em config/planos: " + plano); return cent(p || 0); };
    const gramasDe = (plano) => { const g = gramas[plano]; if (g == null) avisos.push("Plano sem gramas em config/planos: " + plano); return Number(g || 0); };
    const ativo = (cfg, ym) => cfg && (!cfg.desde || ym >= cfg.desde) && (!cfg.ate || ym <= cfg.ate);

    // consumo dos orçamentos: soma dos lançamentos ligados a cada orçamento pelo campo orcamentoDe
    const consumo = new Map();
    for (const [id, d] of docs) if (d && d.orcamentoDe) consumo.set(d.orcamentoDe, (consumo.get(d.orcamentoDe) || 0) + cent(d.valor));
    const restante = (id, orcC) => Math.max(0, orcC - (consumo.get(id) || 0));

    const por = (ym, dia, suf, base) => { const id = idDe(ym, dia, suf); desejado.set(id, Object.assign({ data: dataDe(ym, dia), status: "previsto", origem: "regras", regra: suf }, base)); return id; };

    // assinaturas da Betalabs: liga as off-line das regras pelo nome do cliente
    const BL = B && Array.isArray(B.lista) && B.lista.length ? B.lista : null;
    const offlineLigada = new Map(); // sufixo -> assinatura da Betalabs (paga por fora: usa a regra off-line com o valor da Betalabs)
    const offlineTrocou = new Map(); // sufixo -> assinatura que hoje paga no cartão ou boleto pela Betalabs (a regra off-line para)
    if (BL) {
      const usadas = new Set();
      for (const o of R.offline || []) { const a = BL.find((x) => !SERIE_DA_FORMA[x.forma] && !usadas.has(x) && mesmoNome(o.cliente, x.cliente)) || BL.find((x) => !usadas.has(x) && mesmoNome(o.cliente, x.cliente)); if (!a) continue;
        usadas.add(a);
        if (SERIE_DA_FORMA[a.forma]) { offlineTrocou.set(o.sufixo, a); avisos.push(o.cliente + " estava nas regras pagando por fora (" + o.forma + "), mas na Betalabs paga por " + a.forma + ": entrou nas assinaturas por " + a.forma + " e saiu do previsto por fora."); }
        else offlineLigada.set(o.sufixo, a);
      }
      for (const a of (B.avisos || [])) avisos.push(a);
    }

    // projetado refeito (08/12/2026, Adriano: "nossa única certeza é o faturamento do clube"): com B.custo, o custo do Clube sai
    // de cada assinatura ativa × a configuração dela (tela Custos): café (gramas × custo do grama, ou
    // à mão), embalagem e frete por envio, taxas pela forma de pagamento. Ver fluxo/projetado.js.
    const CU = BL && B.custo ? B.custo : null;
    // taxa do cartão: a da tela Custos (o que a Pagar.me cobrou de verdade no fluxo, 09/12/2026); sem ela, a das regras do painel
    const txCartao = CU && CU.cartaoPct > 0 ? CU.cartaoPct : Number(P.taxaCartao || 0), deOnde = CU && CU.cartaoPct > 0 ? "pela taxa do cartão da tela Custos" : "pelas regras do painel";
    const gMes = (a, ym) => { const c = a.cfg || {}, v = c.porMes && c.porMes[ym]; return v !== "" && v != null && isFinite(Number(v)) ? Number(v) : Number(c.gramas != null ? c.gramas : a.gramas || 0); };
    const cafeC = (a, ym) => (a.cfg && a.cfg.cafeMaoC != null ? a.cfg.cafeMaoC : Math.round((gMes(a, ym) * CU.porKgC) / 1000));
    const freteMes = new Map(); // ym -> centavos do frete das assinaturas (com B.custo)

    // 1) assinaturas e café, mês a mês
    const fatOrcado = new Map(); // ym -> centavos das receitas orçadas pelas regras (valor restante)
    for (const ym of meses) {
      const A = BL ? {} : assinantesDoMes(R, ym);
      // só a regra off-line que vale neste mês segura a assinatura; encerrada a regra, a assinatura segue pela Betalabs
      const ligadaBL = new Set((R.offline || []).filter((o) => ativo(o, ym) && offlineLigada.has(o.sufixo)).map((o) => offlineLigada.get(o.sufixo)));
      const ativasBL = BL ? BL.filter((a) => !a.ate || ym <= a.ate).map((a) => (ligadaBL.has(a) ? Object.assign({}, a, { __ligada: true }) : a)) : [];
      const totBL = (forma) => { let c = 0, n = 0; for (const a of ativasBL) if (!a.__ligada && SERIE_DA_FORMA[a.forma] === SERIE_DA_FORMA[forma]) { c += a.valorC; n++; } return { c, n }; };
      const tot0 = (forma) => { let c = 0, n = 0; for (const pl in A[forma] || {}) { const q = A[forma][pl]; if (q > 0) { c += q * precoC(pl); n += q; } } return { c, n }; };
      const tot = (forma) => (BL ? totBL(forma) : tot0(forma));
      let receita = 0, g = 0, cafeMesC = 0, embMesC = 0, freteMesC = 0, nBoleto = 0, pixC = 0;
      for (const a of ativasBL) {
        g += CU ? gMes(a, ym) : Number(a.gramas || 0);
        if (CU) { cafeMesC += cafeC(a, ym); embMesC += a.cfg ? a.cfg.embC || 0 : 0; freteMesC += a.cfg ? a.cfg.freteC || 0 : 0; if (a.forma === "boleto") nBoleto++; if (a.forma === "pix") pixC += a.valorC; }
      }
      if (CU) freteMes.set(ym, freteMesC);
      for (const forma in A) for (const pl in A[forma]) if (A[forma][pl] > 0) g += A[forma][pl] * gramasDe(pl);
      const serieAss = [["asct", "cartao", "Assinaturas no cartão"], ["aspx", "pix", "Assinaturas por Pix"], ["asbl", "boleto", "Assinaturas por boleto"], ["asdp", "deposito", "Assinatura por depósito"]];
      let cartaoRest = 0;
      for (const [suf, forma, rot] of serieAss) {
        const s = S[suf]; if (!ativo(s, ym)) continue;
        if (BL && forma === "pix") continue; // Pix da Betalabs: um previsto por assinatura (abaixo)
        const t = tot(forma), id = idDe(ym, s.dia, suf), rest = restante(id, t.c);
        if (BL && !t.n && !consumo.has(id) && !docs.has(id)) continue;
        por(ym, s.dia, suf, { tipo: "entrada", categoria: "assinaturas", conta: s.conta, forma: s.forma, orcamento: reais(t.c), valor: reais(rest),
          descricao: rot + ", orçamento do mês (" + t.n + (t.n === 1 ? " assinante)" : " assinantes)"),
          obs: BL ? "Gerado sozinho pelas assinaturas ativas na Betalabs: soma da última cobrança de cada uma (valor real, com frete e desconto). Pausadas, em atraso e canceladas ficam fora. O valor é o orçamento menos os recebimentos já ligados a ele."
            : "Gerado pelas regras do painel: assinantes ativos × preço de tabela, valor cheio (relatório de assinantes " + (R.relatorioAssinantes || "") + "). O valor é o orçamento menos os recebimentos já ligados a ele." });
        receita += rest + (consumo.get(id) || 0);
        if (suf === "asct") cartaoRest = rest;
      }
      for (const o of R.offline || []) {
        if (!ativo(o, ym) || offlineTrocou.has(o.sufixo)) continue;
        const a = offlineLigada.get(o.sufixo);
        if (a && a.ate && ym > a.ate) continue;
        const c = a ? a.valorC : precoC(o.plano), id = idDe(ym, o.dia, o.sufixo), rest = restante(id, c);
        if (!a) { g += gramasDe(o.plano); if (CU) cafeMesC += Math.round((gramasDe(o.plano) * CU.porKgC) / 1000); }
        por(ym, o.dia, o.sufixo, { tipo: "entrada", categoria: "assinaturas", conta: o.conta, forma: o.forma, contraparte: o.cliente, orcamento: reais(c), valor: reais(rest),
          descricao: (a ? a.plano : o.plano) + ", " + o.cliente + " (" + mesBR(ym) + ")",
          obs: a ? "Assinatura que paga por fora (" + o.forma + "), com o valor da última cobrança na Betalabs. Gerado sozinho." : "Assinatura off-line, fora do relatório e da Pagar.me; controle manual. Gerado pelas regras do painel." });
        receita += rest + (consumo.get(id) || 0);
      }
      // Pix e outras formas da Betalabs sem regra off-line: um previsto por assinatura (o Pix das assinaturas cai direto no Sicredi,
      // não passa pela Pagar.me; o resto vai para a carteira)
      for (const a of ativasBL) {
        if (a.__ligada || SERIE_DA_FORMA[a.forma]) continue;
        const pix = a.forma === "pix", dia = pix ? 5 : 10, suf = "b" + String(a.id).replace(/\W/g, "");
        const id = idDe(ym, dia, suf), rest = restante(id, a.valorC);
        por(ym, dia, suf, { tipo: "entrada", categoria: "assinaturas", conta: pix ? "sicredi" : "carteira", forma: pix ? "pix" : "outro", ...(a.cliente ? { contraparte: a.cliente } : {}), orcamento: reais(a.valorC), valor: reais(rest),
          descricao: a.plano + (a.cliente ? ", " + a.cliente : "") + " (" + mesBR(ym) + ")", serieBL: true,
          obs: "Gerado sozinho pela assinatura " + a.id + " na Betalabs (" + (pix ? "Pix direto no Sicredi" : "pagamento fora da Pagar.me") + "), valor da última cobrança. Sai sozinho se a assinatura for pausada ou cancelada." });
        receita += rest + (consumo.get(id) || 0);
      }
      fatOrcado.set(ym, receita);
      if (ativo(S.astx, ym) && ativo(S.asct, ym)) {
        const txB = CU ? nBoleto * CU.boletoC : 0, tx = Math.round(cartaoRest * txCartao) + txB;
        por(ym, S.astx.dia, "astx", { tipo: "saida", categoria: "taxas-pagamento", conta: S.astx.conta, forma: "outro", contraparte: "Pagar.me", orcamentoTaxa: true, valor: reais(tx),
          descricao: "Taxas Pagar.me sobre as assinaturas no cartão (" + pct(txCartao) + ")" + (txB ? " e no boleto" : ""),
          obs: "Gerado " + deOnde + ": " + pct(txCartao) + " sobre o orçamento restante das assinaturas no cartão (" + brl(cartaoRest) + ")" + (txB ? " + " + nBoleto + " boleto(s) × " + brl(CU.boletoC) : "") + "." });
      }
      // Pix das assinaturas (Safe2Pay): taxa à parte, no Sicredi; o realizado da mesma categoria e conta no mês desconta
      if (CU && CU.pixPct > 0 && pixC > 0) {
        const c = Math.round(pixC * CU.pixPct), id = idDe(ym, 5, "aspt");
        por(ym, 5, "aspt", { tipo: "saida", categoria: "taxas-pagamento", conta: "sicredi", forma: "outro", contraparte: "Safe2Pay", orcamento: reais(c), valor: reais(restante(id, c)), orcamentoCat: "taxas-pagamento", orcamentoConta: "sicredi",
          descricao: "Taxas Safe2Pay sobre as assinaturas por Pix (" + pct(CU.pixPct) + ")",
          obs: "Projetado: " + pct(CU.pixPct) + " sobre as assinaturas por Pix do mês (" + brl(pixC) + "). As taxas do mês já lançadas no Sicredi descontam." });
      }
      // embalagens do Clube: envios do mês × embalagem de cada configuração
      if (CU && embMesC > 0) {
        const id = idDe(ym, CU.emb.dia, "emba");
        por(ym, CU.emb.dia, "emba", { tipo: "saida", categoria: "embalagens", conta: CU.emb.conta, forma: CU.emb.forma, orcamento: reais(embMesC), valor: reais(restante(id, embMesC)), orcamentoCat: "embalagens",
          descricao: "Embalagens do Clube, orçamento do mês (" + ativasBL.length + " envios)",
          obs: "Projetado: " + ativasBL.length + " assinaturas ativas × a embalagem de cada configuração (tela Custos). As compras de embalagem do mês descontam." });
      }
      const sc = S.cafo;
      if (ativo(sc, ym)) {
        // café do clube: gramas × (1 + quebra) × preço por kg, metade em cada boleto (centavos inteiros, arredondando para cima o meio centavo)
        // com B.custo: gramas de cada configuração × custo do grama (compras ÷ café que saiu), ou o café fixado à mão
        const metade = CU ? Math.round(cafeMesC / 2) : Math.round((g * (100 + Number(P.cafeQuebraPct || 1)) * Number(P.cafePrecoKg || 0)) / 2000);
        const kg = (g / 1000).toFixed(2).replace(".", ",");
        sc.dias.forEach((dia, i) => {
          const id = idDe(ym, dia, "cafo");
          por(ym, dia, "cafo", { tipo: "saida", categoria: "cafe", conta: sc.conta, forma: sc.forma, contraparte: sc.contraparte, orcamento: reais(metade), valor: reais(restante(id, metade)),
            descricao: "Café, orçamento do " + (i + 1) + "º boleto do mês (" + sc.contraparte + ")",
            obs: CU ? "Projetado: café do Clube, " + kg + " kg (assinaturas ativas × gramas de cada configuração) × " + brl(CU.porKgC) + " o kg (" + ({ mao: "fixado à mão", calculado: "compras de café ÷ café que saiu nos últimos 3 meses", regras: "preço por kg das regras" }[CU.fonteKg] || "sem custo do kg") + "), metade em cada boleto. O valor é o orçamento menos as compras ligadas a ele."
              : "Gerado pelas regras do painel: café do clube, " + kg + " kg (assinantes × gramas do plano) + quebra × preço por kg, metade em cada boleto. O valor é o orçamento menos as compras ligadas a ele. Compra extra para estoque não entra aqui." });
        });
      }
      if (ativo(S.fbor, ym)) {
        const c = cent(P.orcamentoAnuncios || 0), id = idDe(ym, S.fbor.dia, "fbor");
        por(ym, S.fbor.dia, "fbor", { tipo: "saida", categoria: "anuncios", conta: S.fbor.conta, forma: S.fbor.forma, contraparte: "Meta (Facebook)", orcamento: reais(c), valor: reais(restante(id, c)),
          descricao: "Anúncios Facebook/Instagram, orçamento do mês", obs: "Gerado pelas regras do painel: orçamento de anúncios por fatura. O valor é o orçamento menos as cobranças ligadas a ele (Facebook no cartão e Meta pelo Safe2Pay)." });
      }
      for (const f of R.fixas || []) {
        if (!ativo(f, ym)) continue;
        const b = { tipo: f.tipo, categoria: f.categoria, conta: f.conta, valor: f.valor, descricao: f.descricao, obs: f.sugerida ? f.obs || "Conta fixa sugerida pelo realizado." : "Recorrência mensal, gerada pelas regras do painel." };
        if (f.forma) b.forma = f.forma; if (f.contraparte) b.contraparte = f.contraparte;
        // fixa com orcamento: true (assinaturas no cartão): vira orçamento; a cobrança real da fatura liga a ele (orcamentoDe) e desconta
        if (f.orcamento) { const c = cent(f.valor); b.orcamento = reais(c); b.valor = reais(restante(idDe(ym, f.dia, f.sufixo), c)); b.obs = "Recorrência mensal, gerada pelas regras do painel. Orçamento: o valor é o orçamento menos as cobranças da fatura ligadas a ele."; }
        por(ym, f.dia, f.sufixo, b);
      }
    }

    // assinatura da Betalabs que saiu (pausada, cancelada, mudou de forma): o previsto dela de hoje em diante sai, se nada foi ligado a ele
    const apagar = [];
    if (BL) for (const [id, d] of docs) {
      if (!d || desejado.has(id) || d.status !== "previsto" || d.fixo === true || d.origem !== "regras" || !(d.serieBL || offlineTrocou.has(d.regra))) continue;
      if (String(d.data || "") < hoje || consumo.has(id)) continue;
      apagar.push(id);
    }
    const sai = new Set(apagar);

    // 2) faturamento por competência: vendas lançadas (fora as que as regras geram) mais as receitas orçadas acima
    const receitaCat = new Set(R.categoriasReceita || []);
    const fatLanc = new Map();
    for (const [id, d] of docs) {
      if (!d || d.tipo !== "entrada" || !receitaCat.has(d.categoria) || desejado.has(id) || sai.has(id)) continue;
      const ym = compDe(d); fatLanc.set(ym, (fatLanc.get(ym) || 0) + cent(d.valor));
    }
    const faturamento = (ym) => (fatLanc.get(ym) || 0) + (fatOrcado.get(ym) || 0);

    for (const ym of meses) {
      if (ativo(S.frto, ym)) {
        const base = faturamento(ym), c = CU ? freteMes.get(ym) || 0 : Math.round(base * Number(P.freteSobreFaturamento || 0)), id = idDe(ym, S.frto.dia, "frto");
        por(ym, S.frto.dia, "frto", { tipo: "saida", categoria: "fretes", conta: S.frto.conta, forma: S.frto.forma, contraparte: "Lithium Software (Frenet)", orcamento: reais(c), valor: reais(restante(id, c)),
          descricao: "Frete Frenet (Lithium Software), orçamento do mês", obs: CU ? "Projetado: assinaturas ativas × o frete de cada configuração (tela Custos). Venda avulsa entra quando acontece. O valor é o orçamento menos os pagamentos ligados a ele."
            : "Gerado pelas regras do painel: " + pct(P.freteSobreFaturamento) + " do faturamento bruto do mês (" + brl(base) + "). O valor é o orçamento menos os pagamentos ligados a ele." });
      }
      if (ativo(S.das1, ym)) {
        const comp = addM(ym, -1), base = faturamento(comp), c = Math.round(base * Number(P.aliquotaDas || 0));
        por(ym, S.das1.dia, "das1", { tipo: "saida", categoria: "impostos", conta: S.das1.conta, forma: S.das1.forma, contraparte: "Receita Federal (Simples Nacional)", valor: reais(c),
          descricao: "DAS Simples Nacional, competência " + mesBR(comp),
          obs: "ESTIMATIVA gerada pelas regras do painel: " + pct(P.aliquotaDas) + " sobre o faturamento bruto de " + mesBR(comp) + " (" + brl(base) + (comp > mesAtual ? ", orçado" : ", vendas lançadas no painel") + "). Quando a guia chegar, gravar o valor dela com fixo: true." });
      }
    }

    // 3) compara com o banco
    const CAMPOS = ["tipo", "categoria", "conta", "valor", "orcamento", "data", "status"];
    const mudancas = [];
    const igual = (a, b) => (typeof a === "number" || typeof b === "number" ? cent(a) === cent(b) : (a == null ? "" : String(a)) === (b == null ? "" : String(b)));
    for (const [id, alvo] of desejado) {
      const atual = docs.get(id);
      if (!atual) { mudancas.push({ op: "criar", id, depois: alvo, campos: ["novo"] }); continue; }
      if (atual.status === "realizado" || atual.fixo === true) continue;
      const dif = CAMPOS.filter((k) => k in alvo && !igual(atual[k], alvo[k]));
      if (!dif.length) continue;
      const novo = Object.assign({}, atual);
      for (const k of dif) novo[k] = alvo[k];
      novo.descricao = alvo.descricao; novo.obs = alvo.obs; novo.regra = alvo.regra;
      mudancas.push({ op: "alterar", id, antes: atual, depois: novo, campos: dif });
    }
    for (const id of apagar) mudancas.push({ op: "apagar", id, antes: docs.get(id), depois: null, campos: ["apagar"] });
    // orçamentos do mês atual: só o saldo (orçamento menos o consumo ligado), nunca o orçamento cheio. Orçamento por categoria
    // (orcamentoCat, do projetado: embalagens, taxa do Pix): desconta também o realizado do mês na categoria (e na conta, se dita)
    const usoCat = (cat, conta, ym) => { let c = 0; for (const [, x] of docs) if (x && x.status === "realizado" && x.tipo === "saida" && x.categoria === cat && (!conta || x.conta === conta) && !x.orcamentoDe && String(x.data || "").slice(0, 7) === ym) c += cent(x.valor); return c; };
    for (const [id, d] of docs) {
      if (!d || d.status !== "previsto" || d.fixo === true || d.orcamento == null || desejado.has(id)) continue;
      if (String(d.data || "").slice(0, 7) !== mesAtual) continue;
      const uc = d.orcamentoCat ? usoCat(d.orcamentoCat, d.orcamentoConta, mesAtual) : 0;
      const v = reais(Math.max(0, restante(id, cent(d.orcamento)) - uc));
      if (!igual(d.valor, v) && (consumo.has(id) || uc > 0)) mudancas.push({ op: "alterar", id, antes: d, depois: Object.assign({}, d, { valor: v }), campos: ["valor"] });
    }
    // taxa do mês atual: acompanha o saldo do orçamento do cartão (a taxa do que já liberou vem no relatório do Pagar.me)
    if (S.astx && S.asct) {
      const idT = idDe(mesAtual, S.astx.dia, "astx"), idC = idDe(mesAtual, S.asct.dia, "asct");
      const t = docs.get(idT), c = docs.get(idC);
      if (t && c && t.status === "previsto" && t.fixo !== true && t.orcamentoTaxa && c.orcamento != null && !desejado.has(idT)) {
        const rest = restante(idC, cent(c.orcamento)), v = reais(Math.round(rest * txCartao));
        if (!igual(t.valor, v)) mudancas.push({ op: "alterar", id: idT, antes: t, depois: Object.assign({}, t, { valor: v,
          obs: "Gerado " + deOnde + ": " + pct(txCartao) + " sobre o orçamento restante das assinaturas no cartão (" + brl(rest) + ")." }), campos: ["valor"] });
      }
    }
    mudancas.sort((a, b) => (a.id < b.id ? -1 : 1));
    return { mudancas, avisos: [...new Set(avisos)], meses, desejado, faturamento: (ym) => faturamento(ym) };
  }

  return { planejar, assinantesDoMes, compDe, mesesNoBanco };
})();
// ImportarBC (importação de extratos) fica em importar.js, que a página também carrega
// No navegador ImportarBC já existe (importar.js carregado antes); no node vem do require
if (typeof module !== "undefined") module.exports = { RegrasBC, ImportarBC: require("./importar.js").ImportarBC };
