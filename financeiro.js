// Financeiro (Etapa 1 do app de gestão): o que ainda vai cair na conta, por dia e por fonte.
// Quem grava os números é o coletor (repositório privado gestao-coletor), de hora em hora, só leitura
// no Pagar.me e no Mercado Pago. O app só lê o documento financeiro/recebiveis.
// Só aparece para quem tem financeiro: true em membros/{uid} (o administrador liga em Ajustes > Equipe).

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const FONTES = {
  pagarme: 'Pagar.me',
  mercadopago: 'Mercado Pago',
};

const real = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const realCurto = v => {
  const n = Number(v) || 0;
  return n >= 100000 ? `R$ ${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil` : real(n);
};
function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function somarDias(iso, n) {
  const [a, m, d] = iso.split('-').map(Number);
  const x = new Date(a, m - 1, d + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
function diaLegivel(iso) {
  const hoje = hojeISO();
  if (iso === hoje) return 'Hoje';
  if (iso === somarDias(hoje, 1)) return 'Amanhã';
  const [a, m, d] = iso.split('-').map(Number);
  return `${SEMANA[new Date(a, m - 1, d).getDay()]}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}
function haQuanto(isoHora) {
  const t = new Date(isoHora);
  if (isNaN(t)) return '';
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 2) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  return `em ${t.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${t.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}
const velho = isoHora => (Date.now() - new Date(isoHora)) > 3 * 3600 * 1000; // coletor roda de hora em hora

// Soma dos próximos N dias a partir de hoje (a coleta pode ter sido ontem: dias passados não contam)
export function totais(dados, hoje = hojeISO()) {
  const dias = (dados?.dias || []).filter(d => d.data >= hoje);
  const ate = n => dias.filter(d => d.data <= somarDias(hoje, n - 1)).reduce((s, d) => s + (d.total || 0), 0);
  return { dias, sete: ate(7), trinta: ate(30), tudo: dias.reduce((s, d) => s + (d.total || 0), 0) };
}

export function criarFinanceiro(ctx) {
  // ctx: { store: () => store, pode: () => boolean }
  const F = { dados: undefined, erro: null };
  const area = $('#areaFinanceiro');

  function conectar() {
    F.dados = undefined; F.erro = null;
    const s = ctx.store();
    if (!ctx.pode() || !s?.onFinanceiro) return [];
    return [s.onFinanceiro(
      d => { F.dados = d; F.erro = null; if (!area.hidden) render(); },
      err => { F.erro = err; if (!area.hidden) render(); })];
  }

  function htmlFonte(nome, f) {
    if (!f) return '';
    const atras = f.dadosDe && velho(f.dadosDe);
    const nota = !f.ok
      ? `<small class="fin-alerta">Não respondeu na última coleta.${f.dadosDe ? ` Números da coleta ${esc(haQuanto(f.dadosDe))}.` : ''}</small>`
      : atras ? `<small class="fin-alerta">Números da coleta ${esc(haQuanto(f.dadosDe))}.</small>` : '';
    const saldo = f.saldo
      ? `<small>Disponível para sacar: <b>${real(f.saldo.disponivel)}</b></small>` : '';
    return `<div class="fin-fonte">
      <span>${esc(FONTES[nome] || nome)}</span>
      <strong>${f.aReceber != null ? real(f.aReceber) : '–'}</strong>
      <small>a receber nos próximos 60 dias</small>
      ${saldo}${nota}
    </div>`;
  }

  function render() {
    if (!ctx.pode()) {
      area.innerHTML = `<div class="pagina-corpo"><div class="vazio"><h2>Sem acesso</h2><p>O Financeiro aparece só para quem a administração liberou.</p></div></div>`;
      return;
    }
    if (F.erro) {
      const msg = F.erro?.code === 'permission-denied'
        ? 'Sem permissão para ler o Financeiro. Saia e entre de novo com a sua conta.'
        : 'Não foi possível carregar o Financeiro agora. Verifique a internet.';
      area.innerHTML = `<div class="pagina-corpo"><div class="vazio"><h2>Financeiro</h2><p>${esc(msg)}</p></div></div>`;
      return;
    }
    if (F.dados === undefined) {
      area.innerHTML = `<div class="pagina-corpo"><p class="muted">Carregando…</p></div>`;
      return;
    }
    if (!F.dados) {
      area.innerHTML = `<div class="pagina-corpo"><div class="vazio"><h2>Ainda sem números</h2><p>Os recebíveis aparecem aqui depois da primeira coleta do Pagar.me e do Mercado Pago.</p></div></div>`;
      return;
    }
    const d = F.dados;
    const t = totais(d);
    const nomes = Object.keys(FONTES).filter(n => d.fontes?.[n]);
    const maior = Math.max(1, ...t.dias.map(x => x.total || 0));
    const linhas = t.dias.length ? t.dias.map(x => `
      <li>
        <div class="fin-dia"><b>${esc(diaLegivel(x.data))}</b>
          <small>${nomes.filter(n => x[n]).map(n => `${esc(FONTES[n])} ${real(x[n])}`).join(' · ')}</small>
        </div>
        <div class="fin-valor"><strong>${real(x.total)}</strong>
          <i style="width:${Math.max(4, Math.round((x.total / maior) * 100))}%"></i></div>
      </li>`).join('')
      : '<li class="fin-nada">Nada a receber nos próximos 60 dias.</li>';

    area.innerHTML = `<div class="pagina-corpo">
      <div class="resumo fin-resumo">
        <div><strong>${realCurto(t.sete)}</strong><span>Próximos 7 dias</span></div>
        <div><strong>${realCurto(t.trinta)}</strong><span>Próximos 30 dias</span></div>
        <div><strong>${realCurto(t.tudo)}</strong><span>Até 60 dias</span></div>
      </div>
      <div class="fin-fontes">${nomes.map(n => htmlFonte(n, d.fontes[n])).join('')}</div>
      <h3 class="fin-titulo">Dia a dia</h3>
      <ul class="fin-dias">${linhas}</ul>
      <p class="fin-rodape muted">Valores líquidos (já sem as taxas), pela data em que caem na conta. Atualizado ${esc(haQuanto(d.atualizadoEm))}. Só leitura: o app não mexe em nada nas contas.</p>
    </div>`;
  }

  return { conectar, render };
}
