/* Krevathorn Service Worker — cache offline do jogo web sem build.
 *
 * Estratégia:
 *   - precache só do ESSENCIAL (index.html + sprites.js + manifest + ícones). Antes
 *     entravam aqui todo o art/ e cutscenes/ (>800 KB) e o './' junto com './index.html',
 *     rebaixando o HTML de 3,4 MB duas vezes a cada release.
 *   - ./art/ e ./cutscenes/ entram sob demanda pelo handler de fetch
 *     (stale-while-revalidate) num cache próprio e duradouro (MEDIA_CACHE), que não
 *     muda a cada versão: são ~11 MB de arte e vozes, e apagá-los a cada release
 *     obrigava o jogador a baixar tudo de novo (e deixava o offline sem vozes).
 *   - o pré-cache pede os arquivos com cache: 'reload', para não guardar um
 *     index.html antigo que o cache HTTP do Pages (10 min) ainda tenha.
 *   - navegação: cache-first. Com o documento em cache o jogo abre na hora (sem esperar
 *     rede; offline não tem mais espera). A rede é consultada em segundo plano para
 *     revalidar e atualizar o cache. Sem cópia em cache, rede e, falhando, o cache.
 *   - demais GETs da mesma origem: stale-while-revalidate.
 *
 * Versão nova chega aos jogadores porque index.html registra com
 * { updateViaCache: 'none' } e sonda a versão publicada em sw.js no controllerchange
 * (recarregando uma vez quando o worker é mais novo): o worker novo, ao instalar,
 * já pré-cacheia o index.html novo antes de assumir o controle.
 * Save fica em localStorage e NUNCA é tocado por este worker — só entradas de
 * Cache Storage com prefixo krevathorn- são limpas no activate, e só quando o cache
 * atual está completo. MEDIA_CACHE nunca é limpo; na primeira ativação, a arte que
 * estava no cache da versão anterior é copiada para ele antes de o antigo sair.
 */
const CACHE_VERSION = 'krevathorn-v145';
const CACHE_NAME = CACHE_VERSION;
// Arte e cenas: cache que sobrevive às versões. Mude o sufixo só para forçar o
// download de toda a arte de novo.
const MEDIA_CACHE = 'krevathorn-media-v1';
// Mínimo para jogar offline. Se algum destes faltar, o worker novo não assume o
// controle e o cache antigo é preservado (rede ruim não deve custar o offline).
const ESSENTIAL = ['./index.html', './sprites.js'];
const APP_SHELL = ESSENTIAL.concat([
    './manifest.webmanifest',
    './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'
]);

// Pré-cache em itens independentes: `cache.addAll` é atômico e um único 404 deixava o
// app inteiro sem pré-cache. Aqui cada item falha sozinho; o restante entra no cache.
function _precache(cache) {
    // cache: 'reload' vai à rede sem passar pelo cache HTTP do navegador: com duas
    // versões em menos de 10 minutos, o worker novo guardava o index.html anterior.
    return Promise.allSettled(APP_SHELL.map((url) =>
        cache.add(new Request(url, { cache: 'reload' })).catch((err) => {
            console.warn('[sw] pré-cache falhou para', url, err);
        })
    ));
}

// O cache atual tem o mínimo para jogar offline?
function _essentialReady(cache) {
    return Promise.all(ESSENTIAL.map((url) => cache.match(url)))
        .then((hits) => hits.every(Boolean));
}

self.addEventListener('install', (event) => {
    event.waitUntil(
        // Não espera os 64 downloads de antes: ativa assim que o essencial entra.
        caches.open(CACHE_NAME)
            .then((cache) => _precache(cache).then(() => _essentialReady(cache)))
            .catch((err) => {
                console.warn('[sw] pré-cache falhou na instalação:', err);
                return false;
            })
            .then((ready) => {
                if (!ready) {
                    // Sem o essencial o worker fica em espera: sem skipWaiting, sem claim,
                    // e o worker/cache antigos continuam servindo o jogo.
                    console.warn('[sw] essencial fora do cache; ativação adiada e cache anterior preservado');
                    return;
                }
                return self.skipWaiting();
            })
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(_essentialReady)
            .catch(() => false)
            .then((ready) => {
                if (!ready) {
                    // Cache atual incompleto: melhor servir uma versão velha do que nenhuma.
                    console.warn('[sw] cache atual incompleto no activate; caches antigos preservados');
                    return;
                }
                return caches.keys()
                    .then((keys) => {
                        const old = keys.filter((k) => k.indexOf('krevathorn-') === 0 &&
                            k !== CACHE_NAME && k !== MEDIA_CACHE);
                        return _keepMedia(old)
                            .then(() => Promise.all(old.map((k) => caches.delete(k))));
                    })
                    .then(() => self.clients.claim());
            })
    );
});

function isMedia(url) {
    return /\/(art|cutscenes)\//.test(new URL(url, self.location.href).pathname);
}

// Antes de apagar os caches antigos, leva a arte e as cenas que já estão neles para
// o MEDIA_CACHE (só o que ainda falta lá). Falha aqui não impede a limpeza.
function _keepMedia(oldKeys) {
    if (!oldKeys.length) return Promise.resolve();
    return caches.open(MEDIA_CACHE).then((media) => Promise.all(oldKeys.map((k) =>
        caches.open(k)
            .then((old) => old.keys().then((reqs) => Promise.all(reqs
                .filter((r) => isMedia(r.url))
                .map((r) => media.match(r).then((hit) => hit ||
                    old.match(r).then((res) => res && media.put(r, res))))))))))
        .catch((err) => { console.warn('[sw] arte do cache antigo não foi copiada', err); });
}

// Documento do jogo: tenta a própria URL e './index.html' direto, sem varrer o cache.
function cachedNavigation(req) {
    return caches.match(req)
        .then((hit) => hit || caches.match('./index.html'));
}

// Rede + escrita no cache quando vier 200 (revalidação em segundo plano).
function revalidate(req) {
    return fetch(req).then((res) => {
        if (res && res.ok && (res.type === 'basic' || res.type === 'default')) {
            const clone = res.clone();
            return caches.open(isMedia(req.url) ? MEDIA_CACHE : CACHE_NAME)
                .then((cache) => cache.put(req, clone))
                .then(() => res);
        }
        return res;
    });
}

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return; // same-origin only

    const isNavigation = req.mode === 'navigate' || req.destination === 'document' ||
        url.pathname === '/' || /\/index\.html$/.test(url.pathname);

    if (isNavigation) {
        // Cache-first: resposta imediata quando já há documento em cache. A rede segue
        // em segundo plano (waitUntil) revalidando; a atualização de versão chega pelo
        // worker novo, que pré-cacheia o index antes de assumir (ver cabeçalho).
        const network = revalidate(req);
        // Registrado aqui (e não dentro do respondWith) para a revalidação sobreviver
        // ao fim do evento quando a resposta veio do cache.
        event.waitUntil(network.catch(() => {}));
        event.respondWith(
            cachedNavigation(req).then((cached) => {
                if (cached) return cached;
                // Primeira visita (ou cache vazio): rede e, falhando, o que houver.
                return network.catch(() => cachedNavigation(req).then((hit) => hit || Response.error()));
            })
        );
        return;
    }

    // Stale-while-revalidate para tudo o mais. É por aqui que art/ e cutscenes/
    // entram no MEDIA_CACHE sob demanda: o primeiro download grava a resposta, e as
    // visitas seguintes servem do cache. (Na primeiríssima visita, antes do
    // clients.claim, um asset pedido pode não ser gravado; no load seguinte é.)
    event.respondWith(
        caches.match(req).then((cached) => {
            const network = revalidate(req).catch(() => cached); // offline: cai no cache
            return cached || network;
        })
    );
});
