/* MNK Plánovač: minimálny service worker, aby sa dal nainštalovať ako appka. Nič neukladá, vždy ide na sieť. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
