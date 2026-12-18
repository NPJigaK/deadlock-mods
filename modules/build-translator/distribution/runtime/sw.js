// SPDX-License-Identifier: MPL-2.0
const root = self.registration.scope;
const cacheName = 'build-translator-runtime-' + __LOCK__;
const lookup = new Map(Object.entries(__ASSETS__).map(([name,digest]) => [new URL(name,root).href,digest]));
self.oninstall = event => event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await Promise.all([...lookup].map(async ([url,expected]) => {
        const response = await fetch(url,{cache:'no-store',redirect:'error',credentials:'omit'});
        if (!response.ok) throw Error('Runtime fetch');
        const sha = await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer());
        if (Array.from(new Uint8Array(sha),n => n.toString(16).padStart(2,'0')).join('') !== expected)
            throw Error('Runtime digest');
        await cache.put(url,response);
    }));
    await self.skipWaiting();
})());
self.onactivate = event => event.waitUntil(self.clients.claim());
self.onfetch = event => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);
    url.hash = '';
    if (lookup.has(url.href)) {
        event.respondWith(caches.open(cacheName).then(cache => cache.match(url.href)).then(r => r || Response.error()));
    }
};
