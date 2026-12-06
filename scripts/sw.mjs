import {createHash} from 'node:crypto'
import {readFile,readdir,writeFile} from 'node:fs/promises'
const files=(await readdir('dist',{recursive:true,withFileTypes:true}))
  .filter(entry=>entry.isFile() && entry.name!=='sw.js')
  .map(entry=>entry.parentPath.replace(/^dist\/?/,'')+'/'+entry.name)
  .map(path=>path.replace(/^\//,'./')).sort()
const hash=createHash('sha256')
for (const file of files) hash.update(await readFile(new URL('../dist/'+file,import.meta.url)))
const cache='guild-'+hash.digest('hex').slice(0,16)
await writeFile('dist/sw.js',`
const CACHE=${JSON.stringify(cache)};
const FILES=${JSON.stringify(['./',...files])};
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES))));
self.addEventListener('message',event=>{if(event.data==='ACTIVATE') event.waitUntil(self.skipWaiting())});
self.addEventListener('activate',event=>event.waitUntil(
  caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('guild-')&&key!==CACHE).map(key=>caches.delete(key))))
    .then(()=>self.clients.claim())
));
self.addEventListener('fetch',event=>{
  const request=event.request;
  const url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope)) return;
  event.respondWith(caches.open(CACHE).then(async cache=>{
    if(request.mode==='navigate') return await cache.match('./')||fetch(request);
    return await cache.match(url.href,{ignoreVary:true})||fetch(request);
  }));
});
`)
