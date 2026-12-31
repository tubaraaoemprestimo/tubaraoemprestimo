/**
 * ============================================
 * TUBARÃO EMPRÉSTIMOS - SERVICE WORKER COMPLETO
 * PWA 100% Offline-First com Cache Estratégico
 * ============================================
 */

const CACHE_VERSION = 'v11';
const CACHE_STATIC = `tubarao-static-${CACHE_VERSION}`;
const CACHE_DYNAMIC = `tubarao-dynamic-${CACHE_VERSION}`;
const CACHE_IMAGES = `tubarao-images-${CACHE_VERSION}`;
const CACHES_ATUAIS = [CACHE_STATIC, CACHE_DYNAMIC, CACHE_IMAGES];

// Assets essenciais para funcionar offline
const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './Logo.png',
  './icon-192.png',
  './icon-512.png',
  './badge-72.png'
];

// Só entra no aparelho o que é igual para todo mundo: a página, os arquivos do site e as fontes.
// Duas pessoas podem usar o mesmo celular: consulta da API, documento enviado e o que não estiver nesta lista nunca é guardado.
const FONTES = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];
const IMAGEM = /\.(?:png|jpe?g|gif|svg|webp|ico)$/i;
const ARQUIVO = /\.(?:js|css|woff2?|ttf|eot)$/i;
const PRIVADO = /^\/(?:api|uploads)(?:\/|$)/i;

const ehPagina = (url) => url.origin === self.location.origin && (url.pathname === '/' || url.pathname === '/index.html');

function ehPublico(url) {
  if (FONTES.includes(url.origin)) return true;
  if (url.origin !== self.location.origin || PRIVADO.test(url.pathname)) return false;
  return IMAGEM.test(url.pathname) || ARQUIVO.test(url.pathname) || url.pathname === '/manifest.json';
}

// Página no lugar de arquivo (endereço que não existe mais) e resposta marcada como privada também não entram.
function podeGuardar(resposta) {
  return resposta.ok && !/no-store|private/i.test(resposta.headers.get('cache-control') || '') && !/text\/html/i.test(resposta.headers.get('content-type') || '');
}

// ============================================
// 1. INSTALAÇÃO - Precache de assets essenciais
// ============================================
self.addEventListener('install', (event) => {
  console.log('[SW] Installing Service Worker v' + CACHE_VERSION);

  event.waitUntil(
    caches.open(CACHE_STATIC)
      .then(async (cache) => {
        console.log('[SW] Precaching static assets');
        await cache.addAll(STATIC_ASSETS);
        // Os arquivos que a página usa entram junto: sem eles, abrir sem internet logo após instalar ou atualizar dá tela branca.
        const pagina = await cache.match('./index.html');
        const html = pagina ? await pagina.text() : '';
        const arquivos = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
        await Promise.allSettled(arquivos.map((a) => cache.add(a)));
      })
      .then(() => {
        console.log('[SW] Skip waiting');
        return self.skipWaiting();
      })
      .catch((err) => {
        console.error('[SW] Precache failed:', err);
      })
  );
});

// ============================================
// 2. ATIVAÇÃO - Limpa caches antigos
// ============================================
// Passa para a versão nova só o que é público e apaga o resto, inclusive o que as versões antigas guardaram da API e dos documentos.
// Se o navegador recusar a limpeza, nada privado é reaproveitado (o que é privado nunca consulta cache) e a próxima abertura tenta de novo.
async function limparAntigos() {
  const antigos = (await caches.keys()).filter((n) => n.startsWith('tubarao-') && !CACHES_ATUAIS.includes(n));
  for (const nome of antigos) {
    try {
      const velho = await caches.open(nome);
      const pedidos = await velho.keys();
      const publico = (pedido) => ehPublico(new URL(pedido.url));
      await Promise.all(pedidos.filter((q) => !publico(q)).map((q) => velho.delete(q))); // o privado sai primeiro
      const novo = await caches.open(CACHE_STATIC);
      for (const pedido of pedidos.filter(publico)) {
        if (!(await novo.match(pedido))) {
          const copia = await velho.match(pedido);
          if (copia) await novo.put(pedido, copia);
        }
      }
    } catch (e) {
      console.error('[SW] Public copy failed');
    }
    try {
      await caches.delete(nome);
    } catch (e) {
      console.error('[SW] Cleanup failed, will retry');
    }
  }
}

self.addEventListener('activate', (event) => {
  console.log('[SW] Activating Service Worker');
  event.waitUntil(limparAntigos().catch(() => {}).then(() => self.clients.claim()));
});

// ============================================
// 3. ESTRATÉGIAS DE CACHE
// ============================================

// Página: sempre a mais recente. A cópia guardada é uma só, sem o endereço com parâmetros (que pode trazer código de convite ou de senha).
async function paginaDaRede(request, url) {
  try {
    const resposta = await fetch(request);
    if (resposta.ok && ehPagina(url)) {
      const cache = await caches.open(CACHE_STATIC);
      cache.put('./index.html', resposta.clone()).catch(() => {});
    }
    return resposta;
  } catch (error) {
    const pagina = await caches.match('./index.html');
    if (pagina) return pagina;
    throw error;
  }
}

// Cache First - Para assets estáticos
async function cacheFirst(request, cacheName = CACHE_STATIC) {
  const cachedResponse = await caches.match(request);

  if (cachedResponse) {
    return cachedResponse;
  }

  try {
    const networkResponse = await fetch(request);

    if (podeGuardar(networkResponse)) {
      const cache = await caches.open(cacheName);
      cache.put(request, networkResponse.clone()).catch(() => {});
    }

    return networkResponse;
  } catch (error) {
    console.error('[SW] Fetch failed:', error);
    throw error;
  }
}

// Stale While Revalidate - Para imagens e fontes
async function staleWhileRevalidate(request, cacheName = CACHE_IMAGES) {
  const cachedResponse = await caches.match(request);

  const fetchPromise = fetch(request)
    .then(async (networkResponse) => {
      if (podeGuardar(networkResponse)) {
        try {
          const responseClone = networkResponse.clone();
          const cache = await caches.open(cacheName);
          await cache.put(request, responseClone);
        } catch (e) {
          // Ignore cache errors
        }
      }
      return networkResponse;
    })
    .catch((e) => { if (cachedResponse) return cachedResponse; throw e; });

  return cachedResponse || fetchPromise;
}

// Documentos enviados: sempre da rede. O servidor já mandou guardar por um ano no navegador; aqui essa cópia antiga é ignorada.
function soDaRede(request) {
  return fetch(request, { cache: 'no-store' });
}

// ============================================
// 4. ROTEADOR DE REQUISIÇÕES
// ============================================
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Ignora requisições não-GET
  if (request.method !== 'GET') {
    return;
  }

  // Ignora chrome-extension e outros protocolos
  if (!url.protocol.startsWith('http')) {
    return;
  }

  // Vídeo e áudio pedem o arquivo em partes: o navegador cuida, sem passar por aqui.
  if (request.destination === 'video' || request.destination === 'audio' || request.headers.has('range')) {
    return;
  }

  // Página
  if (request.mode === 'navigate') {
    event.waitUntil(limparAntigos().catch(() => {}));
    event.respondWith(paginaDaRede(request, url));
    return;
  }

  // Documento ou foto enviada por uma pessoa
  if (/^\/uploads\//i.test(url.pathname)) {
    event.respondWith(soDaRede(request));
    return;
  }

  // API e qualquer outro endereço fora da lista: direto na rede, sem cópia no aparelho
  if (!ehPublico(url)) {
    return;
  }

  // Imagens e fontes do site - Stale While Revalidate. Demais arquivos do site - Cache First
  if (IMAGEM.test(url.pathname) || url.pathname === '/manifest.json' || FONTES.includes(url.origin)) {
    event.respondWith(staleWhileRevalidate(request, CACHE_IMAGES));
  } else {
    event.respondWith(cacheFirst(request, CACHE_STATIC));
  }
});

// ============================================
// 5. SINCRONIZAÇÃO EM BACKGROUND
// ============================================
self.addEventListener('sync', (event) => {
  console.log('[SW] Background sync:', event.tag);

  if (event.tag === 'sync-payments') {
    event.waitUntil(syncPayments());
  }

  if (event.tag === 'sync-forms') {
    event.waitUntil(syncForms());
  }
});

async function syncPayments() {
  // Sincroniza comprovantes pendentes quando volta online
  console.log('[SW] Syncing pending payments...');
}

async function syncForms() {
  // Sincroniza formulários salvos offline
  console.log('[SW] Syncing pending forms...');
}

// ============================================
// 6. PUSH NOTIFICATIONS
// ============================================
// Só abre o próprio site. As telas usam #: endereço sem ele, de aviso antigo, é corrigido aqui.
function destinoSeguro(link) {
  const s = typeof link === 'string' && /^\/(client|admin|wizard|partner)(\/|\?|$)/.test(link) ? `/#${link}` : link || '/';
  try {
    const u = new URL(s, self.location.origin);
    return u.origin === self.location.origin ? u.href : `${self.location.origin}/`;
  } catch (e) {
    return `${self.location.origin}/`;
  }
}

// Teste interno: avisa a API que chegou, apareceu ou foi aberto. Falhar aqui não atrapalha a notificação e não repete o envio.
function avisarTeste(teste, evento) {
  if (!teste || !teste.id || !teste.segredo || !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(teste.retorno || '')) return Promise.resolve();
  return fetch(`${teste.retorno}/${encodeURIComponent(teste.id)}/evento`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ evento, segredo: teste.segredo }), credentials: 'omit' }).catch(() => {});
}

self.addEventListener('push', (event) => {
  console.log('[SW] Push received');

  let title = 'Tubarão Empréstimos 🦈';
  let body = 'Nova atualização!';
  let extraData = {};

  if (event.data) {
    try {
      const payload = event.data.json();
      title = payload.title || payload.notification?.title || title;
      body = payload.body || payload.notification?.body || body;
      extraData = payload.data || {};
    } catch (e) {
      body = event.data.text();
    }
  }

  // O teste fica fora do grupo de avisos da pessoa.
  if (extraData.teste) {
    event.waitUntil((async () => {
      const recebido = avisarTeste(extraData.teste, 'RECEBIDO');
      await self.registration.showNotification(title, { body, icon: '/icon-192.png', badge: '/badge-72.png', tag: 'tubarao-teste', renotify: true, data: extraData });
      await recebido;
      await avisarTeste(extraData.teste, 'EXIBIDO');
    })());
    return;
  }

  const GROUP_TAG = 'tubarao-inbox';

  event.waitUntil(
    self.registration.getNotifications({ tag: GROUP_TAG }).then((existing) => {
      const count = existing.length;

      // Fecha o grupo anterior para recriar atualizado
      existing.forEach((n) => n.close());

      if (count === 0) {
        // Primeira notificação — exibe individualmente
        return self.registration.showNotification(title, {
          body,
          icon: '/icon-192.png',
          badge: '/badge-72.png',
          vibrate: [200, 100, 200],
          tag: GROUP_TAG,
          renotify: true,
          requireInteraction: true,
          actions: [
            { action: 'open', title: '📋 Ver' },
            { action: 'close', title: 'Fechar' }
          ],
          data: { ...extraData, messages: [{ title, body }] }
        });
      }

      // Já tem notificações — agrupa no estilo inbox
      const prevMessages = existing[0]?.data?.messages || [];
      const messages = [...prevMessages, { title, body }];
      const total = messages.length;

      // Linhas de preview (estilo inbox do Android)
      const lines = messages.slice(-5).map((m) => `${m.title}: ${m.body}`);

      return self.registration.showNotification('🦈 Tubarão Empréstimos', {
        body: `${total} novas notificações`,
        icon: '/icon-192.png',
        badge: '/badge-72.png',
        vibrate: [200, 100, 200],
        tag: GROUP_TAG,
        renotify: true,
        requireInteraction: true,
        actions: [
          { action: 'open', title: `📋 Ver todas (${total})` },
          { action: 'close', title: 'Fechar' }
        ],
        // Mantém o link da notificação mais recente: sem ele, tocar no grupo
        // abria a página inicial em vez da tela de pagamento.
        data: { messages, isGroup: true, link: extraData.link || extraData.url }
      });
    })
  );
});

// ============================================
// 7. CLICK EM NOTIFICAÇÃO
// ============================================
self.addEventListener('notificationclick', (event) => {
  console.log('[SW] Notification clicked:', event.action);

  event.notification.close();

  if (event.action === 'close') {
    return;
  }

  const urlToOpen = destinoSeguro(event.notification.data?.link || event.notification.data?.url);

  const abrir = async () => {
    const janelas = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Verifica se já tem janela aberta
    const aberta = janelas.find((c) => c.url.startsWith(self.location.origin) && 'focus' in c);
    if (!aberta) return clients.openWindow(urlToOpen);
    aberta.focus().catch(() => {});
    if (urlToOpen !== `${self.location.origin}/`) await aberta.navigate(urlToOpen).catch(() => clients.openWindow(urlToOpen));
  };

  event.waitUntil(Promise.all([avisarTeste(event.notification.data?.teste, 'ABERTO'), abrir()]));
});

// ============================================
// 8. MENSAGENS DO APP
// ============================================
self.addEventListener('message', (event) => {
  console.log('[SW] Message received:', event.data);

  if (event.data.action === 'skipWaiting') {
    self.skipWaiting();
  }

  if (event.data.action === 'clearCache') {
    event.waitUntil(
      caches.keys().then((names) =>
        Promise.all(names.map((name) => caches.delete(name)))
      )
    );
  }

  if (event.data.action === 'getCacheStats') {
    event.waitUntil(
      getCacheStats().then((stats) => {
        event.ports[0].postMessage(stats);
      })
    );
  }
});

async function getCacheStats() {
  const cacheNames = await caches.keys();
  const stats = {};

  for (const name of cacheNames) {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    stats[name] = keys.length;
  }

  return stats;
}

// ============================================
// 9. PERIODIC BACKGROUND SYNC (se suportado)
// ============================================
self.addEventListener('periodicsync', (event) => {
  console.log('[SW] Periodic sync:', event.tag);

  if (event.tag === 'check-updates') {
    event.waitUntil(checkForUpdates());
  }
});

async function checkForUpdates() {
  console.log('[SW] Checking for app updates...');
  // Verifica se há atualizações do app
}

console.log('[SW] Service Worker loaded - Version:', CACHE_VERSION);
