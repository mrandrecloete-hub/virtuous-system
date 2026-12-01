/* CLIENT LIST and VAT LIST (everyone: admins and employees).
   CLIENT LIST: the firm's master list of clients with type, registration and TIN numbers, VAT registration and VAT period type,
   contact person, e-mail, phone, address, financial year end, who looks after the client, status and notes. Search, filters, sort, pages,
   add / edit / (admin) delete, CSV import and export, add from the timesheet customer names, print preview.
   VAT LIST: for a chosen VAT period, every active VAT-registered client whose VAT period ends in that month, with due date, status
   (Not started, In progress, In review, Submitted, Paid / settled), output and input VAT, net payable or refund, submission date and reference.
   Quick status change, edit panel, totals, an Overdue tab across the last 12 periods, per-client history, CSV and print preview.
   The due date rule (day of the month and how many months after the period ends) is a firm setting and is a PLACEHOLDER to confirm with NamRA:
   nothing here asserts Namibian VAT deadlines or categories.
   Everyone signed in can view, add and edit; only administrators delete and change the due-date rule.
   Stored in `client_list` and `vat_returns` (migration 0042, RLS: active staff read/add/edit, admin delete) and app_settings key `vat_settings`,
   or `state.cv` in ?demo. Action prefix `cv`. window.VIRTUOSO_CV = { _forceLive }. */
(function(){
  'use strict';
  const cfg=window.VIRTUOSO||{};
  let LIVE=!!(cfg.supabaseUrl&&cfg.anonKey)&&!/[?&]demo\b/.test(location.search);
  const sb=()=>window.VIRTUOSO&&window.VIRTUOSO.client;
  const me=()=>state.user;
  const isAdm=()=>me()&&me().type==='admin';
  const pad=n=>String(n).padStart(2,'0');
  const isoD=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
  const todayISO=()=>(!LIVE&&state.today)||isoD(new Date());
  const NL=/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;
  const clip=(s,n)=>String(s==null?'':s).replace(NL,' ').slice(0,n||200);
  const r2=n=>Math.round((+n||0)*100)/100;
  const money=n=>{n=r2(n);return (n<0?'-':'')+'N$ '+Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})};
  const MN=['January','February','March','April','May','June','July','August','September','October','November','December'];
  const KINDS=['Close corporation','Private company','Public company','Section 21 company','Trust','Sole proprietor','Partnership','Individual','Other'];
  const CSTAT=['Active','Inactive'];
  const VSTAT=['Not started','In progress','In review','Submitted','Paid / settled'];
  const DONE=['Submitted','Paid / settled'];
  const PTYPES={m:['Monthly',[1,2,3,4,5,6,7,8,9,10,11,12]],o:['Every 2 months (periods end Jan, Mar, May, Jul, Sep, Nov)',[1,3,5,7,9,11]],e:['Every 2 months (periods end Feb, Apr, Jun, Aug, Oct, Dec)',[2,4,6,8,10,12]],q:['Quarterly (periods end Mar, Jun, Sep, Dec)',[3,6,9,12]],s:['Every 6 months (periods end Feb and Aug)',[2,8]]};
  const pmonths=t=>(PTYPES[t]||[,[]])[1];
  const C={clients:null,vat:null,settings:{dueDay:25,dueMonths:1,trackFrom:''},loading:false,err:'',uid:null,
    q:'',fk:'',fs:'',fv:'',sort:'name',page:0,vq:'',vs:'',period:null,vtab:'period',vpage:0,imp:null};
  const PER=25;
  setInterval(()=>{const u=me()?me().id:null;if(u!==C.uid){C.uid=u;C.clients=null;C.vat=null;C.err=''}},700);

  /* ---------- data access: sample mode (state.cv) or Supabase ---------- */
  const seed=()=>({settings:{dueDay:25,dueMonths:1,trackFrom:''},clients:[
    {id:'c1',name:'Kalahari Mining Ltd',kind:'Private company',reg_no:'2015/0412',tin:'1000001',vat_registered:true,vat_no:'EX-1001',vat_ptype:'e',contact:'Example Contact',email:'accounts@example.invalid',phone:'061 000 001',address:'1 Example Street, Windhoek',fye_month:2,assigned:'Selma Nghipandulwa',status:'Active',notes:'Example data'},
    {id:'c2',name:'Benguela Fisheries',kind:'Close corporation',reg_no:'CC/2010/0099',tin:'1000002',vat_registered:true,vat_no:'EX-1002',vat_ptype:'o',contact:'Example Contact',email:'office@example.invalid',phone:'064 000 002',address:'2 Example Road, Walvis Bay',fye_month:2,assigned:'Johannes Amupolo',status:'Active',notes:''},
    {id:'c3',name:'Swakop Retail Group',kind:'Private company',reg_no:'2018/0777',tin:'1000003',vat_registered:true,vat_no:'EX-1003',vat_ptype:'m',contact:'Example Contact',email:'info@example.invalid',phone:'064 000 003',address:'3 Example Avenue, Swakopmund',fye_month:6,assigned:'Selma Nghipandulwa',status:'Active',notes:''},
    {id:'c4',name:'Example Family Trust',kind:'Trust',reg_no:'T 123/2012',tin:'1000004',vat_registered:false,vat_no:'',vat_ptype:'',contact:'',email:'',phone:'',address:'',fye_month:2,assigned:'',status:'Active',notes:'Not VAT registered'}],vat:[]});
  const CSEL='id,name,kind,reg_no,tin,vat_registered,vat_no,vat_ptype,contact,email,phone,address,fye_month,assigned,status,notes';
  const clean=r=>({id:r.id,name:clip(r.name,120),kind:KINDS.includes(r.kind)?r.kind:'Other',reg_no:clip(r.reg_no,40),tin:clip(r.tin,30),vat_registered:!!r.vat_registered,vat_no:clip(r.vat_no,30),
    vat_ptype:PTYPES[r.vat_ptype]?r.vat_ptype:'',contact:clip(r.contact,80),email:clip(r.email,120),phone:clip(r.phone,40),address:clip(r.address,300),
    fye_month:(+r.fye_month>=1&&+r.fye_month<=12)?+r.fye_month:null,assigned:clip(r.assigned,80),status:CSTAT.includes(r.status)?r.status:'Active',notes:clip(r.notes,800)});
  const cleanV=r=>({id:r.id,client_id:r.client_id,period:/^\d{4}-\d{2}$/.test(r.period)?r.period:'',status:VSTAT.includes(r.status)?r.status:'Not started',
    submitted_on:/^\d{4}-\d{2}-\d{2}$/.test(r.submitted_on||'')?r.submitted_on:null,reference:clip(r.reference,60),output_vat:r2(r.output_vat),input_vat:r2(r.input_vat),notes:clip(r.notes,500),prepared_by:clip(r.prepared_by,80)});
  const dbErr=e=>/client_list|vat_returns|schema cache|relation|does not exist/i.test((e&&e.message)||'')?'The client and VAT lists need database migration 0042. Run it in the Supabase SQL editor, then reload.':'Could not load: '+((e&&e.message)||'error');
  async function loadAll(){
    if(C.loading||(C.clients&&C.vat))return;C.loading=true;C.err='';
    try{
      if(!LIVE){state.cv=state.cv||seed();C.clients=state.cv.clients;C.vat=state.cv.vat;C.settings=state.cv.settings}
      else if(sb()){
        const [a,b,s]=await Promise.all([sb().from('client_list').select(CSEL).order('name').limit(3000),sb().from('vat_returns').select('*').limit(8000),sb().from('app_settings').select('value').eq('key','vat_settings')]);
        if(a.error)throw a.error;if(b.error)throw b.error;
        C.clients=a.data.map(clean);C.vat=b.data.map(cleanV);
        const v=s.data&&s.data[0]&&s.data[0].value;if(v&&typeof v==='object')C.settings={dueDay:Math.max(1,Math.min(31,+v.dueDay||25)),dueMonths:Math.max(0,Math.min(3,v.dueMonths==null?1:+v.dueMonths||0)),trackFrom:/^\d{4}-\d{2}$/.test(v.trackFrom||'')?v.trackFrom:''};
      }else{C.loading=false;return}
    }catch(e){C.err=dbErr(e);C.clients=C.clients||[];C.vat=C.vat||[]}
    C.loading=false;repaint();
  }
  const repaint=()=>{const t=state.tab&&state.tab[state.role];if(t==='clientlist'||t==='vatlist')render()};
  async function saveClient(o){
    const r=clean(o);
    if(!LIVE){if(r.id){const i=C.clients.findIndex(x=>x.id===r.id);if(i>=0)C.clients[i]=r}else{r.id='c'+Math.random().toString(36).slice(2,9);C.clients.push(r)}return r}
    const row=Object.assign({},r);delete row.id;
    if(r.id){const x=await sb().from('client_list').update(row).eq('id',r.id);if(x.error)throw x.error;const i=C.clients.findIndex(v=>v.id===r.id);if(i>=0)C.clients[i]=r;return r}
    const x=await sb().from('client_list').insert(row).select(CSEL).single();if(x.error)throw x.error;const n=clean(x.data);C.clients.push(n);return n;
  }
  async function delClient(id){
    if(!LIVE){C.clients.splice(C.clients.findIndex(x=>x.id===id),1);state.cv.vat=state.cv.vat.filter(v=>v.client_id!==id);C.vat=state.cv.vat;return}
    const x=await sb().from('client_list').delete().eq('id',id);if(x.error)throw x.error;
    C.clients=C.clients.filter(c=>c.id!==id);C.vat=C.vat.filter(v=>v.client_id!==id);
  }
  async function saveVat(o){
    const r=cleanV(o);if(!r.period||!r.client_id)throw new Error('Choose the period.');
    const cur=C.vat.find(v=>v.client_id===r.client_id&&v.period===r.period);
    if(!LIVE){if(cur)Object.assign(cur,r,{id:cur.id});else{r.id='v'+Math.random().toString(36).slice(2,9);C.vat.push(r)}return}
    const row=Object.assign({},r);delete row.id;
    if(cur){const x=await sb().from('vat_returns').update(row).eq('id',cur.id);if(x.error)throw x.error;Object.assign(cur,r,{id:cur.id})}
    else{const x=await sb().from('vat_returns').insert(row).select('*').single();if(x.error)throw x.error;C.vat.push(cleanV(x.data))}
  }
  async function saveSettings(){
    if(!LIVE){state.cv.settings=C.settings;return}
    const x=await sb().from('app_settings').upsert({key:'vat_settings',value:C.settings});if(x.error)throw x.error;
  }

  /* ---------- helpers ---------- */
  const monthsOf=ym=>{const [y,m]=ym.split('-').map(Number);return MN[m-1]+' '+y};
  const ymAdd=(ym,n)=>{const [y,m]=ym.split('-').map(Number),d=new Date(y,m-1+n,1);return d.getFullYear()+'-'+pad(d.getMonth()+1)};
  const curYM=()=>todayISO().slice(0,7);
  function dueDate(period){   /* placeholder rule: day X of the Nth month after the period ends */
    const [y,m]=period.split('-').map(Number),t=new Date(y,m-1+(C.settings.dueMonths||0),1),last=new Date(t.getFullYear(),t.getMonth()+1,0).getDate();
    return t.getFullYear()+'-'+pad(t.getMonth()+1)+'-'+pad(Math.min(C.settings.dueDay||25,last));
  }
  const trackFrom=()=>C.settings.trackFrom||ymAdd(curYM(),-3);
  const fmtD=s=>{if(!s)return '';const d=new Date(s+'T00:00:00');return d.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})};
  const net=r=>r2((+r.output_vat||0)-(+r.input_vat||0));
  const csvCell=v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"';
  function dl(name,rows){
    const blob=new Blob(['﻿'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n')],{type:'text/csv'}),a=document.createElement('a');
    a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},600);
  }
  function parseCSV(text){
    const rows=[];let row=[],cur='',q=false;text=String(text).replace(/^﻿/,'');
    for(let i=0;i<text.length;i++){const ch=text[i];
      if(q){if(ch==='"'){if(text[i+1]==='"'){cur+='"';i++}else q=false}else cur+=ch}
      else if(ch==='"')q=true;else if(ch===','||ch===';'||ch==='\t'){row.push(cur);cur=''}
      else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cur);cur='';if(row.some(x=>x.trim()))rows.push(row);row=[]}
      else cur+=ch}
    row.push(cur);if(row.some(x=>x.trim()))rows.push(row);return rows;
  }
  function preview(title,html){
    if(window.VIRTUOSO_DOCS&&VIRTUOSO_DOCS.overlay)return VIRTUOSO_DOCS.overlay(html,{title,name:title.replace(/[^A-Za-z0-9]+/g,'-')});
    toast('The print preview is not available.');
  }
  const docCSS='@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{margin:0;font:11px Arial,Helvetica,sans-serif;color:#16254a;padding:10px}h1{font-size:17px;margin:0 0 2px}p.s{margin:0 0 8px;color:#5a6685;font-size:10.5px}table{width:100%;border-collapse:collapse}th{background:#0a2a7a;color:#fff;text-align:left;padding:5px 6px;font-size:10.5px;-webkit-print-color-adjust:exact;print-color-adjust:exact}td{border-bottom:1px solid #d7deed;padding:4px 6px;vertical-align:top}tr{break-inside:avoid}.n{text-align:right;white-space:nowrap}';
  const hdr=()=>(typeof VIRTUOSO_SETTINGS!=='undefined'&&VIRTUOSO_SETTINGS.get&&VIRTUOSO_SETTINGS.get('firm_name'))||'Virtuous Accounting Solutions CC';

  /* ---------- styles ---------- */
  const css=document.createElement('style');
  css.textContent=`.cvw{display:grid;gap:12px;min-width:0}.cvw>*{min-width:0}
  .cvbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.cvbar .grow{flex:1}.cvbar input[type=search],.cvbar select{min-height:38px}
  .cvbar input[type=search]{min-width:200px;max-width:320px}
  .cvt{width:100%;border-collapse:collapse;font-size:13.5px}.cvt th{background:#0a2a7a;color:#fff;text-align:left;padding:10px 10px;white-space:nowrap;font-size:12.5px}
  .cvt td{padding:9px 10px;border-bottom:1px solid #e3e9f6;vertical-align:top}.cvt tr:hover td{background:#f6f9ff}.cvt .n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  .cvt .sub{font-size:12px;color:var(--muted)}.cvt tr.od td{background:#fff3f2}.cvt td .btn{margin:1px 2px 1px 0}
  .cvtabs{display:inline-flex;gap:4px;background:#eef3ff;border-radius:999px;padding:3px;flex-wrap:wrap}.cvtabs button{border:0;background:transparent;color:#0a2a7a;font:inherit;font-weight:700;font-size:13.5px;padding:7px 14px;border-radius:999px;cursor:pointer;min-height:34px}
  .cvtabs button[aria-selected=true]{background:#0a2a7a;color:#fff}
  .cvpg{display:flex;gap:8px;align-items:center;justify-content:flex-end;font-size:13px}
  .cvmod{position:fixed;inset:0;z-index:99996;background:rgba(10,20,50,.55);display:flex;align-items:flex-start;justify-content:center;padding:18px 12px;overflow:auto}
  .cvmod>div{background:#fff;color:#16254a;border-radius:14px;max-width:760px;width:100%;padding:18px;box-shadow:0 12px 40px rgba(0,0,0,.4);font:14px system-ui,sans-serif}
  .cvmod h3{margin:0 0 10px;font-size:18px}.cvmod .g{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px}.cvmod label{display:block;font-size:12.5px;color:#4b5878}
  .cvmod input,.cvmod select,.cvmod textarea{width:100%;font:inherit;font-size:14px;padding:7px 8px;border:1px solid #b9c2d9;border-radius:8px;margin-top:2px;box-sizing:border-box;background:#fff;color:#16254a}
  .cvmod .full{grid-column:1/-1}.cvmod .row{display:flex;gap:8px;justify-content:flex-end;margin-top:12px;flex-wrap:wrap}.cvmod .err{color:#b3261e;min-height:18px;margin-top:6px}
  .cvmod .ckl{display:flex;gap:8px;align-items:center;margin-top:20px}.cvmod .ckl input{width:auto;margin:0}`;
  document.head.appendChild(css);

  /* ---------- modal ---------- */
  function modal(html,wire){
    const old=document.getElementById('cvMod');if(old)old.remove();
    const w=document.createElement('div');w.id='cvMod';w.className='cvmod';w.setAttribute('role','dialog');w.setAttribute('aria-modal','true');
    w.innerHTML='<div>'+html+'</div>';document.body.appendChild(w);
    const close=()=>{w.remove();document.removeEventListener('keydown',k)},k=e=>{if(e.key==='Escape')close()};document.addEventListener('keydown',k);
    w.addEventListener('mousedown',e=>{if(e.target===w)close()});
    wire(w,close);const f=w.querySelector('input,select,textarea');if(f)f.focus();return close;
  }
  const opt=(list,sel,blank)=>(blank?`<option value="">${blank}</option>`:'')+list.map(x=>`<option${x===sel?' selected':''}>${esc(x)}</option>`).join('');
  const assignedNames=()=>{const s=new Set();C.clients.forEach(c=>c.assigned&&s.add(c.assigned));if(me())s.add(me().name);return [...s].sort()};

  function clientForm(id){
    const c=id?Object.assign({},C.clients.find(x=>x.id===id)):{name:'',kind:'Close corporation',vat_registered:false,status:'Active',fye_month:2,assigned:me()?me().name:''};
    if(id&&!c.name)return;
    modal(`<h3>${id?'Edit client':'Add a client'}</h3><div class="g">
      <label class="full">Client name *<input id="cvfName" maxlength="120" value="${esc(c.name)}"></label>
      <label>Type<select id="cvfKind">${opt(KINDS,c.kind)}</select></label>
      <label>Status<select id="cvfStat">${opt(CSTAT,c.status)}</select></label>
      <label>Registration number<input id="cvfReg" maxlength="40" value="${esc(c.reg_no||'')}"></label>
      <label>TIN (tax number)<input id="cvfTin" maxlength="30" value="${esc(c.tin||'')}"></label>
      <label class="ckl"><input type="checkbox" id="cvfVr"${c.vat_registered?' checked':''}> Registered for VAT</label>
      <label>VAT number<input id="cvfVn" maxlength="30" value="${esc(c.vat_no||'')}"></label>
      <label class="full">VAT period<select id="cvfVp"><option value="">Choose when VAT periods end…</option>${Object.keys(PTYPES).map(k=>`<option value="${k}"${c.vat_ptype===k?' selected':''}>${esc(PTYPES[k][0])}</option>`).join('')}</select></label>
      <label>Contact person<input id="cvfCon" maxlength="80" value="${esc(c.contact||'')}"></label>
      <label>Phone<input id="cvfPh" maxlength="40" value="${esc(c.phone||'')}"></label>
      <label>E-mail<input id="cvfEm" type="email" maxlength="120" value="${esc(c.email||'')}"></label>
      <label>Financial year ends in<select id="cvfFy"><option value="">Not set</option>${MN.map((m,i)=>`<option value="${i+1}"${+c.fye_month===i+1?' selected':''}>${m}</option>`).join('')}</select></label>
      <label>Looked after by<input id="cvfAs" list="cvfAsL" maxlength="80" value="${esc(c.assigned||'')}"><datalist id="cvfAsL">${assignedNames().map(n=>`<option value="${esc(n)}">`).join('')}</datalist></label>
      <label class="full">Address<textarea id="cvfAd" rows="2" maxlength="300">${esc(c.address||'')}</textarea></label>
      <label class="full">Notes<textarea id="cvfNo" rows="2" maxlength="800">${esc(c.notes||'')}</textarea></label></div>
      <div class="err" id="cvfErr" role="alert"></div><div class="row"><button class="btn ghost" id="cvfNoB" type="button">Cancel</button><button class="btn" id="cvfGo" type="button">${id?'Save changes':'Add client'}</button></div>`,(w,close)=>{
      const $=s=>w.querySelector(s),sync=()=>{const on=$('#cvfVr').checked;$('#cvfVn').disabled=!on;$('#cvfVp').disabled=!on};$('#cvfVr').onchange=sync;sync();
      $('#cvfNoB').onclick=close;
      $('#cvfGo').onclick=async()=>{
        const err=m=>{$('#cvfErr').textContent=m};
        const o={id:id||null,name:$('#cvfName').value.trim(),kind:$('#cvfKind').value,status:$('#cvfStat').value,reg_no:$('#cvfReg').value.trim(),tin:$('#cvfTin').value.trim(),vat_registered:$('#cvfVr').checked,
          vat_no:$('#cvfVn').value.trim(),vat_ptype:$('#cvfVp').value,contact:$('#cvfCon').value.trim(),phone:$('#cvfPh').value.trim(),email:$('#cvfEm').value.trim(),fye_month:$('#cvfFy').value,assigned:$('#cvfAs').value.trim(),address:$('#cvfAd').value.trim(),notes:$('#cvfNo').value.trim()};
        if(!o.name)return err('Enter the client name.');
        if(o.email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.email))return err('That e-mail address does not look right.');
        const dup=C.clients.find(x=>x.id!==id&&(x.name.toLowerCase()===o.name.toLowerCase()||(o.reg_no&&x.reg_no&&x.reg_no.toLowerCase()===o.reg_no.toLowerCase())));
        if(dup)return err(dup.name+' is already in the list (same name or registration number).');
        if(o.vat_registered&&!o.vat_ptype)return err('Choose when this client’s VAT periods end, or untick “Registered for VAT”.');
        $('#cvfGo').disabled=true;
        try{await saveClient(o);close();toast(id?'Client updated':'Client added');render()}catch(e){$('#cvfGo').disabled=false;err('Could not save: '+((e&&e.message)||'error'))}
      };
    });
  }

  /* ---------- CLIENT LIST page ---------- */
  function filtered(){
    const q=C.q.trim().toLowerCase();
    let a=C.clients.filter(c=>(!C.fk||c.kind===C.fk)&&(!C.fs||c.status===C.fs)&&(!C.fv||(C.fv==='y'?c.vat_registered:!c.vat_registered))&&
      (!q||[c.name,c.reg_no,c.tin,c.vat_no,c.contact,c.email,c.phone,c.assigned,c.address].some(v=>String(v||'').toLowerCase().includes(q))));
    const key={name:c=>c.name.toLowerCase(),kind:c=>c.kind+c.name.toLowerCase(),assigned:c=>(c.assigned||'~').toLowerCase()+c.name.toLowerCase(),fye:c=>pad(c.fye_month||13)+c.name.toLowerCase()}[C.sort]||(c=>c.name.toLowerCase());
    return a.sort((x,y)=>key(x)<key(y)?-1:key(x)>key(y)?1:0);
  }
  function vClients(){
    loadAll();
    if(!C.clients)return `<div class="panel"><p class="note">Loading…</p></div>`;
    const list=filtered(),pages=Math.max(1,Math.ceil(list.length/PER));if(C.page>=pages)C.page=pages-1;
    const slice=list.slice(C.page*PER,C.page*PER+PER),all=C.clients;
    const tile=(v,l)=>`<div class="tile"><b>${v}</b><span>${l}</span></div>`;
    const hero=window.VIRTUOSO_UI&&VIRTUOSO_UI.hero?VIRTUOSO_UI.hero({title:'Client list',sub:'Every client of the firm in one place: numbers, contacts, VAT registration and who looks after them.',icon:'folder',gold:4}):'<h2>Client list</h2>';
    const rows=slice.map(c=>`<tr><td><b>${esc(c.name)}</b><div class="sub">${esc(c.kind)}${c.notes?' · '+esc(c.notes.slice(0,60)):''}</div></td>
      <td>${esc(c.reg_no||'')}<div class="sub">${c.tin?'TIN '+esc(c.tin):''}</div></td>
      <td>${c.vat_registered?`<span class="pill ok">VAT</span> ${esc(c.vat_no||'')}<div class="sub">${esc(c.vat_ptype?PTYPES[c.vat_ptype][0].split(' (')[0]:'period not set')}</div>`:'<span class="sub">Not registered</span>'}</td>
      <td>${esc(c.contact||'')}<div class="sub">${c.phone?esc(c.phone):''}${c.phone&&c.email?' · ':''}${c.email?`<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>`:''}</div></td>
      <td>${c.fye_month?MN[c.fye_month-1]:''}</td><td>${esc(c.assigned||'')}</td><td><span class="pill ${c.status==='Active'?'ok':''}">${esc(c.status)}</span></td>
      <td style="white-space:nowrap"><button class="btn sm ghost" data-act="cvEdit" data-id="${esc(c.id)}">Edit</button>${isAdm()?`<button class="btn sm ghost" data-act="cvDel" data-id="${esc(c.id)}" style="color:var(--bad)" aria-label="Delete ${esc(c.name)}">Delete</button>`:''}</td></tr>`).join('');
    return `${hero}<div class="cvw"><div class="tiles">${tile(all.length,'Clients')}${tile(all.filter(c=>c.status==='Active').length,'Active')}${tile(all.filter(c=>c.vat_registered).length,'VAT registered')}${tile(all.filter(c=>c.status!=='Active').length,'Inactive')}</div>
      <div class="panel"><div class="cvbar"><input type="search" id="cvQ" placeholder="Search name, number, contact…" value="${esc(C.q)}" aria-label="Search clients">
        <select id="cvFk" aria-label="Type"><option value="">All types</option>${KINDS.map(k=>`<option${C.fk===k?' selected':''}>${esc(k)}</option>`).join('')}</select>
        <select id="cvFs" aria-label="Status"><option value="">Any status</option>${CSTAT.map(k=>`<option${C.fs===k?' selected':''}>${esc(k)}</option>`).join('')}</select>
        <select id="cvFv" aria-label="VAT"><option value="">VAT: all</option><option value="y"${C.fv==='y'?' selected':''}>VAT registered</option><option value="n"${C.fv==='n'?' selected':''}>Not registered</option></select>
        <select id="cvSort" aria-label="Sort by"><option value="name"${C.sort==='name'?' selected':''}>Sort: name</option><option value="kind"${C.sort==='kind'?' selected':''}>Sort: type</option><option value="assigned"${C.sort==='assigned'?' selected':''}>Sort: looked after by</option><option value="fye"${C.sort==='fye'?' selected':''}>Sort: year end</option></select>
        <span class="grow"></span><button class="btn" data-act="cvAdd">Add client</button></div>
        <div class="cvbar" style="margin-top:8px"><button class="btn sm ghost" data-act="cvImportPick">Import CSV</button><button class="btn sm ghost" data-act="cvFromTs" title="Add the customer names used on timesheets that are not in this list">Add from timesheet customers</button>
          <button class="btn sm ghost" data-act="cvExport">Download CSV</button><button class="btn sm ghost" data-act="cvPrint">Preview and print</button><span class="grow"></span><span class="note">${list.length} of ${all.length} shown</span></div>
        ${C.err?`<div class="banner" role="alert" style="border-left-color:var(--bad);background:var(--bad-soft);margin-top:8px">${esc(C.err)}</div>`:''}
        ${C.imp?importBox():''}
        <div class="tbl" style="margin-top:8px"><table class="cvt" style="min-width:980px"><thead><tr><th>Client</th><th>Registration / TIN</th><th>VAT</th><th>Contact</th><th>Year end</th><th>Looked after by</th><th>Status</th><th></th></tr></thead><tbody>
        ${rows||`<tr><td colspan="8" class="note">${all.length?'No client matches the search and filters.':'No clients yet. Add one, import a CSV file, or add the timesheet customers.'}</td></tr>`}</tbody></table></div>
        <div class="cvpg"><button class="btn sm ghost" data-act="cvPg" data-d="-1" ${C.page<=0?'disabled':''}>‹ Previous</button><span>Page ${C.page+1} of ${pages}</span><button class="btn sm ghost" data-act="cvPg" data-d="1" ${C.page>=pages-1?'disabled':''}>Next ›</button></div></div></div>`;
  }
  function importBox(){
    const I=C.imp;
    return `<div class="banner" style="margin-top:8px"><b>Import from ${esc(I.file)}.</b> ${I.rows.length} client${I.rows.length===1?'':'s'} found${I.dups?', '+I.dups+' already in the list (skipped)':''}${I.bad?', '+I.bad+' row'+(I.bad===1?'':'s')+' without a name (skipped)':''}.
      <div style="margin-top:6px"><button class="btn sm" data-act="cvImportGo" ${I.rows.length?'':'disabled'}>Add ${I.rows.length} client${I.rows.length===1?'':'s'}</button> <button class="btn sm ghost" data-act="cvImportNo">Cancel</button></div>
      <div class="note" style="margin-top:4px">Columns read (any order): Name, Type, Registration number, TIN, VAT number, Contact, E-mail, Phone, Address, Financial year end (month), Looked after by, Status, Notes. A VAT number marks the client as VAT registered.</div></div>`;
  }
  const HEAD={name:/^(client )?name$|^client$|^customer/i,kind:/^(entity )?type|^kind/i,reg_no:/reg(istration)?\b|^reg/i,tin:/^tin|tax (id|number)/i,vat_no:/vat/i,contact:/contact/i,email:/e-?mail/i,phone:/phone|tel|mobile|cell/i,address:/address/i,fye_month:/year ?end|fye|financial/i,assigned:/looked|assigned|accountant|manager|responsible/i,status:/^status/i,notes:/note|comment/i};
  function importRows(text,fname){
    const rows=parseCSV(text);if(rows.length<2)throw new Error('The file has no data rows. The first row must be the column names.');
    const head=rows[0].map(h=>h.trim()),col={};
    Object.keys(HEAD).forEach(k=>{const i=head.findIndex(h=>HEAD[k].test(h));if(i>=0)col[k]=i});
    if(col.name==null)throw new Error('No “Name” column found in the first row.');
    const out=[],names=new Set(C.clients.map(c=>c.name.toLowerCase())),regs=new Set(C.clients.filter(c=>c.reg_no).map(c=>c.reg_no.toLowerCase()));let dups=0,bad=0;
    rows.slice(1,3001).forEach(r=>{
      const g=k=>col[k]==null?'':(r[col[k]]||'').trim(),name=g('name');if(!name){bad++;return}
      const reg=g('reg_no');if(names.has(name.toLowerCase())||(reg&&regs.has(reg.toLowerCase()))){dups++;return}
      names.add(name.toLowerCase());if(reg)regs.add(reg.toLowerCase());
      const kindRaw=g('kind').toLowerCase(),kind=KINDS.find(k=>k.toLowerCase()===kindRaw)||(/cc\b|close/.test(kindRaw)?'Close corporation':/pty|private/.test(kindRaw)?'Private company':/trust/.test(kindRaw)?'Trust':'Other');
      const fy=g('fye_month'),fm=/^\d+$/.test(fy)?+fy:(MN.findIndex(m=>m.toLowerCase().startsWith(fy.toLowerCase().slice(0,3)))+1)||null;
      const vat=g('vat_no');
      out.push(clean({name,kind,reg_no:reg,tin:g('tin'),vat_registered:!!vat,vat_no:vat,vat_ptype:vat?'e':'',contact:g('contact'),email:g('email'),phone:g('phone'),address:g('address'),fye_month:fm,assigned:g('assigned'),status:/inactive/i.test(g('status'))?'Inactive':'Active',notes:g('notes')}));
    });
    return {file:fname,rows:out,dups,bad};
  }
  const impIn=document.createElement('input');impIn.type='file';impIn.accept='.csv,.txt,text/csv';impIn.hidden=true;document.body.appendChild(impIn);
  impIn.addEventListener('change',async()=>{const f=impIn.files&&impIn.files[0];impIn.value='';if(!f)return;
    try{await loadAll();C.imp=importRows(await f.text(),f.name);render()}catch(e){toast(e.message||'That file could not be read.')}});

  /* ---------- VAT LIST page ---------- */
  function periodsFor(){const cur=curYM(),a=[];for(let i=-18;i<=3;i++)a.push(ymAdd(cur,i));return a.reverse()}
  function vRows(period){
    return C.clients.filter(c=>c.vat_registered&&c.status==='Active'&&c.vat_ptype&&pmonths(c.vat_ptype).includes(+period.slice(5))).map(c=>{
      const r=C.vat.find(v=>v.client_id===c.id&&v.period===period)||{client_id:c.id,period,status:'Not started',output_vat:0,input_vat:0,submitted_on:null,reference:'',notes:'',prepared_by:'',virtual:true};
      return {c,r,due:dueDate(period)};
    });
  }
  const overdueRow=(x)=>x.due<todayISO()&&!DONE.includes(x.r.status);
  function vVat(){
    loadAll();
    if(!C.clients)return `<div class="panel"><p class="note">Loading…</p></div>`;
    if(!C.period)C.period=ymAdd(curYM(),-1);
    const hero=window.VIRTUOSO_UI&&VIRTUOSO_UI.hero?VIRTUOSO_UI.hero({title:'VAT list',sub:'Which clients owe a VAT return for a period, where each one stands, and what is overdue.',icon:'form',gold:4}):'<h2>VAT list</h2>';
    const noPer=C.clients.filter(c=>c.vat_registered&&c.status==='Active'&&!c.vat_ptype).length;
    const tabs=`<div class="cvtabs" role="tablist"><button role="tab" aria-selected="${C.vtab==='period'}" data-act="cvVTab" data-v="period">By period</button><button role="tab" aria-selected="${C.vtab==='overdue'}" data-act="cvVTab" data-v="overdue">Overdue</button></div>`;
    const rule=`<div class="note" style="margin-top:6px">Due date rule used here: day <b>${C.settings.dueDay}</b> of the month <b>${C.settings.dueMonths}</b> month${C.settings.dueMonths===1?'':'s'} after the period ends. <b>This is a placeholder, confirm the real deadline with NamRA.</b>${isAdm()?' <button class="btn sm ghost" data-act="cvRule">Change</button>':''}</div>`;
    let body='';
    if(C.vtab==='overdue'){
      const list=[];C.clients.filter(c=>c.vat_registered&&c.status==='Active'&&c.vat_ptype).forEach(c=>{for(let i=1;i<=24;i++){const p=ymAdd(curYM(),-i);if(p<trackFrom())break;if(!pmonths(c.vat_ptype).includes(+p.slice(5)))continue;
        const x=vRows(p).find(y=>y.c.id===c.id);if(x&&overdueRow(x))list.push(x)}});
      list.sort((a,b)=>a.due<b.due?-1:1);
      body=`<div class="tbl"><table class="cvt" style="min-width:760px"><thead><tr><th>Client</th><th>Period ended</th><th>Was due</th><th>Days late</th><th>Status</th><th>Looked after by</th><th></th></tr></thead><tbody>
        ${list.map(x=>{const days=Math.round((new Date(todayISO())-new Date(x.due))/86400000);return `<tr class="od"><td><b>${esc(x.c.name)}</b><div class="sub">${esc(x.c.vat_no||'')}</div></td><td>${monthsOf(x.r.period)}</td><td>${fmtD(x.due)}</td><td>${days}</td><td>${esc(x.r.status)}</td><td>${esc(x.c.assigned||'')}</td><td><button class="btn sm" data-act="cvVEdit" data-id="${esc(x.c.id)}" data-p="${x.r.period}">Update</button></td></tr>`}).join('')||'<tr><td colspan="7" class="note">Nothing is overdue in the last 12 periods.</td></tr>'}</tbody></table></div><p class="note">Looks at periods from <b>${monthsOf(trackFrom())}</b> up to last month, for every active VAT-registered client with a VAT period set.${isAdm()?' The start month can be changed under “Change” in the due date rule.':''}</p>`;
    }else{
      const all=vRows(C.period),q=C.vq.trim().toLowerCase();
      const rows=all.filter(x=>(!C.vs||x.r.status===C.vs)&&(!q||[x.c.name,x.c.vat_no,x.c.assigned,x.r.reference].some(v=>String(v||'').toLowerCase().includes(q))));
      const sub=all.filter(x=>DONE.includes(x.r.status)),od=all.filter(overdueRow),pay=r2(sub.reduce((s,x)=>s+Math.max(0,net(x.r)),0)),ref=r2(sub.reduce((s,x)=>s+Math.min(0,net(x.r)),0));
      const tile=(v,l,c)=>`<div class="tile"><b${c?` style="color:${c}"`:''}>${v}</b><span>${l}</span></div>`;
      const pages=Math.max(1,Math.ceil(rows.length/PER));if(C.vpage>=pages)C.vpage=pages-1;
      body=`<div class="tiles">${tile(all.length,'Returns due for '+monthsOf(C.period))}${tile(sub.length,'Submitted')}${tile(all.length-sub.length,'Still to do')}${tile(od.length,'Overdue',od.length?'var(--bad)':'')}${tile(money(pay),'VAT to pay (submitted)')}${tile(money(-ref),'VAT refunds (submitted)')}</div>
        <div class="cvbar"><label>Period ending <select id="cvPer" aria-label="VAT period">${periodsFor().map(p=>`<option value="${p}"${p===C.period?' selected':''}>${monthsOf(p)}</option>`).join('')}</select></label>
          <input type="search" id="cvVQ" placeholder="Search client, VAT number, reference…" value="${esc(C.vq)}" aria-label="Search">
          <select id="cvVS" aria-label="Status"><option value="">Any status</option>${VSTAT.map(s=>`<option${C.vs===s?' selected':''}>${esc(s)}</option>`).join('')}</select><span class="grow"></span>
          <button class="btn sm ghost" data-act="cvVExport">Download CSV</button><button class="btn sm ghost" data-act="cvVPrint">Preview and print</button></div>
        <div class="note">Due: <b>${fmtD(dueDate(C.period))}</b> (placeholder rule). Showing active VAT-registered clients whose VAT period ends in ${MN[+C.period.slice(5)-1]}.</div>
        <div class="tbl"><table class="cvt" style="min-width:1040px"><thead><tr><th>Client</th><th>VAT number</th><th>Status</th><th class="n">Output VAT</th><th class="n">Input VAT</th><th class="n">Net</th><th>Submitted</th><th>Reference</th><th>Looked after by</th><th></th></tr></thead><tbody>
        ${rows.slice(C.vpage*PER,C.vpage*PER+PER).map(x=>{const n=net(x.r),has=!x.r.virtual||x.r.output_vat||x.r.input_vat;return `<tr class="${overdueRow(x)?'od':''}"><td><b>${esc(x.c.name)}</b>${overdueRow(x)?'<div class="sub" style="color:var(--bad)">Overdue since '+fmtD(x.due)+'</div>':''}</td><td>${esc(x.c.vat_no||'')}</td>
          <td><select data-cvst="${esc(x.c.id)}" aria-label="Status for ${esc(x.c.name)}">${VSTAT.map(s=>`<option${x.r.status===s?' selected':''}>${esc(s)}</option>`).join('')}</select></td>
          <td class="n">${has?num(x.r.output_vat):''}</td><td class="n">${has?num(x.r.input_vat):''}</td><td class="n">${has?`${num(Math.abs(n))} <span class="sub">${n>0?'to pay':n<0?'refund':''}</span>`:''}</td><td>${fmtD(x.r.submitted_on)}</td><td>${esc(x.r.reference||'')}</td><td>${esc(x.c.assigned||'')}</td>
          <td style="white-space:nowrap"><button class="btn sm" data-act="cvVEdit" data-id="${esc(x.c.id)}" data-p="${C.period}">Edit</button><button class="btn sm ghost" data-act="cvVHist" data-id="${esc(x.c.id)}">History</button></td></tr>`}).join('')||`<tr><td colspan="10" class="note">${all.length?'No return matches the search and filter.':'No VAT-registered client has a VAT period ending in '+MN[+C.period.slice(5)-1]+'. Register clients for VAT in the Client list.'}</td></tr>`}</tbody></table></div>
        <div class="cvpg"><button class="btn sm ghost" data-act="cvVPg" data-d="-1" ${C.vpage<=0?'disabled':''}>‹ Previous</button><span>Page ${C.vpage+1} of ${pages}</span><button class="btn sm ghost" data-act="cvVPg" data-d="1" ${C.vpage>=pages-1?'disabled':''}>Next ›</button></div>`;
    }
    return `${hero}<div class="cvw"><div class="panel">${tabs}${rule}${noPer?`<div class="banner" style="margin-top:8px">${noPer} VAT-registered client${noPer===1?' has':'s have'} no VAT period set, so ${noPer===1?'it does':'they do'} not appear here. Set it in the Client list.</div>`:''}
      ${C.err?`<div class="banner" role="alert" style="border-left-color:var(--bad);background:var(--bad-soft);margin-top:8px">${esc(C.err)}</div>`:''}<div style="margin-top:10px;display:grid;gap:10px">${body}</div></div></div>`;
  }
  const num=n=>r2(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});

  function vatForm(cid,period){
    const c=C.clients.find(x=>x.id===cid);if(!c)return;
    const r=Object.assign({client_id:cid,period,status:'Not started',output_vat:0,input_vat:0,submitted_on:'',reference:'',notes:'',prepared_by:me()?me().name:''},C.vat.find(v=>v.client_id===cid&&v.period===period)||{});
    modal(`<h3>VAT return – ${esc(c.name)}</h3><p class="note" style="margin:0 0 10px">${esc(c.vat_no||'No VAT number')} · period ending ${monthsOf(period)} · due ${fmtD(dueDate(period))}</p><div class="g">
      <label>Status<select id="cvvSt">${opt(VSTAT,r.status)}</select></label>
      <label>Date submitted<input id="cvvSd" type="date" value="${esc(r.submitted_on||'')}" max="${todayISO()}"></label>
      <label>Output VAT (N$)<input id="cvvOut" type="number" step="0.01" value="${r.output_vat||''}"></label>
      <label>Input VAT (N$)<input id="cvvIn" type="number" step="0.01" value="${r.input_vat||''}"></label>
      <label class="full">Net: <b id="cvvNet"></b></label>
      <label>Reference / proof of submission<input id="cvvRef" maxlength="60" value="${esc(r.reference||'')}"></label>
      <label>Prepared by<input id="cvvBy" maxlength="80" value="${esc(r.prepared_by||'')}"></label>
      <label class="full">Notes<textarea id="cvvNo" rows="2" maxlength="500">${esc(r.notes||'')}</textarea></label></div>
      <div class="err" id="cvvErr" role="alert"></div><div class="row"><button class="btn ghost" id="cvvNoB" type="button">Cancel</button><button class="btn" id="cvvGo" type="button">Save</button></div>`,(w,close)=>{
      const $=s=>w.querySelector(s),calc=()=>{const n=r2((+$('#cvvOut').value||0)-(+$('#cvvIn').value||0));$('#cvvNet').textContent=money(Math.abs(n))+(n>0?' to pay':n<0?' refund':'')};
      $('#cvvOut').oninput=calc;$('#cvvIn').oninput=calc;calc();$('#cvvNoB').onclick=close;
      $('#cvvSt').onchange=()=>{if(DONE.includes($('#cvvSt').value)&&!$('#cvvSd').value)$('#cvvSd').value=todayISO()};
      $('#cvvGo').onclick=async()=>{
        const st=$('#cvvSt').value,sd=$('#cvvSd').value;
        if(DONE.includes(st)&&!sd)return $('#cvvErr').textContent='Enter the date it was submitted.';
        $('#cvvGo').disabled=true;
        try{await saveVat({client_id:cid,period,status:st,submitted_on:DONE.includes(st)?sd:(sd||null),output_vat:$('#cvvOut').value,input_vat:$('#cvvIn').value,reference:$('#cvvRef').value,prepared_by:$('#cvvBy').value,notes:$('#cvvNo').value});close();toast('VAT return saved');render()}
        catch(e){$('#cvvGo').disabled=false;$('#cvvErr').textContent='Could not save: '+((e&&e.message)||'error')}
      };
    });
  }
  function history(cid){
    const c=C.clients.find(x=>x.id===cid);if(!c)return;
    const per=[];for(let i=0;i<14;i++){const p=ymAdd(curYM(),-i);if(c.vat_ptype&&pmonths(c.vat_ptype).includes(+p.slice(5)))per.push(p)}
    modal(`<h3>VAT history – ${esc(c.name)}</h3><p class="note" style="margin:0 0 8px">${esc(c.vat_no||'')} · ${esc(c.vat_ptype?PTYPES[c.vat_ptype][0]:'no VAT period set')}</p>
      <div class="tbl"><table class="cvt"><thead><tr><th>Period ended</th><th>Due</th><th>Status</th><th class="n">Net</th><th>Submitted</th></tr></thead><tbody>${per.map(p=>{const x=vRows(p).find(y=>y.c.id===cid);if(!x)return '';const n=net(x.r);return `<tr class="${overdueRow(x)?'od':''}"><td>${monthsOf(p)}</td><td>${fmtD(x.due)}</td><td>${esc(x.r.status)}</td><td class="n">${x.r.virtual&&!n?'':num(Math.abs(n))+(n>0?' pay':n<0?' refund':'')}</td><td>${fmtD(x.r.submitted_on)}</td></tr>`}).join('')||'<tr><td colspan="5" class="note">No VAT periods for this client yet.</td></tr>'}</tbody></table></div>
      <div class="row"><button class="btn" id="cvhX" type="button">Close</button></div>`,(w,close)=>{w.querySelector('#cvhX').onclick=close});
  }

  /* ---------- actions ---------- */
  document.addEventListener('click',async e=>{
    const b=e.target.closest&&e.target.closest('[data-act^="cv"]');if(!b)return;
    const a=b.dataset.act,id=b.dataset.id;e.stopImmediatePropagation();
    try{
      if(a==='cvAdd')return clientForm(null);
      if(a==='cvEdit')return clientForm(id);
      if(a==='cvDel'){const c=C.clients.find(x=>x.id===id);if(!c||!isAdm())return;
        if(!confirm('Delete '+c.name+' from the client list? Its VAT return records are deleted too. This cannot be undone. (Use Edit and set the status to Inactive to keep the history.)'))return;
        await delClient(id);toast('Client deleted');return render()}
      if(a==='cvPg'){C.page=Math.max(0,C.page+(+b.dataset.d||0));return render()}
      if(a==='cvExport'){const L=filtered();return dl('client-list.csv',[['Name','Type','Registration number','TIN','VAT number','VAT registered','VAT period','Contact','E-mail','Phone','Address','Financial year end','Looked after by','Status','Notes']].concat(L.map(c=>[c.name,c.kind,c.reg_no,c.tin,c.vat_no,c.vat_registered?'Yes':'No',c.vat_ptype?PTYPES[c.vat_ptype][0]:'',c.contact,c.email,c.phone,c.address,c.fye_month?MN[c.fye_month-1]:'',c.assigned,c.status,c.notes])))}
      if(a==='cvPrint'){const L=filtered();return preview('Client list',`<!doctype html><html><head><meta charset="utf-8"><title>Client list</title><style>${docCSS}</style></head><body><h1>${esc(hdr())} – Client list</h1><p class="s">${L.length} client${L.length===1?'':'s'} · printed ${fmtD(todayISO())}</p><table><thead><tr><th>Client</th><th>Type</th><th>Reg. no.</th><th>TIN</th><th>VAT no.</th><th>Contact</th><th>Phone</th><th>E-mail</th><th>Year end</th><th>Looked after by</th><th>Status</th></tr></thead><tbody>${L.map(c=>`<tr><td>${esc(c.name)}</td><td>${esc(c.kind)}</td><td>${esc(c.reg_no)}</td><td>${esc(c.tin)}</td><td>${esc(c.vat_no)}</td><td>${esc(c.contact)}</td><td>${esc(c.phone)}</td><td>${esc(c.email)}</td><td>${c.fye_month?MN[c.fye_month-1]:''}</td><td>${esc(c.assigned)}</td><td>${esc(c.status)}</td></tr>`).join('')}</tbody></table></body></html>`)}
      if(a==='cvImportPick')return impIn.click();
      if(a==='cvImportNo'){C.imp=null;return render()}
      if(a==='cvImportGo'){const rows=(C.imp&&C.imp.rows)||[];let n=0;for(const r of rows){try{await saveClient(Object.assign({},r,{id:null}));n++}catch(x){toast('Stopped after '+n+': '+x.message);break}}C.imp=null;toast(n+' client'+(n===1?'':'s')+' added');return render()}
      if(a==='cvFromTs'){const have=new Set(C.clients.map(c=>c.name.toLowerCase())),tsNames=(window.VIRTUOSO_CUSTOMERS||[]).concat((state.clients||[]).map(c=>c.name)),miss=[...new Set(tsNames)].filter(n=>n&&!have.has(n.toLowerCase()));
        if(!miss.length)return toast('Every timesheet customer is already in the list.');
        if(!confirm('Add '+miss.length+' customer name'+(miss.length===1?'':'s')+' from the timesheets to the client list? You can fill in the numbers afterwards.'))return;
        let n=0;for(const name of miss){try{await saveClient({id:null,name,kind:'Other',status:'Active',assigned:''});n++}catch(x){toast('Stopped after '+n+': '+x.message);break}}toast(n+' added');return render()}
      if(a==='cvVTab'){C.vtab=b.dataset.v;return render()}
      if(a==='cvVPg'){C.vpage=Math.max(0,C.vpage+(+b.dataset.d||0));return render()}
      if(a==='cvVEdit')return vatForm(id,b.dataset.p||C.period);
      if(a==='cvVHist')return history(id);
      if(a==='cvRule'){if(!isAdm())return;return modal(`<h3>Due date rule</h3><p class="note" style="margin:0 0 10px">A placeholder used to work out due dates and overdue returns. Confirm the real deadline with NamRA, then set it here.</p><div class="g"><label>Day of the month<input id="cvrD" type="number" min="1" max="31" value="${C.settings.dueDay}"></label><label>Months after the period ends<input id="cvrM" type="number" min="0" max="3" value="${C.settings.dueMonths}"></label><label class="full">Count overdue returns from this period (so old periods are not all shown late)<input id="cvrT" type="month" value="${trackFrom()}"></label></div><div class="row"><button class="btn ghost" id="cvrNo" type="button">Cancel</button><button class="btn" id="cvrGo" type="button">Save</button></div>`,(w,close)=>{
        w.querySelector('#cvrNo').onclick=close;w.querySelector('#cvrGo').onclick=async()=>{C.settings={dueDay:Math.max(1,Math.min(31,+w.querySelector('#cvrD').value||25)),dueMonths:Math.max(0,Math.min(3,+w.querySelector('#cvrM').value||0)),trackFrom:/^\d{4}-\d{2}$/.test(w.querySelector('#cvrT').value)?w.querySelector('#cvrT').value:''};try{await saveSettings();close();toast('Due date rule saved');render()}catch(x){toast('Could not save: '+x.message)}}})}
      if(a==='cvVExport'){const all=vRows(C.period);return dl('vat-list-'+C.period+'.csv',[['Client','VAT number','Period ending','Due','Status','Output VAT','Input VAT','Net (positive = pay)','Submitted','Reference','Looked after by','Notes']].concat(all.map(x=>[x.c.name,x.c.vat_no,C.period,x.due,x.r.status,x.r.output_vat,x.r.input_vat,net(x.r),x.r.submitted_on||'',x.r.reference,x.c.assigned,x.r.notes])))}
      if(a==='cvVPrint'){const all=vRows(C.period);return preview('VAT list '+C.period,`<!doctype html><html><head><meta charset="utf-8"><title>VAT list</title><style>${docCSS}.od td{background:#fff3f2}</style></head><body><h1>${esc(hdr())} – VAT list, period ending ${monthsOf(C.period)}</h1><p class="s">Due ${fmtD(dueDate(C.period))} (placeholder rule) · printed ${fmtD(todayISO())}</p><table><thead><tr><th>Client</th><th>VAT no.</th><th>Status</th><th class="n">Output VAT</th><th class="n">Input VAT</th><th class="n">Net</th><th>Submitted</th><th>Reference</th><th>Looked after by</th></tr></thead><tbody>${all.map(x=>{const n=net(x.r);return `<tr class="${overdueRow(x)?'od':''}"><td>${esc(x.c.name)}</td><td>${esc(x.c.vat_no)}</td><td>${esc(x.r.status)}</td><td class="n">${num(x.r.output_vat)}</td><td class="n">${num(x.r.input_vat)}</td><td class="n">${num(Math.abs(n))} ${n>0?'pay':n<0?'refund':''}</td><td>${fmtD(x.r.submitted_on)}</td><td>${esc(x.r.reference)}</td><td>${esc(x.c.assigned)}</td></tr>`}).join('')}</tbody></table></body></html>`)}
    }catch(x){toast((x&&x.message)||'Something went wrong')}
  },true);
  document.addEventListener('input',e=>{
    const t=e.target;if(!t)return;
    if(t.id==='cvQ'||t.id==='cvVQ'){e.stopImmediatePropagation();const k=t.id==='cvQ'?'q':'vq',pos=t.selectionStart;C[k]=t.value;C.page=0;C.vpage=0;render();const n=document.getElementById(t.id);if(n){n.focus();try{n.setSelectionRange(pos,pos)}catch(x){}}}
  },true);
  document.addEventListener('change',async e=>{
    const t=e.target;if(!t)return;
    const map={cvFk:'fk',cvFs:'fs',cvFv:'fv',cvSort:'sort',cvVS:'vs'};
    if(map[t.id]){e.stopImmediatePropagation();C[map[t.id]]=t.value;C.page=0;C.vpage=0;return render()}
    if(t.id==='cvPer'){e.stopImmediatePropagation();C.period=t.value;C.vpage=0;return render()}
    if(t.dataset&&t.dataset.cvst){e.stopImmediatePropagation();
      const cid=t.dataset.cvst,cur=C.vat.find(v=>v.client_id===cid&&v.period===C.period)||{};
      const st=t.value,sd=DONE.includes(st)?(cur.submitted_on||todayISO()):(cur.submitted_on||null);
      try{await saveVat({client_id:cid,period:C.period,status:st,submitted_on:sd,output_vat:cur.output_vat||0,input_vat:cur.input_vat||0,reference:cur.reference||'',notes:cur.notes||'',prepared_by:cur.prepared_by||(me()?me().name:'')});toast('Status: '+st)}catch(x){toast('Could not save: '+x.message)}
      render()}
  },true);

  VIEWS.clientlist=vClients;VIEWS.vatlist=vVat;
  if(typeof ICON!=='undefined'){ICON.clientlist='<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0"/><path d="M16 4.500a3.500 3.500 0 0 1 0 7M19 20a6 6 0 0 0-3-5.200"/>';ICON.vatlist='<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13l6 5M9 18l.01 0M15 13l.01 0"/>'}
  [NAV.adm,NAV.emp].forEach(nav=>{if(nav&&!nav.some(g=>g[0]==='Clients')){const i=Math.min(1,nav.length);nav.splice(i,0,['Clients',[['clientlist','Client list'],['vatlist','VAT list']]])}});
  window.VIRTUOSO_CV={_forceLive(client){LIVE=true;window.VIRTUOSO=window.VIRTUOSO||{};window.VIRTUOSO.client=client;C.clients=null;C.vat=null},_state:()=>C};
})();
