/* ITAS VAULT: a tab on the Client list page for ITAS logins. Usernames, passwords and notes are encrypted in the browser
   (PBKDF2-SHA256 + AES-256-GCM, client name bound to the data) with a team passphrase that is never sent or stored; the database
   (migration 0047) holds only scrambled text and lets only the people an administrator names read it. Never synced to Google Sheets,
   never kept in localStorage. Plain values exist only in memory while open; a device can remember the derived key (see Keep). Action prefix `iv`. */
(function(){
  'use strict';
  const cfg=window.VIRTUOSO||{};
  const LIVE=!!(cfg.supabaseUrl&&cfg.anonKey)&&!/[?&]demo\b/.test(location.search);
  const sb=()=>window.VIRTUOSO&&window.VIRTUOSO.client;
  const isAdm=()=>state.user&&state.user.type==='admin';
  const ITERS=600000,IDLE=5*60*1000,MIN=12;
  const V={};
  const fresh=()=>Object.assign(V,{uid:state.user?state.user.id:null,ready:false,loading:false,err:'',can:false,meta:null,access:[],people:[],key:null,items:null,q:'',show:null,all:false,rem:true,kept:false,edit:null,imp:null,busy:false,msg:'',f:{},last:Date.now()});
  fresh();
  const enc=new TextEncoder(),dec=new TextDecoder();
  const b64=u=>{let s='';u=new Uint8Array(u);for(let i=0;i<u.length;i++)s+=String.fromCharCode(u[i]);return btoa(s)};
  const un=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const derive=async(pass,salt,iters)=>crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:un(salt),iterations:iters},await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']),{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  async function seal(key,obj,aad){const iv=crypto.getRandomValues(new Uint8Array(12));
    return 'v1.'+b64(iv)+'.'+b64(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(aad)},key,enc.encode(JSON.stringify(obj))))}
  async function open(key,data,aad){const [,i,c]=data.split('.');return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un(i),additionalData:enc.encode(aad)},key,un(c))))}

  /* "Remember on this device": only the derived key, as a non-extractable CryptoKey, in IndexedDB under the person's id.
     Never the passphrase, never sent anywhere. A passphrase change (new salt) or loss of access removes it. */
  const idb=(mode,fn)=>new Promise((ok,bad)=>{const o=indexedDB.open('vx_itas',1);o.onupgradeneeded=()=>o.result.createObjectStore('k');o.onerror=()=>bad(o.error);
    o.onsuccess=()=>{const d=o.result,t=d.transaction('k',mode),r=fn(t.objectStore('k'));t.oncomplete=()=>{d.close();ok(r.result)};t.onerror=t.onabort=()=>{d.close();bad(t.error)}}});
  const Keep={
    get:id=>idb('readonly',s=>s.get(id)).catch(()=>null),
    drop:id=>idb('readwrite',s=>s.delete(id)).catch(()=>{}),
    async save(){if(!V.rem){await Keep.drop(V.uid);V.kept=false;return}
      try{await idb('readwrite',s=>s.put({salt:V.meta.salt,key:V.key},V.uid));V.kept=true}catch(e){V.kept=false;V.msg='This browser could not remember the vault. You will be asked for the passphrase again.'}}
  };
  async function reopen(uid){const k=await Keep.get(uid);if(!k||uid!==V.uid)return;
    if(!V.can||!V.meta||k.salt!==V.meta.salt){await Keep.drop(uid);return}
    try{await open(k.key,V.meta.chk,'check')}catch(e){await Keep.drop(uid);return}
    await unlockWith(k.key);sortItems();V.kept=true;DB.note('unlock')}

  /* ---------- storage: database, or memory in ?demo ---------- */
  const mem=()=>state.itas=state.itas||{access:state.users.filter(u=>u.type==='admin').map(u=>u.id),meta:null,rows:[]};
  const must=r=>{if(r.error)throw new Error(r.error.message);return r.data};
  const DB={
    async start(){
      if(!LIVE){const m=mem();return {can:m.access.includes(state.user.id),meta:m.meta,access:m.access.slice(),people:state.users.filter(u=>!u.noLogin).map(u=>({id:u.id,name:u.name}))}}
      const access=must(await sb().from('itas_access').select('user_id')).map(r=>r.user_id),can=access.includes(state.user.id);
      const meta=can?(must(await sb().from('itas_vault').select('salt,iters,chk'))[0]||null):null;
      const people=isAdm()?must(await sb().from('profiles').select('id,name,access_enabled').order('name')).filter(p=>p.access_enabled):[];
      return {can,meta,access,people}},
    async rows(){if(!LIVE)return mem().rows.map(r=>({...r}));const all=[];for(let i=0;;i+=500){const d=must(await sb().from('itas_logins').select('id,client,data,kid').order('id').range(i,i+499));all.push(...d);if(d.length<500)return all}},
    async create(meta){if(!LIVE){mem().meta=meta;return}must(await sb().from('itas_vault').insert({id:1,...meta}))},
    async add(list){if(!LIVE){const out=list.map(r=>({id:crypto.randomUUID(),...r}));mem().rows.push(...out);return out.map(r=>({...r}))}
      const out=[];for(let i=0;i<list.length;i+=100)out.push(...must(await sb().from('itas_logins').insert(list.slice(i,i+100)).select('id,client,data,kid')));return out},
    async put(id,row){if(!LIVE){Object.assign(mem().rows.find(r=>r.id===id),row);return}
      const d=must(await sb().from('itas_logins').update({...row,updated_by:state.user.id,updated_at:new Date().toISOString()}).eq('id',id).select('id'));if(!d.length)throw new Error('Not saved. Reload and try again.')},
    async del(id){if(!LIVE){mem().rows=mem().rows.filter(r=>r.id!==id);return}const d=must(await sb().from('itas_logins').delete().eq('id',id).select('id'));if(!d.length)throw new Error('Not deleted. Reload and try again.')},
    async grant(id,on){if(!LIVE){const m=mem();m.access=m.access.filter(x=>x!==id).concat(on?[id]:[])}
      else if(on)must(await sb().from('itas_access').insert({user_id:id}));else must(await sb().from('itas_access').delete().eq('user_id',id));DB.note('access',(on?'added ':'removed ')+((V.people.find(p=>p.id===id)||{}).name||id))},
    async rekey(old,meta,rows){if(!LIVE){const m=mem();m.meta=meta;rows.forEach(r=>Object.assign(m.rows.find(x=>x.id===r.id),{data:r.data,kid:meta.salt}));return}
      must(await sb().rpc('itas_rekey',{p_old:old,p_salt:meta.salt,p_iters:meta.iters,p_chk:meta.chk,p_rows:rows}))},
    async reset(){if(!LIVE){mem().meta=null;mem().rows=[];return}must(await sb().rpc('itas_reset'))},
    note(action,client){if(LIVE)sb().rpc('itas_note',{p_action:action,p_client:client||null}).then(r=>{if(r.error)console.warn('ITAS log not written')})}
  };

  const redraw=()=>{const a=document.activeElement;if(a&&a.closest&&a.closest('.ivx'))a.blur();render()};
  async function load(){if(V.loading||V.ready||V.err||(LIVE&&!sb()))return;V.loading=true;const uid=V.uid;
    try{const d=await DB.start();if(uid!==V.uid)return;Object.assign(V,d);await reopen(uid);if(uid!==V.uid)return;V.ready=true}
    catch(e){V.err=/itas_|schema cache|does not exist/i.test(e.message)?'The ITAS vault needs database migration 0047. Run it in the Supabase SQL editor, then reload.':'Could not load: '+e.message}
    V.loading=false;redraw()}
  const lock=why=>{V.key=null;V.kept=false;V.items=null;V.show=null;V.all=false;V.edit=null;V.imp=null;V.f={};V.msg=why||''};
  setInterval(()=>{if((state.user?state.user.id:null)!==V.uid){fresh();return}if(V.key&&!V.busy&&Date.now()-V.last>IDLE){if(!V.kept){lock('Locked after 5 minutes without use.');redraw()}else if(V.all||V.show){V.all=false;V.show=null;redraw()}}},1000);

  async function unlockWith(key){
    const rows=await DB.rows(),items=[];
    for(const r of rows){try{items.push({id:r.id,client:r.client,...await open(key,r.data,r.client)})}catch(e){items.push({id:r.id,client:r.client,bad:true,username:'',password:'',note:''})}}
    V.key=key;V.items=items;V.last=Date.now();V.f={};V.msg=''}
  const sortItems=()=>V.items.sort((a,b)=>a.client.localeCompare(b.client));
  const row=async(key,salt,it)=>({client:it.client,kid:salt,data:await seal(key,{username:it.username,password:it.password,note:it.note||''},it.client)});

  /* ---------- Excel import (the file is read here, in the browser) ---------- */
  const loadEx=()=>new Promise((ok,bad)=>{if(window.ExcelJS)return ok(window.ExcelJS);const s=document.createElement('script');s.src='vendor/exceljs/exceljs.min.js';s.onload=()=>ok(window.ExcelJS);s.onerror=()=>bad(new Error('Could not load the Excel reader'));document.head.appendChild(s)});
  function text(c){let v=c.value;if(v&&typeof v==='object'&&!(v instanceof Date)){if('result'in v||'formula'in v||'sharedFormula'in v)v=v.result;else if('text'in v)v=v.text}
    if(v&&typeof v==='object'&&v.richText)v=v.richText.map(t=>t.text).join('');
    if(v==null||typeof v==='object')return '';
    if(typeof v==='number'&&/^0+$/.test(c.numFmt||''))return String(v).padStart(c.numFmt.length,'0');
    return String(v)}
  const colL=n=>{let s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26)}return s};
  function sheetInfo(ws){let hr=0;for(let i=1;i<=15&&!hr;i++)ws.getRow(i).eachCell(c=>{if(/pass ?word/i.test(text(c)))hr=i});
    const guessed=!!hr;hr=hr||1;const cols=[];
    for(let n=1;n<=Math.min(ws.columnCount,200);n++){let h='';for(let i=Math.max(1,hr-2);i<=hr;i++){const c=ws.getRow(i).getCell(n),t=text(c).trim();if(t&&!h.includes(t))h+=(h?' ':'')+t}cols.push({n,h:h.slice(0,60)})}
    const find=(...res)=>{for(const re of res){const c=cols.find(x=>re.test(x.h));if(c)return c.n}return 0};
    const password=find(/itas.*pass ?word/i,/pass ?word.*itas/i,/pass ?word/i);
    return {ws,name:ws.name,hr,guessed,cols,client:find(/^client( name)?$/i,/client|taxpayer|entity|name/i),password,
      username:find(/itas.*(user|log ?in)/i,/user ?name|user ?id|log ?in/i,/user/i),note:find(/represent/i)}}
  const pick=document.createElement('input');pick.type='file';pick.accept='.xlsx';pick.id='ivFile';pick.hidden=true;document.body.appendChild(pick);
  pick.addEventListener('change',async()=>{const f=pick.files&&pick.files[0];pick.value='';if(!f||!V.key)return;V.busy=true;V.last=Date.now();redraw();
    try{const E=await loadEx(),wb=new E.Workbook();await wb.xlsx.load(await f.arrayBuffer());
      const list=wb.worksheets.filter(w=>!w.state||w.state==='visible').map(sheetInfo);if(!list.length)throw new Error('No visible sheet was found.');
      V.imp={list,i:Math.max(0,list.findIndex(s=>s.guessed))};V.msg=''}
    catch(e){V.msg='Could not read the file: '+e.message}
    V.busy=false;redraw()});
  function impRows(){const s=V.imp.list[V.imp.i],out=[],seen=new Set();let noPw=0,noClient=0,dup=0;
    if(!s.client||!s.password||!s.username)return null;
    s.ws.eachRow((r,i)=>{if(i<=s.hr)return;const get=n=>n?text(r.getCell(n)):'';
      const it={client:get(s.client).trim().slice(0,160),username:get(s.username).trim().slice(0,300),password:get(s.password).slice(0,500),note:get(s.note).trim().slice(0,500)};
      if(!it.password.trim()){if(it.client||it.username)noPw++;return}if(!it.client){noClient++;return}
      const k=(it.client+'\n'+it.username).toLowerCase();if(seen.has(k)){dup++;return}seen.add(k);out.push(it)});
    return {out,noPw,noClient,dup}}
  async function runImport(){const p=impRows();if(!p||!p.out.length)return;await unlockWith(V.key);sortItems();const salt=V.meta.salt,key=V.key,news=[];let upd=0,same=0;
    for(const it of p.out){const k=(it.client+'\n'+it.username).toLowerCase(),old=V.items.find(x=>(x.client+'\n'+x.username).toLowerCase()===k);
      if(!old){news.push(it);continue}
      if(old.password===it.password&&(!it.note||old.note===it.note)){same++;continue}
      const next={...old,password:it.password,note:it.note||old.note,client:it.client};await DB.put(old.id,await row(key,salt,next));Object.assign(old,next);upd++}
    const sealed=[];for(const it of news)sealed.push(await row(key,salt,it));
    const got=await DB.add(sealed);got.forEach((r,i)=>V.items.push({...news[i],id:r.id,client:r.client}));
    /* rows come back in the order sent; read each one again so a label can never sit on another login */
    for(const r of got){const it=V.items.find(x=>x.id===r.id);Object.assign(it,await open(key,r.data,r.client))}
    sortItems();V.imp=null;V.msg=news.length+' added, '+upd+' updated, '+same+' unchanged'+(p.noPw?', '+p.noPw+' row(s) without a password skipped':'')+(p.noClient?', '+p.noClient+' without a client name skipped':'')+(p.dup?', '+p.dup+' repeated row(s) skipped':'')+'.';
    DB.note('import',news.length+' added, '+upd+' updated')}

  /* ---------- page ---------- */
  const st=document.createElement('style');st.textContent=`.ivx input,.ivx select{max-width:100%}.ivx label{display:block;margin:8px 0}.ivx label input,.ivx label select{display:block;margin-top:4px;min-width:260px}.ivbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.ivbar .grow{flex:1}.ivwrap{overflow:auto;max-height:65vh;margin-top:10px}.ivx table{width:100%}.ivx td{overflow-wrap:anywhere}.ivpw{font-family:monospace}.ivx details{margin-top:14px}`;document.head.appendChild(st);
  const btn=(a,t,x,cls)=>`<button type="button" class="btn sm${cls?' '+cls:''}" data-act="${a}" ${x||''} ${V.busy?'disabled':''}>${t}</button>`;
  const inp=(k,label,type)=>`<label>${label}<input id="iv_${k}" data-iv="${k}" type="${type||'text'}" value="${esc(V.f[k]||'')}" autocomplete="${type==='password'?'new-password':'off'}" spellcheck="false" autocapitalize="off"></label>`;
  const msg=()=>V.msg?`<p class="banner" role="status">${esc(V.msg)}</p>`:'';
  function people(){if(!isAdm())return '';
    return `<details ${V.can?'':'open'}><summary>Who has access (${V.access.length})</summary><p class="note">Only ticked people can open the vault. They also need the passphrase. After removing someone, change the passphrase and the ITAS passwords they could see.</p>${V.people.map(p=>`<label style="margin:4px 0"><input type="checkbox" data-iv-who="${esc(p.id)}" ${V.access.includes(p.id)?'checked':''} style="display:inline;min-width:0"> ${esc(p.name)}</label>`).join('')}</details>`}
  function view(){if((state.user?state.user.id:null)!==V.uid)fresh();load();
    if(V.err)return `<div class="panel ivx"><div class="banner" role="alert">${esc(V.err)}</div>${btn('ivRetry','Try again')}</div>`;
    if(!V.ready)return '<div class="panel ivx"><p class="note">Loading…</p></div>';
    if(!V.can)return `<div class="panel ivx"><h3>ITAS logins</h3>${msg()}<p>You do not have access to the vault.${isAdm()?' Tick your own name below to give yourself access.':' Ask an administrator.'}</p>${people()}</div>`;
    if(!V.meta){if(!isAdm())return '<div class="panel ivx"><p>An administrator has not set up the vault yet.</p></div>';
      return `<form class="panel ivx" data-ivform="ivSetup"><h3>Set up the ITAS vault</h3>${msg()}<p>Choose a team passphrase of at least ${MIN} characters (four or five unrelated words work well). It is not stored anywhere. <b>If it is lost, the saved logins cannot be recovered.</b></p>${inp('p1','New passphrase','password')}${inp('p2','Type it again','password')}<label><input type="checkbox" data-iv-rem ${V.rem?'checked':''} style="display:inline;min-width:0;width:auto"> Remember on this device (untick on a shared computer)</label><button class="btn" ${V.busy?'disabled':''}>${V.busy?'Working…':'Create vault'}</button>${people()}</form>`}
    if(!V.key)return `<form class="panel ivx" data-ivform="ivUnlock"><h3>ITAS logins are locked</h3>${msg()}${inp('p','Vault passphrase','password')}<label><input type="checkbox" data-iv-rem ${V.rem?'checked':''} style="display:inline;min-width:0;width:auto"> Remember on this device (untick on a shared computer)</label><button class="btn" ${V.busy?'disabled':''}>${V.busy?'Unlocking…':'Unlock'}</button>${people()}</form>`;
    if(V.imp){const s=V.imp.list[V.imp.i],p=impRows();
      const sel=(k,l)=>`<label>${l}<select data-iv-map="${k}"><option value="0">— not chosen —</option>${s.cols.map(c=>`<option value="${c.n}" ${s[k]===c.n?'selected':''}>${colL(c.n)}: ${esc(c.h||'(no heading)')}</option>`).join('')}</select></label>`;
      return `<div class="panel ivx"><h3>Import from Excel</h3>${msg()}<label>Sheet<select data-iv-map="sheet">${V.imp.list.map((x,i)=>`<option value="${i}" ${i===V.imp.i?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label>
        <label>Heading row<input type="number" min="1" max="50" data-iv-map="hr" value="${s.hr}"></label>${sel('client','Client name column')}${sel('username','ITAS username column')}${sel('password','ITAS password column')}${sel('note','Representative or note column (optional)')}
        ${p?`<p><b>${p.out.length}</b> login(s) ready. Skipped: ${p.noPw} without a password, ${p.noClient} without a client name, ${p.dup} repeated.</p><div class="ivwrap"><table><thead><tr><th>Client</th><th>Username</th><th>Password</th></tr></thead><tbody>${p.out.slice(0,8).map(x=>`<tr><td>${esc(x.client)}</td><td>${esc(x.username)}</td><td>••••••••</td></tr>`).join('')}</tbody></table></div><p class="note">Check that the client and username line up before importing. First 8 shown.</p>`:'<p class="note">Choose the client, username and password columns.</p>'}
        <div class="ivbar">${btn('ivDoImport',V.busy?'Importing…':'Import',p&&p.out.length?'':'disabled')}${btn('ivCancel','Cancel','','ghost')}</div></div>`}
    if(V.edit)return `<form class="panel ivx" data-ivform="ivSave"><h3>${V.edit==='new'?'Add a login':'Edit login'}</h3>${msg()}${inp('client','Client name')}${inp('username','ITAS username')}${inp('password','ITAS password')}${inp('note','Representative or note')}<div class="ivbar"><button class="btn" ${V.busy?'disabled':''}>Save</button>${btn('ivCancel','Cancel','','ghost')}</div></form>`;
    const q=V.q.toLowerCase(),match=x=>(x.client+' '+x.username+' '+x.note).toLowerCase().includes(q);
    return `<div class="panel ivx">${msg()}<div class="ivbar"><input type="search" id="ivQ" placeholder="Search client or username…" value="${esc(V.q)}" aria-label="Search the vault" autocomplete="off"><span class="grow"></span>${btn('ivAll',V.all?'Hide all':'Show all',`aria-pressed="${V.all}"`,'ghost')}${btn('ivImport','Import from Excel')}${btn('ivNew','Add login','','ghost')}${btn('ivLock',V.kept?'Forget on this device':'Lock','','ghost')}</div>
      <p class="note">${V.items.length} login(s). Never shared with the Google Sheet. ${V.kept?'This device remembers the vault, so lock your screen when you step away.':'Locks after 5 minutes without use.'}</p>
      <div class="ivwrap"><table><thead><tr><th>Client</th><th>Username</th><th>Password</th><th>Note</th><th></th></tr></thead><tbody>${V.items.map(x=>`<tr data-s="${esc((x.client+' '+x.username+' '+x.note).toLowerCase())}"${q&&!match(x)?' hidden':''}><td>${esc(x.client)}</td>${x.bad?'<td colspan="3">Cannot be read with this passphrase</td>':`<td>${esc(x.username)} ${btn('ivCopyU','Copy',`data-id="${x.id}" aria-label="Copy username for ${esc(x.client)}"`,'ghost')}</td><td><span class="ivpw">${V.all||V.show===x.id?esc(x.password):'••••••••'}</span> ${V.all?'':btn('ivShow',V.show===x.id?'Hide':'Show',`data-id="${x.id}"`,'ghost')} ${btn('ivCopy','Copy',`data-id="${x.id}" aria-label="Copy password for ${esc(x.client)}"`,'ghost')}</td><td>${esc(x.note||'')}</td>`}<td>${x.bad?'':btn('ivEdit','Edit',`data-id="${x.id}"`,'ghost')} ${btn('ivDel','Delete',`data-id="${x.id}"`,'ghost')}</td></tr>`).join('')}</tbody></table></div>
      ${isAdm()?`<details><summary>Change the passphrase</summary><form data-ivform="ivRekey">${inp('n1','New passphrase','password')}${inp('n2','Type it again','password')}<button class="btn sm" ${V.busy?'disabled':''}>Change passphrase</button></form></details>`:''}${people()}${isAdm()?`<details><summary>Delete the whole vault</summary><p class="note">Removes every saved login and the passphrase.</p>${btn('ivReset','Delete vault','','ghost')}</details>`:''}</div>`}

  async function work(fn){if(V.busy)return;V.busy=true;V.msg='';V.last=Date.now();redraw();try{await fn()}catch(e){V.msg=e.message||'Something went wrong'}V.busy=false;V.last=Date.now();redraw()}
  const newMeta=async(a,b)=>{if((a||'').length<MIN)throw new Error('Use at least '+MIN+' characters.');if(a!==b)throw new Error('The two passphrases do not match.');
    const salt=b64(crypto.getRandomValues(new Uint8Array(16))),key=await derive(a,salt,ITERS);return {key,meta:{salt,iters:ITERS,chk:await seal(key,{ok:1},'check')}}};
  const FORMS={
    ivSetup:async()=>{const n=await newMeta(V.f.p1,V.f.p2);await DB.create(n.meta);V.meta=n.meta;await unlockWith(n.key);await Keep.save();DB.note('unlock')},
    ivUnlock:async()=>{V.meta=(await DB.start()).meta;if(!V.meta)return;const key=await derive(V.f.p||'',V.meta.salt,V.meta.iters);
      try{await open(key,V.meta.chk,'check')}catch(e){V.f={};throw new Error('Wrong passphrase.')}await unlockWith(key);sortItems();await Keep.save();DB.note('unlock')},
    ivRekey:async()=>{const a=V.f.n1,b=V.f.n2;await unlockWith(V.key);sortItems();if(V.items.some(x=>x.bad))throw new Error('Some entries cannot be read. Delete or re-import them first.');
      const n=await newMeta(a,b),rows=[];for(const it of V.items){const r=await row(n.key,n.meta.salt,it);rows.push({id:it.id,data:r.data})}
      await DB.rekey(V.meta.salt,n.meta,rows);V.meta=n.meta;V.key=n.key;V.f={};if(V.kept){V.rem=true;await Keep.save()}V.msg='Passphrase changed. Tell the people with access.'},
    ivSave:async()=>{const it={client:(V.f.client||'').trim().slice(0,160),username:(V.f.username||'').trim().slice(0,300),password:(V.f.password||'').slice(0,500),note:(V.f.note||'').trim().slice(0,500)};
      if(!it.client||!it.password)throw new Error('Enter a client name and a password.');const r=await row(V.key,V.meta.salt,it);
      if(V.edit==='new'){const [g]=await DB.add([r]);V.items.push({...it,id:g.id});DB.note('add',it.client)}
      else{await DB.put(V.edit,r);Object.assign(V.items.find(x=>x.id===V.edit),it);DB.note('edit',it.client)}
      sortItems();V.edit=null;V.f={}}
  };
  document.addEventListener('submit',e=>{const k=e.target.dataset&&e.target.dataset.ivform;if(!k)return;e.preventDefault();e.stopImmediatePropagation();work(FORMS[k])},true);
  document.addEventListener('input',e=>{const t=e.target;if(t.dataset&&t.dataset.iv){V.f[t.dataset.iv]=t.value;V.last=Date.now()}
    if(t.id==='ivQ'){V.q=t.value;V.last=Date.now();const q=V.q.toLowerCase();document.querySelectorAll('.ivx tr[data-s]').forEach(r=>r.hidden=!!q&&!r.dataset.s.includes(q))}},true);
  document.addEventListener('change',e=>{const t=e.target;if(!t.dataset)return;
    if(t.dataset.ivRem!==undefined){V.rem=t.checked;return}
    if(t.dataset.ivWho){const id=t.dataset.ivWho,on=t.checked;work(async()=>{await DB.grant(id,on);const d=await DB.start();Object.assign(V,d);if(!V.can){await Keep.drop(V.uid);lock()}});return}
    if(t.dataset.ivMap&&V.imp){const k=t.dataset.ivMap,s=V.imp.list[V.imp.i];V.last=Date.now();
      if(k==='sheet')V.imp.i=Number(t.value);else if(k==='hr'){const n=Math.max(1,Math.min(50,Number(t.value)||1));const again=sheetInfo(s.ws);s.hr=n;s.cols=again.cols.map(c=>({n:c.n,h:text(s.ws.getRow(n).getCell(c.n)).trim().slice(0,60)}))}else s[k]=Number(t.value);redraw()}},true);
  document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-act^="iv"]');if(!b||b.disabled)return;e.preventDefault();e.stopImmediatePropagation();
    const a=b.dataset.act,it=V.items&&V.items.find(x=>x.id===b.dataset.id);V.last=Date.now();
    if(a==='ivRetry'){fresh();redraw()}
    else if(a==='ivLock')work(async()=>{await Keep.drop(V.uid);lock()});
    else if(a==='ivImport')pick.click();
    else if(a==='ivDoImport')work(runImport);
    else if(a==='ivCancel'){V.imp=null;V.edit=null;V.f={};V.msg='';redraw()}
    else if(a==='ivNew'){V.edit='new';V.f={};V.msg='';redraw()}
    else if(a==='ivEdit'&&it){V.edit=it.id;V.f={client:it.client,username:it.username,password:it.password,note:it.note||''};V.msg='';DB.note('reveal',it.client);redraw()}
    else if(a==='ivAll'){V.all=!V.all;V.show=null;if(V.all)DB.note('reveal','All passwords');redraw()}
    else if(a==='ivShow'&&it){V.show=V.show===it.id?null:it.id;if(V.show)DB.note('reveal',it.client);redraw()}
    else if((a==='ivCopy'||a==='ivCopyU')&&it){const pw=a==='ivCopy';navigator.clipboard.writeText(pw?it.password:it.username).then(()=>{toast((pw?'Password':'Username')+' copied');if(pw)DB.note('copy',it.client)},()=>toast('Could not copy. Use Show instead.'))}
    else if(a==='ivDel'&&it){if(confirm('Delete the login for '+it.client+'?'))work(async()=>{await DB.del(it.id);V.items=V.items.filter(x=>x!==it);DB.note('delete',it.client)})}
    else if(a==='ivReset'){if(confirm('Delete EVERY saved ITAS login? This cannot be undone.'))work(async()=>{await DB.reset();await Keep.drop(V.uid);V.meta=null;lock('The vault was deleted.')})}},true);
  /* a redraw from elsewhere must not interrupt typing in the vault */
  const draw=window.render;window.render=function(){const a=document.activeElement;if(a&&a.matches&&a.matches('.ivx input:not([type=checkbox]),.ivx select'))return;return draw.apply(this,arguments)};
  window.VIRTUOSO_ITAS={view};
})();
