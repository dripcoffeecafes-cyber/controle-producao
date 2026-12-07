// Relatórios: monte um relatório escolhendo a base (Vendas, Clientes ou Vendas com dados do cliente), as colunas
// (marcar, desmarcar e mudar a ordem), os filtros e o agrupamento (soma, contagem e ticket médio).
// Salva modelos em fluxo/banco/relatorios (só os sócios leem e gravam), baixa CSV e imprime / salva em PDF.
// Usa os mesmos dados já ligados de Vendas e Clientes (painel.js): não lê nada de novo e não altera nada nas APIs.
import * as M from './vendas-modelo.js';
import * as U from './gestao-ui.js';
import * as C from './clientes-modelo.js';

const { esc } = U;

export function criarRelatorios(ctx) {
  // ctx: { store, pode, dados: () => { vendas, clientes, porId, deVenda } | null, estadoDados: () => { carregando, erro },
  //        abrirVenda: id => void, abrirCliente: id => void, toast, quem, hoje? }
  const hoje = () => (ctx.hoje ? ctx.hoje() : M.hojeISO());
  const area = document.querySelector('#areaRelatorios');
  const R = { base: 'vendas', cols: null, F: null, agrupar: '', ord: null, gord: { col: 'soma', dir: 'desc' }, lim: 200, modelo: '', salvos: [], nomeNovo: '', aberto: true };

  function conectar() {
    R.salvos = [];
    const s = ctx.store();
    if (!ctx.pode() || !s?.onFluxo) return [];
    return [s.onFluxo('relatorios', mapa => { R.salvos = [...mapa].map(([id, d]) => ({ ...d, id })).filter(x => !x.apagado).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR')); if (!area.hidden) render(); }, () => { R.salvos = []; })];
  }

  // ---------- o que dá para usar em cada base ----------
  const nomeForma = v => M.FORMAS[v.forma] || 'Outras';
  const resumoItens = v => (v.itens || []).map(i => `${i.qtd > 1 ? `${i.qtd}× ` : ''}${i.nome}`).join(', ');
  const distintos = (lista, f) => [...new Set(lista.flatMap(x => { const v = f(x); return Array.isArray(v) ? v : [v]; }).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR')).map(x => ({ v: String(x), t: String(x) }));
  const tagsCliente = c => [c.assinante ? 'assinante' : '', c.clube ? 'clube' : '', c.pedidos > 1 ? 'recompra' : '', c.pedidos === 0 ? 'semcompra' : '', c.cadastro ? 'cadastro' : 'semcadastro'].filter(Boolean);
  const TAGS = [{ v: 'assinante', t: 'Assinatura viva no Clube' }, { v: 'clube', t: 'Já foi do Clube' }, { v: 'recompra', t: 'Comprou mais de uma vez' }, { v: 'semcompra', t: 'Sem compras' }, { v: 'cadastro', t: 'Com cadastro da Betalabs' }, { v: 'semcadastro', t: 'Cadastro ainda não copiado' }];
  // cadastro completo da Betalabs (copiado pelo coletor; só os sócios leem)
  const doc = c => (c?.cadastro?.documento || '');
  const nasc = c => c?.cadastro?.nascimento || '';
  const endereco = c => C.enderecoTexto(c?.cadastro?.enderecos?.[0]);
  const ORIGENS = [{ v: 'api', t: 'Automática (API)' }, { v: 'manual', t: 'Lançada à mão' }];

  function colunasDe(base, D) {
    const cli = v => D.porId.get(D.deVenda.get(v.id));
    const venda = [
      { id: 'data', nome: 'Data', tipo: 'data', valor: v => v.data },
      { id: 'mes', nome: 'Mês', tipo: 'mes', valor: v => v.data.slice(0, 7) },
      { id: 'cliente', nome: 'Cliente', tipo: 'texto', valor: v => cli(v)?.nome || C.NAO_INFORMADO },
      { id: 'itens', nome: 'Itens', tipo: 'texto', valor: resumoItens },
      { id: 'qtd', nome: 'Unidades', tipo: 'numero', valor: v => (v.itens || []).reduce((s, i) => s + (Number(i.qtd) || 0), 0) },
      { id: 'canal', nome: 'Canal', tipo: 'texto', valor: v => M.NOME_CANAL[v.canal] || '' },
      { id: 'origem', nome: 'Origem', tipo: 'texto', valor: v => (v.manual ? 'Manual' : 'API') },
      { id: 'fonte', nome: 'Fonte', tipo: 'texto', valor: v => v.fonte || '' },
      { id: 'forma', nome: 'Pagamento', tipo: 'texto', valor: nomeForma },
      { id: 'situacao', nome: 'Situação', tipo: 'texto', valor: v => v.situacao || '' },
      { id: 'ref', nome: 'Nº na fonte', tipo: 'texto', valor: v => v.ref || v.betalabs || '' },
      { id: 'valor', nome: 'Valor', tipo: 'moeda', valor: v => v.valor },
      { id: 'liquido', nome: 'Líquido', tipo: 'moeda', valor: v => (v.liquido != null ? v.liquido : null) },
    ];
    if (base === 'vendas') return venda;
    if (base === 'cruzada') return [...venda,
      { id: 'cEmail', nome: 'E-mail do cliente', tipo: 'texto', valor: v => cli(v)?.email || '' },
      { id: 'cTelefone', nome: 'Telefone do cliente', tipo: 'texto', valor: v => cli(v)?.telefone || '' },
      { id: 'cCidade', nome: 'Cidade', tipo: 'texto', valor: v => cli(v)?.cidade || '' },
      { id: 'cUf', nome: 'UF', tipo: 'texto', valor: v => cli(v)?.uf || '' },
      { id: 'cPedidos', nome: 'Pedidos do cliente', tipo: 'numero', valor: v => cli(v)?.pedidos ?? null },
      { id: 'cTotal', nome: 'Total do cliente', tipo: 'moeda', valor: v => cli(v)?.total ?? null },
      { id: 'cTicket', nome: 'Ticket do cliente', tipo: 'moeda', valor: v => (cli(v)?.pedidos ? cli(v).ticket : null) },
      { id: 'cDesde', nome: 'Cliente desde', tipo: 'data', valor: v => cli(v)?.primeira || '' },
      { id: 'cClube', nome: 'Assinante do Clube', tipo: 'sim', valor: v => (cli(v) ? cli(v).clube : null) },
    ];
    return [
      { id: 'nome', nome: 'Cliente', tipo: 'texto', valor: c => c.nome },
      { id: 'tipo', nome: 'Tipo', tipo: 'texto', valor: c => (!c.cadastro ? '' : c.cadastro.pj ? 'Empresa' : 'Pessoa') },
      { id: 'documento', nome: 'CPF/CNPJ', tipo: 'texto', valor: doc },
      { id: 'email', nome: 'E-mail', tipo: 'texto', valor: c => c.email },
      { id: 'telefone', nome: 'Telefone', tipo: 'texto', valor: c => c.telefone },
      { id: 'nascimento', nome: 'Nascimento', tipo: 'data', valor: nasc },
      { id: 'endereco', nome: 'Endereço', tipo: 'texto', valor: endereco },
      { id: 'cidade', nome: 'Cidade', tipo: 'texto', valor: c => c.cidade },
      { id: 'uf', nome: 'UF', tipo: 'texto', valor: c => c.uf },
      { id: 'tags', nome: 'Etiquetas na Betalabs', tipo: 'lista', valor: c => c.cadastro?.tags || [] },
      { id: 'desde', nome: 'Cadastro desde', tipo: 'data', valor: c => c.clienteDesde },
      { id: 'codigo', nome: 'Código na Betalabs', tipo: 'texto', valor: c => c.idBetalabs },
      { id: 'pedidos', nome: 'Pedidos', tipo: 'numero', valor: c => c.pedidos },
      { id: 'total', nome: 'Total comprado', tipo: 'moeda', valor: c => c.total },
      { id: 'ticket', nome: 'Ticket médio', tipo: 'moeda', valor: c => (c.pedidos ? c.ticket : null) },
      { id: 'primeira', nome: 'Primeira compra', tipo: 'data', valor: c => c.primeira },
      { id: 'ultima', nome: 'Última compra', tipo: 'data', valor: c => c.ultima },
      { id: 'clube', nome: 'Assinante do Clube', tipo: 'sim', valor: c => c.clube },
      { id: 'assinante', nome: 'Assinatura viva', tipo: 'sim', valor: c => c.assinante },
      { id: 'canais', nome: 'Canais', tipo: 'lista', valor: c => [...c.canais].map(x => M.NOME_CANAL[x] || x) },
      { id: 'cadastro', nome: 'Cadastro copiado', tipo: 'sim', valor: c => !!c.cadastro },
    ];
  }
  const COLS_INICIO = {
    vendas: ['data', 'cliente', 'itens', 'canal', 'origem', 'forma', 'situacao', 'valor'],
    cruzada: ['data', 'cliente', 'cCidade', 'cUf', 'canal', 'valor', 'cPedidos', 'cTotal'],
    clientes: ['nome', 'email', 'telefone', 'cidade', 'uf', 'pedidos', 'total', 'ultima'],
  };

  function defDe(base, D) {
    if (base === 'clientes') return [
      { campo: 'busca', rotulo: 'Busca', tipo: 'busca', dica: 'Nome, e-mail, telefone, cidade', de: c => [c.nome, c.email, c.telefone, doc(c), c.cidade, c.uf, ...(c.cadastro?.tags || [])].join(' ') },
      { campo: 'periodo', rotulo: 'Última compra', tipo: 'periodo', de: c => c.ultima },
      { campo: 'tipo', rotulo: 'Situação', tipo: 'opcoes', de: tagsCliente, opcoes: TAGS },
      { campo: 'canal', rotulo: 'Canal', tipo: 'opcoes', de: c => [...c.canais], opcoes: M.CANAIS.map(c => ({ v: c.id, t: c.nome })) },
      { campo: 'uf', rotulo: 'UF', tipo: 'opcoes', de: c => c.uf || '', opcoes: distintos(D.clientes, c => c.uf) },
      { campo: 'total', rotulo: 'Total R$', tipo: 'faixa', de: c => c.total },
      { campo: 'pedidos', rotulo: 'Pedidos', tipo: 'faixa', de: c => c.pedidos },
    ];
    const cli = v => D.porId.get(D.deVenda.get(v.id));
    const def = [
      { campo: 'busca', rotulo: 'Busca', tipo: 'busca', dica: 'Cliente, produto ou nº do pedido', de: v => [cli(v)?.nome || v.cliente?.nome, resumoItens(v), v.ref, v.betalabs, v.descricao].join(' ') },
      { campo: 'periodo', rotulo: 'Período', tipo: 'periodo', de: v => v.data },
      { campo: 'canal', rotulo: 'Canal', tipo: 'opcoes', de: v => v.canal, opcoes: M.CANAIS.map(c => ({ v: c.id, t: c.nome })) },
      { campo: 'origem', rotulo: 'Origem', tipo: 'opcoes', de: v => (v.manual ? 'manual' : 'api'), opcoes: ORIGENS },
      { campo: 'fonte', rotulo: 'Fonte', tipo: 'opcoes', de: v => v.fonte, opcoes: distintos(D.vendas, v => v.fonte) },
      { campo: 'forma', rotulo: 'Pagamento', tipo: 'opcoes', de: nomeForma, opcoes: distintos(D.vendas, nomeForma) },
      { campo: 'situacao', rotulo: 'Situação', tipo: 'opcoes', de: v => v.situacao, opcoes: distintos(D.vendas, v => v.situacao) },
      { campo: 'valor', rotulo: 'Valor R$', tipo: 'faixa', de: v => v.valor },
      { campo: 'cliente', rotulo: 'Cliente', tipo: 'opcoes', semLista: true, de: v => D.deVenda.get(v.id) || '', opcoes: (R.F?.cliente || []).map(id => ({ v: id, t: D.porId.get(id)?.nome || 'cliente' })) },
    ];
    if (base === 'cruzada') def.splice(8, 0,
      { campo: 'cuf', rotulo: 'UF do cliente', tipo: 'opcoes', de: v => cli(v)?.uf || '', opcoes: distintos(D.clientes, c => c.uf) },
      { campo: 'ctipo', rotulo: 'Cliente', tipo: 'opcoes', de: v => (cli(v) ? tagsCliente(cli(v)) : []), opcoes: TAGS.filter(t => t.v !== 'semcompra') });
    return def;
  }

  // agrupamentos: chave e rótulo de cada linha; filtro: como abrir o grupo (vira filtro)
  function gruposDe(base, D) {
    const cli = v => D.porId.get(D.deVenda.get(v.id));
    if (base === 'clientes') return [
      { id: 'uf', nome: 'UF', chave: c => c.uf || '', rotulo: c => c.uf || 'Sem UF', filtro: k => ({ campo: 'uf', valor: k }) },
      { id: 'cidade', nome: 'Cidade', chave: c => (c.cidade ? `${c.cidade} / ${c.uf || ''}` : ''), rotulo: c => (c.cidade ? `${c.cidade}${c.uf ? ` / ${c.uf}` : ''}` : 'Sem cidade') },
      { id: 'safra', nome: 'Mês da 1ª compra', mes: true, chave: c => (c.primeira || '').slice(0, 7), rotulo: c => (c.primeira ? U.mesBR(c.primeira.slice(0, 7)) : 'Sem compras') },
      { id: 'clube', nome: 'Clube ou não', chave: c => (c.clube ? 'clube' : 'nao'), rotulo: c => (c.clube ? 'Assinantes do Clube' : 'Fora do Clube') },
      { id: 'tipo', nome: 'Pessoa ou empresa', chave: c => (!c.cadastro ? '' : c.cadastro.pj ? 'pj' : 'pf'), rotulo: c => (!c.cadastro ? 'Cadastro não copiado' : c.cadastro.pj ? 'Empresa' : 'Pessoa') },
    ];
    const g = [
      { id: 'mes', nome: 'Mês', mes: true, chave: v => v.data.slice(0, 7), rotulo: v => U.mesBR(v.data.slice(0, 7)) },
      { id: 'cliente', nome: 'Cliente', chave: v => D.deVenda.get(v.id) || '', rotulo: v => cli(v)?.nome || C.NAO_INFORMADO, filtro: k => ({ campo: 'cliente', valor: k }) },
      { id: 'canal', nome: 'Canal', chave: v => v.canal, rotulo: v => M.NOME_CANAL[v.canal] || v.canal, filtro: k => ({ campo: 'canal', valor: k }) },
      { id: 'situacao', nome: 'Situação', chave: v => v.situacao || '', rotulo: v => v.situacao || 'Sem situação', filtro: k => ({ campo: 'situacao', valor: k }) },
      { id: 'origem', nome: 'Origem (API ou manual)', chave: v => (v.manual ? 'manual' : 'api'), rotulo: v => (v.manual ? 'Lançada à mão' : 'Automática (API)'), filtro: k => ({ campo: 'origem', valor: k }) },
      { id: 'forma', nome: 'Pagamento', chave: nomeForma, rotulo: nomeForma, filtro: k => ({ campo: 'forma', valor: k }) },
      { id: 'fonte', nome: 'Fonte', chave: v => v.fonte || '', rotulo: v => v.fonte || 'Sem fonte', filtro: k => ({ campo: 'fonte', valor: k }) },
    ];
    if (base === 'cruzada') g.push({ id: 'cuf', nome: 'UF do cliente', chave: v => cli(v)?.uf || '', rotulo: v => cli(v)?.uf || 'Sem UF', filtro: k => ({ campo: 'cuf', valor: k }) });
    return g;
  }
  function agrupar(linhas, g, base) {
    const mapa = new Map();
    for (const l of linhas) {
      const k = g.chave(l) || '';
      if (!mapa.has(k)) mapa.set(k, { id: k || '—', chave: k, grupo: g.rotulo(l), contagem: 0, pedidos: 0, soma: 0 });
      const x = mapa.get(k);
      x.contagem++;
      if (base === 'clientes') { x.soma += l.total; x.pedidos += l.pedidos; } else { x.soma += Number(l.valor) || 0; x.pedidos++; }
    }
    const total = [...mapa.values()].reduce((s, x) => s + x.soma, 0);
    return [...mapa.values()].map(x => ({ ...x, ticket: x.pedidos ? x.soma / x.pedidos : null, pct: total ? x.soma / total : 0 }));
  }

  // ---------- modelos ----------
  const PRONTOS = [
    { id: 'p:canal', nome: 'Vendas do mês por canal', base: 'vendas', agrupar: 'canal', F: { ...faixaMes() } },
    { id: 'p:meses', nome: 'Faturamento mês a mês (12 meses)', base: 'vendas', agrupar: 'mes', F: { atalho: '12m' }, gord: { col: 'id', dir: 'asc' } },
    { id: 'p:top', nome: 'Clientes que mais compram', base: 'clientes', ord: { col: 'total', dir: 'desc' }, F: { pedidosMin: '1' } },
    { id: 'p:manual', nome: 'Vendas lançadas à mão', base: 'vendas', F: { origem: ['manual'], atalho: '90d' } },
    { id: 'p:uf', nome: 'Vendas por UF do cliente', base: 'cruzada', agrupar: 'cuf', F: { atalho: '12m' } },
    { id: 'p:safra', nome: 'Clientes novos por mês', base: 'clientes', agrupar: 'safra', gord: { col: 'id', dir: 'desc' } },
  ];
  function faixaMes() { return { atalho: 'mes' }; }

  function novoF(base, D, parcial = {}) {
    const F = U.filtroVazio(defDe(base, D));
    const { atalho, ...resto } = parcial;
    if (atalho) { const a = U.ATALHOS.find(x => x.id === atalho); if (a) [F.de, F.ate] = a.faixa(hoje()); }
    return { ...F, ...JSON.parse(JSON.stringify(resto)) };
  }
  function trocarBase(base, D) {
    R.base = base; R.cols = [...COLS_INICIO[base]]; R.F = novoF(base, D, base === 'clientes' ? {} : { atalho: 'mes' });
    R.agrupar = ''; R.ord = base === 'clientes' ? { col: 'total', dir: 'desc' } : { col: 'data', dir: 'desc' }; R.gord = { col: 'soma', dir: 'desc' }; R.lim = 200;
  }
  function usarModelo(m, D) {
    R.base = m.base || 'vendas';
    const validas = new Set(colunasDe(R.base, D).map(c => c.id));
    R.cols = (m.cols || COLS_INICIO[R.base]).filter(c => validas.has(c));
    if (!R.cols.length) R.cols = [...COLS_INICIO[R.base]];
    R.F = novoF(R.base, D, m.F || {});
    R.agrupar = m.agrupar || '';
    R.ord = m.ord || (R.base === 'clientes' ? { col: 'total', dir: 'desc' } : { col: 'data', dir: 'desc' });
    R.gord = m.gord || { col: 'soma', dir: 'desc' };
    R.lim = 200; R.modelo = m.id;
  }

  // ---------- tela ----------
  function montar() {
    const D = ctx.dados();
    if (!R.F) trocarBase('vendas', D);
    const todas = colunasDe(R.base, D);
    const def = defDe(R.base, D);
    const fonte = R.base === 'clientes' ? D.clientes : D.vendas;
    const linhas = U.aplicar(fonte, def, R.F);
    const cols = R.cols.map(id => todas.find(c => c.id === id)).filter(Boolean);
    const grupos = gruposDe(R.base, D);
    const g = grupos.find(x => x.id === R.agrupar) || null;
    const somaTotal = R.base === 'clientes' ? linhas.reduce((s, c) => s + c.total, 0) : linhas.reduce((s, v) => s + (Number(v.valor) || 0), 0);
    const pedidos = R.base === 'clientes' ? linhas.reduce((s, c) => s + c.pedidos, 0) : linhas.length;
    return { D, todas, def, linhas, cols, grupos, g, somaTotal, pedidos };
  }
  const colunasGrupo = (g, base) => [
    { id: 'id', nome: g.nome, tipo: 'texto', valor: x => (g.mes ? x.chave : x.grupo), html: x => esc(x.grupo) },
    { id: 'contagem', nome: base === 'clientes' ? 'Clientes' : 'Vendas', tipo: 'numero', valor: x => x.contagem },
    ...(base === 'clientes' ? [{ id: 'pedidos', nome: 'Pedidos', tipo: 'numero', valor: x => x.pedidos }] : []),
    { id: 'soma', nome: base === 'clientes' ? 'Total comprado' : 'Soma', tipo: 'moeda', valor: x => x.soma },
    { id: 'ticket', nome: 'Ticket médio', tipo: 'moeda', valor: x => x.ticket },
    { id: 'pct', nome: '% do total', tipo: 'numero', valor: x => Math.round(x.pct * 1000) / 10, html: x => `${(x.pct * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` },
  ];
  const NOMES_BASE = { vendas: 'Vendas', clientes: 'Clientes', cruzada: 'Vendas com dados do cliente' };

  function html() {
    const { todas, def, linhas, cols, grupos, g, somaTotal, pedidos } = montar();
    const marcadas = new Set(R.cols);
    const salvoAtual = R.salvos.find(s => s.id === R.modelo);
    const titulo = salvoAtual?.nome || PRONTOS.find(p => p.id === R.modelo)?.nome || `Relatório de ${NOMES_BASE[R.base].toLowerCase()}`;
    const periodo = R.F.de || R.F.ate ? `${R.F.de ? U.dataBR(R.F.de) : 'início'} a ${U.dataBR(R.F.ate || hoje())}` : 'todo o período';
    const chips = U.quantosAtivos(def, R.F);
    const resumo = `${U.numero(linhas.length)} ${R.base === 'clientes' ? (linhas.length === 1 ? 'cliente' : 'clientes') : (linhas.length === 1 ? 'venda' : 'vendas')}${R.base === 'clientes' ? ` · ${U.numero(pedidos)} pedidos` : ''} · ${U.moeda(somaTotal)}${pedidos ? ` · ticket médio ${U.moeda(somaTotal / pedidos)}` : ''}`;
    let tabelaHtml;
    if (g) {
      const gl = agrupar(linhas, g, R.base);
      const cg = colunasGrupo(g, R.base);
      tabelaHtml = U.tabela(cg, gl, { ordem: R.gord, vazio: 'Nada com esses filtros.', totais: gl.length ? { contagem: linhas.length, ...(R.base === 'clientes' ? { pedidos } : {}), soma: somaTotal, ticket: pedidos ? somaTotal / pedidos : null } : null, clicavel: !!g.filtro || !!g.mes, classe: 'rl-tabela' });
    } else {
      const totais = {};
      for (const c of cols) if (U.ehNum(c.tipo) && !/^c(Pedidos|Total|Ticket)$|^ticket$/.test(c.id)) totais[c.id] = linhas.reduce((s, l) => s + (Number(c.valor(l)) || 0), 0);
      tabelaHtml = cols.length ? U.tabela(cols, linhas, { ordem: R.ord, limite: R.lim, vazio: 'Nada com esses filtros. Tire um filtro ou aumente o período.', totais: linhas.length && Object.keys(totais).length ? totais : null, classe: 'rl-tabela' }) : U.estado('vazio', 'Marque pelo menos uma coluna.');
    }
    const opcaoModelo = m => `<option value="${esc(m.id)}"${m.id === R.modelo ? ' selected' : ''}>${esc(m.nome)}</option>`;
    return `
      <section class="ge-cartao rl-construtor no-print">
        <header><div><h3>Montar relatório</h3><p>Escolha a base, as colunas, os filtros e, se quiser, como agrupar. Os dados são os mesmos de Vendas e Clientes; nada é alterado nas APIs.</p></div>
          <div class="ge-acoes-cartao"><label class="ge-f"><span class="sr">Modelos</span><select data-modelo><option value="">Modelos…</option><optgroup label="Prontos">${PRONTOS.map(opcaoModelo).join('')}</optgroup>${R.salvos.length ? `<optgroup label="Salvos">${R.salvos.map(opcaoModelo).join('')}</optgroup>` : ''}</select></label></div></header>
        <div class="rl-passos">
          <fieldset class="rl-passo"><legend>1. Base</legend>
            <div class="ge-segmento" role="radiogroup" aria-label="Base">${Object.entries(NOMES_BASE).map(([id, t]) => `<button type="button" role="radio" aria-checked="${R.base === id}" data-base="${id}">${esc(t)}</button>`).join('')}</div>
          </fieldset>
          <fieldset class="rl-passo"><legend>2. Agrupar</legend>
            <select data-agrupar aria-label="Agrupar por"><option value="">Sem agrupar (uma linha por ${R.base === 'clientes' ? 'cliente' : 'venda'})</option>${grupos.map(x => `<option value="${x.id}"${x.id === R.agrupar ? ' selected' : ''}>Por ${esc(x.nome.toLowerCase())}</option>`).join('')}</select>
            <small class="ge-nota">${g ? 'Mostra soma, contagem e ticket médio de cada grupo. Toque num grupo para abrir as linhas dele.' : 'Agrupe para somar por mês, cliente, situação, origem…'}</small>
          </fieldset>
          <fieldset class="rl-passo rl-colunas"${g ? ' disabled' : ''}><legend>3. Colunas${g ? ' (sem agrupar)' : ''}</legend>
            <ol class="rl-cols">${[...cols, ...todas.filter(c => !marcadas.has(c.id))].map(c => {
              const i = R.cols.indexOf(c.id), on = i >= 0;
              return `<li class="${on ? 'on' : ''}"><label><input type="checkbox" data-col="${esc(c.id)}"${on ? ' checked' : ''}> ${esc(c.nome)}</label>${on ? `<span class="rl-mover"><button type="button" class="icon-btn" data-subir="${esc(c.id)}" aria-label="Subir ${esc(c.nome)}"${i === 0 ? ' disabled' : ''}>↑</button><button type="button" class="icon-btn" data-descer="${esc(c.id)}" aria-label="Descer ${esc(c.nome)}"${i === R.cols.length - 1 ? ' disabled' : ''}>↓</button></span>` : ''}</li>`;
            }).join('')}</ol>
          </fieldset>
        </div>
        <div class="rl-passo rl-filtros"><b>4. Filtros${chips ? ` (${chips})` : ''}</b>${U.barraFiltros(def, R.F, { hoje: hoje(), prefixo: 'r' })}</div>
        <div class="rl-salvar">
          <input data-nome-modelo placeholder="Nome para salvar este modelo" value="${esc(R.nomeNovo || salvoAtual?.nome || '')}" maxlength="60" autocomplete="off">
          <button type="button" class="btn" data-salvar>${salvoAtual ? 'Salvar alterações' : 'Salvar modelo'}</button>
          ${salvoAtual ? `<button type="button" class="btn" data-salvar-novo>Salvar como novo</button><button type="button" class="btn btn-perigo" data-apagar-modelo>Apagar modelo</button>` : ''}
          <p class="erro" data-erro-modelo role="alert"></p>
        </div>
      </section>
      <section class="ge-cartao rl-saida" id="saidaRelatorio">
        <header><div><h3>${esc(titulo)}</h3><p>${esc(NOMES_BASE[R.base])} · ${esc(periodo)}${g ? ` · agrupado por ${esc(g.nome.toLowerCase())}` : ''}<br><b>${esc(resumo)}</b></p></div>
          <div class="ge-acoes-cartao no-print"><button type="button" class="btn" data-csv-rel>Baixar CSV</button><button type="button" class="btn" data-imprimir>Imprimir ou PDF</button></div></header>
        <p class="rl-impresso so-impressao">Filtros: ${esc(chipsTexto(def))} · Gerado em ${esc(U.dataBR(hoje()))}</p>
        ${tabelaHtml}
      </section>`;
  }
  function chipsTexto(def) {
    const tmp = document.createElement('div');
    tmp.innerHTML = U.barraFiltros(def, R.F, { hoje: hoje() });
    const t = [...tmp.querySelectorAll('.ge-chip')].map(b => b.textContent.replace(/×$/, '').trim());
    return t.length ? t.join('; ') : 'nenhum';
  }

  function render({ foco = '' } = {}) {
    if (!area) return;
    const pag = h => `<div class="ge-pagina">${h}</div>`;
    if (!ctx.pode()) { area.innerHTML = pag(U.estado('semAcesso')); return; }
    const st = ctx.estadoDados();
    if (st.erro) { area.innerHTML = pag(U.estado('erro', 'Não foi possível carregar as vendas agora. Verifique a internet; os dados voltam sozinhos.')); return; }
    if (st.carregando || !ctx.dados()) { area.innerHTML = pag(U.estado('carregando', 'Lendo as vendas e os clientes.')); return; }
    const rol = window.scrollY;
    area.innerHTML = pag(html());
    ligar();
    if (foco) U.voltarFoco(area, foco);
    window.scrollTo(0, rol);
  }

  function ligar() {
    const D = ctx.dados();
    const de = o => { R.lim = 200; render(o); };
    area.querySelector('[data-modelo]')?.addEventListener('change', e => {
      const id = e.target.value; const m = PRONTOS.find(p => p.id === id) || R.salvos.find(s => s.id === id);
      if (m) { usarModelo(m, D); R.nomeNovo = ''; de(); }
    });
    area.querySelectorAll('[data-base]').forEach(b => b.addEventListener('click', () => { if (b.dataset.base !== R.base) { trocarBase(b.dataset.base, D); R.modelo = ''; R.nomeNovo = ''; de(); } }));
    area.querySelector('[data-agrupar]')?.addEventListener('change', e => {
      R.agrupar = e.target.value;
      const g = gruposDe(R.base, D).find(x => x.id === R.agrupar);
      R.gord = g?.mes ? { col: 'id', dir: 'asc' } : { col: 'soma', dir: 'desc' };
      de();
    });
    area.querySelectorAll('[data-col]').forEach(cb => cb.addEventListener('change', () => {
      const id = cb.dataset.col;
      R.cols = cb.checked ? [...R.cols, id] : R.cols.filter(x => x !== id);
      de();
    }));
    const mover = (id, d) => { const i = R.cols.indexOf(id), j = i + d; if (i < 0 || j < 0 || j >= R.cols.length) return; const c = [...R.cols]; [c[i], c[j]] = [c[j], c[i]]; R.cols = c; de({ foco: `[data-${d < 0 ? 'subir' : 'descer'}="${id}"]` }); };
    area.querySelectorAll('[data-subir]').forEach(b => b.addEventListener('click', () => mover(b.dataset.subir, -1)));
    area.querySelectorAll('[data-descer]').forEach(b => b.addEventListener('click', () => mover(b.dataset.descer, 1)));
    U.ligarBarra(area.querySelector('[data-barra="r"]'), defDe(R.base, D), R.F, de, { hoje: hoje() });
    const saida = area.querySelector('#saidaRelatorio');
    const g = gruposDe(R.base, D).find(x => x.id === R.agrupar);
    U.ligarTabela(saida, {
      ordem: g ? R.gord : R.ord,
      aoOrdenar: o => { if (g) R.gord = o; else R.ord = o; render(); },
      aoFiltrar: (campo, valor) => { U.alternar(R.F, campo, valor); de(); },
      aoMais: () => { R.lim += 500; render(); },
      aoAbrir: id => {
        if (g) { // abre o grupo: vira filtro e mostra as linhas
          const chave = id === '—' ? '' : id;
          if (g.mes && chave) { const fim = new Date(`${chave}-01T12:00:00`); fim.setMonth(fim.getMonth() + 1); fim.setDate(0); R.F.de = `${chave}-01`; R.F.ate = M.hojeISO(fim); }
          else if (g.filtro && chave) { const f = g.filtro(chave); R.F[f.campo] = [f.valor]; }
          else return;
          R.agrupar = ''; de(); return;
        }
        if (R.base === 'clientes') ctx.abrirCliente(id); else ctx.abrirVenda(id);
      },
    });
    area.querySelector('[data-nome-modelo]')?.addEventListener('input', e => { R.nomeNovo = e.target.value; });
    const err = area.querySelector('[data-erro-modelo]');
    const salvar = async comoNovo => {
      const nome = (area.querySelector('[data-nome-modelo]').value || '').trim();
      if (nome.length < 2) { err.textContent = 'Dê um nome ao modelo.'; area.querySelector('[data-nome-modelo]').focus(); return; }
      const atual = !comoNovo && R.salvos.find(s => s.id === R.modelo);
      const { busca, ...F } = R.F;
      const dados = { nome, base: R.base, cols: R.cols, F: { ...F, busca }, agrupar: R.agrupar, ord: R.ord, gord: R.gord, ...(atual ? { criadoEm: atual.criadoEm, criadoPor: atual.criadoPor, alteradoEm: new Date().toISOString(), alteradoPor: ctx.quem?.() || '' } : { criadoEm: new Date().toISOString(), criadoPor: ctx.quem?.() || '' }) };
      const id = atual ? atual.id : `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
      try {
        await ctx.store().gravarFluxo('relatorios', [{ id, dados: JSON.parse(JSON.stringify(dados)) }]);
        R.modelo = id; R.nomeNovo = '';
        ctx.toast?.(atual ? 'Modelo atualizado' : 'Modelo salvo');
        render();
      } catch (e) { err.textContent = e?.code === 'permission-denied' ? 'Sem permissão para salvar.' : 'Não consegui salvar. Confira a internet.'; }
    };
    area.querySelector('[data-salvar]')?.addEventListener('click', () => salvar(false));
    area.querySelector('[data-salvar-novo]')?.addEventListener('click', () => salvar(true));
    area.querySelector('[data-apagar-modelo]')?.addEventListener('click', async () => {
      const m = R.salvos.find(s => s.id === R.modelo);
      if (!m || !confirm(`Apagar o modelo "${m.nome}"? Só o modelo some; os dados continuam.`)) return;
      try { await ctx.store().gravarFluxo('relatorios', [{ id: m.id, dados: null }]); R.modelo = ''; ctx.toast?.('Modelo apagado'); render(); }
      catch { err.textContent = 'Não consegui apagar. Confira a internet.'; }
    });
    area.querySelector('[data-csv-rel]')?.addEventListener('click', baixarCSV);
    area.querySelector('[data-imprimir]')?.addEventListener('click', imprimir);
  }

  function baixarCSV() {
    const { linhas, cols, g } = montar();
    const nome = `relatorio-${R.base}${g ? `-por-${g.id}` : ''}-${hoje()}.csv`;
    if (g) { const cg = colunasGrupo(g, R.base); U.baixar(nome, U.csv(cg, U.ordenar(cg, agrupar(linhas, g, R.base), R.gord))); }
    else U.baixar(nome, U.csv(cols, U.ordenar(cols, linhas, R.ord)));
  }
  function imprimir() {
    const antes = R.lim;
    R.lim = 0; // imprime todas as linhas
    render();
    document.body.classList.add('imprimindo-relatorio');
    const fim = () => { document.body.classList.remove('imprimindo-relatorio'); R.lim = antes; render(); window.removeEventListener('afterprint', fim); };
    window.addEventListener('afterprint', fim);
    setTimeout(() => window.print(), 50);
  }

  return { conectar, render };
}
