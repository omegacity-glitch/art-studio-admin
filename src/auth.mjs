import {AppError,assert} from './domain.mjs';
const base64url=s=>{assert(typeof s==='string'&&/^[A-Za-z0-9_-]+$/.test(s),'認證失敗',401);return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0))};
const parse=s=>JSON.parse(new TextDecoder().decode(base64url(s)));
const cache=new Map();
async function keyset(domain,kid,fetcher){
 const now=Date.now(),cached=cache.get(domain);
 if(cached?.expires>now&&cached.keys.some(k=>k.kid===kid))return cached.keys;
 const resp=await fetcher('https://'+domain+'/cdn-cgi/access/certs',{redirect:'error',headers:{accept:'application/json'}});
 assert(resp.ok,'認證服務無法使用',503);const data=await resp.json();assert(Array.isArray(data.keys),'認證服務無法使用',503);cache.set(domain,{keys:data.keys,expires:now+300000});return data.keys
}
export async function verifyAccess(request,env,fetcher=fetch){
 const domain=env.ACCESS_TEAM_DOMAIN,aud=env.ACCESS_AUD;
 assert(typeof domain==='string'&&/^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/.test(domain)&&!domain.includes('replace')&&typeof aud==='string'&&aud.length>=16&&!aud.includes('REPLACE'),'尚未設定正式登入環境',503);
 const token=request.headers.get('Cf-Access-Jwt-Assertion');assert(token&&token.length<=16384,'請透過畫室登入網址登入',401);
 try{const parts=token.split('.');assert(parts.length===3,'認證失敗',401);const h=parse(parts[0]),p=parse(parts[1]);const now=Math.floor(Date.now()/1000);
 assert(h.alg==='RS256'&&typeof h.kid==='string','認證失敗',401);
 assert(p.iss==='https://'+domain&&Array.isArray(p.aud)&&p.aud.includes(aud)&&Number.isFinite(p.exp)&&p.exp>now&&(!p.nbf||p.nbf<=now+30)&&typeof p.email==='string'&&p.email.length<=254,'登入已失效或不符合此應用程式',401);
 const keys=await keyset(domain,h.kid,fetcher),jwk=keys.find(k=>k.kid===h.kid&&k.kty==='RSA');assert(jwk,'認證失敗',401);
 const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
 assert(await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,base64url(parts[2]),new TextEncoder().encode(parts[0]+'.'+parts[1])),'認證失敗',401);
 return p.email.trim().toLowerCase()
 }catch(e){if(e instanceof AppError)throw e;throw new AppError('認證失敗',401)}
}
export async function authenticate(request,env,fetcher=fetch){
 const email=await verifyAccess(request,env,fetcher),actor=await env.DB.prepare('SELECT * FROM operators WHERE email=? AND enabled=1').bind(email).first();
 assert(actor,'帳號尚未取得畫室權限',403);return actor
}
