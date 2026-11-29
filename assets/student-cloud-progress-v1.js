/* MEJ internal student progress transport: local-first, authenticated, no Google Sheets.
   This stores a bounded latest snapshot and retries only after server acknowledgment.
   Cloud figures are CLIENT_REPORTED_UNVERIFIED pending server-side answer verification. */
(function(root){
'use strict';
const ENDPOINT='https://xboracsbzikojobumcke.supabase.co/functions/v1/mej-progress';
const ENROLL_ENDPOINT='https://xboracsbzikojobumcke.supabase.co/functions/v1/mej-license';
const QUEUE='MEJ_PROGRESS_PENDING_SUPABASE_V1';
const REVISIONS='MEJ_PROGRESS_SERVER_REVISIONS_V1';
const TOKEN='MEJ_STUDENT_ACCESS_V1';
let pendingPromise=null,listenerInstalled=false;
const hex=/^[a-f0-9]{64}$/;
function get(k){try{return JSON.parse(localStorage.getItem(k)||'null')}catch(_){return null}}
function set(k,v){localStorage.setItem(k,JSON.stringify(v))}
function revisions(){return get(REVISIONS)||{}}
function current(){return get(QUEUE)}
function secret(){const t=localStorage.getItem(TOKEN)||'';return hex.test(t)?t:null}
function online(){return navigator.onLine!==false}
function safePayload(value){
 if(!value||typeof value!=='object'||!Number.isInteger(value.grade)||value.grade<1||value.grade>12)return null;
 if(typeof value.studentName!=='string'||!value.studentName.trim())return null;
 if(typeof value.className!=='string'||!Array.isArray(value.levelStats))return null;
 const asInt=(v,max)=>Number.isSafeInteger(Number(v))?Math.max(0,Math.min(max,Number(v))):0;
 const attempts=asInt(value.attempts,10000000);
 return {studentName:value.studentName.slice(0,120),className:value.className.slice(0,35),grade:value.grade,
  stars:asInt(value.stars,3250),attempts,correctAnswers:Math.min(attempts,asInt(value.correctAnswers,10000000)),
  masteredItems:asInt(value.masteredItems,2600),weeklyAttempts:asInt(value.weeklyAttempts,1000000),
  diagnosticDone:value.diagnosticDone===true,diagnosticLevel:Number.isInteger(value.diagnosticLevel)?value.diagnosticLevel:null,
  highestLevel:Number.isInteger(value.highestLevel)?value.highestLevel:null,
  levelStats:value.levelStats.slice(0,13).map(v=>({level:asInt(v.level,12),mastered:asInt(v.mastered,200),stars:asInt(v.stars,50),starTarget:50,skillCap:asInt(v.skillCap??50,50),total:200,
    masteryPercent:asInt(v.masteryPercent,100)})),
  privateState:(()=>{
   const p=value.privateState||{},out={};
   if(!p||typeof p!=='object'||Array.isArray(p))return {};
   for(const key of ['correct','wrong','writing'])if(p[key]&&typeof p[key]==='object'&&!Array.isArray(p[key]))out[key]=p[key];
   if(Array.isArray(p.activity))out.activity=p.activity.slice(-1500);
   out.diagnosticScore=p.diagnosticScore??null;
   out.diagnosticDate=String(p.diagnosticDate||'').slice(0,40);
   out.journeyIsland=Number.isInteger(Number(p.journeyIsland))?Number(p.journeyIsland):null;
   if(p.hiddenObjectsLedger&&typeof p.hiddenObjectsLedger==='object'&&!Array.isArray(p.hiddenObjectsLedger))out.hiddenObjectsLedger=p.hiddenObjectsLedger;
   for(const field of ['stageSkillLegacyFloorV1','stageSkillLegacyBaselineV1']){
    const source=p[field];
    if(source&&typeof source==='object'&&!Array.isArray(source)){
     const map={};for(const [level,value] of Object.entries(source))if(/^(?:[1-9]|1[0-2])$/.test(level)&&Number.isSafeInteger(value)&&value>=0&&value<=50)map[level]=value;
     out[field]=map;
    }
   }
   if(JSON.stringify(out).length>150000)return {};
   return out;
  })()};
}
async function post(action,token,data){
 const r=await fetch(ENDPOINT,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',
  headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
  body:JSON.stringify({action,...data}),signal:AbortSignal.timeout(16000)});
 const result=await r.json();
 if(!r.ok||result.ok!==true){const e=new Error(result.error||'CLOUD_UNAVAILABLE');e.status=r.status;throw e}
 return result;
}
async function ensureEnrollment(profileRef,token){
 const r=await fetch(ENROLL_ENDPOINT,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',
  headers:{'Content-Type':'application/json'},
  body:JSON.stringify({action:'enroll_profile',profileRef,accessToken:token}),signal:AbortSignal.timeout(16000)});
 const data=await r.json();
 if(!r.ok||data.ok!==true||data.enrolled!==true)throw Error(data.error||'STUDENT_ENROLLMENT_PENDING');
 return true;
}
async function flush(){
 if(pendingPromise)return pendingPromise;
 pendingPromise=(async()=>{
  const item=current(),token=secret();
  if(!item)return {state:'idle'};
  if(!token||!online())return {state:'pending'};
  if(!hex.test(item.profileRef)||typeof item.key!=='string')return {state:'invalid'};
  const revisionMap=revisions();
  let rev=revisionMap[item.profileRef];
  try{
   if(!Number.isSafeInteger(rev)){
    // Recover a valid six-digit-code login that has not yet attached its local
    // learner profile. Enrollment is checked server-side against its own token.
    await ensureEnrollment(item.profileRef,token);
    const cloud=await post('student_get',token);
    if(cloud.hasSnapshot){
     return {state:'needs_review',error:'CLOUD_PROGRESS_EXISTS_NO_LOCAL_REVISION'};
    }
    rev=0;
   }
   const result=await post('student_save',token,{profileRef:item.profileRef,expectedRevision:rev,progress:item.progress});
   const latest=revisions();latest[item.profileRef]=result.revision;set(REVISIONS,latest);
   if(current()?.key===item.key)localStorage.removeItem(QUEUE);
   if(current()&&online())Promise.resolve().then(()=>flush()).catch(()=>{});
   return {state:'synced',revision:result.revision};
  }catch(error){
    return {state:error.message==='REVISION_CONFLICT'?'needs_review':'pending',error:String(error.message||error).slice(0,95)};
  }
 })();
 try{return await pendingPromise}finally{pendingPromise=null}
}
function queue(profileRef,raw){
 if(!hex.test(profileRef)||!secret())return {state:'not_linked'};
 const progress=safePayload(raw);
 if(!progress)return {state:'incomplete'};
 const random=crypto.getRandomValues(new Uint8Array(12));
 const key=Array.from(random,n=>n.toString(16).padStart(2,'0')).join('');
 try{set(QUEUE,{key,profileRef,progress,queuedAt:Date.now()})}
 catch(_){return {state:'storage_full'}}
 if(!online())return {state:'offline_pending'};
 return flush();
}
function start(){
 if(listenerInstalled)return;listenerInstalled=true;
 root.addEventListener('online',()=>flush().catch(()=>{}));
 root.addEventListener('pageshow',()=>{if(online())flush().catch(()=>{})});
 if(online())flush().catch(()=>{});
}
root.MEJStudentCloudProgress={queue,flush,start,status(){return {online:online(),pending:!!current(),tokenPresent:!!secret()}}};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})(window);
/* Profile registration and mandatory placement. */
(function(){
'use strict';
if(window.MEJStudentAccountUI)return;
window.MEJStudentAccountUI=true;
const endpoint='https://xboracsbzikojobumcke.supabase.co/functions/v1/mej-student-account';
const oldHome=home, oldJourney=journey, oldRoute=route, oldProfile=openProfile, oldPersist=persist;
const labels=['الاسم الأول','اسم الأب','اسم الجد','اسم العائلة'];
const profileCode=p=>localStorage.getItem('MEJ_RECOVERY_'+p.id)||'';
const storeCode=(p,code)=>localStorage.setItem('MEJ_RECOVERY_'+p.id,code);
const normalizedRecovery=code=>String(code||'').trim().replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).toUpperCase().replace(/[\s-]/g,'');
const sixDigits=code=>/^[0-9]{6}$/.test(normalizedRecovery(code));
const validRecovery=code=>sixDigits(code)||/^[A-HJ-NP-Z2-9]{20}$/.test(normalizedRecovery(code));
const ownerSession=()=>window.__MEJ_ACCESS_ROLE==='owner';
const needsGrade=()=>!ownerSession()&&!!active()?.name&&!active().diagnosed&&placementCeiling(active())===null;
const pending=()=>false; /* phase1: placement quiz is optional */
const registered=()=>!!active()?.name&&placementCeiling(active())!==null;
const linked=p=>!!(p.teacherCode||mejCreds()[p.id]?.MEJ_STUDENT_ACCESS_V1);
let saving=false;
async function account(action,data,token){
 const res=await fetch(endpoint,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({action,...data}),signal:AbortSignal.timeout(20000)});
 const result=await res.json();
 if(!res.ok||!result.ok)throw Error(result.error||'UNAVAILABLE');
 return result;
}
async function ref(p){const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(p.id));return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')}
function snapshot(p){const copy={...p};delete copy.freeRevision;delete copy.accountDirty;return {profile:copy,checkpoint:p.id===db.active?mejReadDiagnostic():null}}
function write(){localStorage.setItem(DBKEY,JSON.stringify(db))}
const freeJobs=new Map();
async function flushFree(p){
 if(!p.accountDirty||linked(p)||!profileCode(p)||freeJobs.has(p.id)||!navigator.onLine)return;
 freeJobs.set(p.id,true);
 try{
  while(p.accountDirty){
   const version=p.accountDirty;
   const r=await account('free_save',{name:p.name,grade:p.grade,profileRef:await ref(p),recoveryCode:profileCode(p),snapshot:snapshot(p),revision:p.freeRevision});
   p.freeRevision=r.revision;if(p.accountDirty===version)delete p.accountDirty;write();
  }
 }catch(e){p.syncStatus=e.message==='REVISION_CONFLICT'?'توقف الحفظ السحابي على هذا الجهاز. استعد الحساب برمز الطالب.':'التقدم محفوظ على الجهاز بانتظار المزامنة.'}
 finally{freeJobs.delete(p.id)}
}
persist=function(send=true){const ok=oldPersist(send),p=active();if(ok&&profileCode(p)&&!linked(p)){p.accountDirty=(p.accountDirty||0)+1;write();void flushFree(p)}return ok};
function startRequired(){
 if(ownerSession())return false;
 if(needsGrade()){
  if(!document.querySelector('#journeyModal'))queueMicrotask(()=>{if(needsGrade()&&!document.querySelector('#journeyModal'))openProfile(false)});
  return true;
 }
 if(!pending())return false;if(activeSession?.kind!=='diagnostic'||!document.querySelector('#app .quiz #feedback')){current='diagnostic';document.getElementById('journeyNav')?.classList.remove('open');startDiagnostic()}return true}
route=function(page){if(!startRequired())return oldRoute(page)};
const examSessionKey='MY_EXAMS_JOURNEY_V1';
const examsAPI='https://xboracsbzikojobumcke.supabase.co/functions/v1/mej-exam-results';
function installExamLink(){
 const profile=active();
 const grade=Number(profile?.grade);
 if(!profile?.name||!Number.isInteger(grade)||grade<5||grade>12)return;
 const links=document.querySelector('#app .journey-v23 .j23-links');
 if(!links||links.nextElementSibling?.matches('[data-mej-exams-link]'))return;
 async function openExams(event){
  const button=event.currentTarget;
  if(active()?.id!==profile.id)return;
  const url=new URL('../My-Exams/',location.href);
  url.searchParams.set('only',String(grade));
  const token=mejCreds()[profile.id]?.MEJ_STUDENT_ACCESS_V1;
  if(!token){
   sessionStorage.removeItem(examSessionKey);
   location.assign(url.href);
   return;
  }
  button.disabled=true;
  try{
   const response=await fetch(examsAPI,{method:'POST',credentials:'omit',cache:'no-store',
    headers:{'Authorization':'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({action:'launch'}),signal:AbortSignal.timeout(12000)});
   const result=await response.json();
   if(active()?.id!==profile.id)return;
   if(!response.ok||!result.ok)throw Error(result.error||'UNAVAILABLE');
   url.searchParams.set('only',String(result.grade));
   sessionStorage.setItem(examSessionKey,JSON.stringify({grade:result.grade,token:result.token,expiresAt:result.expiresAt}));
   location.assign(url.href);
  }catch(error){
   if(active()?.id===profile.id)toast(error.message==='GRADE_UNAVAILABLE'?'الاختبارات المتاحة حاليًا للصفوف من الخامس إلى الثاني عشر.':'تعذر فتح اختباراتك المرتبطة. تحقق من اتصالك ومن ربط الحساب بالمعلم.');
  }finally{button.disabled=false}
 }
 const button=document.createElement('button');
 button.type='button';
 button.dataset.mejExamsLink='true';
 button.textContent='تدرب على الاختبار النهائي';
 button.dir='rtl';
 button.style.cssText='display:block;box-sizing:border-box;width:100%;min-height:46px;margin:10px 0 2px;padding:10px 14px;border:1px solid #a8751e;border-radius:14px;background:linear-gradient(180deg,#ffe493,#e5b650);color:#302008;font:700 1rem/1.4 system-ui,sans-serif;text-align:center;cursor:pointer';
 button.addEventListener('click',openExams);
 links.after(button);
}
home=function(){
 if(startRequired())return;
 oldHome();
 document.querySelectorAll('button[onclick="letsGo()"]').forEach(b=>{
  b.disabled=!registered();b.setAttribute('aria-disabled',String(!registered()));b.title=registered()?'':'سجّل الاسم والصف قبل بدء اللعبة'
 });
};
journey=function(){
 oldJourney();
 installExamLink();
};
const originalLetsGo=letsGo;
letsGo=function(){
 if(!registered()){toast('لا يمكن بدء اللعبة قبل تسجيل اسم الطالب وصفه.');openProfile(!active()?.name);return}
 if(startRequired())return;
 return originalLetsGo();
};
const originalStop=stopQuiz;
stopQuiz=function(){if(!pending()&&!needsGrade())return originalStop()};
const originalCloseProfile=closeProfile;
closeProfile=function(){if(needsGrade()){toast('أكمل بيانات الصف ثم اختبار التشخيص قبل العودة.');return}return originalCloseProfile()};
function guard(){
 const diagLock=pending()&&activeSession?.kind==='diagnostic';
 const dataLock=needsGrade();
 const skip=document.querySelector('#app .quiz #skipBtn');
 if(skip&&diagLock){skip.hidden=true;skip.disabled=true}
 for(const el of document.querySelectorAll('button,a[href],input,select,textarea,[role=button],[tabindex]')){
  const action=el.getAttribute('onclick');
  const block=dataLock?!el.closest('#journeyModal'):
   diagLock&&(!el.closest('#app .quiz')||action==='stopQuiz()'||action==='skipQuestion()');
  if(block&&!el.inert){el.inert=true;el.dataset.placementInert='1';if('disabled' in el&&!el.disabled){el.disabled=true;el.dataset.placementDisabled='1'}}
  if(!block&&el.dataset.placementInert){el.inert=false;delete el.dataset.placementInert;if(el.dataset.placementDisabled){el.disabled=false;delete el.dataset.placementDisabled}}
 }
}
const gateEvents=e=>{
 if((needsGrade()&&!e.target.closest?.('#journeyModal'))||
    (pending()&&activeSession?.kind==='diagnostic'&&(!e.target.closest?.('#app .quiz')||e.target.closest?.('[onclick="stopQuiz()"],[onclick="skipQuestion()"]')))){
   e.preventDefault();e.stopImmediatePropagation()
 }
};
document.addEventListener('click',gateEvents,true);
new MutationObserver(guard).observe(document.body,{childList:true,subtree:true});
const messages={INVALID_TEACHER_CODE:'تحقق من رمز المعلم.',LICENSE_CAPACITY_REACHED:'بلغ الترخيص الحد المسموح به من الطلاب.',RECOVERY_CODE_NOT_VALID:'رمز الطالب لا يطابق هذا الحساب.',INVALID_RECOVERY_DETAILS:'تحقق من رمز الطالب.',ALREADY_REGISTERED:'لديك حساب مفعّل سابقًا. أدخل رمز الطالب لاستعادة تقدمك.',TOO_MANY_ATTEMPTS:'تكررت المحاولات. حاول مجددًا لاحقًا.'};
const claims=new Map();
const rotations=new Map();
async function upgradeCode(p){
 if(rotations.has(p.id))return rotations.get(p.id);
 const job=(async()=>{
  if(!navigator.onLine)throw Error('OFFLINE');
  if(linked(p)){
   const token=mejCreds()[p.id]?.MEJ_STUDENT_ACCESS_V1||(db.active===p.id&&localStorage.getItem('MEJ_STUDENT_ACCESS_V1'));
   if(!token)throw Error('STUDENT_LOGIN_REQUIRED');
   const result=await account('rotate',{},token);
   if(!sixDigits(result.recoveryCode))throw Error('INVALID_NEW_CODE');
   storeCode(p,result.recoveryCode);
   return result.recoveryCode;
  }
  if(!profileCode(p))return issue(p);
  if(p.accountDirty||freeJobs.has(p.id))throw Error('SYNC_PENDING');
  const result=await account('free_upgrade',{name:p.name,grade:p.grade,profileRef:await ref(p),recoveryCode:profileCode(p)});
  if(!sixDigits(result.recoveryCode))throw Error('INVALID_NEW_CODE');
  storeCode(p,result.recoveryCode);
  return result.recoveryCode;
 })();
 rotations.set(p.id,job);
 try{return await job}finally{rotations.delete(p.id)}
}
async function issue(p){
 if(profileCode(p))return profileCode(p);
 if(claims.has(p.id))return claims.get(p.id);
 const job=(async()=>{
  const profileRef=await ref(p);let result;
  if(linked(p)){
   const token=mejCreds()[p.id]?.MEJ_STUDENT_ACCESS_V1||(db.active===p.id&&localStorage.getItem('MEJ_STUDENT_ACCESS_V1'));
   if(!token)throw Error('STUDENT_LOGIN_REQUIRED');
   result=await account('claim',{profileRef,name:p.name,grade:p.grade},token);
   if(!result.recoveryCode)result=await account('rotate',{},token);
  }else{
   result=await account('free_register',{profileRef,name:p.name,grade:p.grade,snapshot:snapshot(p)});p.freeRevision=result.revision;write();
  }
  storeCode(p,result.recoveryCode);return result.recoveryCode;
 })();claims.set(p.id,job);try{return await job}finally{claims.delete(p.id)}
}
openProfile=function(isNew=false){
 if(pending()&&startRequired())return;
 oldProfile(isNew);const modal=document.querySelector('#journeyModal'),p=active(),fresh=isNew||!p.name;
 const orig=modal.querySelector('#studentName');orig.parentElement.hidden=true;orig.parentElement.style.display='none';
 const parts=fresh?[]:(p.nameParts||p.name.trim().split(/\s+/));if(parts.length>4)parts.splice(3,parts.length-3,parts.slice(3).join(' '));
 labels.forEach((label,i)=>{const field=document.createElement('label');field.className='field';field.textContent=label+(fresh?' *':i===3?' (اختياري)':'');const input=document.createElement('input');input.dataset.namePart=i;input.maxLength=30;input.required=fresh;input.value=parts[i]||'';field.append(input);orig.parentElement.before(field)});
 const entry=modal.querySelector('#ee-recovery-entry');const panel=document.createElement('div');panel.setAttribute('role','status');panel.className='notice blue';entry.replaceWith(panel);
 if(fresh){
  const recovery=document.createElement('input');recovery.id='studentRecoveryCode';recovery.placeholder='رمز الطالب (6 أرقام أو الرمز القديم)';recovery.dir='ltr';recovery.inputMode='text';recovery.autocomplete='off';recovery.maxLength=29;recovery.hidden=true;
  const recover=document.createElement('button');recover.className='btn light';recover.textContent='لديّ حساب سابق';recover.onclick=()=>{recovery.hidden=false;panel.firstChild.textContent='أدخل الاسم المسجّل والصف ورمز المعلم ثم رمز الطالب واضغط حفظ.';recovery.focus()};
  panel.append(document.createTextNode(''),recover,recovery);
 }else{
  // The code remains visible only to the student on their already signed-in device.
  const detail=document.createElement('div'),actions=document.createElement('div');
  actions.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin-top:8px';
  const copy=document.createElement('button');copy.type='button';copy.className='btn light';copy.textContent='📋 نسخ الرمز';
  const renew=document.createElement('button');renew.type='button';renew.className='btn light';renew.textContent='🔄 إصدار رمز جديد من 6 أرقام';
  actions.append(copy,renew);panel.append(detail,actions);
  let shown='';
  const showCode=code=>{
   shown=code;detail.textContent='🔐 رمز الطالب لاستعادة التقدم: '+code;
   detail.style.cssText='font-weight:800;direction:rtl;unicode-bidi:isolate;font-size:clamp(16px,4vw,23px);overflow-wrap:anywhere';
   renew.hidden=sixDigits(code);
  };
  copy.onclick=async()=>{
   if(!shown)return;
   try{await navigator.clipboard.writeText(shown);toast('تم نسخ رمز الطالب. احتفظ به في مكان آمن.')}
   catch(_){toast('تعذر النسخ تلقائيًا. دوّن الرقم الظاهر.')}
  };
  renew.onclick=async()=>{
   // Explicit user action only: rotating invalidates the previous code.
   if(!confirm('سيُلغى رمز الاستعادة القديم ويُستبدل برمز جديد من 6 أرقام. هل تريد المتابعة؟'))return;
   renew.disabled=true;detail.textContent='جار إصدار الرمز المختصر...';
   try{showCode(await upgradeCode(p));toast('تم إصدار رمز الاستعادة الجديد. احتفظ به.')}
   catch(e){detail.textContent='لم يتغير الرمز السابق. '+(e.message==='SYNC_PENDING'?'انتظر اكتمال المزامنة ثم أعد المحاولة.':'تأكد من اتصال الإنترنت ثم حاول مجددًا.')}
   finally{renew.disabled=false}
  };
  issue(p).then(showCode).catch(()=>{detail.textContent='تعذّر إظهار رمز الطالب. افتح البيانات عند الاتصال بالإنترنت.';renew.hidden=true;copy.hidden=true});
 }
 modal.querySelector('[data-name-part]').focus();
};
function attach(p,r,code){
 for(const [key,val] of Object.entries({MEJ_STUDENT_ACCESS_V1:r.accessToken,MEJ_STUDENT_DEVICE_REF_V1:r.studentRef,MEJ_VERIFIED_SCHOOL_NAME_V1:r.schoolName,MEJ_ASSIGNED_TEACHER_CODE_V1:code,MEJ_VERIFIED_TEACHER_LINKED_V1:r.teacherLinked===true?'1':'0',MEJ_ASSIGNED_TEACHER_NAME_V1:''}))localStorage.setItem(key,val||'');
 window.__MEJ_ACCESS_ROLE='student';mejCapture(p.id)
}
saveProfileModal=async function(isNew){
 if(saving)return;
 const modal=document.querySelector('#journeyModal'),inputs=[...modal.querySelectorAll('[data-name-part]')],parts=inputs.map(e=>e.value.trim()),name=parts.filter(Boolean).join(' ');
 const grade=modal.querySelector('#studentGrade').value,section=modal.querySelector('#studentSection').value.trim(),teacherCode=modal.querySelector('#teacherCode').value.trim().replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776));
 const p=isNew||!active().name?newProfile():active(),fresh=!p.name,codeInput=modal.querySelector('#studentRecoveryCode'),recover=codeInput&&!codeInput.hidden;
 const msg=modal.querySelector('[role=status]');
 function error(t){if(fresh)msg.firstChild.textContent=t;else toast(t)}
 if(!name){error('أدخل اسم الطالب.');return}
 if(!grade||(teacherCode&&(!/^\d{6}$/.test(teacherCode)||grade==='other'))||(section&&!/^[1-9]\d{0,2}$/.test(section))){error('تحقق من الصف والقسم ورمز المعلم.');return}
 const data={name,grade,teacherCode},profileRef=await ref(p),original=db.active;
 if(saving)return;saving=true;modal.inert=true;
 try{
  if(fresh){
   if(!recover&&parts.some(s=>!s)){
    const found=teacherCode&&grade!=='other'&&await account('check',data);
    if(found?.alreadyRegistered)throw Error('ALREADY_REGISTERED');
    error('أكمل خانات الاسم الأربع.');return;
   }
   const id=p.id;Object.assign(p,{name,grade,teacherCode,className:grade+(section?'_'+section:''),school:modal.querySelector('#studentSchool').value.trim(),nameParts:parts});
   let r;
   if(recover){
    const recoveryCode=normalizedRecovery(codeInput.value);
    if(!validRecovery(recoveryCode))throw Error('INVALID_RECOVERY_DETAILS');
    r=await account(teacherCode?'recover':'free_recover',{...data,recoveryCode,newProfileRef:profileRef,profileRef});
    if(r.snapshot?.profile)Object.assign(p,r.snapshot.profile,{id,freeRevision:r.revision});
    if(r.snapshot?.checkpoint)localStorage.setItem('MEJ_DIAGNOSTIC_CHECKPOINT_V1_'+id,JSON.stringify(r.snapshot.checkpoint));
    if(r.progress){const s=r.progress;Object.assign(p,s.private_state||{},{name:s.student_name,grade:String(s.grade),className:s.class_name,stars:s.stars,attempts:s.attempts,right:s.correct_answers,diagnosed:s.diagnostic_done,assigned:s.diagnostic_level||0});
     const key='MEJ_PROGRESS_SERVER_REVISIONS_V1',revs=JSON.parse(localStorage.getItem(key)||'{}');revs[profileRef]=s.revision;localStorage.setItem(key,JSON.stringify(revs))}
    r.recoveryCode=recoveryCode;
   }else{
    r=await account(teacherCode?'register':'free_register',{...data,parts,profileRef,snapshot:snapshot(p)});if(!teacherCode)p.freeRevision=r.revision;
   }
   mejCapture(original);
   if(recover){
    const same=Object.values(db.profiles).find(x=>x.id!==id&&profileCode(x)===r.recoveryCode&&x.name===name&&String(x.grade)===grade);
    if(same){db.active=same.id;mejSwitch(same.id);
     // A linked recovery has just rebound the remote profile reference.
     // Keep the freshly bound ID and merge the local record if it is newer.
     if(Number(same.stars)>Number(p.stars))Object.assign(p,same,{id,freeRevision:p.freeRevision});
     delete db.profiles[same.id];localStorage.removeItem('MEJ_RECOVERY_'+same.id)
    }
   }
   if(db.active!==id)sessionStorage.removeItem(examSessionKey);
   db.profiles[id]=p;db.active=id;mejSwitch(id);
   if(teacherCode){p.school=r.schoolName||'';attach(p,r,teacherCode)}
   storeCode(p,r.recoveryCode);activeSession=null;write();if(teacherCode)scheduleReport();
   closeProfile();if(!recover)alert('تم التسجيل. رمز الطالب لاستعادة تقدمك على جهاز آخر:\n'+r.recoveryCode+'\nاحتفظ به في مكان آمن.');route('journey');
  }else{
   const token=mejCreds()[p.id]?.MEJ_STUDENT_ACCESS_V1||localStorage.getItem('MEJ_STUDENT_ACCESS_V1');
   if(placementCeiling(p)!==null)await issue(p);
   if(linked(p)&&token&&(name!==p.name||grade!==String(p.grade)))await account('claim',{name,grade,profileRef},token);
   if(!linked(p)&&(name!==p.name||grade!==String(p.grade))){
    if(freeJobs.has(p.id))throw Error('BUSY');
    const snap=snapshot(p);Object.assign(snap.profile,{name,grade,nameParts:parts});
    if(profileCode(p)){
     const r=await account('free_save',{name,grade,profileRef,recoveryCode:profileCode(p),revision:p.freeRevision,snapshot:snap});p.freeRevision=r.revision
    }
   }
   modal.querySelector('#studentName').value=name;p.nameParts=parts;
   if(await saveStudent())closeProfile();
  }
 }catch(e){
  error(messages[e.message]||'تعذّر حفظ الحساب. تحقق من الاتصال ثم أعد المحاولة.');
  if(e.message==='ALREADY_REGISTERED'&&codeInput){codeInput.hidden=false;codeInput.focus()}
 }finally{modal.inert=false;saving=false}
};
const oldSwitch=switchUser;
switchUser=function(id){
 if(pending())return;
 const previous=active()?.id;
 oldSwitch(id);
 if(active()?.id!==previous)sessionStorage.removeItem(examSessionKey);
 resume();
};
const oldCheckpoint=mejSaveDiagnostic;
mejSaveDiagnostic=function(nextIndex){
 oldCheckpoint(nextIndex);
 const p=active();if(!linked(p)&&profileCode(p)){p.accountDirty=(p.accountDirty||0)+1;write();void flushFree(p)}
};
function resume(){const p=active();if(p?.name&&placementCeiling(p)!==null&&!profileCode(p)&&navigator.onLine)void issue(p).catch(()=>{});for(const item of Object.values(db.profiles))void flushFree(item)}
window.addEventListener('popstate',()=>{if(pending()||needsGrade())startRequired()});
window.addEventListener('hashchange',()=>{if(pending()||needsGrade())startRequired()});
window.addEventListener('online',resume);window.addEventListener('pageshow',resume);
if(!startRequired()&&document.querySelector('#app [onclick="letsGo()"]'))home();guard();resume();
})();


/* MEJ learning-page visuals v1 (2026-11-30): a picture is shown only where it is the word's first and clear appearance;
 * abstract words, pictures already shown in an earlier stage, and words with no picture show an Arabic meaning tile. */
(()=>{'use strict';
if(window.__mejLearningVisualsV1)return;
try{
const HIDE={"1-1":["dad","mum"],"1-2":["apple","apples","bag","blue","book","cat","chair","desk","dog","family","father","fish","friend","green","hand","hands","hat","head","leg","legs","mother","one","pen","red","school","sun","teacher","three","tiger","two"],"2-1":["apple","ball","big","book","brother","car","crayon","dad","desk","doll","green","hand","hands","head","interesting","juice","kite","legs","monkey","mum","nose","pencil","plane","robot","ruler","school","shops","sister","teddy","tiger","yo-yo","zebra"],"2-2":["apple","big","boots","carrot","cat","food","get up","go to school","happy","house","juice","kitchen","monday","morning","night","play","read","room","sad","skirt","small","snake","spider","sunday","t-shirt","water","write"],"3-1":["always","beautiful","behind","between","boat","car","coat","cold","computer","get up","go to school","healthy","hospital","hot","jumper","long","monday","morning","night","play","shop","sometimes","sunday","teacher","train"],"3-2":["always","behind","between","bus","car","chicken","december","doctor","football","grapes","january","music","never","november","nurse","october","often","park","pilot","rabbit","swim","train"],"4-1":["after","always","because","before","careful","cheap","chef","dry","early","environment","exciting","expensive","firefighter","future","late","lemonade","long","mountain","never","often","oman","police officer","sandwiches","small","sometimes","travel","usually","wide","yesterday"],"4-2":["beautiful","big wheel","carefully","cheap","desert","environment","expensive","interesting","island","maths","mountain","must","quickly","river","salad","sandwich","science","square","visited","wall","yesterday"],"5-1":["advice","better","build a robot","carefully","community","compare","computer","confident","different","direction","important","information","interesting","kind","might","money","mouse","must","possible","protect","quickly","ring","shop","should","sun","technology","will"],"5-2":["brazil","carefully","coast","computer","cooker","desert","egypt","email","explorer","fridge","healthy","interesting","money","moon","oman","panda","planet","project","protect","quickly","rocket","shop","should","tablet","taller","will"],"6-1":["airport","bridge","city","coast","competition","creative","desert","devices","do karate","exercise","floor","harbour","hobby","hospital","information","keyboard","kind","market","mosque","mountain","museum","online","play board games","search","square","swimming","vacuum cleaner","village","wall"],"6-2":["add","adventure","archer","balance","camp","campsite","challenge","coach","colourful","comfortable","courage","equipment","fashionable","fitness","goal","hiking","home","medal","opponent","outdoor","performance","plain","practice","race","referee","roof","safety","score","skill","stretch","tidy up","tournament","training","voyage","wardrobe","wash the car","water the plants"],"7-1":["airport","arrival","autumn","conservation","december","destination","endangered","entertainment","feathers","forest","january","november","october","performance","skyscraper","species","spring","summer","talent","transport","umbrella","winter"],"7-2":["actress","applause","artist","backstage","career","character","composer","costume","costume designer","creativity","dance","director","entrance","event","invitation","melody","orchestra","photograph","playwright","prediction","programme","rehearsal","scene","script","skyscraper","spotlight","theatre","tradition","visitor","voice"],"8-1":["adventure","afford","budget","challenge","conserve","discount","environment","equipment","exchange","planet","protect","purchase","receive","recycle","renewable","safety","ten thousand","training","waste","wildlife"],"8-2":["achievement","atmosphere","biodiversity","celebration","coastline","communication","confused","conservation","coral","coral reef","curious","desert","discovery","ecosystem","emission","endangered","erosion","forest","geothermal","habitat","invention","landslide","marine","migration","natural","ocean","organism","preserve","promise","rainfall","receive","replant","resource","rubbish","solar","species","sustainable","threat","trophy","wind turbine"],"9-1":["ambitious","application","communication","confident","connection","conversation","creative","curious","device","digital","entertainment","explain","explain to","expression","frequency","generous","habit","honest","identity","independent","innovation","interests","kettle","meaning","microwave","personality","privacy","profile","pronounce","recommendation","reliable","repeat","routine","science","speaker","technology","travel","understand","virtual","washing machine"],"9-2":["achievement","ambition","application","attitude","autonomy","background","communicate","community","culture","curiosity","decision","determined","development","entertainment","experience","future","generation","imaginative","individual","influence","innovative","interest","knowledge","leadership","motivation","opinion","opportunity","personal","perspective","potential","prediction","quality","relationship","responsibility","solution","strength","successful","suggestion","talent"],"10-1":["armchair","article","beautiful","carbon footprint","character","climate","colourful","conservation","creative","culture","dangerous","data","digital","drought","efficient","electricity","emissions","energy","environment","flood","fossil fuel","generation","global warming","heat wave","heritage","impact","interview","landfill","magazine","media","pollution","presenter","radio","recycle","reliable","renewable","research","resource","reusable","smartphone","source","sustainable","symptom","tablet","temperature","tv","wealth","website"],"10-2":["accurate","advice","ambitious","application","awareness","bear","bias","business","carbon footprint","challenges","characters","city","claim","cold","commercial","confident","consumer","content","credibility","cultures","dangerous","data","debate","destination","dizzy","documentary","editor","editorial","efficient","emission","entrepreneur","entrepreneurs","entrepreneurship","evidence","exam stress","exercise","expensive","fact","farmer","feeling","figure","financial","forecast","forest","habit","headline writer","healthy","home","house","idea","identity","innovations","interests","investment","lion","medicine","misleading","money","monster","mood","moon","network","nutrition","online","opinion","path","pharmacy","platform","plot","podcast","project","publish","quickly","reduce","reference","relax","report","research","rockets","runny nose","scientist","sea","sick","skills","solutions","sore throat","statistic","survey","symptom","tablets","target","technology","temperature","traffic","travel","trend","update","verify","viewer","wrong"],"11-1":["accommodation","achievement","adolescence","advice","blog","body language","career","communication","cultures","destination","discovery","effective","emergency","expression","feedback","generation","gesture","guidebook","hospitality","independence","influence","information","inspiration","interaction","internet","invention","inventor","itinerary","light bulb","lonely","medicine","misunderstanding","mobile phone","money","network","nonverbal","opinion","paper","peer","pressure","privacy","respect","responsibility","satellite","technology","teenager","tourism","volunteer","wheel"],"11-2":["advice","ambition","application","athlete","attentive","audience","awareness","celebration","champion","clarification","community","competition","concert","conflict","confusion","connection","consideration","courtesy","cultural awareness","cycling","dialogue","emotion","empathy","evaluation","exciting","experience","eye contact","facial expression","facial movement","festival","handshake","impression","inspiration","intention","interpretation","listener","meaning","message","musician","opinion","performance","personal space","persuasion","politeness","posture","reaction","record","respectful","response","signal","silence","sincerity","skyscraper","speaker","swimming","teamwork","tone","tradition","trust","understanding","unspoken","verbal","volunteer","wedding"],"12-1":["accommodation","advertisement","advertising","application","arrival","attraction","brand","business","career","citizenship","consumer","cultural","deadline","departure","destination","discount","emergency","evaluation","exchange","experience","hospitality","hotel","independent","interview","itinerary","journalist","journey","market","misleading","online shopping","orientation","persuasion","purchase","qualification","quality","reception","recommendation","research","reservation","restaurant","retail","scholarship","tourism","tourist","traffic","transport","travel","tuition","vehicle"],"12-2":["admission","bargain","booking","broadcast","budget","business","campus","career","citizen","citizenship","community","complaint","customer","delivery","discount","earthquake","emergency","entrepreneur","evaluation","expense","fees","financial plan","flood","guarantee","income","induction","injury","investment","invoice","journalist","lodging","loss","newspaper","opinion","policy","price","product","profession","profit","promotion","qualification","receipt","reimbursement","replacement","reporter","responsibility","retailer","route","safety","service","supplier","tax","teamwork","tradition","transaction","vacancy","value","volunteer","warranty"]},SHOW={"1-1":["apple","bag","ball","blue","book","brother","car","cat","chair","crayon","desk","dog","doll","family","father","fish","floor","friend","green","hand","hat","head","kite","leg","mother","nose","one","pen","pencil","plane","red","robot","ruler","school","sister","sun","teacher","teddy","three","tiger","train","two","wall","yo-yo"],"1-2":["grapes","juice","lemonade","monkey","shop","skirt","snake","spider","t-shirt","umbrella","zebra"],"2-1":["carrot","computer","food","get up","go to school","happy","hospital","house","kitchen","monday","monster","morning","night","play","read","room","sad","small","sunday","water","write"],"2-2":["chicken","coat","cold","feathers","hot","jumper","long","mouse","rabbit","tidy up","wash the car","water the plants"],"3-1":["artist","autumn","bus","chef","december","do karate","doctor","firefighter","football","january","mountain","music","november","nurse","october","oman","park","pilot","police officer","sea","spring","summer","swim","wide","winter","yesterday"],"3-2":["armchair","bear","cooker","dry","fridge","hobby","lion","panda","plain","restaurant","wardrobe"],"4-1":["airport","brazil","city","dangerous","desert","egypt","farmer","forest","island","maths","museum","recycle","river","salad","sandwich","science","scientist","square","swimming","village","visited"],"4-2":["bridge","build a robot","coast","costume","harbour","hotel","market","mosque","play board games","ring","wedding"],"5-1":["email","energy","exercise","journey","keyboard","mobile phone","moon","pharmacy","planet","project","rocket","satellite","tablet","taller","ten thousand"],"5-2":["adventure","campsite","dizzy","equipment","kettle","microwave","paper","path","relax","sick","vacuum cleaner","washing machine"],"6-1":["athlete","cycling","device","home","internet","magazine","message","roof","skyscraper","smartphone","speaker","theatre","website"],"6-2":["injury","routine","trophy"],"7-1":["accommodation","audience","concert","costume designer","departure","guidebook","habitat","medicine","musician","presenter","traffic","wildlife"],"7-2":["celebration","citizen","festival","invention"],"8-1":["climate","drought","earthquake","flood","global warming","online shopping","podcast","pollution","receipt","reduce"],"8-2":["electricity","inventor","landfill","light bulb","radio","temperature","wheel"],"9-1":["tv"],"9-2":["interview","volunteer"],"10-1":["advertisement","blog","broadcast","newspaper","plot","reporter","teenager"],"10-2":["journalist","vehicle"],"11-1":["attraction","champion","record","tourist"],"11-2":[],"12-1":["campus"],"12-2":[]},GLOSS={"accommodation":"إقامة","accurate":"دقيق","achievement":"إنجاز","actress":"ممثلة","add":"يُضيف","admission":"قبول","adolescence":"مراهقة","adventure":"مغامرة","advertisement":"إعلان","advertising":"إعلان تجاري","advice":"نصيحة","afford":"يستطيع شراء","after":"بعد","airport":"مطار","always":"دائماً","ambition":"طموح","ambitious":"طموح","applause":"تصفيق","apple":"تفاحة","apples":"تفاحات","application":"طلب تقديم / تطبيق","archer":"رامي سهام","armchair":"كرسي بذراعين","arrival":"وصول","article":"مقال","artist":"فنان","athlete":"رياضي","atmosphere":"غلاف جوي","attentive":"منتبه","attitude":"موقف","attraction":"مَعلم سياحي","audience":"جمهور","autonomy":"استقلالية","autumn":"الخريف","awareness":"وعي","background":"خلفية","backstage":"خلف الكواليس","bag":"حقيبة","balance":"توازن","ball":"كرة","bargain":"صفقة رابحة","bear":"دب","beautiful":"جميل","because":"لأن","before":"قبل","behind":"خلف","better":"أفضل","between":"بين","bias":"تحيز","big":"كبير","big wheel":"دولاب دوّار","biodiversity":"تنوع حيوي","blog":"مدونة","blue":"أزرق","boat":"قارب","body language":"لغة الجسد","book":"كتاب","booking":"حجز","boots":"حذاء طويل","brand":"علامة تجارية","brazil":"البرازيل","bridge":"جسر","broadcast":"بث","brother":"أخ","budget":"ميزانية","build a robot":"يبني روبوتًا","bus":"حافلة","business":"مشروع تجاري","camp":"مخيم","campsite":"موقع تخييم","campus":"حرم جامعي","car":"سيارة","carbon footprint":"البصمة الكربونية","career":"مهنة","careful":"حذر","carefully":"بعناية","carrot":"جزرة","cat":"قطة","celebration":"احتفال","chair":"مقعد","challenge":"تحدٍ","challenges":"تحديات","champion":"بطل","character":"شخصية في قصة","characters":"شخصيات","cheap":"رخيص","chef":"طاهٍ","chicken":"دجاج","citizen":"مواطن","citizenship":"مواطنة","city":"مدينة","claim":"ادعاء","clarification":"توضيح","climate":"مناخ","coach":"مدرب","coast":"ساحل","coastline":"خط ساحلي","coat":"معطف","cold":"بارد","colourful":"ملوّن","comfortable":"مريح","commercial":"إعلان تجاري","communicate":"يتواصل","communication":"تواصل","community":"مجتمع","compare":"يقارن","competition":"مسابقة","complaint":"شكوى","composer":"مؤلف موسيقي","computer":"حاسوب","concert":"حفل موسيقي","confident":"واثق","conflict":"خلاف","confused":"مرتبك","confusion":"ارتباك","connection":"صلة","conservation":"حماية الطبيعة","conserve":"يحافظ على","consideration":"مراعاة","consumer":"مستهلك","content":"محتوى","conversation":"محادثة","cooker":"موقد الطبخ","coral":"مرجان","coral reef":"شعاب مرجانية","costume":"زي","costume designer":"مصمم أزياء","courage":"شجاعة","courtesy":"لباقة","crayon":"قلم شمعي","creative":"مبدع","creativity":"إبداع","credibility":"مصداقية","cultural":"ثقافي","cultural awareness":"وعي ثقافي","culture":"ثقافة","cultures":"ثقافات","curiosity":"فضول","curious":"فضولي","customer":"عميل","cycling":"ركوب الدراجة","dad":"أبي","dance":"رقصة","dangerous":"خطير","data":"بيانات","deadline":"موعد نهائي","debate":"مناقشة","december":"ديسمبر","decision":"قرار","delivery":"توصيل","departure":"مغادرة","desert":"صحراء","desk":"مكتب","destination":"وجهة","determined":"مصمم","development":"تطور","device":"جهاز","devices":"أجهزة","dialogue":"حوار","different":"مختلف","digital":"رقمي","direction":"اتجاه","director":"مخرج","discount":"خصم","discovery":"اكتشاف","dizzy":"يشعر بالدوار","do karate":"يمارس الكاراتيه","doctor":"طبيب","documentary":"فيلم وثائقي","dog":"كلب","doll":"دمية","drought":"جفاف","dry":"جاف","early":"مبكر","earthquake":"زلزال","ecosystem":"نظام بيئي","editor":"محرر","editorial":"مقال افتتاحي","effective":"فعّال","efficient":"فعّال","egypt":"مصر","electricity":"كهرباء","email":"بريد إلكتروني","emergency":"طوارئ","emission":"انبعاث","emissions":"انبعاثات","emotion":"عاطفة","empathy":"تعاطف","endangered":"مهدد بالانقراض","energy":"طاقة","entertainment":"ترفيه","entrance":"مدخل","entrepreneur":"رائد أعمال","entrepreneurs":"رواد أعمال","entrepreneurship":"ريادة أعمال","environment":"بيئة","equipment":"معدات","erosion":"تعرية","evaluation":"تقييم","event":"فعالية","evidence":"دليل","exam stress":"توتر الاختبارات","exchange":"تبادل","exciting":"مثير","exercise":"تمرين","expense":"مصروف","expensive":"غالي","experience":"تجربة","explain":"يشرح","explain to":"يشرح لـ","explorer":"مستكشف","expression":"تعبير","eye contact":"تواصل بصري","facial expression":"تعبير الوجه","facial movement":"حركة الوجه","fact":"حقيقة","family":"عائلة","farmer":"مزارع","fashionable":"أنيق","father":"أب","feathers":"ريش","feedback":"ملاحظات","feeling":"شعور","fees":"رسوم","festival":"مهرجان","figure":"رقم","financial":"مالي","financial plan":"خطة مالية","firefighter":"رجل إطفاء","fish":"سمكة","fitness":"لياقة","flood":"فيضان","floor":"أرضية","food":"طعام","football":"كرة القدم","forecast":"توقعات","forest":"غابة","fossil fuel":"وقود أحفوري","frequency":"تكرار","fridge":"ثلاجة","friend":"صديق","future":"مستقبل","generation":"جيل","generous":"كريم","geothermal":"طاقة حرارية أرضية","gesture":"إيماءة","get up":"يستيقظ","global warming":"الاحتباس الحراري","go to school":"يذهب إلى المدرسة","goal":"هدف","grapes":"عنب","green":"أخضر","guarantee":"ضمان","guidebook":"دليل سياحي","habit":"عادة","habitat":"موطن طبيعي","hand":"يد","hands":"أيدي","handshake":"مصافحة","happy":"سعيد","harbour":"ميناء","hat":"قبعة","head":"رأس","headline writer":"كاتب العناوين","healthy":"صحي","heat wave":"موجة حر","heritage":"تراث","hiking":"التنزه الجبلي","hobby":"هواية","home":"منزل","honest":"صادق","hospital":"مستشفى","hospitality":"ضيافة","hot":"حار","hotel":"فندق","house":"منزل","idea":"فكرة","identity":"هوية","imaginative":"واسع الخيال","impact":"أثر","important":"مهم","impression":"انطباع","income":"دخل","independence":"استقلالية","independent":"مستقل","individual":"فرد","induction":"تعريف أولي","influence":"تأثير","information":"معلومات","injury":"إصابة","innovation":"ابتكار","innovations":"ابتكارات","innovative":"مبتكر","inspiration":"إلهام","intention":"نية","interaction":"تفاعل","interest":"اهتمام","interesting":"ممتع","interests":"اهتمامات","internet":"إنترنت","interpretation":"تفسير","interview":"مقابلة","invention":"اختراع","inventor":"مخترع","investment":"استثمار","invitation":"دعوة","invoice":"فاتورة","island":"جزيرة","itinerary":"برنامج رحلة","january":"يناير","journalist":"صحفي","journey":"رحلة","juice":"عصير","jumper":"سترة صوفية","kettle":"غلّاية","keyboard":"لوحة مفاتيح","kind":"لطيف","kitchen":"مطبخ","kite":"طائرة ورقية","knowledge":"معرفة","landfill":"مكب نفايات","landslide":"انهيار أرضي","late":"متأخر","leadership":"قيادة","leg":"ساق","legs":"أرجل","lemonade":"عصير ليمون","light bulb":"مصباح كهربائي","lion":"أسد","listener":"مستمع","lodging":"سكن","lonely":"وحيد","long":"طويل","loss":"خسارة","magazine":"مجلة","marine":"بحري","market":"سوق","maths":"الرياضيات","meaning":"معنى","medal":"ميدالية","media":"إعلام","medicine":"دواء","melody":"لحن","message":"رسالة","microwave":"ميكروويف","might":"قد","migration":"هجرة","misleading":"مضلل","misunderstanding":"سوء فهم","mobile phone":"هاتف محمول","monday":"الاثنين","money":"مال","monkey":"قرد","monster":"وحش","mood":"مزاج","moon":"قمر","morning":"صباح","mosque":"مسجد","mother":"أم","motivation":"دافع","mountain":"جبل","mouse":"فأر","mum":"أمي","museum":"متحف","music":"موسيقى","musician":"موسيقي","must":"يجب","natural":"طبيعي","network":"شبكة","never":"أبدًا","newspaper":"صحيفة","night":"ليل","nonverbal":"غير لفظي","nose":"أنف","november":"نوفمبر","nurse":"ممرضة","nutrition":"تغذية","ocean":"محيط","october":"أكتوبر","often":"غالبًا","oman":"عُمان","one":"واحد","online":"متصل بالإنترنت","online shopping":"التسوق عبر الإنترنت","opinion":"رأي","opponent":"منافس","opportunity":"فرصة","orchestra":"أوركسترا","organism":"كائن حي","orientation":"تهيئة جامعية","outdoor":"في الهواء الطلق","panda":"باندا","paper":"ورق","park":"حديقة","path":"ممر","peer":"زميل (نظير)","pen":"قلم","pencil":"قلم رصاص","performance":"عرض","personal":"شخصي","personal space":"مساحة شخصية","personality":"شخصية","perspective":"وجهة نظر","persuasion":"إقناع","pharmacy":"صيدلية","photograph":"صورة","pilot":"طيار","plain":"سادة","plane":"طائرة","planet":"كوكب","platform":"منصة","play":"يلعب","play board games":"يلعب ألعاب الطاولة","playwright":"كاتب مسرحي","plot":"حبكة","podcast":"بودكاست","police officer":"شرطي","policy":"سياسة","politeness":"تهذيب","pollution":"تلوث","possible":"ممكن","posture":"وضعية الجسم","potential":"إمكانات","practice":"ممارسة","prediction":"توقع","presenter":"مقدّم برامج","preserve":"يحافظ على","pressure":"ضغط","price":"سعر","privacy":"خصوصية","product":"منتج","profession":"مهنة","profile":"ملف شخصي","profit":"ربح","programme":"برنامج","project":"مشروع","promise":"وعد","promotion":"عرض ترويجي","pronounce":"ينطق","protect":"يحمي","publish":"ينشر","purchase":"شراء","qualification":"مؤهل","quality":"جودة","quickly":"بسرعة","rabbit":"أرنب","race":"سباق","radio":"راديو","rainfall":"هطول الأمطار","reaction":"رد فعل","read":"يقرأ","receipt":"إيصال","receive":"يتلقى","reception":"استقبال","recommendation":"توصية","record":"رقم قياسي","recycle":"يعيد التدوير","red":"أحمر","reduce":"يقلل","referee":"حكم","reference":"مرجع","rehearsal":"بروفة","reimbursement":"تعويض مالي","relationship":"علاقة","relax":"يسترخي","reliable":"جدير بالثقة","renewable":"متجدد","repeat":"يكرّر","replacement":"استبدال","replant":"يعيد الزراعة","report":"تقرير","reporter":"مراسل","research":"بحث","reservation":"حجز","resource":"مورد","respect":"احترام","respectful":"محترم","response":"استجابة","responsibility":"مسؤولية","restaurant":"مطعم","retail":"تجزئة","retailer":"بائع تجزئة","reusable":"قابل لإعادة الاستخدام","ring":"خاتم","river":"نهر","robot":"روبوت","rocket":"صاروخ","rockets":"صواريخ","roof":"سقف","room":"غرفة","route":"مسار","routine":"روتين","rubbish":"قمامة","ruler":"مسطرة","runny nose":"سيلان الأنف","sad":"حزين","safety":"سلامة","salad":"سلطة","sandwich":"شطيرة","sandwiches":"شطائر","satellite":"قمر صناعي","scene":"مشهد","scholarship":"منحة دراسية","school":"مدرسة","science":"العلوم","scientist":"عالِم","score":"نتيجة","script":"نص مسرحي","sea":"بحر","search":"بحث","service":"خدمة","shop":"متجر","shops":"متاجر","should":"ينبغي","sick":"مريض","signal":"إشارة","silence":"صمت","sincerity":"إخلاص","sister":"أخت","skill":"مهارة","skills":"مهارات","skirt":"تنورة","skyscraper":"ناطحة سحاب","small":"صغير","smartphone":"هاتف ذكي","snake":"ثعبان","solar":"شمسي","solution":"حل","solutions":"حلول","sometimes":"أحياناً","sore throat":"التهاب الحلق","source":"مصدر","speaker":"متحدث","species":"نوع من الكائنات","spider":"عنكبوت","spotlight":"أضواء المسرح","spring":"الربيع","square":"مربّع","statistic":"إحصائية","strength":"قوة","stretch":"تمارين الإطالة","successful":"ناجح","suggestion":"اقتراح","summer":"الصيف","sun":"شمس","sunday":"الأحد","supplier":"مورد","survey":"استطلاع","sustainable":"مستدام","swim":"يسبح","swimming":"السباحة","symptom":"عرض مرضي","t-shirt":"تيشيرت","tablet":"جهاز لوحي","tablets":"أجهزة لوحية","talent":"موهبة","taller":"أطول","target":"هدف","tax":"ضريبة","teacher":"معلم","teamwork":"عمل جماعي","technology":"تقنية","teddy":"دبدوب","teenager":"مراهق","temperature":"درجة حرارة","ten thousand":"عشرة آلاف","theatre":"مسرح","threat":"تهديد","three":"ثلاثة","tidy up":"يرتّب","tiger":"نمر","tone":"نبرة","tourism":"سياحة","tourist":"سائح","tournament":"بطولة","tradition":"تقليد","traffic":"حركة المرور","train":"قطار","training":"تدريب","transaction":"معاملة","transport":"نقل","travel":"يسافر","trend":"اتجاه","trophy":"كأس","trust":"ثقة","tuition":"رسوم دراسية","tv":"تلفاز","two":"اثنان","umbrella":"مظلة","understand":"يفهم","understanding":"فهم","unspoken":"غير منطوق","update":"تحديث","usually":"عادةً","vacancy":"شاغر","vacuum cleaner":"مكنسة كهربائية","value":"قيمة","vehicle":"مركبة","verbal":"لفظي","verify":"يتحقق","viewer":"مشاهد","village":"قرية","virtual":"افتراضي","visited":"زار","visitor":"زائر","voice":"صوت","volunteer":"متطوع","voyage":"رحلة بحرية","wall":"جدار","wardrobe":"خزانة ملابس","warranty":"كفالة","wash the car":"يغسل السيارة","washing machine":"غسّالة","waste":"نفايات","water":"ماء","water the plants":"يسقي النباتات","wealth":"ثروة","website":"موقع إلكتروني","wedding":"حفل زفاف","wheel":"عجلة","wide":"واسع","wildlife":"حياة برية","will":"سوف","wind turbine":"توربين رياح","winter":"الشتاء","write":"يكتب","wrong":"خطأ","yesterday":"أمس","yo-yo":"يو يو","zebra":"حمار وحشي"};
const origLearn=window.learnLevel,origImg=window.imageHtml;
if(typeof origLearn!=='function'||typeof origImg!=='function')return;
window.__mejLearningVisualsV1=true;
const css=document.createElement('style');
css.textContent='.learning .mej-gloss{width:86px;height:86px;border-radius:15px;display:flex;align-items:center;justify-content:center;text-align:center;padding:6px;font-weight:800;line-height:1.25;font-size:17px;color:#09539e;background:linear-gradient(156deg,#effaff,#d8f2ff);border:2px solid #82d8ff;overflow:hidden;word-break:break-word}';
document.head.appendChild(css);
let ctx=null;
const sets={};for(const k in HIDE)sets[k]={h:new Set(HIDE[k]),s:new Set(SHOW[k]||[])};
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function tile(w){const g=GLOSS[w];return g?'<div class="mej-gloss" lang="ar" dir="rtl" role="img"'+(g.length>10?' style="font-size:14px"':'')+' aria-label="'+esc(g)+'">'+esc(g)+'</div>':''}
function hidden(w){if(!ctx||!(ctx.g>0))return false;const keys=ctx.part?[ctx.g+'-'+ctx.part]:[ctx.g+'-1',ctx.g+'-2'];let h=false,s=false;for(const k of keys){const e=sets[k];if(!e)continue;if(e.h.has(w))h=true;if(e.s.has(w))s=true}return h&&!s}
window.imageHtml=function(word,size){
 if(ctx){const w=String(word||'').toLowerCase().trim();if(hidden(w)){const t=tile(w);if(t)return t}
  const r=origImg.apply(this,arguments);if(!r){const t=tile(w);if(t)return t}return r}
 return origImg.apply(this,arguments)};
window.learnLevel=function(g,part){ctx={g:Number(g),part:part?Number(part):null};try{return origLearn.apply(this,arguments)}finally{ctx=null}};
}catch(e){console.warn('mej learning visuals',e)}
})();
