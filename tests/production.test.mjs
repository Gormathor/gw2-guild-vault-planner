import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {request,cooldownRemaining,retryDelay} from '../public_html/assets/v0.6.0-public.1/api.js';
const root=new URL('../public_html/',import.meta.url),assets=new URL('assets/v0.6.0-public.1/',root);
const read=(path,base=root)=>readFileSync(new URL(path,base),'utf8');
test('production entry point, module graph and roadmap are complete and versioned',()=>{
 const html=read('index.html');
 for(const [,path] of html.matchAll(/(?:src|href)="(assets\/[^"]+)"/g))assert.ok(existsSync(new URL(path,root)),path);
 const files=readdirSync(assets).filter(s=>s.endsWith('.js'));
 for(const f of files){for(const [,path] of read(f,assets).matchAll(/from ['"](\.\/[^'"]+)['"]/g))assert.ok(existsSync(new URL(path,assets)),path);}
 const raw=readFileSync(new URL('gw2-roadmap.json',assets));
 assert.equal(createHash('sha256').update(raw).digest('hex'),'01eebfee24a8ebc3da384d85cf674a6e4291b50dd0404230c10c73ca17f0f03c');
 const data=JSON.parse(raw);for(const id of Object.keys(data.items))assert.ok(existsSync(new URL('icons/'+id+'.png',assets)));
 assert.match(html,/v0\.6\.0/);assert.ok(!existsSync(new URL('tests/',root)));
});
test('CSP header matches meta policy; no inline script/style, version cache isolated',()=>{
 const html=read('index.html'),conf=read('.htaccess'),app=read('app.js',assets);
 const csp=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
 assert.ok(conf.includes(csp+"; frame-ancestors 'none'"));
 assert.ok(csp.includes("script-src 'self'; style-src 'self'"));
 assert.ok(csp.includes("connect-src 'self' https://api.guildwars2.com"));
 assert.doesNotMatch(csp,/unsafe-inline|unsafe-eval/);
 assert.doesNotMatch(html+app,/\bstyle="|\bonclick="|\bonerror="/);
 assert.match(app,/el\.style\.width=/);
 assert.match(conf,/Header set Cache-Control "no-cache"/);
 assert.match(read('.htaccess',assets),/max-age=31536000, immutable/);
});
test('invalid API origins, credential URLs, embedded token and URL fragment rejected before fetch',async()=>{
 let calls=0;const fetcher=async()=>{calls++;return {ok:true,json:async()=>({})}};
 for(const path of ['https://example.test/v2/account','//api.guildwars2.com.evil.test/v2/account','https://user:pass@api.guildwars2.com/v2/account','account?access_token=secret','account#fragment','../account'])
  await assert.rejects(request(path,{key:'mock',fetcher}),e=>e.code==='invalid');
 assert.equal(calls,0);
});
test('429 cooldown prevents further public or private requests, honors Retry-After',async()=>{
 let calls=0;const fetcher=async()=>{calls++;return {ok:false,status:429,headers:{get:()=> '120'}}};
 await assert.rejects(request('account',{key:'mock',fetcher}),e=>e.code===429);
 assert.ok(cooldownRemaining(fetcher)>119000);
 await assert.rejects(request('items?ids=1',{fetcher}),e=>e.code===429);
 assert.equal(calls,1);
 assert.equal(retryDelay('120',0),120000);assert.equal(retryDelay(null,0),60000);assert.equal(retryDelay('0',0),60000);
 assert.equal(retryDelay('Thu, 01 Jan 1970 00:02:00 GMT',0),120000);
});
test('authenticated requests never send cookies, referrer, follow redirects or use HTTP cache',async()=>{
 const fetcher=async(url,options)=>{
  const u=new URL(url);assert.equal(u.origin,'https://api.guildwars2.com');assert.equal(u.searchParams.get('access_token'),'test-key');
  assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');return {ok:true,json:async()=>({})};
 };
 await request('account',{key:'test-key',fetcher});
});
test('public repository has an unofficial title, notice and ACME-safe HTTPS redirect',()=>{
 const html=read('index.html'),conf=read('.htaccess'),app=read('app.js',assets);
 assert.match(html,/<title>.*Unofficial GW2 community site<\/title>/);
 assert.match(app,/Guild Vault Planner — Unofficial GW2 community site/);
 assert.match(html,/© ArenaNet LLC\. All rights reserved\./);
 assert.match(conf,/RewriteCond %\{HTTPS\} !=on/);
 assert.ok(conf.includes('RewriteCond %{REQUEST_URI} !^/\\.well-known/acme-challenge/'));
 assert.match(conf,/RewriteRule \^ https:\/\/gw2\.japanesewares\.com%\{REQUEST_URI\} \[R=301,L\]/);
});
