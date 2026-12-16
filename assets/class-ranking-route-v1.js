/* My English Journey stage-3 route. A verified provider is NOT installed yet.
 * This route never exposes local or legacy cloud scores as peer rankings.
 */
(function(){
 'use strict';
 let requestSequence=0;
 window.showClassRanking=function(){
  const host=document.getElementById('app');
  if(!host)return;
  host.replaceChildren();
  const mount=document.createElement('div');
  mount.id='mej-ranking-root';
  host.appendChild(mount);
  if(!window.MEJClassRanking){
   mount.textContent='ترتيب الصف غير متاح حاليًا.';
   return;
  }
  const provider=(async function(){
   if(typeof window.MEJSyncMissionBadges==='function'){
    // Do not hold the class ranking behind a slow badge sync. The request
    // continues in the background and its result is intentionally ignored here.
    const badgeSync=Promise.resolve().then(()=>window.MEJSyncMissionBadges()).catch(()=>null);
    await Promise.race([badgeSync,new Promise(resolve=>setTimeout(resolve,3500))]);
   }
   const token=localStorage.getItem('MEJ_STUDENT_ACCESS_V1')||'';
   if(!/^[a-f0-9]{64}$/.test(token))throw Error('STUDENT_LOGIN_REQUIRED');
   const response=await fetch('https://xboracsbzikojobumcke.supabase.co/functions/v1/mej-class-ranking',{
    method:'POST',mode:'cors',cache:'no-store',credentials:'omit',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
    body:JSON.stringify({action:'my_class'}),signal:AbortSignal.timeout(16000)
   });
   const result=await response.json();
   if(!response.ok||result.ok!==true)throw Error(result.error||'RANKING_UNAVAILABLE');
   return result;
  });
  if(typeof provider!=='function'){
   window.MEJClassRanking.unavailable(mount,
     'ترتيب صفي سيظهر بعد اعتماد تسجيل الطالب وحماية النجوم على الخادم. لا يتم عرض نتائج الحسابات التجريبية.');
   return;
  }
  const sequence=++requestSequence;
  window.MEJClassRanking.unavailable(mount,'جار التحقق من ترتيب طلاب الصف...');
  // A future authenticated transport must bind this request to the actual
  // student credential; the local profile ID is not authentication.
  Promise.resolve().then(()=>provider()).then(payload=>{
   if(sequence!==requestSequence||!mount.isConnected)return;
   window.MEJClassRanking.render(mount,payload);
  }).catch(()=>{
   if(sequence===requestSequence&&mount.isConnected)
    window.MEJClassRanking.unavailable(mount,
      'تعذر تحميل الترتيب. تأكد من ربط حساب الطالب وحفظ تقدمه سحابيًا، ثم حاول مجددًا.');
  });
 };
  // Settings entry: content inspection only, without elevating student permissions.
  // Do not treat a public GitHub Pages view as authenticated administrator access.
  /* خيار «Admin — مراجعة المستويات» محذوف بطلب المستخدم (١٥ ديسمبر ٢٠٢٦). */

})();
