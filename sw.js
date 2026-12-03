// 一度読み込んだものを端末に保存し、電波のない場所でも読めるようにする仕組み。
// 音声や絵を差し替えて公開するときは、CACHE の番号を1つ上げる。
const CACHE = 'monogatari-v4';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function fromNetwork(url) {
  const res = await fetch(url);
  if (res.ok) await (await caches.open(CACHE)).put(url, res.clone());
  return res;
}
// 音声はブラウザが「一部分だけ」を要求してくるので、全体を保存してから切り出して返す
async function rangeResponse(request) {
  const url = new URL(request.url).pathname;
  const full = (await caches.match(url)) ?? (await fromNetwork(url));
  if (!full.ok) return full;
  const buf = await full.clone().arrayBuffer();
  const m = /bytes=(\d+)-(\d*)/.exec(request.headers.get('range') ?? '');
  const start = m ? +m[1] : 0;
  const end = m && m[2] ? +m[2] : buf.byteLength - 1;
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': full.headers.get('Content-Type') ?? 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${buf.byteLength}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}
async function networkFirst(request, fallback) {
  try {
    return await fromNetwork(fallback ?? request.url);
  } catch {
    const hit = await caches.match(fallback ?? request.url);
    if (hit) return hit;
    throw new Error('offline');
  }
}
async function cacheFirst(request) {
  return (await caches.match(request.url)) ?? fromNetwork(request.url);
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (request.headers.has('range')) return e.respondWith(rangeResponse(request));
  if (request.mode === 'navigate') return e.respondWith(networkFirst(request, new URL('./', location.href).pathname));
  // 作品データは更新が届くように新しいものを優先する
  if (url.pathname.endsWith('.json')) return e.respondWith(networkFirst(request));
  e.respondWith(cacheFirst(request));
});
