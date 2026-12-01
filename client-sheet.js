/* CLIENT SPREADSHEET: a tab on the Client list page that shows the firm's own client spreadsheet, same columns, rows and cell colours,
   every cell editable, one tab per sheet along the bottom. An administrator imports the Excel file (read in the browser; visible sheets only). No client data is in this code.
   Password columns are never read or stored. Table `client_sheet` (migrations 0043, 0044) or memory in ?demo. Action prefix `xs`. */
(function(){
  'use strict';
  const cfg=window.VIRTUOSO||{};
  const LIVE=!!(cfg.supabaseUrl&&cfg.anonKey)&&!/[?&]demo\b/.test(location.search);
  const sb=()=>window.VIRTUOSO&&window.VIRTUOSO.client;
  const isAdm=()=>state.user&&state.user.type==='admin';
  const X={tab:'sheet',rows:null,loading:false,err:'',q:'',uid:null,busy:false,sheet:null,old:false,view:'clients'};
  const TC='tc:',codes=()=>X.view==='codes',label=n=>n.startsWith(TC)?n.slice(3):(n||OLD);
  const OLD='Earlier client list';
  setInterval(()=>{const u=state.user?state.user.id:null;if(u!==X.uid){X.uid=u;X.rows=null;X.err='';X.sheet=null}},700);
  const colNo=l=>[...l].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
  const colL=n=>{let s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26)}return s};
  const sn=r=>r.sheet||'';
  function sheets(){const m=new Map();X.rows.forEach(r=>{if(!sn(r).startsWith('afs:')&&sn(r).startsWith(TC)===codes()&&!m.has(sn(r)))m.set(sn(r),r.sheet_order??100)});return [...m].sort((a,b)=>a[1]-b[1]).map(x=>x[0])}
  const cur=()=>{const l=sheets();return l.includes(X.sheet)?X.sheet:(l.length?l[0]:null)};
  const mine=()=>{const c=cur();return X.rows.filter(r=>sn(r)===c)};
  const head=p=>(mine().find(r=>r.pos===p)||{cells:{},fills:{}});
  const data=()=>mine().filter(r=>r.pos>0).sort((a,b)=>a.pos-b.pos);
  const columns=()=>{let m=0;mine().forEach(r=>Object.keys(r.cells).concat(Object.keys(r.fills||{})).forEach(k=>m=Math.max(m,colNo(k))));return Array.from({length:m},(_,i)=>colL(i+1))};
  const locked=c=>/password/i.test(head(0).cells[c]||'');
  const safeFill=f=>/^#[0-9a-f]{6}$/i.test(f||'')?f:'';
  const ink=f=>{const n=parseInt(f.slice(1),16);return ((n>>16)*.299+((n>>8)&255)*.587+(n&255)*.114)>140?'#111':'#fff'};
  const css=f=>{f=safeFill(f);return f?` style="background:${f};color:${ink(f)}"`:''};

  async function fetchAll(cols){const all=[];for(let i=0;;i+=500){const r=await sb().from('client_sheet').select(cols).order('id').range(i,i+499);if(r.error)throw r.error;all.push(...r.data);if(r.data.length<500)return all}}
  async function load(){
    if(X.loading||X.rows||X.err)return;X.loading=true;
    try{
      if(!LIVE){state.clientSheet=state.clientSheet||[];X.rows=state.clientSheet}
      else if(sb()){let r;try{r=await fetchAll('id,pos,cells,fills,sheet,sheet_order');X.old=false}
        catch(e){if(!/sheet/.test(e.message||'')||!/column/i.test(e.message||''))throw e;r=await fetchAll('id,pos,cells,fills');X.old=true}
        X.rows=r}
    }catch(e){X.err=/client_sheet|schema cache|does not exist/i.test(e.message||'')?'The client spreadsheet needs database migration 0043. Run it in the Supabase SQL editor, then reload.':'Could not load: '+(e.message||'error')}
    X.loading=false;if(X.rows||X.err)render();
  }

  /* ---------- Excel import ---------- */
  const loadEx=()=>new Promise((ok,bad)=>{if(window.ExcelJS)return ok(window.ExcelJS);const s=document.createElement('script');s.src='vendor/exceljs/exceljs.min.js';s.onload=()=>ok(window.ExcelJS);s.onerror=()=>bad(new Error('Could not load the Excel reader'));document.head.appendChild(s)});
  const THEME=['FFFFFF','000000','EEECE1','1F497D','4F81BD','C0504D','9BBB59','8064A2','4BACC6','F79646'];
  function fillOf(c){const f=c.fill;if(!f||f.type!=='pattern'||f.pattern!=='solid'||!f.fgColor)return '';const k=f.fgColor;
    let h=k.argb?k.argb.slice(-6):THEME[k.theme];if(!h)return '';
    if(k.tint){const t=k.tint;h=[0,2,4].map(i=>{let v=parseInt(h.substr(i,2),16);v=Math.round(t<0?v*(1+t):v+(255-v)*t);return v.toString(16).padStart(2,'0')}).join('')}
    h='#'+h.toLowerCase();return h==='#ffffff'?'':safeFill(h)}
  function textOf(v,fmt,blank){
    if(v==null)return '';
    if(v instanceof Date){const d=v.getUTCDate(),m=v.getUTCMonth(),y=v.getUTCFullYear(),M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m];
      return /mmm/i.test(fmt||'')?(/d/i.test(fmt)?d+'-':'')+M+(/y/i.test(fmt)?'-'+String(y).slice(2):''):String(d).padStart(2,'0')+'/'+String(m+1).padStart(2,'0')+'/'+y}
    if(typeof v==='object'){if(v.richText)return v.richText.map(t=>t.text).join('');if('result'in v||'formula'in v||'sharedFormula'in v)return v.result===undefined?(blank?'':'0'):textOf(v.result,fmt);/* the reader drops a saved result of 0 */if('text'in v)return textOf(v.text,fmt);if(v.error)return v.error;return ''}
    return String(v);
  }
  const SECRET=/pass ?word\s*[:=\-]|\b(pwd?|pin)\s*[:=]|pass ?word\s+is\b/i;
  function readSheet(ws,order){
    let hr=0;for(let i=1;i<=10&&!hr;i++)ws.getRow(i).eachCell((c,n)=>{if(n<=3&&/^client$/i.test(textOf(c.value).trim()))hr=i});
    if(!hr)return null;
    const pw=new Set();for(let i=1;i<=hr;i++)ws.getRow(i).eachCell((c,n)=>{if(/pass ?word/i.test(textOf(c.value)))pw.add(n)});
    if(/planning|client list/i.test(ws.name)&&!pw.size)throw new Error('Expected a password column heading on "'+ws.name+'". Nothing was imported.');
    const raw=[];let last=0,width=0;
    ws.eachRow({includeEmpty:true},(row,i)=>{const cells={},fills={};
      row.eachCell({includeEmpty:true},(c,n)=>{if(n>200)return;const k=colL(n),f=fillOf(c);if(f)fills[k]=f;
        if(pw.has(n)&&i>hr)return;if(c.isMerged&&c.master.address!==c.address)return;
        if(c.isMerged&&pw.has(Number(c.master.col))&&i>hr)return;
        let t=textOf(c.value,c.numFmt).slice(0,2000);if(i>hr&&SECRET.test(t))t='Not stored (password)';
        if(t!==''){cells[k]=t;width=Math.max(width,n)}});
      raw[i]={cells,fills};if(Object.keys(cells).length)last=i});
    const trim=r=>{r=r||{cells:{},fills:{}};Object.keys(r.fills).forEach(k=>{if(colNo(k)>width)delete r.fills[k]});return r};
    const top={cells:{},fills:{}};for(let i=1;i<hr;i++){const r=trim(raw[i]);Object.assign(top.cells,r.cells);Object.assign(top.fills,r.fills)}
    const out=[{pos:-1,...top},{pos:0,...trim(raw[hr])}];
    for(let i=hr+1;i<=last;i++)out.push({pos:i-hr,...trim(raw[i])});
    return out.map(r=>({...r,sheet:ws.name.slice(0,80),sheet_order:order}));
  }
  /* Task codes workbook: every visible sheet; the heading row is the first of the top five rows with three or more filled cells (none on a notes sheet). */
  function readCodes(ws,order){
    const raw=[];let last=0,hr=0;
    ws.eachRow({includeEmpty:true},(row,i)=>{const cells={},fills={};
      row.eachCell({includeEmpty:true},(c,n)=>{if(n>50)return;const k=colL(n),f=fillOf(c);if(f)fills[k]=f;if(c.isMerged&&c.master.address!==c.address)return;
        let t=textOf(c.value,c.numFmt,true).slice(0,2000);if(SECRET.test(t))t='Not stored (password)';if(t!=='')cells[k]=t});
      raw[i]={cells,fills};if(Object.keys(cells).length){last=i;if(!hr&&i<=5&&Object.keys(cells).length>=3)hr=i}});
    if(!last)return null;
    const at=i=>raw[i]||{cells:{},fills:{}},top={cells:{},fills:{}};
    for(let i=1;i<hr;i++)Object.entries(at(i).cells).forEach(([k,v])=>{top.cells[k]=top.cells[k]?top.cells[k]+'\n'+v:v});
    const out=[{pos:-1,...top},{pos:0,...(hr?at(hr):{cells:{},fills:{}})}];
    for(let i=hr+1;i<=last;i++)out.push({pos:i-hr,...at(i)});
    return out.map(r=>({...r,sheet:(TC+ws.name).slice(0,80),sheet_order:order}));
  }
  async function readBook(buf){
    const E=await loadEx(),wb=new E.Workbook();await wb.xlsx.load(buf);
    const out=wb.worksheets.filter(w=>!w.state||w.state==='visible').map((w,i)=>codes()?readCodes(w,i+1):readSheet(w,i+1)).filter(Boolean);
    if(!out.length)throw new Error(codes()?'No filled sheet was found.':'No visible sheet with a "Client" heading was found.');
    return out;
  }
  const pick=document.createElement('input');pick.type='file';pick.accept='.xlsx';pick.id='xsFile';pick.hidden=true;document.body.appendChild(pick);
  pick.addEventListener('change',async()=>{const f=pick.files&&pick.files[0];pick.value='';if(!f||!X.rows||X.old||X.busy)return;X.busy=true;render();
    let added=0,skipped=0,first=null;
    try{const book=await readBook(await f.arrayBuffer());
      for(const rows of book){const name=rows[0].sheet;if(X.rows.some(r=>sn(r)===name)){skipped++;continue}
        if(LIVE){const got=[];
          for(let i=0;i<rows.length;i+=50){const r=await sb().from('client_sheet').insert(rows.slice(i,i+50)).select('id,pos,cells,fills,sheet,sheet_order');
            if(r.error){await sb().from('client_sheet').delete().eq('sheet',name);throw new Error(name+': '+r.error.message)}got.push(...r.data)}
          X.rows.push(...got)}
        else rows.forEach((r,i)=>X.rows.push({id:'x'+Date.now()+'-'+added+'-'+i,...r}));
        added++;first=first===null?name:first}
      if(first!==null){X.sheet=first;X.q=''}
      toast(added+' tab(s) imported'+(skipped?', '+skipped+' already there (left unchanged)':''))}
    catch(e){toast('Import failed: '+e.message)}
    X.busy=false;render()});

  /* ---------- page ---------- */
  const style=document.createElement('style');style.textContent=`.xstabs{display:flex;gap:8px;margin:12px 0}.xswrap{overflow:auto;max-height:72vh;border:1px solid #b8c0d4;background:#fff;color:#111}
.xst{border-collapse:separate;border-spacing:0;font-size:12px}.xst th,.xst td{border-right:1px solid #cbd2e1;border-bottom:1px solid #cbd2e1;padding:4px 6px;min-width:110px;max-width:260px;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere;text-align:left;background:#fff;color:#111;text-transform:none}
.xst thead{position:sticky;top:0;z-index:3}.xst thead th{background:#e8ecf5;font-weight:700}.xst .n{box-sizing:border-box;min-width:48px;width:48px;max-width:48px;white-space:nowrap!important;background:#e8ecf5;position:sticky;left:0;z-index:2;text-align:center}.xst .a{position:sticky;left:48px;z-index:2;min-width:220px;font-weight:600}
.xst td:focus{outline:2px solid #0b3bb5;outline-offset:-2px}.xsbot{display:flex;gap:2px;overflow-x:auto;background:#e8ecf5;border:1px solid #b8c0d4;border-top:0;padding:0 6px 6px}.xsbot button{border:1px solid #b8c0d4;border-top:0;border-radius:0 0 8px 8px;background:#fff;color:#111;padding:7px 14px;cursor:pointer;white-space:nowrap;font-size:12px}.xsbot button[aria-selected=true]{background:#0b3bb5;color:#fff;font-weight:700}.xsx{border:0;background:none;color:#b3261e;cursor:pointer;padding:0 0 0 4px;font-size:14px;line-height:1}.xst .lock{color:#777;background:#f0f0f0;font-style:italic}`;document.head.appendChild(style);
  function sheet(){
    load();
    if(X.err)return `<div class="panel"><div class="banner" role="alert">${esc(X.err)}</div><button class="btn sm" data-act="xsRetry">Try again</button></div>`;
    if(!X.rows)return '<div class="panel"><p class="note">Loading…</p></div>';
    if(!sheets().length&&X.old)return '<div class="panel"><p class="banner" role="alert">Run database migration 0044 in the Supabase SQL editor, then reload, to import the spreadsheet.</p></div>';
    if(!sheets().length)return `<div class="panel"><p>${isAdm()?'Drag the '+(codes()?'project and task codes':'client list')+' Excel file here, or use the button. Password columns are not read or saved.':'An administrator has not imported this spreadsheet yet.'}</p>${isAdm()?`<button class="btn" data-act="xsImport" ${X.busy?'disabled':''}>${X.busy?'Importing…':'Import Excel file'}</button>`:''}</div>`;
    const list=sheets(),on=cur();
    const bottom=`<div class="xsbot" role="tablist" aria-label="Sheets">${list.map(n=>`<button role="tab" aria-selected="${n===on}" data-act="xsSheet" data-v="${esc(n)}">${esc(label(n))}</button>`).join('')}</div>`;
    const imp=!isAdm()?'':X.old?'<p class="banner" role="alert">To add the other tabs, run database migration 0044 in the Supabase SQL editor, then reload.</p>':!codes()&&list.every(n=>!n)?'<p class="note">Import an Excel file to add its tabs. Password columns are not read or saved. The sheet below is kept.</p>':'';
    const cols=columns(),h=head(0),t=head(-1),q=X.q.toLowerCase();
    const cell=(r,c,i)=>locked(c)?`<td class="lock">Not stored</td>`:`<td class="${i?'':'a'}" contenteditable="plaintext-only" spellcheck="false" data-id="${esc(r.id)}" data-col="${c}" aria-label="${esc((h.cells[c]||c)+', row '+r.pos)}"${css(r.fills&&r.fills[c])}>${esc(r.cells[c]||'')}</td>`;
    const body=data().map(r=>`<tr${q&&!Object.values(r.cells).join(' ').toLowerCase().includes(q)?' hidden':''}><th class="n">${r.pos}${isAdm()?`<button class="xsx" data-act="xsDel" data-id="${esc(r.id)}" aria-label="Delete row ${r.pos}">×</button>`:''}</th>${cols.map((c,i)=>cell(r,c,i)).join('')}</tr>`).join('');
    return imp+`<div class="panel"><div class="cvbar"><input type="search" id="xsQ" placeholder="Search every column…" value="${esc(X.q)}" aria-label="Search the spreadsheet"><span class="grow"></span>${isAdm()&&!X.old?`<button class="btn sm ghost" data-act="xsImport" ${X.busy?'disabled':''}>${X.busy?'Importing…':'Import tabs from Excel'}</button>`:''}<button class="btn" data-act="xsAdd">Add row</button><button class="btn sm ghost" data-act="xsCsv">Download CSV</button></div>
      <p class="note">Click any cell and type. A change is saved when you leave the cell.</p>
      <div class="xswrap" id="xsWrap"><table class="xst"><thead><tr><th class="n"></th>${cols.map((c,i)=>`<th class="${i?'':'a'}"${css(t.fills&&t.fills[c])}>${esc(t.cells[c]||'')}</th>`).join('')}</tr><tr><th class="n">#</th>${cols.map((c,i)=>`<th class="${i?'':'a'}"${css(h.fills&&h.fills[c])}>${esc(h.cells[c]||'')}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>${bottom}</div>`;
  }
  const base=VIEWS.clientlist;
  VIEWS.taskcodes=function(){X.view='codes';
    const hero=window.VIRTUOSO_UI&&VIRTUOSO_UI.hero?VIRTUOSO_UI.hero({title:'Task codes',sub:'The firm’s project and task codes, and requests for new ones.',icon:'folder',gold:5}):'<h2>Task codes</h2>';
    return hero+sheet()};
  if(typeof ICON!=='undefined')ICON.taskcodes='<path d="M3 6h6l2 2h10v11H3z"/><path d="M8 13h8M8 16h5"/>';
  [NAV.adm,NAV.emp].forEach(nav=>{const g=nav&&nav.find(x=>x[0]==='Clients');if(g&&!g[1].some(x=>x[0]==='taskcodes'))g[1].splice(1,0,['taskcodes','Task codes'])});
  VIEWS.clientlist=function(){X.view='clients';
    const tabs=`<div class="xstabs" role="tablist"><button class="btn sm${X.tab==='sheet'?'':' ghost'}" role="tab" data-act="xsTab" data-v="sheet">Spreadsheet</button><button class="btn sm${X.tab==='list'?'':' ghost'}" role="tab" data-act="xsTab" data-v="list">Client register</button>${window.VIRTUOSO_ITAS?`<button class="btn sm${X.tab==='itas'?'':' ghost'}" role="tab" data-act="xsTab" data-v="itas">ITAS logins</button>`:''}</div>`;
    if(X.tab==='list')return tabs+base();
    const hero=window.VIRTUOSO_UI&&VIRTUOSO_UI.hero?VIRTUOSO_UI.hero({title:'Client list',sub:'The firm’s client spreadsheet, editable.',icon:'folder',gold:4}):'<h2>Client list</h2>';
    return hero+tabs+(X.tab==='itas'&&window.VIRTUOSO_ITAS?VIRTUOSO_ITAS.view():sheet());
  };
  /* Redraws elsewhere in the app must not wipe a cell that is being typed in or jump the scroll position. */
  const draw=window.render;let pos=[0,0];
  window.render=function(){const a=document.activeElement;if(a&&a.matches&&a.matches('.xst td[contenteditable]'))return;
    const w=document.getElementById('xsWrap');if(w)pos=[w.scrollLeft,w.scrollTop];const r=draw.apply(this,arguments);const n=document.getElementById('xsWrap');if(n){n.scrollLeft=pos[0];n.scrollTop=pos[1]}return r};

  document.addEventListener('focusout',async e=>{const td=e.target;if(!td.matches||!td.matches('.xst td[contenteditable]'))return;
    const r=X.rows&&X.rows.find(x=>String(x.id)===td.dataset.id),c=td.dataset.col;if(!r||locked(c))return;
    const v=td.innerText.replace(/\n$/,'').slice(0,2000),old=r.cells[c]||'';if(v===old)return;r.cells[c]=v;
    if(LIVE){const x=await sb().rpc('client_sheet_set',{p_id:r.id,p_col:c,p_val:v});if(x.error){r.cells[c]=old;td.textContent=old;return toast('Could not save: '+x.error.message)}}
    await route(r,c,v)});
  /* New Requests: when "Requested By" is typed, fill an empty "Approver" from the routing table on the README sheet. */
  async function route(r,c,v){
    if(!sn(r).startsWith(TC)||r.pos<1)return;
    const h=(X.rows.find(x=>sn(x)===sn(r)&&x.pos===0)||{cells:{}}).cells,col=re=>Object.keys(h).find(k=>re.test(String(h[k]).trim()));
    const by=col(/^requested by$/i),ap=col(/^approver$/i);if(c!==by||!ap||r.cells[ap])return;
    const notes=X.rows.filter(x=>sn(x)===TC+'README').sort((a,b)=>a.pos-b.pos),start=notes.findIndex(x=>x.cells.A==='Requester'&&x.cells.B==='Approver');if(start<0)return;
    const hit=notes.slice(start+1).find(x=>String(x.cells.A||'').trim().toLowerCase()===v.trim().toLowerCase());if(!hit||!hit.cells.B)return;
    if(LIVE){const x=await sb().rpc('client_sheet_set',{p_id:r.id,p_col:ap,p_val:hit.cells.B});if(x.error)return toast('Could not fill the approver: '+x.error.message)}
    r.cells[ap]=hit.cells.B;const td=document.querySelector(`.xst td[data-id="${CSS.escape(String(r.id))}"][data-col="${ap}"]`);if(td)td.textContent=hit.cells.B}
  document.addEventListener('input',e=>{if(e.target.id!=='xsQ')return;X.q=e.target.value;const q=X.q.toLowerCase(),rows=data();
    document.querySelectorAll('.xst tbody tr').forEach((tr,i)=>{tr.hidden=!!q&&!Object.values(rows[i].cells).join(' ').toLowerCase().includes(q)})});
  /* Drag and drop for the Client list spreadsheet import.
     Passes a dropped .xlsx file to the existing import (pick). */
  (function () {
    const button = () => document.querySelector('[data-act="xsImport"]');
    const panel = () => button()?.closest('.panel');
    const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');

    const style = document.createElement('style');
    style.textContent =
      '.xs-drag{outline:3px dashed #1646b8;outline-offset:-8px;background:#e3ecff!important}';
    document.head.appendChild(style);

    const clear = () =>
      document.querySelectorAll('.xs-drag').forEach(el => el.classList.remove('xs-drag'));

    // Active only while the import button is on screen.
    document.addEventListener('dragover', e => {
      const p = panel();
      if (!p || !hasFiles(e)) return;
      e.preventDefault(); // stops the browser opening the file
      e.dataTransfer.dropEffect = 'copy';
      p.classList.add('xs-drag');
    });

    document.addEventListener('dragleave', e => {
      if (!e.relatedTarget) clear(); // pointer left the window
    });

    document.addEventListener('drop', e => {
      clear();
      if (!panel() || !hasFiles(e)) return;
      e.preventDefault();
      const files = e.dataTransfer.files;
      if (files.length !== 1 || !/\.xlsx$/i.test(files[0].name)) {
        alert('Drop one Excel file (.xlsx).');
        return;
      }
      if (button().disabled) return; // an import is already running
      const transfer = new DataTransfer();
      transfer.items.add(files[0]);
      pick.files = transfer.files;
      pick.dispatchEvent(new Event('change', { bubbles: true }));
    });
  })();

  document.addEventListener('click',async e=>{const b=e.target.closest&&e.target.closest('[data-act^="xs"]');if(!b)return;const a=b.dataset.act;
    if(a==='xsTab'){X.tab=b.dataset.v;return render()}
    if(a==='xsRetry'){X.err='';return render()}
    if(a==='xsImport')return pick.click();
    if(a==='xsSheet'){X.sheet=b.dataset.v;X.q='';const w=document.getElementById('xsWrap');if(w){w.scrollLeft=0;w.scrollTop=0}return render()}
    if(a==='xsAdd'){const row={pos:Math.max(0,...mine().map(r=>r.pos))+1,cells:{},fills:{}};
      if(!X.old){row.sheet=cur();row.sheet_order=(mine()[0]||{}).sheet_order??100}
      if(LIVE){const x=await sb().from('client_sheet').insert(row).select(X.old?'id,pos,cells,fills':'id,pos,cells,fills,sheet,sheet_order').single();if(x.error)return toast('Could not add: '+x.error.message);X.rows.push(x.data)}else X.rows.push({id:'x'+Date.now(),...row});
      X.q='';render();const w=document.getElementById('xsWrap');if(w)w.scrollTop=w.scrollHeight;return}
    if(a==='xsDel'){const r=X.rows.find(x=>String(x.id)===b.dataset.id);if(!r||!confirm('Delete row '+r.pos+(r.cells.A?' ('+r.cells.A+')':'')+'? This cannot be undone.'))return;
      if(LIVE){const x=await sb().from('client_sheet').delete().eq('id',r.id);if(x.error)return toast('Could not delete: '+x.error.message)}X.rows.splice(X.rows.indexOf(r),1);return render()}
    if(a==='xsCsv'){const cols=columns(),cq=v=>{v=String(v||'');if(/^[=+\-@]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'};
      const csv=mine().slice().sort((x,y)=>x.pos-y.pos).map(r=>cols.map(c=>cq(r.cells[c])).join(',')).join('\r\n');
      const l=document.createElement('a');l.href=URL.createObjectURL(new Blob(['﻿'+csv],{type:'text/csv'}));l.download=(cur()?label(cur()):'client-list').replace(/[^\w. -]+/g,'_')+'.csv';l.click();setTimeout(()=>URL.revokeObjectURL(l.href),5000)}
  },true);
  window.VIRTUOSO_SHEET={_state:()=>X};
})();
