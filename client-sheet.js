/* CLIENT SPREADSHEET: a tab on the Client list page that shows the firm's own client spreadsheet, same columns, rows and cell colours,
   every cell editable. An administrator imports the Excel file once (read in the browser). No client data is in this code.
   The ITAS Password column is never read or stored. Table `client_sheet` (migration 0043) or memory in ?demo. Action prefix `xs`. */
(function(){
  'use strict';
  const cfg=window.VIRTUOSO||{};
  const LIVE=!!(cfg.supabaseUrl&&cfg.anonKey)&&!/[?&]demo\b/.test(location.search);
  const sb=()=>window.VIRTUOSO&&window.VIRTUOSO.client;
  const isAdm=()=>state.user&&state.user.type==='admin';
  const X={tab:'sheet',rows:null,loading:false,err:'',q:'',uid:null,busy:false};
  setInterval(()=>{const u=state.user?state.user.id:null;if(u!==X.uid){X.uid=u;X.rows=null;X.err=''}},700);
  const colNo=l=>[...l].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
  const colL=n=>{let s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26)}return s};
  const head=p=>(X.rows.find(r=>r.pos===p)||{cells:{},fills:{}});
  const data=()=>X.rows.filter(r=>r.pos>0);
  const columns=()=>{let m=0;X.rows.forEach(r=>Object.keys(r.cells).concat(Object.keys(r.fills||{})).forEach(k=>m=Math.max(m,colNo(k))));return Array.from({length:m},(_,i)=>colL(i+1))};
  const locked=c=>/password/i.test(head(0).cells[c]||'');
  const safeFill=f=>/^#[0-9a-f]{6}$/i.test(f||'')?f:'';
  const ink=f=>{const n=parseInt(f.slice(1),16);return ((n>>16)*.299+((n>>8)&255)*.587+(n&255)*.114)>140?'#111':'#fff'};
  const css=f=>{f=safeFill(f);return f?` style="background:${f};color:${ink(f)}"`:''};

  async function load(){
    if(X.loading||X.rows||X.err)return;X.loading=true;
    try{
      if(!LIVE){state.clientSheet=state.clientSheet||[];X.rows=state.clientSheet}
      else if(sb()){const r=await sb().from('client_sheet').select('id,pos,cells,fills').order('pos').limit(5000);if(r.error)throw r.error;X.rows=r.data}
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
  function textOf(v,fmt){
    if(v==null)return '';
    if(v instanceof Date){const d=v.getUTCDate(),m=v.getUTCMonth(),y=v.getUTCFullYear(),M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m];
      return /mmm/i.test(fmt||'')?(/d/i.test(fmt)?d+'-':'')+M+(/y/i.test(fmt)?'-'+String(y).slice(2):''):String(d).padStart(2,'0')+'/'+String(m+1).padStart(2,'0')+'/'+y}
    if(typeof v==='object'){if(v.richText)return v.richText.map(t=>t.text).join('');if('result'in v||'formula'in v||'sharedFormula'in v)return textOf(v.result,fmt);if('text'in v)return textOf(v.text,fmt);if(v.error)return v.error;return ''}
    return String(v);
  }
  async function readBook(buf){
    const E=await loadEx(),wb=new E.Workbook();await wb.xlsx.load(buf);
    const ws=wb.worksheets.find(w=>/client list/i.test(w.name)&&!/\bTB\b/.test(w.name))||wb.worksheets[0];
    let hr=0;for(let i=1;i<=10&&!hr;i++)if(/^client$/i.test(textOf(ws.getRow(i).getCell(1).value).trim()))hr=i;
    if(!hr)throw new Error('Could not find the heading row (a cell "Client" in column A).');
    const pw=new Set();ws.getRow(hr).eachCell((c,n)=>{if(/password/i.test(textOf(c.value)))pw.add(n)});
    if(!pw.size)throw new Error('Expected an ITAS Password column heading. Nothing was imported.');
    const raw=[];let last=0,width=0;
    ws.eachRow({includeEmpty:true},(row,i)=>{const cells={},fills={};
      row.eachCell({includeEmpty:true},(c,n)=>{if(n>200)return;const k=colL(n),f=fillOf(c);if(f)fills[k]=f;
        if(pw.has(n)&&i>hr)return;if(c.isMerged&&c.master.address!==c.address)return;
        const t=textOf(c.value,c.numFmt).slice(0,2000);if(t!==''){cells[k]=t;width=Math.max(width,n)}});
      raw[i]={cells,fills};if(Object.keys(cells).length)last=i});
    const trim=r=>{r=r||{cells:{},fills:{}};Object.keys(r.fills).forEach(k=>{if(colNo(k)>width)delete r.fills[k]});return r};
    const top={cells:{},fills:{}};for(let i=1;i<hr;i++){const r=trim(raw[i]);Object.assign(top.cells,r.cells);Object.assign(top.fills,r.fills)}
    const out=[{pos:-1,...top},{pos:0,...trim(raw[hr])}];
    for(let i=hr+1;i<=last;i++)out.push({pos:i-hr,...trim(raw[i])});
    return out;
  }
  const pick=document.createElement('input');pick.type='file';pick.accept='.xlsx';pick.id='xsFile';pick.hidden=true;document.body.appendChild(pick);
  pick.addEventListener('change',async()=>{const f=pick.files&&pick.files[0];pick.value='';if(!f||!X.rows||X.rows.length||X.busy)return;X.busy=true;render();
    try{const out=await readBook(await f.arrayBuffer());
      if(LIVE){const r=await sb().from('client_sheet').insert(out).select('id,pos,cells,fills');if(r.error)throw r.error;X.rows=r.data.sort((a,b)=>a.pos-b.pos)}
      else out.forEach((r,i)=>X.rows.push({id:'x'+i,...r}));
      toast(data().length+' rows imported')}
    catch(e){toast('Import failed: '+e.message)}
    X.busy=false;render()});

  /* ---------- page ---------- */
  const style=document.createElement('style');style.textContent=`.xstabs{display:flex;gap:8px;margin:12px 0}.xswrap{overflow:auto;max-height:72vh;border:1px solid #b8c0d4;background:#fff;color:#111}
.xst{border-collapse:separate;border-spacing:0;font-size:12px}.xst th,.xst td{border-right:1px solid #cbd2e1;border-bottom:1px solid #cbd2e1;padding:4px 6px;min-width:110px;max-width:260px;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere;text-align:left;background:#fff;color:#111;text-transform:none}
.xst thead{position:sticky;top:0;z-index:3}.xst thead th{background:#e8ecf5;font-weight:700}.xst .n{box-sizing:border-box;min-width:48px;width:48px;max-width:48px;white-space:nowrap!important;background:#e8ecf5;position:sticky;left:0;z-index:2;text-align:center}.xst .a{position:sticky;left:48px;z-index:2;min-width:220px;font-weight:600}
.xst td:focus{outline:2px solid #0b3bb5;outline-offset:-2px}.xsx{border:0;background:none;color:#b3261e;cursor:pointer;padding:0 0 0 4px;font-size:14px;line-height:1}.xst .lock{color:#777;background:#f0f0f0;font-style:italic}`;document.head.appendChild(style);
  function sheet(){
    load();
    if(X.err)return `<div class="panel"><div class="banner" role="alert">${esc(X.err)}</div><button class="btn sm" data-act="xsRetry">Try again</button></div>`;
    if(!X.rows)return '<div class="panel"><p class="note">Loading…</p></div>';
    if(!X.rows.length)return `<div class="panel"><p>${isAdm()?'Drag the client list Excel file here, or use the button. The ITAS Password column is not read or saved.':'An administrator has not imported the client spreadsheet yet.'}</p>${isAdm()?`<button class="btn" data-act="xsImport" ${X.busy?'disabled':''}>${X.busy?'Importing…':'Import Excel file'}</button>`:''}</div>`;
    const cols=columns(),h=head(0),t=head(-1),q=X.q.toLowerCase();
    const cell=(r,c,i)=>locked(c)?`<td class="lock">Not stored</td>`:`<td class="${i?'':'a'}" contenteditable="plaintext-only" spellcheck="false" data-id="${esc(r.id)}" data-col="${c}" aria-label="${esc((h.cells[c]||c)+', row '+r.pos)}"${css(r.fills&&r.fills[c])}>${esc(r.cells[c]||'')}</td>`;
    const body=data().map(r=>`<tr${q&&!Object.values(r.cells).join(' ').toLowerCase().includes(q)?' hidden':''}><th class="n">${r.pos}${isAdm()?`<button class="xsx" data-act="xsDel" data-id="${esc(r.id)}" aria-label="Delete row ${r.pos}">×</button>`:''}</th>${cols.map((c,i)=>cell(r,c,i)).join('')}</tr>`).join('');
    return `<div class="panel"><div class="cvbar"><input type="search" id="xsQ" placeholder="Search every column…" value="${esc(X.q)}" aria-label="Search the spreadsheet"><span class="grow"></span><button class="btn" data-act="xsAdd">Add row</button><button class="btn sm ghost" data-act="xsCsv">Download CSV</button></div>
      <p class="note">Click any cell and type. A change is saved when you leave the cell.</p>
      <div class="xswrap" id="xsWrap"><table class="xst"><thead><tr><th class="n"></th>${cols.map((c,i)=>`<th class="${i?'':'a'}"${css(t.fills&&t.fills[c])}>${esc(t.cells[c]||'')}</th>`).join('')}</tr><tr><th class="n">#</th>${cols.map((c,i)=>`<th class="${i?'':'a'}"${css(h.fills&&h.fills[c])}>${esc(h.cells[c]||'')}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div></div>`;
  }
  const base=VIEWS.clientlist;
  VIEWS.clientlist=function(){
    const tabs=`<div class="xstabs" role="tablist"><button class="btn sm${X.tab==='sheet'?'':' ghost'}" role="tab" data-act="xsTab" data-v="sheet">Spreadsheet</button><button class="btn sm${X.tab==='list'?'':' ghost'}" role="tab" data-act="xsTab" data-v="list">Client register</button></div>`;
    if(X.tab==='list')return tabs+base();
    const hero=window.VIRTUOSO_UI&&VIRTUOSO_UI.hero?VIRTUOSO_UI.hero({title:'Client list',sub:'The firm’s client spreadsheet, editable.',icon:'folder',gold:4}):'<h2>Client list</h2>';
    return hero+tabs+sheet();
  };
  /* Redraws elsewhere in the app must not wipe a cell that is being typed in or jump the scroll position. */
  const draw=window.render;let pos=[0,0];
  window.render=function(){const a=document.activeElement;if(a&&a.matches&&a.matches('.xst td[contenteditable]'))return;
    const w=document.getElementById('xsWrap');if(w)pos=[w.scrollLeft,w.scrollTop];const r=draw.apply(this,arguments);const n=document.getElementById('xsWrap');if(n){n.scrollLeft=pos[0];n.scrollTop=pos[1]}return r};

  document.addEventListener('focusout',async e=>{const td=e.target;if(!td.matches||!td.matches('.xst td[contenteditable]'))return;
    const r=X.rows&&X.rows.find(x=>String(x.id)===td.dataset.id),c=td.dataset.col;if(!r||locked(c))return;
    const v=td.innerText.replace(/\n$/,'').slice(0,2000),old=r.cells[c]||'';if(v===old)return;r.cells[c]=v;
    if(LIVE){const x=await sb().rpc('client_sheet_set',{p_id:r.id,p_col:c,p_val:v});if(x.error){r.cells[c]=old;td.textContent=old;toast('Could not save: '+x.error.message)}}});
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
    if(a==='xsAdd'){const row={pos:Math.max(0,...X.rows.map(r=>r.pos))+1,cells:{},fills:{}};
      if(LIVE){const x=await sb().from('client_sheet').insert(row).select('id,pos,cells,fills').single();if(x.error)return toast('Could not add: '+x.error.message);X.rows.push(x.data)}else X.rows.push({id:'x'+Date.now(),...row});
      X.q='';render();const w=document.getElementById('xsWrap');if(w)w.scrollTop=w.scrollHeight;return}
    if(a==='xsDel'){const r=X.rows.find(x=>String(x.id)===b.dataset.id);if(!r||!confirm('Delete row '+r.pos+(r.cells.A?' ('+r.cells.A+')':'')+'? This cannot be undone.'))return;
      if(LIVE){const x=await sb().from('client_sheet').delete().eq('id',r.id);if(x.error)return toast('Could not delete: '+x.error.message)}X.rows.splice(X.rows.indexOf(r),1);return render()}
    if(a==='xsCsv'){const cols=columns(),cq=v=>{v=String(v||'');if(/^[=+\-@]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'};
      const csv=X.rows.slice().sort((x,y)=>x.pos-y.pos).map(r=>cols.map(c=>cq(r.cells[c])).join(',')).join('\r\n');
      const l=document.createElement('a');l.href=URL.createObjectURL(new Blob(['﻿'+csv],{type:'text/csv'}));l.download='client-list.csv';l.click();setTimeout(()=>URL.revokeObjectURL(l.href),5000)}
  },true);
  window.VIRTUOSO_SHEET={_state:()=>X};
})();
