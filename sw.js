// Service worker do Projeto: Mechamaru (PWA, 2026-12-14).
// FONTE em multi/sw.js — o build-multi.js substitui a versão pelo md5
// (12 chars) do index.html e escreve o resultado em github-pages/sw.js,
// então cada publicação gera um SW novo e o navegador detecta a atualização.
//
// Estratégia:
// - Navegações: network-first (versão nova sempre vence), fallback p/ o
//   index em cache (offline abre o app; fichas locais vivem no localStorage).
// - Estáticos da mesma origem (ícones, manifesto, privacidade): cache-first.
// - Banners da home (banners/, nome com hash de conteúdo): cache-first num
//   cache estável próprio, que sobrevive às trocas de versão do app —
//   banner já visto não baixa de novo a cada publicação; banner novo tem
//   hash novo no nome, então nunca serve imagem velha.
// - NUNCA cacheia: outra origem (Supabase API/auth/realtime, Google Fonts),
//   métodos != GET, requisições com Range. Compartilhar/convite (?ficha=,
//   ?convite=) são navegações: a resposta é o index, guardada sob a chave
//   fixa './index.html' — token/código nunca vira chave de cache.
'use strict';

var VERSION = 'c3946577f27e';
var CACHE = 'mechamaru-' + VERSION;
var BANNER_CACHE = 'mechamaru-banners-v1';
// Sem './' na lista: é o mesmo documento de './index.html' (~15 MB) sob
// outra chave — precachear os dois dobrava o armazenamento (~30 MB) sem
// ganho, pois a navegação já guarda e busca sob './index.html'. O
// fallback offline ainda tenta './' por último, para caches de versões
// antigas que tenham só essa chave.
var SHELL = [
  './index.html',
  './privacidade.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // O index tem ~15 MB: se a cota do aparelho recusar algum arquivo,
      // instala mesmo assim com o que couber (offline parcial > sem SW).
      return Promise.all(SHELL.map(function (url) {
        return cache.add(url).catch(function () { /* cota/rede: segue */ });
      }));
    })
  );
});

self.addEventListener('activate', function (event) {
  // Navigation preload: o navegador começa a baixar a navegação em
  // paralelo com a subida do SW (network-first sem esperar o SW acordar).
  var preload = Promise.resolve();
  if (self.registration && self.registration.navigationPreload) {
    preload = self.registration.navigationPreload.enable().catch(function () { /* sem preload: fetch normal */ });
  }
  event.waitUntil(
    preload.then(function () { return caches.keys(); }).then(function (nomes) {
      return Promise.all(nomes.map(function (nome) {
        if (nome.indexOf('mechamaru-') === 0 && nome !== CACHE && nome !== BANNER_CACHE) {
          return caches.delete(nome);
        }
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

// A página mostra "Nova versão disponível — atualizar"; só troca quando a
// pessoa toca em Atualizar (nada de recarregar no meio de uma ficha).
self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  if (req.headers && req.headers.get && req.headers.get('range')) return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  // Outra origem (Supabase, fontes, avatares): direto na rede, sem cache.
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // preloadResponse (quando o navegador suporta) já é a resposta da
    // rede em andamento; só busca de novo se ela não existir/vier vazia.
    // Se ela rejeitar (offline), cai no cache sem segunda tentativa.
    var daRede = event.preloadResponse
      ? event.preloadResponse.then(function (resp) { return resp || fetch(req); })
      : fetch(req);
    event.respondWith(
      daRede.then(function (resp) {
        if (resp && resp.ok) {
          var copia = resp.clone();
          caches.open(CACHE).then(function (cache) {
            // chave fixa: ?ficha=/?convite=/?code= nunca entram no cache
            return cache.put('./index.html', copia);
          }).catch(function () { /* cota: segue sem guardar */ });
        }
        return resp;
      }).catch(function () {
        return caches.match('./index.html').then(function (guardado) {
          return guardado || caches.match('./');
        });
      })
    );
    return;
  }

  // Estáticos da mesma origem: cache-first, rede preenche o que faltar.
  // Banners vão para o cache estável (sobrevive à troca de versão).
  var cacheAlvo = /\/banners\//.test(url.pathname) ? BANNER_CACHE : CACHE;
  event.respondWith(
    caches.open(cacheAlvo).then(function (cache) {
      return cache.match(req);
    }).then(function (guardado) {
      if (guardado) return guardado;
      return fetch(req).then(function (resp) {
        if (resp && resp.ok && resp.type === 'basic') {
          var copia = resp.clone();
          caches.open(cacheAlvo).then(function (cache) {
            return cache.put(req, copia);
          }).catch(function () { /* cota */ });
        }
        return resp;
      });
    })
  );
});
