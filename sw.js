/* GPX Library service worker: works offline with the app files, recently viewed map tiles and fonts.
   Google sign-in, Drive, routing and search requests are never cached here (tracks are cached by the app itself). */
const VER='v1';
const SHELL='gpx-shell-'+VER, TILES='gpx-tiles-v1', FONTS='gpx-fonts-v1';
const SHELL_FILES=['./','index.html','app.js','boot.js','logo.svg','icon-512.png','apple-touch-icon.png','manifest.webmanifest',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js','https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'];
/* Only free/open tile sources whose policies allow normal browser caching. Esri and tile.openstreetmap.org are left to the browser's own cache. */
const TILE_HOSTS=/(^|\.)tile\.opentopomap\.org$|(^|\.)tile-cyclosm\.openstreetmap\.fr$|^tile\.waymarkedtrails\.org$/;
const MAX_TILES=2500, MAX_AGE=14*864e5;

self.addEventListener('install',e=>{
  e.waitUntil(caches.open(SHELL).then(c=>Promise.all(SHELL_FILES.map(u=>c.add(new Request(u,{mode:u.startsWith('http')?'cors':'same-origin'})).catch(()=>{})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('gpx-shell-')&&k!==SHELL).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
let trimming=false;
async function trimTiles(){
  if(trimming)return;trimming=true;
  try{const c=await caches.open(TILES);const ks=await c.keys();const extra=ks.length-MAX_TILES;for(let i=0;i<extra;i++)await c.delete(ks[i])}finally{trimming=false}
}
self.addEventListener('fetch',e=>{
  const req=e.request;if(req.method!=='GET')return;
  const u=new URL(req.url);
  /* app files: network first so updates show immediately, cache when offline */
  if(u.origin===location.origin||u.hostname==='unpkg.com'){
    e.respondWith(fetch(req).then(r=>{if(r.ok){const cp=r.clone();caches.open(SHELL).then(c=>c.put(req,cp))}return r})
      .catch(()=>caches.match(req,{ignoreSearch:true}).then(r=>r||(req.mode==='navigate'?caches.match('index.html'):Response.error()))));
    return;
  }
  /* map tiles you have looked at: cache first, refreshed after 14 days */
  if(TILE_HOSTS.test(u.hostname)){
    e.respondWith((async()=>{
      const c=await caches.open(TILES);const hit=await c.match(req.url);
      const fresh=hit&&(Date.now()-new Date(hit.headers.get('date')||0).getTime()<MAX_AGE);
      if(hit&&fresh)return hit;
      try{
        let r;try{r=await fetch(req.url,{mode:'cors',credentials:'omit'})}catch(_){return fetch(req)} /* host without CORS: show it, don't store */
        if(r.ok){c.put(req.url,r.clone());trimTiles()}
        return r;
      }catch(err){if(hit)return hit;throw err}
    })());
    return;
  }
  if(u.hostname==='fonts.googleapis.com'||u.hostname==='fonts.gstatic.com'){
    e.respondWith(caches.open(FONTS).then(c=>c.match(req).then(hit=>hit||fetch(req).then(r=>{if(r.ok||r.type==='opaque')c.put(req,r.clone());return r}))));
  }
});
