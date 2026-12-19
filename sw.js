// Service worker: guarda o app no aparelho para abrir rápido e funcionar sem internet.
// Ao publicar uma nova versão, aumente o número abaixo.
const VERSAO = 'producao-v144';
const ARQUIVOS = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'balanca.js',
  'extracao.js',
  'receitas.js',
  'estudio.js',
  'musica.js',
  'moedores.js',
  'store.js',
  'custos.js', 'custos/modelo.js', 'custos/produtos.js',
  'notas.js',
  'financeiro.js', 'atendimento.js', 'marketing.js', 'marketing-modelo.js', 'kits-painel.js',
  'painel.js',
  'gestao-ui.js', 'navegacao.js',
  'clientes-modelo.js',
  'relatorios.js', 'assinaturas.js', 'assinaturas-modelo.js',
  'graficos.js', 'dash.js', 'producao-dash.js',
  'vendas-modelo.js', 'vendas-diretas.js',
  'fluxo.js', 'fluxo/calculo.js', 'fluxo/importar.js', 'fluxo/relatorios.js', 'fluxo/chaves.js', 'fluxo/rotina.js', 'fluxo/motor.js', 'fluxo/integra.js', 'fluxo/dre.js', 'fluxo/revisao.js', 'fluxo/projetado.js', 'fluxo/conferencia.js', 'fluxo/taxas.js', 'fluxo/taxas-tela.js', 'dre.js',
  'tema.css',
  'acesso.js',
  'config.js',
  'manifest.webmanifest',
  'marca/logo-blooming-club.svg',
  'marca/logo-blooming-horizontal-branco.png',
  'marca/balanca-dot.webp',
  'fontes/newsreader-latin-500-normal.woff2',
  'fontes/newsreader-latin-600-normal.woff2',
  'fontes/newsreader-latin-500-italic.woff2',
  'fontes/archivo-variavel-latin-wdth-normal.woff2',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(chaves => Promise.all(chaves.filter(k => k !== VERSAO).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Banco de dados e login do Firebase: sempre direto pela rede (o próprio Firebase cuida do offline)
  if (/googleapis\.com$|firebaseapp\.com$/.test(url.hostname) && !url.hostname.startsWith('fonts.')) return;

  // Arquivos de apoio do login (/__/): sempre direto pela rede
  if (url.origin === self.location.origin && url.pathname.startsWith('/__/')) return;

  const mesmoSite = url.origin === self.location.origin;
  const cacheavel = mesmoSite || ['www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname);
  if (!cacheavel) return;

  // Arquivos do app: rede primeiro (pega atualizações na hora: 'no-cache' confere com o servidor
  // em vez de usar a cópia de até 10 min do navegador), cache se estiver offline.
  // Bibliotecas e fontes externas: cache primeiro.
  if (mesmoSite) {
    e.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then(res => {
          if (res.ok) { const copia = res.clone(); caches.open(VERSAO).then(c => c.put(req, copia)); }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
    );
  } else {
    e.respondWith(
      caches.match(req).then(r => r || fetch(req).then(res => {
        if (res.ok || res.type === 'opaque') { const copia = res.clone(); caches.open(VERSAO).then(c => c.put(req, copia)); }
        return res;
      }))
    );
  }
});
