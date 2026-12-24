const CACHE='royal-poker-shell-v8';
const FILES=['./','./index.html','./styles.css','./app.js','./manifest.webmanifest'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('royal-poker-shell-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
 const isHtml=event.request.mode==='navigate'||/\/index\.html$/.test(url.pathname);
 const isAppAsset=/\/(app\.js|supabase-config\.js|index\.html|sw\.js)$/.test(url.pathname);
 if(isHtml||isAppAsset){
  event.respondWith(fetch(new Request(event.request,{cache:'no-store'})).then(response=>{
   if(response.ok&&!isHtml){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(event.request,copy));}
   return response;
  }).catch(()=>isHtml?new Response('最新のROYAL POKERを読み込めません。通信を確認して再読み込みしてください。',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}}):caches.match(event.request)));
  return;
 }
 event.respondWith(caches.match(event.request).then(cached=>cached||fetch(event.request)));
});
