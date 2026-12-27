import { AppError, advance, dateToday, id } from './domain.mjs';
const specs={
 students:['id','name','class','join','status','phone','contact','note'],
 plans:['id','name','total','days','price','budget','active'],
 purchases:['id','studentId','name','total','days','price','budget','date','created','status','start','expiry','end'],
 payments:['id','purchaseId','date','amount','note'],
 attendance:['id','studentId','purchaseId','date','time','course','teacher','status','duration','signature','note','actor'],
 materials:['id','name','category','unit','price','cost','min','active'],
 issues:['id','studentId','purchaseId','date','signature','actor'],
 issue_items:['id','issueId','materialId','name','unit','qty','price'],
 stock:['id','materialId','date','delta','type','note','ref'],
 settlements:['id','purchaseId','studentId','budget','spent','diff','date','note'],
 operators:['email','role','teacher','enabled']
};
const quote=x=>'"'+x+'"';
const stmt=(db,sql,args=[])=>db.prepare(sql).bind(...args.map(v=>typeof v==='boolean'?Number(v):v??null));
const rows=r=>r.results||[];
export async function load(db){
 const queries=['SELECT revision FROM app_meta WHERE id=1','SELECT * FROM lookups ORDER BY kind,position','SELECT * FROM student_courses ORDER BY course',...Object.keys(specs).map(t=>'SELECT * FROM '+t+(t==='purchases'?' ORDER BY created,id':''))];
 const results=await db.batch(queries.map(q=>stmt(db,q)));
 const s={revision:rows(results[0])[0].revision,classes:[],courses:[],teachers:[]};
 for(const l of rows(results[1]))s[l.kind].push(l.name);
 Object.keys(specs).forEach((k,i)=>s[k]=rows(results[i+3]));
 for(const st of s.students)st.courses=rows(results[2]).filter(c=>c.studentId===st.id).map(c=>c.course);
 for(const p of s.purchases)p.payments=s.payments.filter(x=>x.purchaseId===p.id);
 for(const i of s.issues)i.items=s.issue_items.filter(x=>x.issueId===i.id);
 delete s.payments;delete s.issue_items;
 for(const table of ['plans','materials'])for(const r of s[table])r.active=!!r.active;
 for(const op of s.operators)op.enabled=!!op.enabled;
 return s
}
function flat(s,t){if(t==='payments')return s.purchases.flatMap(p=>p.payments.map(x=>({...x,purchaseId:p.id})));if(t==='issue_items')return s.issues.flatMap(i=>i.items.map(x=>({...x,issueId:i.id})));return s[t]}
function equals(a,b,cols){return !!a&&!!b&&cols.every(c=>(a[c]??null)===(b[c]??null))}
export function changes(db,before,after,actor,action,requestId,requestHash=null){
 const list=[stmt(db,'INSERT INTO mutation_guard(expected) VALUES (?)',[before.revision])];
 for(const k of ['classes','courses','teachers'])if(JSON.stringify(before[k])!==JSON.stringify(after[k])){list.push(stmt(db,'DELETE FROM lookups WHERE kind=?',[k]));after[k].forEach((name,i)=>list.push(stmt(db,'INSERT INTO lookups(kind,name,position) VALUES (?,?,?)',[k,name,i])))}
 for(const [t,cols] of Object.entries(specs)){
  const key=cols[0],old=new Map(flat(before,t).map(x=>[x[key],x]));let incoming=flat(after,t);
  // Release the old active purchase before activating its successor (unique index).
  if(t==='purchases')incoming=[...incoming].sort((a,b)=>Number(a.status==='active')-Number(b.status==='active'));
  for(const x of incoming){if(equals(old.get(x[key]),x,cols))continue;let sql='INSERT INTO '+t+' ('+cols.map(quote).join(',')+') VALUES ('+cols.map(()=>'?').join(',')+') ON CONFLICT('+quote(key)+') DO UPDATE SET '+cols.slice(1).map(c=>quote(c)+'=excluded.'+quote(c)).join(',');list.push(stmt(db,sql,cols.map(c=>x[c])))}
  if(t==='students')for(const x of incoming){const prev=old.get(x.id);if(JSON.stringify(prev?.courses)!==JSON.stringify(x.courses)){list.push(stmt(db,'DELETE FROM student_courses WHERE studentId=?',[x.id]));for(const c of x.courses)list.push(stmt(db,'INSERT INTO student_courses(studentId,course) VALUES (?,?)',[x.id,c]))}}
 }
 list.push(stmt(db,'INSERT INTO audit_logs(id,actor,action,requestId,requestHash,created,revision) VALUES (?,?,?,?,?,?,?)',[id(),actor,action,requestId,requestHash,new Date().toISOString(),before.revision+1]));
 return list
}
export async function persist(db,before,after,actor,action,requestId,requestHash=null){
 try{await db.batch(changes(db,before,after,actor,action,requestId,requestHash))}catch(e){if(String(e).includes('REVISION_CONFLICT')||String(e).includes('UNIQUE constraint failed: audit_logs.actor'))throw new AppError('資料已被另一個裝置更新，請重新確認後再操作',409);throw e}
}
export async function reconcile(db,today=dateToday()){
 for(let i=0;i<3;i++){const state=await load(db),next=structuredClone(state);if(!advance(next,today))return state;try{await persist(db,state,next,'system','expiry',id());next.revision=state.revision+1;return next}catch(e){if(e.status!==409)throw e}}
 throw new AppError('資料正在更新，請稍後再試',409)
}
export async function seen(db,actor,requestId){return db.prepare('SELECT action,revision,requestHash FROM audit_logs WHERE actor=? AND requestId=?').bind(actor,requestId).first()}
