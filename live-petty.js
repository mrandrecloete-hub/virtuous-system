/* Petty cash page: record cash taken, settle it, and keep scanned documents in month folders.
   Folders per month: LFT (Losper Family Trust) and Virtuoso, each with Bank and Cash.
   Live mode uses the database + private storage (admin only). Demo mode keeps files in memory. */
(function(){
  const cfg=window.VIRTUOSO||{};
  const LIVE=!!(cfg.supabaseUrl&&cfg.anonKey)&&!/[?&]demo\b/.test(location.search);
  const sb=()=>window.VIRTUOSO.client;
  const ENTITIES=[['LFT','LFT (Losper Family Trust)'],['VIRTUOSO','Virtuoso']],KINDS=[['bank','Bank'],['cash','Cash']];
  const MAX=10*1024*1024,OK=/^(application\/pdf|image\/jpeg|image\/png)$/;
  const pad=n=>String(n).padStart(2,'0');
  const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
  const parse=s=>new Date(s+'T00:00:00');
  const addD=(s,n)=>{const d=parse(s);d.setDate(d.getDate()+n);return iso(d)};
  const fd=s=>parse(String(s).slice(0,10)).toLocaleDateString('en-GB',{day:'numeric',month:'short'});
  const money=n=>typeof NAD==='function'?NAD(n):'N$ '+(+n||0).toFixed(2);
  const f2=n=>(Math.round(n*100)/100).toFixed(2);
  const kb=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB';
  const isAdm=()=>state.user&&state.user.type==='admin';
  const err=(id,m)=>{const el=$('#'+id);if(el)el.textContent=m||''};
  const nowKey=()=>LIVE?iso(new Date()).slice(0,7):curMonth();
  const monthsList=()=>{const out=[],end=(()=>{const t=parse(nowKey()+'-01');t.setMonth(t.getMonth()+1);const k=iso(t).slice(0,7);return k>'2027-02'?k:'2027-02'})();
    let y=2026,m=3;while((y+'-'+pad(m))<=end){out.push(y+'-'+pad(m));if(++m>12){m=1;y++}}return out};
  const defMonth=()=>{const l=monthsList(),k=nowKey();return l.includes(k)?k:l[l.length-1]};
  const fresh=()=>({msg:'',uid:null,adv:null,loadA:false,rb:null,rbErr:'',people:null,month:null,docs:null,loadD:false,busy:false,reads:[],open:{},revs:{}});
  let S=fresh();
  if(!state.pcDocs)state.pcDocs=[];
  const month=()=>S.month||(S.month=defMonth());

  /* ---------- Folders ---------- */
  async function loadDocs(){
    if(!LIVE||S.loadD)return;S.loadD=true;
    const {data,error}=await sb().from('petty_documents').select('*').eq('month',month()+'-01').order('created_at',{ascending:false});
    S.loadD=false;S.docs=error?[]:data;render();
  }
  const docsFor=(e,k)=>LIVE?(S.docs||[]).filter(d=>d.entity===e&&d.kind===k):state.pcDocs.filter(d=>d.month===month()&&d.entity===e&&d.kind===k);
  function foldersHTML(){
    if(LIVE&&S.docs===null)loadDocs();
    const m=month();
    return `<div class="panel" id="pfPanel"><h3>Scanned documents</h3>
    <p class="note" style="margin-top:0">Upload scanned bank and cash documents into the month's folders. Select as many files as you like (PDF, JPG or PNG, up to 10 MB each); each is uploaded and then read automatically.${LIVE?'':' (Sample mode: files stay in this browser tab only.)'}</p>
    <label style="max-width:260px">Month<select id="pfMonth" aria-label="Month">${monthsList().map(k=>`<option value="${k}" ${k===m?'selected':''}>${esc(monthLabel(k))}</option>`).join('')}</select></label>
    <div class="err" id="pfMsg" role="alert">${esc(S.msg||'')}</div>
    ${ENTITIES.map(([ek,el])=>`<div style="margin-top:14px"><b>${esc(el)}</b>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:8px">
      ${KINDS.map(([kk,kl])=>{const list=docsFor(ek,kk),op=!!S.open[ek+'|'+kk];return `<div style="border:1px solid var(--line);border-radius:10px;padding:12px">
        <button type="button" data-act="pfTog" data-k2="${ek}|${kk}" aria-expanded="${op}" style="all:unset;cursor:pointer;display:flex;justify-content:space-between;align-items:center;width:100%"><b>${op?'▾':'▸'} ${esc(kl)} folder</b><span class="note">${list.length} file${list.length===1?'':'s'}</span></button>
        ${op?`<div class="note" style="margin:2px 0 8px">${esc(monthLabel(m))} / ${esc(el)} / ${esc(kl)}</div>`:''}
        <button class="btn sm" type="button" style="margin-top:6px" data-act="pfPick" data-e="${ek}" data-k="${kk}">Upload scans</button>
        <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" data-pfup="${ek}|${kk}" hidden aria-label="Upload scans to ${esc(el)} ${esc(kl)}">
        ${!op?'':readsHTML(ek+'|'+kk,m)}${!op?'':list.length?`<ul style="list-style:none;margin:10px 0 0;padding:0">${list.map(d=>`<li style="display:flex;justify-content:space-between;gap:8px;align-items:center;padding:6px 0;border-top:1px solid var(--line)">
          <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(d.name)}">${esc(d.name)}<span class="note"> ${d.size?kb(d.size)+', ':''}${esc(fd(d.created_at||d.at))}</span></span>
          <span class="row" style="flex:none"><button class="btn ghost sm" type="button" data-act="pfRev" data-id="${esc(d.id)}">Review</button><button class="btn ghost sm" type="button" data-act="pfOpen" data-id="${esc(d.id)}">Open</button><button class="btn ghost sm" type="button" data-act="pfDel" data-id="${esc(d.id)}">Delete</button></span></li>`).join('')}</ul>`
          :'<p class="note" style="margin:10px 0 0">Empty.</p>'}</div>`}).join('')}
      </div></div>`).join('')}</div>`;
  }
  const lockAll=on=>document.querySelectorAll('#view button').forEach(b=>{b.disabled=on});
  const safeName=n=>n.replace(/[^A-Za-z0-9._-]+/g,'_').replace(/^\.+/,'').slice(-90)||'scan';
  const guess=f=>f.type||(/\.pdf$/i.test(f.name)?'application/pdf':/\.png$/i.test(f.name)?'image/png':/\.jpe?g$/i.test(f.name)?'image/jpeg':'');

  const hint=(m,fallback)=>/relation .* does not exist|schema cache|could not find the table/i.test(m||'')?'the petty_documents table is missing: apply migration 0009':/bucket not found/i.test(m||'')?'the "documents" storage bucket does not exist: apply migration 0010':/row-level security|violates|not allowed|unauthori[sz]ed|permission/i.test(m||'')?'permission denied: apply migration 0026 (table grants) and check you are signed in as an admin':fallback+' ['+String(m||'').slice(0,80)+']';
  async function upload(ek,kk,files){
    if(S.busy)return;S.busy=true;lockAll(true);S.msg='';err('pfMsg','');
    const msgs=[],okFiles=[];let done=0;const m=month();
    for(const f of files){
      const mime=guess(f);
      if(!OK.test(mime)){msgs.push(f.name+': only PDF, JPG or PNG files.');continue}
      if(f.size>MAX){msgs.push(f.name+': larger than 10 MB.');continue}
      if(f.size===0){msgs.push(f.name+': the file is empty.');continue}
      try{
        if(LIVE){
          const path=`petty/${m}/${ek}/${kk}/${crypto.randomUUID()}-${safeName(f.name)}`;
          const up=await sb().storage.from('documents').upload(path,f,{contentType:mime,upsert:false});
          if(up.error)throw new Error('storage: '+hint(up.error.message,'the "documents" storage bucket may be missing or you are not an admin'));
          const ins=await sb().from('petty_documents').insert({month:m+'-01',entity:ek,kind:kk,storage_path:path,name:f.name,size:f.size,mime});
          if(ins.error){await sb().storage.from('documents').remove([path]);throw new Error('record: '+hint(ins.error.message,'migration 0009 may not be applied yet'))}
        }else state.pcDocs.unshift({id:uid(),month:m,entity:ek,kind:kk,name:f.name,size:f.size,mime,url:URL.createObjectURL(f),at:new Date().toISOString()});
        done++;okFiles.push(f);
      }catch(x){msgs.push(f.name+': could not be uploaded ('+(x.message||'unknown error')+').')}
    }
    S.busy=false;lockAll(false);
    if(done){S.open[ek+'|'+kk]=true;S.docs=null;toast(done+' file'+(done>1?'s':'')+' uploaded')}
    S.msg=msgs.join(' ');render();
    if(okFiles.length)readAll(okFiles,ek,kk,m);
  }
  async function readAll(fs,ek,kk,mm){
    const O=window.VIRTUOSO_OCR;if(!O||!O.readFileWords)return;
    for(const f of fs){
      const r={name:f.name,st:'Reading…',key:ek+'|'+kk,m:mm};S.reads.unshift(r);render();
      try{const x=await O.readFileWords(f,{rotate:0,progress:()=>{}});const p=O.parseWords(x.pages,{month:mm});
        r.n=p.lines.length;r.sum=p.lines.reduce((a,l)=>a+(+l.amt||0),0);r.lines=p.lines.slice(0,50);r.st=r.n?'Read':'Read, no payment lines found'}
      catch(e){r.st='Could not be read: '+(e.message||'error')}
      render();
    }
  }
  const m_=()=>month();
  function readsHTML(key,mk){
    const rs=S.reads.filter(r=>r.key===key&&r.m===mk);if(!rs.length)return '';
    return `<div style="margin-top:10px"><b>Read</b> <span class="note">${esc(monthLabel(mk))}</span><ul style="list-style:none;margin:6px 0 0;padding:0">${rs.map(r=>`<li class="note" style="padding:3px 0">${esc(r.name)}${/^Reading|^Could/.test(r.st)?' ('+esc(r.st)+')':''}</li>`).join('')}</ul></div>`;
  }
  /* ---------- Review window: file on the left, what was read on the right ---------- */
  function closeRev(){const o=document.getElementById('pcRv');if(o)o.remove();(closeRev.u||[]).forEach(u=>URL.revokeObjectURL(u));closeRev.u=[];document.removeEventListener('keydown',revKey)}
  function revKey(e){if(e.key==='Escape')closeRev()}
  async function docFile(d){
    if(!LIVE){const r=await fetch(d.url);const b=await r.blob();return new File([b],d.name,{type:d.mime||b.type})}
    const x=await sb().storage.from('documents').createSignedUrl(d.storage_path,120);
    if(x.error||!x.data)throw new Error('Could not open the file');
    const r=await fetch(x.data.signedUrl);if(!r.ok)throw new Error('Could not download the file');
    const b=await r.blob();return new File([b],d.name,{type:d.mime||b.type});
  }
  async function reviewDoc(id){
    const d=(LIVE?(S.docs||[]):state.pcDocs).find(x=>x.id===id);if(!d)return;
    closeRev();
    const o=document.createElement('div');o.id='pcRv';o.setAttribute('role','dialog');o.setAttribute('aria-label','Review '+d.name);
    o.style.cssText='position:fixed;inset:0;z-index:9999;background:rgba(10,20,40,.72);display:flex;flex-direction:column;padding:12px';
    const [ek,kk]=[d.entity,d.kind],en=(ENTITIES.find(e=>e[0]===ek)||[0,ek])[1],kn=(KINDS.find(k=>k[0]===kk)||[0,kk])[1],mk=(d.month||month()).slice(0,7);
    o.innerHTML=`<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;color:#fff;padding:2px 4px 10px"><div style="min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Review: ${esc(d.name)}</b><span style="font-size:12px;opacity:.85">${esc(monthLabel(mk))} / ${esc(en)} / ${esc(kn)}</span></div><button class="btn sm" type="button" data-rv="x">Close</button></div>
    <div style="flex:1;min-height:0;display:flex;flex-wrap:wrap;gap:10px"><div id="pcRvF" style="flex:1 1 100%;min-height:240px;background:#fff;border-radius:10px;overflow:auto"><p class="note" style="padding:14px">Opening the file…</p></div>
    </div>`;
    document.body.appendChild(o);document.addEventListener('keydown',revKey);closeRev.u=[];
    o.addEventListener('click',e=>{if(e.target===o||(e.target.dataset&&e.target.dataset.rv==='x'))closeRev()});
    const F=o.querySelector('#pcRvF');
    let file;
    try{file=await docFile(d)}catch(e){F.innerHTML='<p class="note" style="padding:14px">'+esc(e.message||'The file could not be opened.')+'</p>';return}
    const u=URL.createObjectURL(file);closeRev.u.push(u);
    const pdf=/pdf/i.test(file.type)||/\.pdf$/i.test(d.name);
    F.innerHTML=pdf?`<iframe src="${u}" title="${esc(d.name)}" style="border:0;width:100%;height:100%;min-height:360px"></iframe>`:`<img src="${u}" alt="${esc(d.name)}" style="max-width:100%;display:block;margin:auto">`;
  }
  async function openDoc(id){
    if(!LIVE){const d=state.pcDocs.find(x=>x.id===id);if(d)window.open(d.url,'_blank');return}
    const d=(S.docs||[]).find(x=>x.id===id);if(!d)return;
    const w=window.open('','_blank');
    const {data,error}=await sb().storage.from('documents').createSignedUrl(d.storage_path,60);
    if(error||!data){if(w)w.close();return toast('Could not open the file.')}
    if(w){w.opener=null;w.location=data.signedUrl}else toast('Allow pop-ups to open files.');
  }
  async function delDoc(id){
    const d=LIVE?(S.docs||[]).find(x=>x.id===id):state.pcDocs.find(x=>x.id===id);if(!d||!confirm('Delete '+d.name+'? This cannot be undone.'))return;
    if(!LIVE){if(d.url)URL.revokeObjectURL(d.url);state.pcDocs=state.pcDocs.filter(x=>x.id!==id);toast('File deleted');return render()}
    const r=await sb().from('petty_documents').delete().eq('id',id);
    if(r.error)return toast('Could not delete the file.');
    await sb().storage.from('documents').remove([d.storage_path]);
    S.docs=null;toast('File deleted');render();
  }

  /* ---------- Live petty cash (cash taken) ---------- */
  async function loadAdv(){
    if(S.loadA||!LIVE)return;S.loadA=true;
    const a=await sb().from('cash_advances').select('*').order('taken_at',{ascending:false}).limit(500);
    const p=await sb().from('profiles').select('id,name,title,role,access_enabled');
    const pp=await sb().from('petty_people').select('id,name,title').order('name');
    S.pp=pp.error?[]:pp.data;S.ppErr=pp.error?String(pp.error.message||'error'):'';
    const rb=await sb().from('petty_reimbursements').select('*').order('created_at',{ascending:false}).limit(500);
    S.rb=rb.error?[]:rb.data;S.rbErr=rb.error?String(rb.error.message||'error'):'';
    S.loadA=false;S.adv=a.error?[]:a.data;S.people=p.error?[]:p.data;render();
  }
  const today=()=>iso(new Date());
  /* ---------- Own funds paid back by petty cash ---------- */
  const isMgr=()=>isAdm()||!!(window.VIRTUOSO_PERMS&&window.VIRTUOSO_PERMS.has&&window.VIRTUOSO_PERMS.has('petty'));
  function reimbHTML(nm){
    const me=state.user,mgr=isMgr(),all=S.rb||[],mine=all.filter(r=>r.user_id===me.id),owed=all.filter(r=>r.status==='Owed');
    if(S.rbErr&&/relation|schema cache|could not find|permission/i.test(S.rbErr))return `<div class="panel"><h3>Paid with my own money</h3><div class="banner" role="alert">This needs database migration 0036. Run it in the Supabase SQL editor, then reload.</div></div>`;
    const row=(r,who)=>{const own=r.user_id===me.id,st=r.status==='Paid'?pill('Paid out '+fd(r.paid_at),'ok'):pill('Owed to employee','warn');
      const act=r.status==='Owed'?`${mgr?`<button class="btn sm" type="button" data-act="pfRbPay" data-id="${esc(r.id)}">Pay out</button> `:''}${own||mgr?`<button class="btn sm ghost" type="button" data-act="pfRbDel" data-id="${esc(r.id)}" style="color:var(--bad)">Delete</button>`:''}`:'';
      return `<tr><td>${esc(fd(r.spent_on))}</td>${who?`<td>${esc(nm[r.user_id]||'Unknown')}</td>`:''}<td>${esc(r.description)}</td><td class="n">${f2(r.amount)}</td><td>${r.receipt_path?`<button class="btn ghost sm" type="button" data-act="pfRbRcpt" data-id="${esc(r.id)}">View</button>`:'-'}</td><td>${st}</td><td>${act}</td></tr>`};
    const head=who=>`<thead><tr><th>Date</th>${who?'<th>Employee</th>':''}<th>For</th><th class="n">Amount</th><th>Receipt</th><th>Status</th><th></th></tr></thead>`;
    const empty=S.rb===null?'Loading…':'Nothing yet.';
    return `<div class="panel"><h3>I paid with my own money</h3><p class="note">Spent your own money on the business? Record it here. Petty cash will pay you back and mark it paid out.</p>
      <form class="form" id="pfRbForm" novalidate>
        <label>Amount (N$)<input id="pfRbAmt" type="number" min="0.01" step="0.01"></label>
        <label>What it was for<input id="pfRbWhy" maxlength="200" placeholder="e.g. Printer paper, taxi to client"></label>
        <label>Date spent<input id="pfRbDate" type="date" value="${today()}" max="${today()}"></label>
        <label>Receipt (photo or PDF, optional)<input id="pfRbFile" type="file" accept="image/jpeg,image/png,application/pdf"></label>
        <button class="btn" type="submit">Submit</button></form><div class="err" id="pfRbErr" role="alert"></div></div>
      <div class="panel"><h3>My own-funds claims</h3><div class="tbl"><table style="min-width:640px">${head(false)}<tbody>${mine.map(r=>row(r,false)).join('')||`<tr><td colspan="6" class="note">${empty}</td></tr>`}</tbody></table></div></div>
      ${mgr?`<div class="panel"><h3>Own funds to pay back${owed.length?' ('+owed.length+', '+money(owed.reduce((s,r)=>s+ +r.amount,0))+')':''}</h3><div class="tbl"><table style="min-width:720px">${head(true)}<tbody>${all.map(r=>row(r,true)).join('')||`<tr><td colspan="7" class="note">${empty}</td></tr>`}</tbody></table></div></div>`:''}`;
  }
  async function rbReceipt(id){
    const r=(S.rb||[]).find(x=>x.id===id);if(!r||!r.receipt_path)return;
    const w=window.open('','_blank');
    const {data,error}=await sb().storage.from('documents').createSignedUrl(r.receipt_path,60);
    if(error||!data){if(w)w.close();return toast('Could not open the receipt.')}
    if(w){w.opener=null;w.location=data.signedUrl}else toast('Allow pop-ups to open files.');
  }
  async function rbAct(act,id){
    if(S.busy)return;const r=(S.rb||[]).find(x=>x.id===id);if(!r)return;
    if(act==='pfRbPay'){if(!confirm('Pay out '+money(r.amount)+' from petty cash for "'+r.description+'" and mark it paid?'))return;
      S.busy=true;const x=await sb().rpc('petty_reimburse_pay',{p_id:id});S.busy=false;
      if(x.error)return toast(/already/i.test(x.error.message)?'That was already paid out.':'Could not mark it paid. Try again.');toast('Marked paid out')}
    else{if(!confirm('Delete this claim ('+money(r.amount)+')? This cannot be undone.'))return;
      S.busy=true;const x=await sb().from('petty_reimbursements').delete().eq('id',id);S.busy=false;
      if(x.error)return toast('Could not delete it. Try again.');
      if(r.receipt_path&&r.user_id===state.user.id)sb().storage.from('documents').remove([r.receipt_path]);toast('Claim deleted')}
    S.adv=null;render();
  }

  const isOver=a=>a.status==='Open'&&today()>addD(a.taken_on,1);
  const stat=a=>a.status==='Open'?(isOver(a)?['Overdue, change not reported','bad']:['Open, change due by '+fd(addD(a.taken_on,1)),'warn']):a.status==='Settled'?['Settled','ok']:['Settled with difference','bad'];
  function vCashLive(){
    if(S.adv===null)loadAdv();
    const adm=isAdm(),me=state.user,adv=S.adv||[],ppl=S.people||[],pep=S.pp||[],nm=Object.fromEntries(ppl.concat(pep).map(p=>[p.id,p.name]));
    nm[me.id]=nm[me.id]||me.name;const who_=a=>a.person_id||a.user_id;
    const cur=today().slice(0,7),month_=adv.filter(a=>a.taken_on.slice(0,7)===cur),settled=month_.filter(a=>a.status!=='Open');
    const open=adv.filter(a=>a.status==='Open'),od=adv.filter(isOver),diffs=adv.filter(a=>a.status==='Settled with difference');
    const rows=adv.map(a=>{const [st,c]=stat(a),done=a.status!=='Open';
      const settle=!done?`<form class="settle" id="pfSettle-${esc(a.id)}"><div class="row"><input name="spent" type="number" min="0" max="${a.amount}" step="0.01" placeholder="Spent" aria-label="Amount spent" style="width:92px"><input name="ret" type="number" min="0" step="0.01" placeholder="Change back" aria-label="Change returned" style="width:108px"><button class="btn sm" type="submit">Settle</button></div><div class="note" id="pfCalc-${esc(a.id)}">Enter what was spent to see the change due back.</div></form>`:'';
      return `<tr><td>${esc(fd(a.taken_on))}<div class="note">${a.taken_at?esc(new Date(a.taken_at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})):''}</div><button class="btn sm ghost" type="button" data-act="pfCashDate" data-id="${esc(a.id)}">Edit date</button></td>${adm?`<td>${esc(nm[who_(a)]||'Unknown')}${a.person_id?'<div class="note">No dashboard</div>':''}</td>`:''}<td>${esc(a.purpose||'')}</td><td class="n">${f2(a.amount)}</td>
        <td class="n">${done?f2(a.spent):'-'}</td><td class="n">${done?f2(a.expected):'-'}</td><td class="n">${done?f2(a.returned):'-'}</td><td class="n">${done?(+a.diff===0?'0.00':(a.diff>0?'+':'')+f2(a.diff)):'-'}</td>
        <td>${pill(st,c)}</td><td>${settle}${adm&&!done&&!a.person_id?`<button class="btn sm" type="button" data-act="pfRemind" data-id="${esc(a.id)}" aria-label="Send a reminder to ${esc(nm[a.user_id]||'this person')}" style="margin:6px 6px 0 0">Send reminder</button>`:''}${adm?`<button class="btn sm ghost" type="button" data-act="pfCashDel" data-id="${esc(a.id)}" aria-label="Delete this cash entry" style="color:var(--bad);margin-top:${done?0:6}px">Delete</button>`:''}</td></tr>`}).join('');
    const byPerson=adm?`<div class="panel"><h3>Who has taken cash</h3><div class="tbl"><table style="min-width:560px"><thead><tr><th>Employee</th><th class="n">Taken this month</th><th class="n">Still to settle</th><th>Status</th><th>Last taken</th></tr></thead><tbody>
      ${ppl.filter(p=>p.access_enabled&&p.role==='emp').map(p=>{const mine=adv.filter(a=>a.user_id===p.id),op=mine.filter(a=>a.status==='Open'),o=mine.filter(isOver),last=mine[0];
        return `<tr><td>${esc(p.name)}<div class="note">${esc(p.title||'')}</div></td><td class="n">${f2(mine.filter(a=>a.taken_on.slice(0,7)===cur).reduce((s,a)=>s+ +a.amount,0))}</td><td class="n">${f2(op.reduce((s,a)=>s+ +a.amount,0))}</td>
        <td>${o.length?pill(o.length+' not reported','bad'):op.length?pill('Open','warn'):pill('Clear','ok')}${op.length?` <button class="btn sm" type="button" data-act="pfRemindP" data-id="${esc(p.id)}" style="margin-left:6px">Send reminder</button>`:''}</td><td class="note">${last?esc(fd(last.taken_on))+', '+money(last.amount):'Never'}</td></tr>`}).join('')||'<tr><td colspan="5" class="note">No employees yet.</td></tr>'}
      ${pep.map(p=>{const mine=adv.filter(a=>a.person_id===p.id),op=mine.filter(a=>a.status==='Open'),o=mine.filter(isOver),last=mine[0];
        return `<tr><td>${esc(p.name)}<div class="note">${esc(p.title||'No dashboard')}</div></td><td class="n">${f2(mine.filter(a=>a.taken_on.slice(0,7)===cur).reduce((s,a)=>s+ +a.amount,0))}</td><td class="n">${f2(op.reduce((s,a)=>s+ +a.amount,0))}</td>
        <td>${o.length?pill(o.length+' not reported','bad'):op.length?pill('Open','warn'):pill('Clear','ok')}</td><td class="note">${last?esc(fd(last.taken_on))+', '+money(last.amount):'Never'}</td></tr>`}).join('')}
      </tbody></table></div></div>`:'';
    return `<h2>Petty cash</h2><p class="sub">Record every time petty cash is taken. Afterwards, record what was spent and the change brought back. The app works out the change due. If change is not reported by the end of the next day, it shows as overdue.</p>
    <div class="stack"><div class="tiles">
      <div class="tile"><b>${money(month_.reduce((s,a)=>s+ +a.amount,0))}</b><span>Taken in ${esc(monthLabel(cur))}</span></div>
      <div class="tile"><b>${money(settled.reduce((s,a)=>s+ +a.spent,0))}</b><span>Spent, reported</span></div>
      <div class="tile"><b>${money(settled.reduce((s,a)=>s+ +a.returned,0))}</b><span>Change returned</span></div>
      <div class="tile"><b>${money(open.reduce((s,a)=>s+ +a.amount,0))}</b><span>Still to settle</span><small>${open.length} open</small></div>
      <div class="tile"><b style="color:${od.length?'var(--bad)':'inherit'}">${od.length}</b><span>Change not reported</span></div>
      <div class="tile"><b style="color:${diffs.length?'var(--bad)':'inherit'}">${diffs.length}</b><span>Settled with a difference</span></div></div>
    ${adm?foldersHTML():''}${byPerson}
    <div class="panel"><h3>Record cash taken</h3><form class="form" id="pfCashForm" novalidate>
      ${adm?`<label>Taken by<select id="pfWho">${ppl.filter(p=>p.access_enabled).map(p=>`<option value="${esc(p.id)}" ${p.id===me.id?'selected':''}>${esc(p.name)}</option>`).join('')}${pep.map(p=>`<option value="pp:${esc(p.id)}">${esc(p.name)} (no dashboard)</option>`).join('')}</select></label>`
        :`<label>Your name<input value="${esc(me.name)}" readonly aria-readonly="true"></label>`}
      <label>Amount (N$)<input id="pfAmt" type="number" min="1" step="0.01"></label>
      <label>Date taken<input id="pfDate" type="date" value="${esc(S.cdate||today())}" max="${esc(today())}"></label>
      <label>What it is for<input id="pfWhy" placeholder="e.g. Courier and fuel" maxlength="200"></label>
      <button class="btn" type="submit">Record cash taken</button></form><div class="err" id="pfErr" role="alert"></div>${adm&&S.ppErr?`<div class="banner" role="alert" style="border-left-color:var(--bad);background:var(--bad-soft);margin-top:8px"><b>Staff without a dashboard (Mara) are not available yet.</b> ${/petty_people|schema cache|relation|column/i.test(S.ppErr)?'Run database migration 0038 in the Supabase SQL editor, then reload.':esc(S.ppErr)}</div>`:''}${adm?`<details${S.ppErr?' open':''} style="margin-top:10px"><summary style="cursor:pointer;font-weight:700">Staff without a dashboard (${pep.length})</summary>
      <p class="note" style="margin:6px 0">People who work here but do not sign in can still have petty cash booked for them. They appear in the list above as "(no dashboard)".</p>
      ${S.ppErr?`<div class="banner" role="alert" style="border-left-color:var(--bad);background:var(--bad-soft)">${/petty_people|schema cache|relation/i.test(S.ppErr)?'This needs database migration 0038. Run it in the Supabase SQL editor, then reload.':esc(S.ppErr)}</div>`:''}
      ${pep.map(p=>`<span class="pill" style="margin:2px 6px 2px 0">${esc(p.name)} <button type="button" class="btn sm ghost" data-act="pfPpDel" data-id="${esc(p.id)}" aria-label="Remove ${esc(p.name)}" style="padding:0 6px;min-height:22px;color:var(--bad)">×</button></span>`).join('')||'<span class="note">None yet.</span>'}
      <div class="row" style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><input id="pfPpName" placeholder="Name, e.g. Mara" maxlength="60" aria-label="Name of the person" style="max-width:240px"><button class="btn sm" type="button" data-act="pfPpAdd">Add person</button></div></details>`:''}</div>
    <div class="panel"><h3>${adm?'All cash taken':'My cash taken'}</h3><div class="tbl"><table style="min-width:${adm?1120:1000}px"><thead><tr><th>When</th>${adm?'<th>Employee</th>':''}<th>For</th><th class="n">Taken</th><th class="n">Spent</th><th class="n">Change due</th><th class="n">Change back</th><th class="n">Difference</th><th>Status</th><th>Settle</th></tr></thead><tbody>
      ${rows||`<tr><td colspan="${adm?10:9}" class="note">${S.adv===null?'Loading…':'No cash taken yet.'}</td></tr>`}</tbody></table></div></div>${reimbHTML(nm)}</div>`;
  }

  /* ---------- Wire the views ---------- */
  if(LIVE)VIEWS.cash=vCashLive;
  else{const base=VIEWS.cash;VIEWS.cash=()=>{let h=base();
    if(isAdm()){const k='<div class="panel"><h3>Record cash taken</h3>';h=h.replace(k,foldersHTML()+k)}return h}}

  setInterval(()=>{const u=state.user?state.user.id:null;if(u!==S.uid){const m=S.month;S=fresh();S.uid=u;S.month=m}},700);

  /* Reminder to an employee about cash that is not yet settled: sent as a direct message (unread badge, pop-up, desktop notification). */
  async function remind(uid,list){
    if(!isAdm()||S.busy||!uid||!list.length)return;
    const who=((S.people||[]).find(p=>p.id===uid)||{}).name||'this person';
    if(!window.VIRTUOSO_MSG||!VIRTUOSO_MSG.send)return toast('Messages are not available.');
    const lines=list.map(a=>'- '+fd(a.taken_on)+': '+money(a.amount)+(a.purpose?' for '+a.purpose:'')+(isOver(a)?' (change not reported, overdue)':''));
    const body='Reminder from '+state.user.name+': the petty cash below has not been settled yet. Please open Petty cash, enter what you spent and the change you brought back, and press Settle.\n'+lines.join('\n');
    if(typeof remindDialog!=='function')return;
    remindDialog({name:who,how:'It is sent as a message and shows as an unread message and pop-up. You can change the wording first.',text:body,
      send:async t=>{await VIRTUOSO_MSG.send(uid,t);toast('Reminder sent to '+who)}});
  }
  async function addPerson(){
    if(!isAdm())return;const el=$('#pfPpName'),name=(el&&el.value||'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,60);
    if(!name)return toast('Type the person’s name first.');
    if((S.pp||[]).some(p=>p.name.toLowerCase()===name.toLowerCase())||(S.people||[]).some(p=>p.name.toLowerCase()===name.toLowerCase()))return toast(name+' is already in the list.');
    const r=await sb().from('petty_people').insert({name,title:'Staff'});
    if(r.error)return toast(/petty_people|schema cache|relation/i.test(r.error.message||'')?'This needs database migration 0038.':'Could not add: '+r.error.message);
    S.adv=null;toast(name+' added');render();
  }
  async function delPerson(id){
    if(!isAdm())return;const p=(S.pp||[]).find(x=>x.id===id);if(!p)return;
    if((S.adv||[]).some(a=>a.person_id===id))return toast(p.name+' has petty cash entries, so cannot be removed. Delete those entries first.');
    if(!confirm('Remove '+p.name+' from the petty cash list?'))return;
    const r=await sb().from('petty_people').delete().eq('id',id);
    if(r.error)return toast('Could not remove: '+r.error.message);
    S.adv=null;toast(p.name+' removed');render();
  }
  async function delCash(id){
    if(!isAdm()||S.busy)return;
    const a=(S.adv||[]).find(x=>x.id===id);if(!a)return;
    if(!confirm('Delete this cash entry ('+money(a.amount)+(a.purpose?' for '+a.purpose:'')+')? This cannot be undone.'))return;
    S.busy=true;
    const r=await sb().from('cash_advances').delete().eq('id',id);
    S.busy=false;
    if(r.error)return toast('Could not delete that entry. Try again.');
    S.adv=null;toast('Cash entry deleted');render();
  }
  function editDate(id){
    const a=(S.adv||[]).find(x=>x.id===id);if(!a||!(isAdm()||a.user_id===state.user.id))return;
    askDate(a.taken_on,today(),async d=>{
      const r=await sb().rpc('set_advance_date',{p_id:id,p_date:d});
      if(r.error)return toast(/set_advance_date|schema cache|function/i.test(r.error.message||'')?'Changing dates needs database migration 0049.':'Could not change the date. Try again.');
      S.adv=null;toast('Date saved');render();
    });
  }
  document.addEventListener('input',e=>{if(e.target.id==='pfDate')S.cdate=e.target.value},true);
  /* ---------- Events (capture phase so they win over the demo handlers) ---------- */
  document.addEventListener('change',e=>{
    const t=e.target;
    if(t.id==='pfMonth'){e.stopImmediatePropagation();S.msg='';S.month=t.value;S.docs=null;return render()}
    if(t.dataset&&t.dataset.pfup){e.stopImmediatePropagation();const [ek,kk]=t.dataset.pfup.split('|'),fs=[...t.files];t.value='';if(fs.length)upload(ek,kk,fs)}
  },true);
  document.addEventListener('click',e=>{
    const b=e.target.closest&&e.target.closest('[data-act^="pf"]');if(!b)return;
    e.stopImmediatePropagation();
    const d=b.dataset;
    if(d.act==='pfRev'){reviewDoc(d.id);return}
    if(d.act==='pfTog'){S.open[d.k2]=!S.open[d.k2];render();return}
    if(d.act==='pfPick'){const i=document.querySelector(`[data-pfup="${d.e}|${d.k}"]`);if(i)i.click();return}
    if(d.act==='pfOpen')return openDoc(d.id);
    if(d.act==='pfDel')return delDoc(d.id);
    if(d.act==='pfCashDel')return delCash(d.id);
    if(d.act==='pfCashDate')return editDate(d.id);
    if(d.act==='pfPpAdd')return addPerson();
    if(d.act==='pfPpDel')return delPerson(d.id);
    if(d.act==='pfRemind'){const a=(S.adv||[]).find(x=>x.id===d.id);return a&&remind(a.user_id,[a])}
    if(d.act==='pfRemindP')return remind(d.id,(S.adv||[]).filter(x=>x.user_id===d.id&&x.status==='Open'));
    if(d.act==='pfRbRcpt')return rbReceipt(d.id);
    if(d.act==='pfRbPay'||d.act==='pfRbDel')return rbAct(d.act,d.id);
  },true);

  if(!LIVE)return;
  document.addEventListener('input',e=>{
    const sf=e.target.closest&&e.target.closest('form.settle');if(!sf||!sf.id.startsWith('pfSettle-'))return;
    e.stopImmediatePropagation();
    const a=(S.adv||[]).find(x=>x.id===sf.id.slice(9)),box=document.getElementById('pfCalc-'+a.id);if(!a||!box)return;
    const sp=sf.elements.spent.value===''?null:Math.round(+sf.elements.spent.value*100)/100;
    if(sp===null)box.textContent='Enter what was spent to see the change due back.';
    else if(sp>a.amount)box.textContent='Spent is more than the amount taken.';
    else{const exp=Math.round((a.amount-sp)*100)/100;box.textContent='Change due back: '+money(exp)+(sf.elements.ret.value===''?'':Math.round((+sf.elements.ret.value-exp)*100)/100===0?'. Matches.':'. Difference: '+money(Math.round((+sf.elements.ret.value-exp)*100)/100))}
  },true);
  async function rbSubmit(){
    const amt=Math.round(parseFloat($('#pfRbAmt').value)*100)/100,why=$('#pfRbWhy').value.trim(),dt=$('#pfRbDate').value||today(),file=$('#pfRbFile').files[0];
    if(!(amt>0))return err('pfRbErr','Enter the amount you spent.');if(!why)return err('pfRbErr','Say what it was for.');
    if(dt>today())return err('pfRbErr','The date cannot be in the future.');
    if(file&&(!OK.test(file.type)||file.size>MAX))return err('pfRbErr','The receipt must be a JPG, PNG or PDF under 10 MB.');
    S.busy=true;err('pfRbErr','');lockAll(true);
    let path=null;
    if(file){path='reimb/'+state.user.id+'/'+Date.now()+'-'+file.name.replace(/[^A-Za-z0-9._-]/g,'_').slice(-60);
      const u=await sb().storage.from('documents').upload(path,file,{contentType:file.type});
      if(u.error){S.busy=false;lockAll(false);return err('pfRbErr','The receipt could not be uploaded. Try again.')}}
    const r=await sb().from('petty_reimbursements').insert({amount:amt,description:why,spent_on:dt,receipt_path:path});
    S.busy=false;lockAll(false);
    if(r.error){if(path)sb().storage.from('documents').remove([path]);return err('pfRbErr','Could not save that. Try again.')}
    S.adv=null;toast('Submitted. Petty cash will pay you back.');render();
  }
  document.addEventListener('submit',async e=>{
    const f=e.target.id||'';
    if(f!=='pfCashForm'&&f!=='pfRbForm'&&!f.startsWith('pfSettle-'))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(S.busy)return;
    if(f==='pfRbForm')return rbSubmit();
    if(f==='pfCashForm'){
      const amt=Math.round(parseFloat($('#pfAmt').value)*100)/100,why=$('#pfWhy').value.trim();
      if(!(amt>=1))return err('pfErr','Enter an amount of N$ 1 or more.');if(!why)return err('pfErr','Say what the cash is for.');
      const row={amount:amt,purpose:why,taken_on:today()};if(isAdm()&&$('#pfWho')){const w=$('#pfWho').value;if(w.startsWith('pp:')){row.user_id=null;row.person_id=w.slice(3)}else row.user_id=w}
      if($('#pfDate')){const d=$('#pfDate').value;
        if(!/^\d{4}-\d{2}-\d{2}$/.test(d))return err('pfErr','Choose the date the cash was taken.');
        if(d>today())return err('pfErr','The date cannot be in the future.');
        row.taken_on=d;if(d!==today()){const n=new Date();row.taken_at=new Date(d+'T'+String(n.getHours()).padStart(2,'0')+':'+String(n.getMinutes()).padStart(2,'0')+':00').toISOString()}}
      S.busy=true;err('pfErr','');lockAll(true);
      const r=await sb().from('cash_advances').insert(row);
      S.busy=false;lockAll(false);
      if(r.error)return err('pfErr','Could not record that. Try again.');
      S.adv=null;S.cdate='';toast('Cash recorded');return render();
    }
    const id=f.slice(9),a=(S.adv||[]).find(x=>x.id===id),el=e.target.elements;
    const sp=Math.round(parseFloat(el.spent.value)*100)/100,rt=Math.round(parseFloat(el.ret.value)*100)/100,box=document.getElementById('pfCalc-'+id);
    if(!(sp>=0)||!(rt>=0))return box.textContent='Enter both the amount spent and the change brought back.';
    if(sp>a.amount)return box.textContent='Spent is more than the amount taken.';
    S.busy=true;lockAll(true);
    const r=await sb().rpc('settle_advance',{p_id:id,p_spent:sp,p_returned:rt});
    S.busy=false;lockAll(false);
    if(r.error)return box.textContent=/already/i.test(r.error.message)?'That was already settled.':'Could not settle that. Try again.';
    S.adv=null;toast('Settled');render();
  },true);
})();
