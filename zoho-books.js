/* ZOHO BOOKS TIMESHEET SYNC panel (administrators), shown under Settings > Zoho tasks. The sync itself runs in the
   Supabase Edge Function `zoho-books` (migration 0048). Action prefix `zb`. */
(function(){
  'use strict';
  const cfg=window.VIRTUOSO||{};
  const LIVE=!!(cfg.supabaseUrl&&cfg.anonKey)&&!/[?&]demo\b/.test(location.search);
  const Z={s:null,loading:false,busy:'',err:'',result:null,from:''};
  const isAdm=()=>state.user&&state.user.type==='admin';
  async function call(body){
    const c=window.VIRTUOSO&&window.VIRTUOSO.client;if(!c||!c.functions)return {error:'The connection to the server is not ready.'};
    const r=await c.functions.invoke('zoho-books',{body});
    if(r.error){let m=r.error.message;try{m=(await r.error.context.json()).error||m}catch(e){}
      return {error:/Failed to send|not found|404/i.test(m)?'The zoho-books function is not deployed yet.':m}}
    return r.data||{};
  }
  async function load(){if(Z.loading)return;Z.loading=true;const r=await call({action:'status'});Z.loading=false;if(r.error){Z.err=r.error;Z.s={}}else{Z.s=r;Z.err=''}render()}
  const when=s=>s?new Date(s).toLocaleString('en-GB'):'';
  function report(r){
    if(!r)return '';
    if(r.error)return `<div class="err" role="alert">${esc(r.error)}</div>`;
    if(r.busy)return '<div class="banner ok" role="status">A sync is already running. Try again in a minute.</div>';
    const w=r.preview?'would be ':'';
    return `<div class="banner ok" role="status">${r.preview?'<b>Preview, nothing was changed.</b> ':''}${r.intoApp} ${w}copied into the app, ${r.intoZoho} ${w}sent to Zoho, ${r.matched} ${w}matched, ${r.updatedApp} app and ${r.updatedZoho} Zoho entries ${w}updated${r.olderNotSent?`, ${r.olderNotSent} older app entries ${w}left out of Zoho`:''}${r.waiting?`, ${r.waiting} waiting for the next run`:''}.</div>
      ${r.heldCount?`<details><summary>${r.heldCount} entries need attention</summary><ul class="note">${r.held.map(h=>`<li>${esc(h)}</li>`).join('')}</ul></details>`:''}`;
  }
  function panel(){
    const head='<h3 style="margin:0">Zoho Books timesheet sync</h3><p class="note" style="margin:0">Two-way, for all staff matched by e-mail address. Entries saved here go to Zoho at once; changes made in Zoho arrive within about 10 minutes. If both sides changed, <b>Zoho wins</b>. Deletions are not copied. Entries copied from Zoho arrive as Approved.</p>';
    if(!LIVE)return `<div class="panel stsec">${head}<p class="note" style="margin:0">Not available in sample mode.</p></div>`;
    if(!Z.s){load();return `<div class="panel stsec">${head}<p class="note" style="margin:0">Checking…</p></div>`}
    const s=Z.s,b=(a,t,g)=>`<button class="btn${g?' ghost':''}" type="button" data-act="${a}" ${Z.busy?'disabled':''}>${Z.busy===a?'Working…':t}</button>`;
    if(!Z.from)Z.from=s.from||new Date().toISOString().slice(0,8)+'01';
    return `<div class="panel stsec">${head}${Z.err?`<div class="err" role="alert">${esc(Z.err)}</div>`:''}
      <dl class="stkv"><dt>Zoho Books</dt><dd>${s.connected?'Connected to '+esc(s.org||''):'Not connected'}</dd><dt>Syncing</dt><dd>${s.enabled?'On':'Off'}</dd>${s.lastSync?`<dt>Last sync</dt><dd>${esc(when(s.lastSync))}</dd><dt>Start date</dt><dd>${esc(s.from||'')}</dd>`:''}</dl>
      ${s.connected&&!s.lastSync?`<label>Sync entries dated from <input type="date" id="zbFrom" value="${esc(Z.from)}"></label>`:''}
      <div class="stbar">${!s.configured?'':b('zbConnect',s.connected?'Reconnect Zoho Books':'Connect Zoho Books',s.connected)}${s.connected?b('zbPreview','Preview',1)+b('zbStart',s.enabled?'Sync now':'Start syncing')+(s.enabled?b('zbStop','Stop syncing',1):''):''}${b('zbRefresh','Refresh',1)}</div>
      ${report(Z.result||s.last)}
      ${s.configured?'':`<p class="note" style="margin:0">Setup: in the Zoho API Console add this redirect address to your server-based client: <b>${esc(s.redirect||String(cfg.supabaseUrl).replace(/\/+$/,'')+'/functions/v1/zoho-books')}</b>. In Supabase add the secrets ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET, run 0048_zoho_books_sync.sql and deploy the zoho-books function.</p>`}</div>`;
  }
  function attach(){const z=window.VIRTUOSO_ZOHO;if(!z||z.__books)return;const prev=z.settingsHTML;z.settingsHTML=function(){return prev.apply(this,arguments)+(isAdm()?panel():'')};z.__books=true}
  attach();
  document.addEventListener('input',e=>{if(e.target&&e.target.id==='zbFrom')Z.from=e.target.value});
  document.addEventListener('click',async e=>{
    const el=e.target.closest&&e.target.closest('[data-act^="zb"]');if(!el)return;e.stopImmediatePropagation();
    const a=el.dataset.act;if(Z.busy)return;
    if(a==='zbRefresh'){Z.s=null;Z.result=null;return render()}
    if(a==='zbStart'&&!Z.s.enabled&&!confirm('Start syncing? Entries from '+Z.from+' will be copied into this app, and timesheet entries saved here from now on will be created in Zoho Books.'))return;
    const body={action:a.slice(2).toLowerCase(),from:Z.from,return:location.origin+location.pathname};
    const w=a==='zbConnect'?window.open('','_blank'):null;
    Z.busy=a;Z.err='';render();const r=await call(body);Z.busy='';
    if(r.error){Z.err=r.error;if(w)w.close()}
    else if(r.url){if(w)w.location.href=r.url;else location.href=r.url}
    else{Z.result=r.result||null;const st=await call({action:'status'});if(!st.error)Z.s=st}
    render();
  },true);
})();
