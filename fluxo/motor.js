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

  function planejar(docs, R, planos, hoje) {
    const P = R.parametros || {}, S = R.series || {};
    const precos = (planos && planos.precos) || {}, gramas = (planos && planos.gramasCafe) || {};
    const mesAtual = hoje.slice(0, 7), N = Math.max(1, Math.min(36, Number(R.mesesAFrente) || 24));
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

    // 1) assinaturas e café, mês a mês
    const fatOrcado = new Map(); // ym -> centavos das receitas orçadas pelas regras (valor restante)
    for (const ym of meses) {
      const A = assinantesDoMes(R, ym);
      const tot = (forma) => { let c = 0, n = 0; for (const pl in A[forma] || {}) { const q = A[forma][pl]; if (q > 0) { c += q * precoC(pl); n += q; } } return { c, n }; };
      let receita = 0, g = 0;
      for (const forma in A) for (const pl in A[forma]) if (A[forma][pl] > 0) g += A[forma][pl] * gramasDe(pl);
      const serieAss = [["asct", "cartao", "Assinaturas no cartão"], ["aspx", "pix", "Assinaturas por Pix"], ["asbl", "boleto", "Assinaturas por boleto"], ["asdp", "deposito", "Assinatura por depósito"]];
      let cartaoRest = 0;
      for (const [suf, forma, rot] of serieAss) {
        const s = S[suf]; if (!ativo(s, ym)) continue;
        const t = tot(forma), id = idDe(ym, s.dia, suf), rest = restante(id, t.c);
        por(ym, s.dia, suf, { tipo: "entrada", categoria: "assinaturas", conta: s.conta, forma: s.forma, orcamento: reais(t.c), valor: reais(rest),
          descricao: rot + ", orçamento do mês (" + t.n + (t.n === 1 ? " assinante)" : " assinantes)"),
          obs: "Gerado pelas regras do painel: assinantes ativos × preço de tabela, valor cheio (relatório de assinantes " + (R.relatorioAssinantes || "") + "). O valor é o orçamento menos os recebimentos já ligados a ele." });
        receita += rest + (consumo.get(id) || 0);
        if (suf === "asct") cartaoRest = rest;
      }
      for (const o of R.offline || []) {
        if (!ativo(o, ym)) continue;
        const c = precoC(o.plano), id = idDe(ym, o.dia, o.sufixo), rest = restante(id, c);
        g += gramasDe(o.plano);
        por(ym, o.dia, o.sufixo, { tipo: "entrada", categoria: "assinaturas", conta: o.conta, forma: o.forma, contraparte: o.cliente, orcamento: reais(c), valor: reais(rest),
          descricao: o.plano + ", " + o.cliente + " (" + mesBR(ym) + ")", obs: "Assinatura off-line, fora do relatório e da Pagar.me; controle manual. Gerado pelas regras do painel." });
        receita += rest + (consumo.get(id) || 0);
      }
      fatOrcado.set(ym, receita);
      if (ativo(S.astx, ym) && ativo(S.asct, ym)) {
        const tx = Math.round(cartaoRest * Number(P.taxaCartao || 0));
        por(ym, S.astx.dia, "astx", { tipo: "saida", categoria: "taxas-pagamento", conta: S.astx.conta, forma: "outro", contraparte: "Pagar.me", orcamentoTaxa: true, valor: reais(tx),
          descricao: "Taxas Pagar.me sobre as assinaturas no cartão (" + pct(P.taxaCartao) + ")",
          obs: "Gerado pelas regras do painel: " + pct(P.taxaCartao) + " sobre o orçamento restante das assinaturas no cartão (" + brl(cartaoRest) + ")." });
      }
      const sc = S.cafo;
      if (ativo(sc, ym)) {
        // café do clube: gramas × (1 + quebra) × preço por kg, metade em cada boleto (centavos inteiros, arredondando para cima o meio centavo)
        const metade = Math.round((g * (100 + Number(P.cafeQuebraPct || 1)) * Number(P.cafePrecoKg || 0)) / 2000);
        const kg = (g / 1000).toFixed(2).replace(".", ",");
        sc.dias.forEach((dia, i) => {
          const id = idDe(ym, dia, "cafo");
          por(ym, dia, "cafo", { tipo: "saida", categoria: "cafe", conta: sc.conta, forma: sc.forma, contraparte: sc.contraparte, orcamento: reais(metade), valor: reais(restante(id, metade)),
            descricao: "Café, orçamento do " + (i + 1) + "º boleto do mês (" + sc.contraparte + ")",
            obs: "Gerado pelas regras do painel: café do clube, " + kg + " kg (assinantes × gramas do plano) + quebra × preço por kg, metade em cada boleto. O valor é o orçamento menos as compras ligadas a ele. Compra extra para estoque não entra aqui." });
        });
      }
      if (ativo(S.fbor, ym)) {
        const c = cent(P.orcamentoAnuncios || 0), id = idDe(ym, S.fbor.dia, "fbor");
        por(ym, S.fbor.dia, "fbor", { tipo: "saida", categoria: "anuncios", conta: S.fbor.conta, forma: S.fbor.forma, contraparte: "Meta (Facebook)", orcamento: reais(c), valor: reais(restante(id, c)),
          descricao: "Anúncios Facebook/Instagram, orçamento do mês", obs: "Gerado pelas regras do painel: orçamento de anúncios por fatura. O valor é o orçamento menos as cobranças ligadas a ele (Facebook no cartão e Meta pelo Safe2Pay)." });
      }
      for (const f of R.fixas || []) {
        if (!ativo(f, ym)) continue;
        const b = { tipo: f.tipo, categoria: f.categoria, conta: f.conta, valor: f.valor, descricao: f.descricao, obs: "Recorrência mensal, gerada pelas regras do painel." };
        if (f.forma) b.forma = f.forma; if (f.contraparte) b.contraparte = f.contraparte;
        // fixa com orcamento: true (assinaturas no cartão): vira orçamento; a cobrança real da fatura liga a ele (orcamentoDe) e desconta
        if (f.orcamento) { const c = cent(f.valor); b.orcamento = reais(c); b.valor = reais(restante(idDe(ym, f.dia, f.sufixo), c)); b.obs = "Recorrência mensal, gerada pelas regras do painel. Orçamento: o valor é o orçamento menos as cobranças da fatura ligadas a ele."; }
        por(ym, f.dia, f.sufixo, b);
      }
    }

    // 2) faturamento por competência: vendas lançadas (fora as que as regras geram) mais as receitas orçadas acima
    const receitaCat = new Set(R.categoriasReceita || []);
    const fatLanc = new Map();
    for (const [id, d] of docs) {
      if (!d || d.tipo !== "entrada" || !receitaCat.has(d.categoria) || desejado.has(id)) continue;
      const ym = compDe(d); fatLanc.set(ym, (fatLanc.get(ym) || 0) + cent(d.valor));
    }
    const faturamento = (ym) => (fatLanc.get(ym) || 0) + (fatOrcado.get(ym) || 0);

    for (const ym of meses) {
      if (ativo(S.frto, ym)) {
        const base = faturamento(ym), c = Math.round(base * Number(P.freteSobreFaturamento || 0)), id = idDe(ym, S.frto.dia, "frto");
        por(ym, S.frto.dia, "frto", { tipo: "saida", categoria: "fretes", conta: S.frto.conta, forma: S.frto.forma, contraparte: "Lithium Software (Frenet)", orcamento: reais(c), valor: reais(restante(id, c)),
          descricao: "Frete Frenet (Lithium Software), orçamento do mês", obs: "Gerado pelas regras do painel: " + pct(P.freteSobreFaturamento) + " do faturamento bruto do mês (" + brl(base) + "). O valor é o orçamento menos os pagamentos ligados a ele." });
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
    // orçamentos do mês atual: só o saldo (orçamento menos o consumo ligado), nunca o orçamento cheio
    for (const [id, d] of docs) {
      if (!d || d.status !== "previsto" || d.fixo === true || d.orcamento == null || desejado.has(id)) continue;
      if (String(d.data || "").slice(0, 7) !== mesAtual) continue;
      const v = reais(restante(id, cent(d.orcamento)));
      if (!igual(d.valor, v) && consumo.has(id)) mudancas.push({ op: "alterar", id, antes: d, depois: Object.assign({}, d, { valor: v }), campos: ["valor"] });
    }
    // taxa do mês atual: acompanha o saldo do orçamento do cartão (a taxa do que já liberou vem no relatório do Pagar.me)
    if (S.astx && S.asct) {
      const idT = idDe(mesAtual, S.astx.dia, "astx"), idC = idDe(mesAtual, S.asct.dia, "asct");
      const t = docs.get(idT), c = docs.get(idC);
      if (t && c && t.status === "previsto" && t.fixo !== true && t.orcamentoTaxa && c.orcamento != null && !desejado.has(idT)) {
        const rest = restante(idC, cent(c.orcamento)), v = reais(Math.round(rest * Number(P.taxaCartao || 0)));
        if (!igual(t.valor, v)) mudancas.push({ op: "alterar", id: idT, antes: t, depois: Object.assign({}, t, { valor: v,
          obs: "Gerado pelas regras do painel: " + pct(P.taxaCartao) + " sobre o orçamento restante das assinaturas no cartão (" + brl(rest) + ")." }), campos: ["valor"] });
      }
    }
    mudancas.sort((a, b) => (a.id < b.id ? -1 : 1));
    return { mudancas, avisos: [...new Set(avisos)], meses, faturamento: (ym) => faturamento(ym) };
  }

  return { planejar, assinantesDoMes, compDe };
})();
// ImportarBC (importação de extratos) fica em importar.js, que a página também carrega
// No navegador ImportarBC já existe (importar.js carregado antes); no node vem do require
if (typeof module !== "undefined") module.exports = { RegrasBC, ImportarBC: require("./importar.js").ImportarBC };
