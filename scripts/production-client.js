// Production bridge. Existing HTML and interaction layout retained; mutations go through server commands.
let serverAction=null, revision=0, session=null, busy=false;
const bindModal=(fn,action,extra)=>function(...args){fn(...args);if(document.querySelector('#sheet').classList.contains('show'))serverAction={action,extra:extra(...args)}};
studentModal=bindModal(studentModal,'student',id=>({id}));
batchModal=bindModal(batchModal,'batch',()=>({}));
purchaseModal=bindModal(purchaseModal,'purchase',()=>({}));
paymentModal=bindModal(paymentModal,'payment',id=>({id}));
attendanceModal=bindModal(attendanceModal,'attendance',()=>({}));
issueModal=bindModal(issueModal,'issue',()=>({}));
materialModal=bindModal(materialModal,'material',id=>({id}));
stockModal=bindModal(stockModal,'stock',()=>({}));
settleModal=bindModal(settleModal,'settle',id=>({id}));
planModal=bindModal(planModal,'plan',id=>({id}));
settingItemModal=bindModal(settingItemModal,'lookup',index=>({key:settingsTab,old:index===undefined?null:db[settingsTab][index]}));
const baseAttendanceModal=attendanceModal;
attendanceModal=function(...args){baseAttendanceModal(...args);if(session?.role==='teacher'&&document.querySelector('#sheet').classList.contains('show')){const f=document.querySelector('#modalForm');if(f.teacher){f.teacher.value=session.teacher;f.teacher.disabled=false;f.teacher.onchange=()=>{f.teacher.value=session.teacher};f.teacher.style.pointerEvents='none'}}};
async function request(path,options={}){const res=await fetch(path,{credentials:'same-origin',cache:'no-store',...options});const data=await res.json().catch(()=>({error:'無法連線或登入已逾時'}));if(!res.ok){const e=new Error(data.error||'操作失敗');e.status=res.status;throw e}return data}
function accept(data){db=data.state;revision=data.revision;session=data.actor;document.querySelector('#sessionUser').textContent=session.role==='admin'?'管理者':session.role==='staff'?'行政人員':'教師';document.querySelector('#saveState').textContent='雲端已同步 · '+new Date().toLocaleTimeString('zh-TW',{hour:'2-digit',minute:'2-digit'});}
async function refreshState(){accept(await request('/api/state'));render()}
async function submitServer(form){
 if(busy)return;
 if(!serverAction)throw Error('此功能無法在正式營運環境執行');
 const {action,extra}=serverAction,fd=new FormData(form),args={...Object.fromEntries(fd),...extra};
 if(action==='student')args.courses=fd.getAll('courses');
 if(action==='batch')args.ids=fd.getAll('ids');
 if(action==='attendance'&&args.status==='present'||action==='issue')args.signature=getSignature();
 if(action==='issue')args.items=[...document.querySelectorAll('#items .lineitem')].map(l=>({materialId:l.querySelector('select').value,qty:l.querySelector('input').value}));
 if(action==='attendance'&&session.role==='teacher')args.teacher=session.teacher;
 busy=true;const button=document.querySelector('#modalFoot button[type=submit]');if(button)button.disabled=true;
 const payload=JSON.stringify({action,args,revision,requestId:uid()});
 try{let data;try{data=await request('/api/mutate',{method:'POST',headers:{'Content-Type':'application/json'},body:payload})}catch(e){if(e.status)throw e;data=await request('/api/mutate',{method:'POST',headers:{'Content-Type':'application/json'},body:payload})}accept(data);closeModal();render();notify('已同步至雲端')}
 catch(e){if(e.status===409){closeModal();await refreshState();alert(e.message+'；請重新開啟操作表單。')}else throw e}
 finally{busy=false;if(button)button.disabled=false}
}
const baseSettings=settings;
settings=function(){
 if(session?.role!=='admin'){app.innerHTML=page('系統設定','此功能僅管理者可使用');return}
 if(settingsTab==='data'||settingsTab==='operators'||settingsTab==='audit'){
 const tabs=[['plans','購課方案'],['teachers','教師管理'],['classes','班級管理'],['courses','課程管理'],['data','資料管理'],['operators','帳號權限'],['audit','操作紀錄']];
 let html='<div class="tabs">'+tabs.map(([k,n])=>'<button onclick="settingsTab=\''+k+'\';render()" class="'+(settingsTab===k?'active':'')+'">'+n+'</button>').join('')+'</div>';
 if(settingsTab==='data')html+='<p>正式資料可由管理者匯出，請另行加密保存。請勿將備份上傳到公開 GitHub。</p><a href="/api/export" download>匯出完整 JSON 備份（包含簽名）</a><p class="muted">大型資料請使用 Cloudflare D1/R2 離線備份。僅空白資料庫可匯入，需通過驗證與確認。</p>';
 if(settingsTab==='data')html+='<div class="divider"></div><label>驗證與匯入原型備份（最多 2 MB）<input type="file" id="legacyBackup" accept="application/json,.json"></label><button onclick="previewLegacy()">驗證備份</button><div id="importPreview"></div>';
 if(settingsTab==='operators')html+=btn('＋ 新增帳號','operatorModal()',true)+table(['帳號','角色','教師','狀態',''],(db.operators||[]).map((op,i)=>tr([E(op.email),E(({admin:'管理者',staff:'行政人員',teacher:'教師'})[op.role]),E(op.teacher||'—'),pill(op.enabled?'啟用':'停用',op.enabled?'good':''),btn('編輯','operatorModal('+i+')')])));
 if(settingsTab==='audit')html+='<div id="auditRows">載入中...</div>';
 app.innerHTML=page('系統設定','正式營運資料與存取權限')+'<div class="card">'+html+'</div>';
 if(settingsTab==='audit')request('/api/audit').then(d=>{const el=document.querySelector('#auditRows');if(el)el.innerHTML=table(['時間','操作人員','操作','版本'],d.items.map(x=>tr([E(x.created),E(x.actor),E(x.action),x.revision])))}).catch(e=>notify(e.message));
 }else{baseSettings();const tabs=app.querySelector('.tabs');if(tabs){tabs.innerHTML+='<button onclick="settingsTab=\'operators\';render()">帳號權限</button><button onclick="settingsTab=\'audit\';render()">操作紀錄</button>'}}
}
let pendingImport=null;
async function previewLegacy(){try{const file=document.querySelector('#legacyBackup')?.files[0];if(!file)throw Error('請選擇備份');if(file.size>1900000)throw Error('備份過大；請依離線遷移流程處理');const backup=JSON.parse(await file.text());const result=await request('/api/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({backup,revision})});pendingImport={backup,revision:result.revision};document.querySelector('#importPreview').innerHTML='<div class="hint">'+E(Object.entries(result.counts).map(([k,v])=>k+' '+v).join('、'))+'；簽名 '+result.signatures+' 張。尚未匯入。<br><button class="primary" onclick="confirmLegacy()">確認匯入空白資料庫</button></div>'}catch(e){pendingImport=null;alert(e.message)}}
async function confirmLegacy(){if(!pendingImport||!confirm('確定將已驗證備份匯入空白正式資料庫？請確認備份來源與資料授權。'))return;try{const data=await request('/api/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...pendingImport,confirm:true,requestId:uid()})});pendingImport=null;accept(data);render();notify('已匯入雲端資料')}catch(e){pendingImport=null;alert(e.message);await refreshState()}}
function operatorModal(i){const op=db.operators?.[i]||{email:'',role:'teacher',teacher:'',enabled:true};modal('設定帳號權限',field('登入 Email',inp('email',op.email,'email','required '+(i!==undefined?'readonly':'')))+field('角色',sel('role',[['admin','管理者'],['staff','行政人員'],['teacher','教師']],op.role))+field('對應教師（教師角色必填）','<select name="teacher"><option value="">不指定</option>'+db.teachers.map(t=>opt(t,t,op.teacher)).join('')+'</select>')+field('狀態',sel('enabled',[['true','啟用'],['false','停用']],String(op.enabled)))+'<p class="muted">帳號須同時符合 Cloudflare Access 登入政策。</p>',()=>{},'儲存權限');serverAction={action:'operator',extra:{}}}
const baseRender=render;render=function(){if(!session){app.innerHTML='<div class="card">正在驗證登入與載入資料…</div>';return}baseRender();if(session.role!=='admin')document.querySelector('#nav button[onclick="go(\'settings\')"]')?.remove();if(session.role==='teacher'){
 for(const p of ['dashboard','purchases','inventory','reports'])document.querySelector('#nav button[onclick="go(\''+p+'\')"]')?.remove();
 for(const b of app.querySelectorAll('button[onclick]'))if(/^(studentModal|batchModal|purchaseModal|paymentModal|settleModal|materialModal|stockModal|planModal)/.test(b.getAttribute('onclick')))b.remove();
 }};
const baseGo=go;go=function(p){if(session?.role!=='admin'&&p==='settings'||session?.role==='teacher'&&['dashboard','purchases','inventory','reports'].includes(p))return;return baseGo(p)};
app.innerHTML='<div class="card">正在驗證登入與載入資料…</div>';
request('/api/state').then(data=>{accept(data);if(session.role==='teacher')current='students';render()}).catch(e=>{app.innerHTML='<div class="card"><h2>無法進入管理後台</h2><p>'+E(e.message)+'</p><button onclick="location.reload()">重新整理</button></div>'});
// Strict event dispatcher: no eval, Function constructor, or inline event handlers.
function dispatchAction(command,el){
 const handlers={go,profile,studentModal,batchModal,purchaseModal,paymentModal,attendanceModal,attendanceDetail,issueModal,materialModal,stockModal,settleModal,settleDetail,planModal,settingItemModal,operatorModal,addIssueLine,closeModal,showHelp,previewLegacy,confirmLegacy};
 if(command==='sidebar.classList.toggle(\'open\')'){document.querySelector('#sidebar').classList.toggle('open');return}
 if(command==='location.reload()'){location.reload();return}
 if(command==='this.parentElement.remove();issueCalc()'){el.parentElement.remove();issueCalc();return}
 if(command==='viewSig(this.src)'){viewSig(el.src);return}
 if(command==='detailId=null;render()'){detailId=null;render();return}
 if(command==="attDate='';render()"){attDate='';render();return}
 if(command==='search=this.value;refreshStudents(this)'){search=el.value;refreshStudents(el);return}
 for(const [key,setter] of [['payFilter',v=>payFilter=v],['courseFilter',v=>courseFilter=v],['attDate',v=>attDate=v],['month',v=>month=v]])if(command===key+'=this.value;render()'){setter(el.value);render();return}
 let m=/^cls=\['全部',\.\.\.db\.classes\]\[(\d+)\];render\(\)$/.exec(command);if(m){cls=['全部',...db.classes][Number(m[1])]||'全部';render();return}
 m=/^(detailTab|settingsTab)='([a-z]+)';render\(\)$/.exec(command);if(m){if(m[1]==='detailTab'&&['overview','purchase','attendance','issues','settlement'].includes(m[2]))detailTab=m[2];else if(m[1]==='settingsTab'&&['plans','teachers','classes','courses','data','operators','audit'].includes(m[2]))settingsTab=m[2];else return;render();return}
 m=/^([A-Za-z]+)\((?:(?:'([A-Za-z0-9-]+)')|(\d+))?\)$/.exec(command);if(m&&Object.hasOwn(handlers,m[1])){handlers[m[1]](...(m[2]!==undefined?[m[2]]:m[3]!==undefined?[Number(m[3])]:[]));return}
 console.warn('Unsupported UI action');
}
for(const event of ['click','change','input'])document.addEventListener(event,e=>{const el=e.target.closest?.('[data-on'+event+']');if(!el)return;e.preventDefault();dispatchAction(el.getAttribute('data-on'+event),el)});
