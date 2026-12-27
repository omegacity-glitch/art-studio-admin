import {AppError,assert,apply,publicState,dateToday,id,can} from './domain.mjs';
import {load,persist,reconcile,seen} from './store.mjs';
import {authenticate} from './auth.mjs';
import {prepareImport} from './import.mjs';
const HEADERS={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; font-src 'self';"};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...HEADERS,'Content-Type':'application/json; charset=utf-8'}});
function csrf(req){assert(req.headers.get('Origin')===new URL(req.url).origin,'來源不允許',403);assert(req.headers.get('content-type')?.split(';')[0].trim()==='application/json','請使用 JSON',415)}
async function body(req){const max=2*1024*1024;assert(!req.headers.get('content-length')||Number(req.headers.get('content-length'))<=max,'內容過大',413);let total=0,parts=[];const reader=req.body?.getReader();assert(reader,'無請求內容');while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>max){await reader.cancel();throw new AppError('內容過大',413)}parts.push(value)}const b=new Uint8Array(total);let offset=0;for(const p of parts){b.set(p,offset);offset+=p.length}try{return JSON.parse(new TextDecoder().decode(b))}catch{throw new AppError('JSON 格式錯誤')}}
export function signature(data){assert(typeof data==='string','請提供簽名');const m=/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);assert(m,'簽名僅接受 PNG 或 JPEG');assert(m[2].length<=1400000,'簽名容量不可超過 1 MB',413);let bytes;try{bytes=Uint8Array.from(atob(m[2]),c=>c.charCodeAt(0))}catch{throw new AppError('簽名格式錯誤')}assert(bytes.length>24&&bytes.length<=1048576,'簽名容量或格式錯誤');const png=m[1]==='png';if(png){assert([137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)&&bytes[12]===73&&bytes[13]===72&&bytes[14]===68&&bytes[15]===82,'PNG 格式錯誤');const d=new DataView(bytes.buffer),w=d.getUint32(16),h=d.getUint32(20);assert(w>0&&w<=2500&&h>0&&h<=2500,'簽名圖片尺寸過大')}else{assert(bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes.at(-2)===255&&bytes.at(-1)===217,'JPEG 格式錯誤');let i=2,dim=false;while(i+8<bytes.length){if(bytes[i++]!==255)break;while(bytes[i]===255)i++;let marker=bytes[i++];if(marker===218||marker===217)break;if(marker>=208&&marker<=215)continue;let l=(bytes[i]<<8)|bytes[i+1];if(l<2||i+l>bytes.length)break;if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){const h=(bytes[i+3]<<8)|bytes[i+4],w=(bytes[i+5]<<8)|bytes[i+6];assert(w>0&&h>0&&w<=2500&&h<=2500,'簽名圖片尺寸過大');dim=true;break}i+=l}assert(dim,'JPEG 格式錯誤')}return {bytes,type:'image/'+m[1],ext:png?'png':'jpg'}}
const sha256=async(o)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(o))))).map(n=>n.toString(16).padStart(2,'0')).join('');
const view=(s,actor)=>({revision:s.revision,actor:{email:actor.email,role:actor.role,teacher:actor.teacher||null},state:publicState(s,actor)});
const notConfigured=()=>new AppError('正式資料庫／簽名儲存尚未設定',503);
export function createWorker({auth=authenticate}={}){
 return {async fetch(req,env){
 try{
 const url=new URL(req.url);assert(env.APP_MODE==='production'&&env.DB&&env.SIGNATURES,notConfigured().message,503);
 if(req.method!=='GET'&&req.method!=='HEAD'&&req.method!=='POST')return json({error:'Method not allowed'},405);
 const actor=await auth(req,env);
 if(url.pathname==='/api/state'&&req.method==='GET'){const s=await reconcile(env.DB),current=s.operators.find(x=>x.email===actor.email&&x.enabled);assert(current,'帳號權限已停用',403);return json(view(s,current))}
 if(url.pathname==='/api/mutate'&&req.method==='POST'){
 csrf(req);const {action,args,revision,requestId}=await body(req);assert(typeof requestId==='string'&&/^[a-f0-9-]{36}$/.test(requestId)&&Number.isSafeInteger(revision)&&revision>=0,'無效的請求識別碼或版本');
 assert(can(actor,action),'此帳號沒有操作權限',403);const digest=await sha256({action,args});const prev=await seen(env.DB,actor.email,requestId);
 if(prev){assert(prev.action===action&&prev.requestHash===digest,'請求 ID 已被使用且內容不同',409);return json(view(await reconcile(env.DB),actor))}
 const s=await reconcile(env.DB);assert(s.revision===revision,'其他裝置已更新，請重新確認後再操作',409);
 const currentActor=s.operators.find(x=>x.email===actor.email&&x.enabled);assert(currentActor&&can(currentActor,action),'權限已變更',403);
 const after=structuredClone(s);let image=null,key=null;
 if(action==='attendance'&&args?.status==='present'||action==='issue'){image=signature(args?.signature);key=id()+'.'+image.ext}
 apply(after,action,args,currentActor,dateToday(),key);
 if(image)await env.SIGNATURES.put(key,image.bytes,{httpMetadata:{contentType:image.type}});
 try{await persist(env.DB,s,after,actor.email,action,requestId,digest)}catch(e){if(e instanceof AppError&&e.status===409&&key)await env.SIGNATURES.delete(key).catch(()=>{});throw e}
 after.revision=s.revision+1;return json(view(after,currentActor));
 }
 if(url.pathname.startsWith('/api/signature/')&&req.method==='GET'){
 const key=url.pathname.slice('/api/signature/'.length);assert(/^[a-f0-9-]{36}\.(png|jpg)$/.test(key),'找不到簽名',404);
 const row=await env.DB.prepare('SELECT actor FROM attendance WHERE signature=? UNION ALL SELECT actor FROM issues WHERE signature=? LIMIT 1').bind(key,key).first();assert(row,'找不到簽名',404);assert(actor.role!=='teacher'||row.actor===actor.email,'沒有簽名存取權限',403);
 const obj=await env.SIGNATURES.get(key);assert(obj,'簽名不存在',404);return new Response(obj.body,{headers:{...HEADERS,'Content-Type':key.endsWith('.png')?'image/png':'image/jpeg','Content-Disposition':'inline'}});
 }
 if(url.pathname==='/api/audit'&&req.method==='GET'){assert(actor.role==='admin','需要管理者權限',403);const result=await env.DB.prepare('SELECT actor,action,created,revision FROM audit_logs ORDER BY revision DESC LIMIT 200').all();return json({items:result.results})}
 if(url.pathname==='/api/import'&&req.method==='POST'){
 csrf(req);assert(actor.role==='admin','需要管理者權限',403);const payload=await body(req),s=await reconcile(env.DB);
 assert(Number.isSafeInteger(payload.revision)&&payload.revision===s.revision,'資料版本已變更，請重新預覽',409);
 const prepared=prepareImport(s,payload.backup,dateToday(),signature);
 if(payload.confirm!==true)return json({counts:prepared.counts,signatures:prepared.images.length,revision:s.revision,notice:'僅驗證，尚未匯入'});
 assert(typeof payload.requestId==='string'&&/^[a-f0-9-]{36}$/.test(payload.requestId),'請求識別碼錯誤');
 const confirmed=s.operators.find(x=>x.email===actor.email&&x.enabled&&x.role==='admin');assert(confirmed,'權限已變更',403);
 const written=[];try{for(const image of prepared.images){await env.SIGNATURES.put(image.key,image.bytes,{httpMetadata:{contentType:image.type}});written.push(image.key)}await persist(env.DB,s,prepared.state,actor.email,'import',payload.requestId)}catch(e){if(e instanceof AppError&&e.status===409)for(const key of written)await env.SIGNATURES.delete(key).catch(()=>{});throw e}
 prepared.state.revision=s.revision+1;return json(view(prepared.state,actor));
 }
 if(url.pathname==='/api/export'&&req.method==='GET'){
 assert(actor.role==='admin','需要管理者權限',403);const s=await reconcile(env.DB);const data=publicState(s,actor);delete data.operators;const signatures=[...s.attendance,...s.issues].filter(x=>x.signature);assert(signatures.length<=100,'簽名數量超過線上備份限制，請使用管理者離線 D1/R2 備份流程',413);let bytes=0;for(const row of [...data.attendance,...data.issues]){if(!row.signature)continue;const key=row.signature.split('/').at(-1),obj=await env.SIGNATURES.get(key);assert(obj,'備份不完整：簽名缺失',409);const buf=new Uint8Array(await obj.arrayBuffer());bytes+=buf.length;assert(bytes<=15*1024*1024,'備份超過上限，請使用離線備份',413);let raw='';for(let i=0;i<buf.length;i+=8192)raw+=String.fromCharCode(...buf.subarray(i,i+8192));row.signature='data:image/'+(key.endsWith('.png')?'png':'jpeg')+';base64,'+btoa(raw)}
 return new Response(JSON.stringify({format:'art-studio-export-v1',created:new Date().toISOString(),state:data}),{headers:{...HEADERS,'Content-Type':'application/json','Content-Disposition':'attachment; filename="studio-backup.json"'}});
 }
 if(url.pathname.startsWith('/api/'))return json({error:'Not found'},404);
 assert(req.method==='GET'||req.method==='HEAD','Method not allowed',405);
 const res=await env.ASSETS.fetch(req);const headers=new Headers(res.headers);for(const [k,v] of Object.entries(HEADERS))headers.set(k,v);return new Response(res.body,{status:res.status,headers})
 }catch(e){const status=e instanceof AppError?e.status:500;if(status===500)console.error('Unhandled studio API error');let message=status===500?'系統暫時無法處理，請重新整理後再試':e.message;return json({error:message},status)}
 }}
}
export default createWorker();
