/* AFS preparation tracker: the firm's weekly tracker as a page. Dashboard figures and the calculated columns are
   worked out here with the same rules as the spreadsheet. No client data is in this file: it is imported from Excel.
   Stored in client_sheet under sheets 'afs:*' (or in memory in ?demo). Action prefix aq. */
(function(){
  if(typeof VIEWS==='undefined')return;
  const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const conf=window.VIRTUOSO||{};
  const LIVE=!!(conf.supabaseUrl&&conf.anonKey)&&!/[?&]demo\b/.test(location.search),sb=()=>window.VIRTUOSO&&window.VIRTUOSO.client,isAdm=()=>state.user&&state.user.type==='admin';
  const A={rows:null,err:'',busy:false,loading:false,tab:'dash',q:'',stage:'',who:'',sort:'row'};
  const STAGES=['0 No evidence','1 TB final','2 Draft prepared','3 Self-QC done','4 Health check done','5 Director review','6 Issued','7 Signed'];
  const TYPES=['Trading','Non-trading','Propco','Trading (guess)','Non-trading (guess)','Propco (guess)'];
  const PEOPLE=['Barry','Ronnel Goagoses','Michelo Diergaardt','Jaco Coetzee','Bjorn','Alexis'];
  /* letter, heading, kind: t text, d date, l list, c calculated */
  const COLS=[['B','Client','t'],['C','Group','t'],['D','Entity','t'],['E','Year end','d'],['F','Type','l',TYPES],['G','AFS deadline','c'],['H','Basis','c'],['I','ITR due','c'],['J','Stage','l',STAGES],['K','Progress','c'],['L','Progress bar','c'],['M','Next deadline','c'],['N','Days left','c'],['O','RAG','c'],['P','Load','c'],['Q','Date requested','d'],['R','Draft complete','d'],['S','AFS reviews','t'],['T','Date completed','d'],['U','Date signed off','d'],['V','Date ITR submitted','d'],['W','Date lodged (Master / BIPA)','d'],['X','Days: request to sign-off','c'],['Y','Stage check','c'],['Z','Next action','t'],['AA','Blocker','t'],['AB','Responsible Person','l',PEOPLE],['AC','Last updated','d'],['AD','Stage no.','c'],['AE','Evidence on the drive','t'],['AF','Evidence stage no.','t'],['AG','Evidence check','c'],['AH','Ready for Director review','d']];
  const LOG=['AFS signed off','ITR submitted (proof)','Still to complete','Clients complete','Work complete','Overdue (AFS date)','Due in 14 days',"Preparer's load",'Stage 0','Stage 1','Stage 2','Stage 3','Stage 4','Stage 5','Stage 6','Stage 7'];
  const LC='BCDEFGHIJKLMNOPQ'.split('');
  /* settings row: A preparer, B trading capacity, C other capacity, D months, E amber days, F red days, G..N progress for stages 0-7 */
  const DEF={A:'',B:'3',C:'5',D:'7',E:'30',F:'14',G:'0',H:'0.15',I:'0.4',J:'0.55',K:'0.7',L:'0.8',M:'0.9',N:'1'};
  const SET=[['A','Preparer'],['B','Capacity: trading clients at once'],['C','Capacity: non-trading or property-only clients at once'],['D','Months after the year end for the AFS'],['E','Amber when this many days or fewer remain'],['F','Red when this many days or fewer remain'],...STAGES.map((s,i)=>['GHIJKLMN'[i],'Progress at stage '+s+' (1 = 100%)'])];

  const of=n=>(A.rows||[]).filter(r=>r.sheet==='afs:'+n).sort((a,b)=>a.pos-b.pos);
  const clients=()=>of('data');
  const cfg=()=>({...DEF,...((of('settings')[0]||{}).cells||{})});
  const num=(v,d)=>{const n=parseFloat(v);return isFinite(n)?n:d};
  /* ---------- dates (whole days, no time zones) ---------- */
  const ISO=/^(\d{4})-(\d\d)-(\d\d)$/;
  const day=s=>{const m=ISO.exec(s||'');return m?Date.UTC(+m[1],+m[2]-1,+m[3])/864e5:null};
  const iso=n=>new Date(n*864e5).toISOString().slice(0,10);
  const today=()=>{const d=new Date();return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/864e5};
  const monthStart=(n,k)=>{const d=new Date(n*864e5);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+k,1)/864e5};
  const eom=(n,k)=>monthStart(n,k+1)-1;
  const show=s=>{const m=ISO.exec(s||'');return m?m[3]+'/'+m[2]+'/'+m[1]:(s||'')};
  const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const monthName=n=>{const d=new Date(n*864e5);return MON[d.getUTCMonth()]+' '+d.getUTCFullYear()};
  /* A typed dd/mm/yyyy is kept as a real date; anything else stays text (and is not counted as a date). */
  function typed(v){const m=/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/.exec(v.trim());if(m){const s=m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');if(day(s)!==null&&iso(day(s))===s)return s}return v}

  /* ---------- the spreadsheet's rules ---------- */
  function calc(c,S=cfg(),now=today()){
    const o={},has=String(c.B||'').trim()!=='';
    const ad=parseInt(c.J,10),stage=isFinite(ad)?ad:0;o.AD=stage;
    const e=day(c.E),g=e===null?null:eom(e,num(S.D,7));
    o.G=g===null?'':iso(g);o.H=c.D==='Trust'?'Statutory':'Target';
    if(e===null)o.I='';else{const i=eom(e,7),ext=(c.D==='CC'||c.D==='Pty Ltd')&&i>=day('2025-07-31')&&i<=day('2026-09-30');o.I=ext?'2026-10-31':iso(i)}
    const k=num(S['GHIJKLMN'[stage]],0);o.K=k;
    const f=Math.max(0,Math.min(10,Math.round(k*10)));o.L='█'.repeat(f)+'░'.repeat(10-f);
    o.M=stage>=7?'':o.G;const m=day(o.M);o.N=m===null?'':m-now;
    o.O=stage>=7?'Done':o.N===''?'':o.N<0?'OVERDUE':o.N<=num(S.F,14)?'RED':o.N<=num(S.E,30)?'AMBER':'GREEN';
    o.P=String(c.F||'').startsWith('Trading')?1/num(S.B,3):1/num(S.C,5);
    const q=day(c.Q),u=day(c.U);o.X=q!==null&&u!==null?u-q:'';
    o.Y=day(c.V)!==null&&stage<7?'ITR filed but AFS not signed off: check':u!==null&&stage<7?'Signed off: set stage 7':day(c.T)!==null&&stage<6?'Completed: set stage 6 or higher':day(c.R)!==null&&stage<2?'Draft done: set stage 2 or higher':'';
    const af=num(c.AF,0);o.AG=Math.abs(stage-af)>=2?'CHECK: Jaco says stage '+stage+', drive evidence says '+af+' - verify':'';
    o.has=has;return o;
  }
  function stats(){
    const S=cfg(),now=today(),list=clients().filter(r=>String(r.cells.B||'').trim()).map(r=>({c:r.cells,o:calc(r.cells,S,now)}));
    const n=list.length,count=f=>list.filter(f).length,open=x=>x.o.AD<7;
    const s={n,done:count(x=>!open(x)),open:count(open),stages:STAGES.map((_,i)=>count(x=>x.o.AD===i))};
    s.pct=n?s.done/n:0;s.work=n?list.reduce((t,x)=>t+x.o.K,0)/n:0;s.overdue=count(x=>x.o.O==='OVERDUE');
    s.due14=count(x=>open(x)&&x.o.N!==''&&x.o.N>=0&&x.o.N<=14);
    s.load=list.filter(x=>x.o.AD>=1&&x.o.AD<=5).reduce((t,x)=>t+x.o.P,0);
    s.roomT=1-s.load>=1/num(S.B,3)-0.0001?'Yes':'No';s.roomN=1-s.load>=1/num(S.C,5)-0.0001?'Yes':'No';
    s.itr=count(x=>day(x.c.V)!==null);s.itrOpen=count(x=>x.o.AD>=7&&!String(x.c.V||'').trim());
    const rev=list.map(x=>num(x.c.S,0));s.rounds=rev.reduce((a,b)=>a+b,0);const pos=rev.filter(v=>v>0);s.avgRounds=pos.length?(s.rounds/pos.length).toFixed(2):'n/a';
    const xs=list.map(x=>x.o.X).filter(v=>v!=='');s.avgDays=xs.length?(xs.reduce((a,b)=>a+b,0)/xs.length).toFixed(1):'n/a';
    const due=(a,b)=>count(x=>{const m=day(x.o.M);return open(x)&&m!==null&&(a===null||m>=a)&&(b===null||m<b)});
    s.months=[['Already overdue',due(null,monthStart(now,0))]];
    for(let i=0;i<7;i++)s.months.push([monthName(monthStart(now,i)),due(monthStart(now,i),monthStart(now,i+1))]);
    s.months.push(['Later',due(monthStart(now,7),null)]);
    return s;
  }
  const snapshot=s=>[s.done,s.itr,s.open,s.pct,s.work,s.overdue,s.due14,s.load,...s.stages];

  /* ---------- load and import ---------- */
  const SEL='id,pos,cells,fills,sheet,sheet_order';
  async function load(){
    if(A.rows||A.loading||A.err)return;
    if(!LIVE){A.rows=[];return}
    A.loading=true;
    try{const all=[];for(let f=0;;f+=500){const r=await sb().from('client_sheet').select(SEL).like('sheet','afs:%').order('sheet').order('pos').range(f,f+499);if(r.error)throw r.error;all.push(...r.data);if(r.data.length<500)break}A.rows=all}
    catch(e){A.err='Could not load the tracker: '+e.message+' (it needs database migration 0044).'}
    A.loading=false;render();
  }
  let seq=0,changes=0;
  async function insert(rows){
    changes++;
    if(!LIVE){const got=rows.map(r=>({id:'aq'+(++seq),...r}));A.rows.push(...got);return got}
    const got=[];for(let i=0;i<rows.length;i+=50){const r=await sb().from('client_sheet').insert(rows.slice(i,i+50)).select(SEL);if(r.error)throw new Error(r.error.message);got.push(...r.data)}A.rows.push(...got);return got;
  }
  const row=(name,pos,cells)=>({sheet:'afs:'+name,sheet_order:200,pos,cells,fills:{}});
  function value(v){
    if(v==null)return '';
    if(v instanceof Date)return v.toISOString().slice(0,10);
    if(typeof v==='object'){if(v.richText)return v.richText.map(x=>x.text).join('');if('result'in v||'formula'in v||'sharedFormula'in v)return value(v.result);if('text'in v)return value(v.text);return ''}
    return String(v);
  }
  async function readBook(buf){
    if(!window.ExcelJS)await new Promise((ok,no)=>{const s=document.createElement('script');s.src='vendor/exceljs/exceljs.min.js';s.onload=ok;s.onerror=()=>no(new Error('Could not load the Excel reader'));document.head.appendChild(s)});
    const wb=new ExcelJS.Workbook();await wb.xlsx.load(buf);
    const need=n=>{const w=wb.getWorksheet(n);if(!w)throw new Error('The file has no "'+n+'" tab. Choose the AFS tracker workbook.');return w};
    const main=need('TO COMPLETE');
    if(value(main.getCell('B4').value).trim()!=='Client'||value(main.getCell('J4').value).trim()!=='Stage')throw new Error('The TO COMPLETE headings are not where expected (row 4).');
    const SECRET=/pass ?word\s*[:=\-]|\b(pwd?|pin)\s*[:=]|pass ?word\s+is\b/i,clean=t=>SECRET.test(t)?'Not stored (password)':t.slice(0,2000);
    const out=[];
    for(let i=5;i<=main.rowCount;i++){const cells={};COLS.forEach(([k,,kind])=>{if(kind==='c')return;const t=clean(value(main.getCell(k+i).value));if(t!=='')cells[k]=t});
      if(cells.B)out.push(row('data',i-4,cells))}
    for(const [tab,name] of [['WEEKLY LOG','weekly'],['MONTHLY LOG','monthly']]){const w=need(tab);let p=0;
      for(let i=5;i<=w.rowCount;i++){const a=value(w.getCell('A'+i).value);if(!a)continue;const cells={A:a};LC.forEach(k=>{const t=value(w.getCell(k+i).value);if(t!=='')cells[k]=t});out.push(row(name,++p,cells))}}
    const st=need('SETTINGS'),S={};['B3','B4','B5','B6','B7','B8','C13','C14','C15','C16','C17','C18','C19','C20'].forEach((a,i)=>{const t=value(st.getCell(a).value);if(t!=='')S['ABCDEFGHIJKLMN'[i]]=t});
    out.push(row('settings',1,S));
    const sh=wb.getWorksheet('START HERE');if(sh){let p=0;sh.eachRow(r=>{const t=clean(value(r.getCell(1).value));if(t)out.push(row('start',++p,{A:t}))})}
    return out;
  }
  const pick=document.createElement('input');pick.type='file';pick.accept='.xlsx';pick.id='aqFile';pick.hidden=true;document.body.appendChild(pick);
  async function importFile(f){
    if(!f||!isAdm()||A.busy||!A.rows)return;
    if(clients().length)return toast('The tracker is already imported. It was left unchanged.');
    A.busy=true;render();
    try{const rows=await readBook(await f.arrayBuffer());
      const have=new Set(A.rows.map(r=>r.sheet+'|'+r.pos)),add=rows.filter(r=>!have.has(r.sheet+'|'+r.pos));
      try{await insert(add)}catch(e){if(LIVE){await sb().from('client_sheet').delete().like('sheet','afs:%');A.rows=[]}throw e}
      A.tab='dash';toast(clients().length+' clients imported')}
    catch(e){toast('Import failed: '+e.message)}
    A.busy=false;render();
  }
  pick.addEventListener('change',()=>{const f=pick.files[0];pick.value='';importFile(f)});
  const onPage=()=>!!document.querySelector('[data-aq-page]');
  document.addEventListener('dragover',e=>{if(onPage()&&document.querySelector('[data-aq-drop]')&&[...e.dataTransfer.types].includes('Files'))e.preventDefault()});
  document.addEventListener('drop',e=>{if(!onPage()||!document.querySelector('[data-aq-drop]')||!e.dataTransfer.files.length)return;e.preventDefault();importFile(e.dataTransfer.files[0])});

  /* ---------- charts ---------- */
  const PAL=['#1646b8','#c8961e'],pc=v=>Math.round(v*100)+'%';
  const svg=(title,w,h,body,desc)=>`<figure class="aqch"><figcaption>${esc(title)}</figcaption><svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="${esc(title+': '+desc)}">${body}</svg></figure>`;
  const tx=(x,y,t,a='middle',s=11)=>`<text x="${x}" y="${y}" text-anchor="${a}" font-size="${s}" fill="#14202a">${esc(t)}</text>`;
  const legend=(names,y)=>names.map((n,i)=>`<rect x="${12+i*190}" y="${y-10}" width="12" height="12" rx="2" fill="${PAL[i]}"/>${tx(30+i*190,y,n,'start',12)}`).join('');
  function hbar(title,rows){const max=Math.max(1,...rows.map(r=>r[1]));
    return svg(title,460,rows.length*28+8,rows.map((r,i)=>{const y=i*28+6,w=r[1]/max*270;return tx(130,y+14,r[0],'end')+`<rect x="138" y="${y}" width="${Math.max(w,1)}" height="19" rx="3" fill="${PAL[0]}"/>`+tx(146+w,y+14,r[1],'start')}).join(''),rows.map(r=>r.join(' ')).join(', '))}
  function donut(title,rows){const t=rows[0][1]+rows[1][1],R=80,C=2*Math.PI*R,a=t?rows[0][1]/t*C:0;
    return svg(title,460,230,`<g transform="rotate(-90 120 115)" fill="none" stroke-width="38"><circle cx="120" cy="115" r="${R}" stroke="${t?PAL[1]:'#ddd'}"/><circle cx="120" cy="115" r="${R}" stroke="${PAL[0]}" stroke-dasharray="${a} ${C}"/></g>${tx(120,121,t?pc(rows[0][1]/t):'0%','middle',20)}`+rows.map((r,i)=>`<rect x="250" y="${86+i*30}" width="13" height="13" rx="2" fill="${PAL[i]}"/>${tx(270,97+i*30,r[0]+': '+r[1],'start',12)}`).join(''),rows.map(r=>r.join(' ')).join(', '))}
  function cols(title,labels,series,names){if(!labels.length)return '';const max=Math.max(1,...series.flat()),slot=420/labels.length,bw=Math.min(34,slot*.8/series.length),H=170;
    let b=`<line x1="20" y1="${H+20}" x2="440" y2="${H+20}" stroke="#14202a"/>`;
    labels.forEach((l,i)=>{const cx=20+slot*(i+.5);series.forEach((s,j)=>{const h=s[i]/max*H,x=cx-bw*series.length/2+j*bw;b+=`<rect x="${x}" y="${H+20-h}" width="${bw-2}" height="${h}" fill="${PAL[j]}"/>`+tx(x+bw/2-1,H+15-h,s[i],'middle',10)});
      b+=`<text transform="translate(${cx} ${H+34}) rotate(-30)" text-anchor="end" font-size="10" fill="#14202a">${esc(l)}</text>`});
    return svg(title,460,H+(names?106:84),b+(names?legend(names,H+98):''),labels.map((l,i)=>l+' '+series.map(s=>s[i]).join(' / ')).join(', '))}
  function lines(title,log){if(!log.length)return '';const H=170,x=i=>46+(log.length>1?i*390/(log.length-1):195),y=v=>14+H-Math.max(0,Math.min(1,v))*H;
    let b='';for(let i=0;i<=4;i++)b+=`<line x1="40" y1="${y(i/4)}" x2="446" y2="${y(i/4)}" stroke="#e3e8f0"/>`+tx(36,y(i/4)+4,i*25+'%','end',10);
    ['E','F'].forEach((k,j)=>{const p=log.map((r,i)=>[x(i),y(num(r.cells[k],0))]);b+=`<polyline points="${p.join(' ')}" fill="none" stroke="${PAL[j]}" stroke-width="2.5"/>`+p.map((q,i)=>`<circle cx="${q[0]}" cy="${q[1]}" r="3.5" fill="${PAL[j]}"><title>${esc(show(log[i].cells.A)+': '+pc(num(log[i].cells[k],0)))}</title></circle>`).join('')});
    const step=Math.ceil(log.length/8);log.forEach((r,i)=>{if(i%step===0)b+=`<text transform="translate(${x(i)} ${H+30}) rotate(-30)" text-anchor="end" font-size="10" fill="#14202a">${esc(show(r.cells.A).slice(0,5))}</text>`});
    return svg(title,460,H+90,b+legend(['Clients complete','Work complete'],H+82),log.map(r=>show(r.cells.A)+' '+pc(num(r.cells.E,0))+' / '+pc(num(r.cells.F,0))).join(', '))}

  /* ---------- views ---------- */
  const fmtLog=(k,v)=>v===''||v==null?'':k==='E'||k==='F'?pc(num(v,0)):k==='I'?num(v,0).toFixed(2):v;
  const logSorted=n=>of(n).filter(r=>r.cells.A).sort((a,b)=>String(a.cells.A).localeCompare(String(b.cells.A)));
  const table=(head,rows)=>`<div class="aqwrap"><table class="aqt"><thead><tr>${head.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  function compare(name,title,a,b){const log=logSorted(name),now=log[log.length-1],was=log[log.length-2];
    const keys=['B','C','D','G'],names=keys.map(k=>LOG[LC.indexOf(k)]),lab=r=>r?(name==='monthly'&&day(r.cells.A)!==null?monthName(day(r.cells.A)):show(r.cells.A)):'n/a',v=(r,k)=>r?num(r.cells[k],0):'n/a';
    return `<div><h3>${title}</h3>${table(['Metric',a+' ('+lab(was)+')',b+' ('+lab(now)+')'],keys.map((k,i)=>[names[i],v(was,k),v(now,k)]))}${was?cols(title,names,[keys.map(k=>v(was,k)),keys.map(k=>v(now,k))],[a,b]):''}</div>`}
  function dash(){
    const s=stats(),log=logSorted('weekly');
    const ind=[['Client-years this season',s.n],['Complete: AFS signed off (stage 7)',s.done],['Still to complete',s.open],['Clients complete',pc(s.pct)],['Work complete (average progress)',pc(s.work)],['Overdue on the AFS date',s.overdue],['Falling due in the next 14 days',s.due14],["Preparer's load now (1.00 = the Director's limit)",s.load.toFixed(2)],['Room for another trading client?',s.roomT],['Room for another non-trading or property-only client?',s.roomN],['Tax lane: ITR submitted (proof of submission)',s.itr],['Tax lane: AFS signed off, ITR not yet submitted',s.itrOpen],['AFS review rounds logged',s.rounds],['Average review rounds per AFS (where logged)',s.avgRounds],['Average days from request to sign-off (where logged)',s.avgDays],['Stages not yet confirmed (no evidence: confirm first)',s.stages[0]]];
    return `<p class="note">Calculated from To complete, as of today. Nothing to type here.</p><div class="aqgrid"><div>${table(['Indicator','Value'],ind)}</div><div>${table(['Clients by stage','Clients'],STAGES.map((n,i)=>[n,s.stages[i]]))}${table(['Open clients by next deadline','Clients'],s.months)}</div></div>
      <div class="aqgrid">${hbar('Clients by stage',STAGES.map((n,i)=>[n,s.stages[i]]))}${donut('Complete versus still to complete',[['Complete (AFS signed off)',s.done],['Still to complete',s.open]])}${cols('Open clients by next deadline',s.months.map(m=>m[0].replace('Already overdue','Overdue')),[s.months.map(m=>m[1])])}${lines('Weekly progress',log.slice(-8))}</div>
      <h3>Compare with last week and last month</h3><p class="note">Reads the weekly and monthly logs. Shows n/a until a second week or month has been logged.</p><div class="aqgrid">${compare('weekly','This week vs last week','Last week','This week')}${compare('monthly','This month vs last month','Last month','This month')}</div>${lines('Progress trend - every week logged',log)}`;
  }
  const disp=(k,v)=>v===''||v==null?'':k==='K'?pc(v):k==='P'?v.toFixed(2):['G','I','M'].includes(k)?show(v):String(v);
  const cls=(k,v,o)=>k==='O'&&v?' r-'+v:(k==='Y'&&v)?' warn':(k==='AG'&&v)?' bad':'';
  const matches=r=>{const c=r.cells,q=A.q.toLowerCase();return(!q||Object.values(c).join(' ').toLowerCase().includes(q))&&(A.stage===''||String(calc(c).AD)===A.stage)&&(!A.who||c.AB===A.who)};
  function list(){
    const S=cfg(),now=today();let rows=clients().map(r=>({r,o:calc(r.cells,S,now)}));
    if(A.sort==='due')rows.sort((a,b)=>(a.o.M||'9999').localeCompare(b.o.M||'9999')||a.r.pos-b.r.pos);
    if(A.sort==='name')rows.sort((a,b)=>String(a.r.cells.B||'').localeCompare(String(b.r.cells.B||'')));
    const who=[...new Set(clients().map(r=>r.cells.AB).filter(Boolean))];
    const opt=(v,t,on)=>`<option value="${esc(v)}"${v===on?' selected':''}>${esc(t)}</option>`;
    const cell=(r,o,[k,h,kind,items])=>{
      if(kind==='c')return `<td class="c${cls(k,o[k],o)}" data-calc="${k}">${esc(disp(k,o[k]))}</td>`;
      const v=r.cells[k]||'',lab=esc(h+', row '+r.pos),id=`data-id="${esc(r.id)}" data-col="${k}"`;
      if(kind==='l')return `<td class="in"><select ${id} aria-label="${lab}">${opt('','',v)}${(v&&!items.includes(v)?[v,...items]:items).map(x=>opt(x,x,v)).join('')}</select></td>`;
      return `<td class="in${k==='B'?' a':''}" contenteditable="plaintext-only" spellcheck="false" ${id} data-kind="${kind}" aria-label="${lab}">${esc(kind==='d'?show(v):v)}</td>`};
    return `<div class="cvbar"><input type="search" id="aqQ" placeholder="Search clients, groups, notes…" value="${esc(A.q)}" aria-label="Search the tracker"><select id="aqStage" aria-label="Stage">${opt('','All stages',A.stage)}${STAGES.map((s,i)=>opt(String(i),s,A.stage)).join('')}</select><select id="aqWho" aria-label="Responsible person">${opt('','Everyone',A.who)}${who.map(w=>opt(w,w,A.who)).join('')}</select><select id="aqSort" aria-label="Sort">${opt('row','Sheet order',A.sort)}${opt('due','Next deadline',A.sort)}${opt('name','Client name',A.sort)}</select><span class="grow"></span><button class="btn" data-act="aqAdd">Add client</button><button class="btn sm ghost" data-act="aqCsv">Download CSV</button></div>
      <p class="note">Blue cells are yours to fill in; a change is saved when you leave the cell. Type dates as dd/mm/yyyy. The other columns calculate themselves.</p>
      <div class="aqwrap tall" id="aqWrap"><table class="aqt main"><thead><tr><th class="n">#</th>${COLS.map(([k,h])=>`<th class="${k==='B'?'a':''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(({r,o})=>`<tr data-row="${esc(r.id)}" class="${o.AD>=7?'done':''}"${matches(r)?'':' hidden'}><th class="n">${r.pos}${isAdm()?`<button class="aqx" data-act="aqDel" data-id="${esc(r.id)}" aria-label="Delete row ${r.pos}">×</button>`:''}</th>${COLS.map(c=>cell(r,o,c)).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function logView(name,title,first){
    const rows=of(name).sort((a,b)=>String(a.cells.A||'9999').localeCompare(String(b.cells.A||'9999'))||a.pos-b.pos);
    const heads=[first,...LOG],body=rows.map((r,i)=>`<tr>${['A',...LC].map((k,j)=>`<td class="in" contenteditable="plaintext-only" spellcheck="false" data-id="${esc(r.id)}" data-col="${k}" data-log="${name}" aria-label="${esc(heads[j]+', row '+(i+1))}">${esc(logText(name,k,r.cells[k]))}</td>`).join('')}${isAdm()?`<td><button class="aqx" data-act="aqDel" data-id="${esc(r.id)}" aria-label="Delete row ${i+1}">×</button></td>`:''}</tr>`).join('');
    return `<div class="cvbar"><strong>${title}</strong><span class="grow"></span><button class="btn sm ghost" data-act="aqAddLog" data-v="${name}">Add row</button><button class="btn" data-act="aqSnap">Record today's figures</button></div><p class="note">Click any cell and type; a change is saved when you leave it. Record today's figures writes this week's and this month's row from the live figures, replacing what is in that day's weekly row and this month's row.</p><div class="aqwrap"><table class="aqt"><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}${isAdm()?'<th></th>':''}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  const logText=(name,k,v)=>k!=='A'?fmtLog(k,v):name==='monthly'&&day(v)!==null?monthName(day(v)):show(v);
  /* A typed log value as stored, or null when it cannot be read. */
  function logValue(name,k,v){
    v=v.trim();if(v==='')return '';
    if(k==='A'){const m=/^([a-z]{3})[a-z]*\s+(\d{4})$/i.exec(v),i=m?MON.findIndex(x=>x.toLowerCase()===m[1].toLowerCase()):-1;
      const d=i>=0?m[2]+'-'+String(i+1).padStart(2,'0')+'-01':typed(v);if(day(d)===null||iso(day(d))!==d)return null;return name==='monthly'?d.slice(0,8)+'01':d}
    const s=v.replace(/%$/,'').trim().replace(',','.');if(!/^\d+(\.\d+)?$/.test(s))return null;const n=Number(s);
    return String((k==='E'||k==='F')&&(/%$/.test(v)||n>1)?n/100:n);
  }
  function settings(){
    const S=cfg(),ed=isAdm();
    return `<p class="note">${ed?'Used by every calculation on this page.':'Only an administrator can change these.'}</p><div class="aqwrap"><table class="aqt"><tbody>${SET.map(([k,l])=>`<tr><th>${esc(l)}</th><td class="${ed?'in':''}"${ed?` contenteditable="plaintext-only" data-set="${k}" aria-label="${esc(l)}"`:''}>${esc(S[k])}</td></tr>`).join('')}</tbody></table></div>`;
  }
  const start=()=>{const r=of('start'),ed=isAdm();return `<p class="banner">These notes came from the spreadsheet. Unless two-way sync has been switched on in the Google Sheet (App sync menu), changes there do not appear here.</p>${ed?'<p class="note">Click a paragraph to edit it; a change is saved when you leave it.</p>':''}${r.map(x=>`<p class="aqn"${ed?` contenteditable="plaintext-only" data-note="${esc(x.id)}"`:''}>${esc(x.cells.A)}</p>`).join('')}${ed?'<button class="btn sm ghost" data-act="aqAddNote">Add paragraph</button>':''}`};
  const TABS=[['start','Start here'],['dash','Dashboard'],['list','To complete'],['weekly','Weekly log'],['monthly','Monthly log'],['settings','Settings']];
  VIEWS.afs=function(){
    load();
    const hero=window.VIRTUOSO_UI&&VIRTUOSO_UI.hero?VIRTUOSO_UI.hero({title:'AFS tracker',sub:'Annual financial statements still to be completed, until each is signed off.',icon:'chart',gold:7}):'<h2>AFS tracker</h2>';
    let body;
    if(A.err)body=`<div class="banner" role="alert">${esc(A.err)}</div><button class="btn sm" data-act="aqRetry">Try again</button>`;
    else if(!A.rows)body='<p class="note">Loading…</p>';
    else if(!clients().length)body=isAdm()?`<div data-aq-drop><p>Drag the AFS Preparation Tracker Excel file here, or use the button. In Google Sheets: File, Download, Microsoft Excel (.xlsx).</p><button class="btn" data-act="aqImport" ${A.busy?'disabled':''}>${A.busy?'Importing…':'Import Excel file'}</button></div>`:'<p>An administrator has not imported the tracker yet.</p>';
    else body={dash,list,weekly:()=>logView('weekly','Weekly log','Week ending'),monthly:()=>logView('monthly','Monthly log','Month'),settings,start}[A.tab]();
    const tabs=A.rows&&clients().length?`<div class="aqtabs" role="tablist">${TABS.map(([k,t])=>`<button class="btn sm${A.tab===k?'':' ghost'}" role="tab" aria-selected="${A.tab===k}" data-act="aqTab" data-v="${k}">${t}</button>`).join('')}</div>`:'';
    return hero+`<div data-aq-page>${tabs}<div class="panel">${body}</div></div>`;
  };

  /* ---------- saving ---------- */
  async function save(r,k,v){
    const old=r.cells[k]||'';if(v===old)return true;r.cells[k]=v;
    changes++;
    if(LIVE){saving++;const x=await sb().rpc('client_sheet_set',{p_id:r.id,p_col:k,p_val:v});saving--;if(x.error){r.cells[k]=old;toast('Could not save: '+x.error.message);return false}}
    return true;
  }
  const find=id=>(A.rows||[]).find(r=>String(r.id)===id);
  /* Only the changed row's calculated cells are redrawn, so the cell being typed in next is not lost. */
  function refresh(r){const tr=document.querySelector(`.aqt tr[data-row="${CSS.escape(String(r.id))}"]`);if(!tr)return;const o=calc(r.cells);tr.classList.toggle('done',o.AD>=7);
    tr.querySelectorAll('td[data-calc]').forEach(td=>{const k=td.dataset.calc;td.textContent=disp(k,o[k]);td.className='c'+cls(k,o[k],o)})}
  document.addEventListener('focusout',async e=>{const td=e.target;if(!td.matches)return;
    if(td.matches('[data-note]')){const r=find(td.dataset.note);if(!r||!isAdm())return;if(!await save(r,'A',td.innerText.replace(/\n$/,'').slice(0,2000)))td.textContent=r.cells.A||'';return}
    if(!td.matches('.aqt td[contenteditable]'))return;
    if(td.dataset.log){const r=find(td.dataset.id),k=td.dataset.col,name=td.dataset.log;if(!r)return;const old=r.cells[k];
      if(td.textContent===String(logText(name,k,old)))return;
      const v=logValue(name,k,td.innerText);
      if(v===null)toast(k==='A'?'Type a date as dd/mm/yyyy'+(name==='monthly'?' or a month such as Dec 2026':''):'Enter a number');
      else if(k==='A'&&v&&of(name).some(x=>x!==r&&x.cells.A===v))toast('There is already a row for that '+(name==='monthly'?'month':'date'));
      else await save(r,k,v);
      td.textContent=logText(name,k,r.cells[k]);return}
    let v=td.innerText.replace(/\n$/,'').slice(0,2000);
    if(td.dataset.set){if(!isAdm())return;const k=td.dataset.set;let r=of('settings')[0];
      if(k!=='A'&&!(parseFloat(v)>=0&&(!'BCD'.includes(k)||parseFloat(v)>0))){td.textContent=cfg()[k];return toast('Enter a number'+('BCD'.includes(k)?' above 0':''))}
      if(!r){try{[r]=await insert([row('settings',1,{...DEF})])}catch(x){return toast('Could not save: '+x.message)}}
      if(!await save(r,k,v))td.textContent=cfg()[k];return}
    const r=find(td.dataset.id),k=td.dataset.col;if(!r)return;if(td.dataset.kind==='d')v=typed(v);
    const ok=await save(r,k,v);td.textContent=td.dataset.kind==='d'?show(r.cells[k]):(r.cells[k]||'');if(ok)refresh(r)});
  document.addEventListener('change',async e=>{const t=e.target;
    if(t.id==='aqStage'||t.id==='aqWho'||t.id==='aqSort'){A[{aqStage:'stage',aqWho:'who',aqSort:'sort'}[t.id]]=t.value;return render()}
    if(t.matches&&t.matches('.aqt select[data-col]')){const r=find(t.dataset.id);if(!r)return;if(!await save(r,t.dataset.col,t.value))t.value=r.cells[t.dataset.col]||'';refresh(r)}});
  document.addEventListener('input',e=>{if(e.target.id!=='aqQ')return;A.q=e.target.value;document.querySelectorAll('.aqt tr[data-row]').forEach(tr=>{const r=find(tr.dataset.row);tr.hidden=!r||!matches(r)})});
  async function snap(){
    const v=snapshot(stats()),now=today(),cells={};LC.forEach((k,i)=>cells[k]=String(v[i]));
    for(const [name,date,same] of [['weekly',iso(now),a=>a===iso(now)],['monthly',iso(monthStart(now,0)),a=>String(a).slice(0,7)===iso(now).slice(0,7)]]){
      const hit=of(name).find(r=>same(r.cells.A)),c={A:date,...cells};
      if(hit){if(LIVE){const x=await sb().from('client_sheet').update({cells:c}).eq('id',hit.id);if(x.error)throw new Error(x.error.message)}hit.cells=c}
      else await insert([row(name,Math.max(0,...of(name).map(r=>r.pos))+1,c)])}
  }
  document.addEventListener('click',async e=>{const b=e.target.closest&&e.target.closest('[data-act^="aq"]');if(!b)return;const a=b.dataset.act;
    if(a==='aqTab'){A.tab=b.dataset.v;return render()}
    if(a==='aqRetry'){A.err='';return render()}
    if(a==='aqImport')return pick.click();
    if(a==='aqAddLog'||a==='aqAddNote'){const name=a==='aqAddNote'?'start':b.dataset.v;if(name==='start'&&!isAdm())return;
      try{const [r]=await insert([row(name,Math.max(0,...of(name).map(r=>r.pos))+1,{})]);render();
        const c=document.querySelector(name==='start'?`[data-note="${CSS.escape(String(r.id))}"]`:`.aqt td[data-id="${CSS.escape(String(r.id))}"][data-col="A"]`);if(c)c.focus()}catch(x){toast('Could not add: '+x.message)}return}
    if(a==='aqAdd'){try{const pos=Math.max(0,...clients().map(r=>r.pos))+1,[r]=await insert([row('data',pos,{J:STAGES[0]})]);A.q='';A.stage='';A.who='';A.sort='row';render();
      const w=document.getElementById('aqWrap');if(w)w.scrollTop=w.scrollHeight;const c=document.querySelector(`.aqt td[data-id="${CSS.escape(String(r.id))}"][data-col="B"]`);if(c)c.focus()}catch(x){toast('Could not add: '+x.message)}return}
    if(a==='aqDel'){const r=find(b.dataset.id);if(!r||!isAdm()||!confirm('Delete '+(r.sheet==='afs:data'?r.cells.B||'row '+r.pos:'the row '+(show(r.cells.A)||'with no date'))+'? This cannot be undone.'))return;
      if(LIVE){const x=await sb().from('client_sheet').delete().eq('id',r.id);if(x.error)return toast('Could not delete: '+x.error.message)}A.rows.splice(A.rows.indexOf(r),1);return render()}
    if(a==='aqSnap'){if(A.busy)return;A.busy=true;try{await snap();toast("Today's figures recorded")}catch(x){toast('Could not record: '+x.message)}A.busy=false;return render()}
    if(a==='aqCsv'){const q=v=>{v=String(v==null?'':v);if(/^[=+\-@]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'},S=cfg();
      const csv=[['#',...COLS.map(c=>c[1])],...clients().map(r=>{const o=calc(r.cells,S);return[r.pos,...COLS.map(([k,,kind])=>kind==='c'?disp(k,o[k]):kind==='d'?show(r.cells[k]):r.cells[k])]})].map(x=>x.map(q).join(',')).join('\r\n');
      const l=document.createElement('a');l.href=URL.createObjectURL(new Blob(['﻿'+csv],{type:'text/csv'}));l.download='AFS-tracker.csv';l.click();setTimeout(()=>URL.revokeObjectURL(l.href),5000)}
  },true);

  /* Pick up changes made by other people or by the sheet sync while the page is open. */
  let saving=0;
  async function refetch(){
    if(!LIVE||!A.rows||A.loading||A.busy||saving||document.hidden||!onPage())return;
    const a=document.activeElement;if(a&&a.closest&&a.closest('[data-aq-page]')&&a.matches('input,select,[contenteditable]'))return;
    const before=A.rows,stamp=changes;
    try{const all=[];for(let f=0;;f+=500){const r=await sb().from('client_sheet').select(SEL).like('sheet','afs:%').order('sheet').order('pos').range(f,f+499);if(r.error)return;all.push(...r.data);if(r.data.length<500)break}
      if(stamp!==changes||saving||A.rows!==before)return;
      const sig=l=>JSON.stringify(l.map(r=>[r.id,r.pos,Object.entries(r.cells).sort()]).sort((x,y)=>String(x[0]).localeCompare(String(y[0]))));
      const now=document.activeElement;if(now&&now.closest&&now.closest('[data-aq-page]')&&now.matches('input,select,[contenteditable]'))return;
      if(sig(all)!==sig(before)){A.rows=all;render()}}catch(e){}
  }
  setInterval(refetch,20000);document.addEventListener('visibilitychange',refetch);

  const draw=window.render;let at=[0,0];
  window.render=function(){const a=document.activeElement;if(a&&a.matches&&a.matches('.aqt td[contenteditable],[data-note]'))return;
    const w=document.getElementById('aqWrap');if(w)at=[w.scrollLeft,w.scrollTop];const r=draw.apply(this,arguments);const n=document.getElementById('aqWrap');if(n){n.scrollLeft=at[0];n.scrollTop=at[1]}return r};
  const st=document.createElement('style');st.textContent=`[data-aq-page] .cvbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center}[data-aq-page] .cvbar select,[data-aq-page] .cvbar input{width:auto;margin:0}[data-aq-page] .cvbar .grow{flex:1}.aqtabs{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.aqgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:16px;margin:12px 0;align-items:start}
.aqwrap{overflow:auto;border:1px solid #b8c0d4;background:#fff;color:#111;margin-bottom:12px}.aqwrap.tall{max-height:72vh}.aqt{border-collapse:separate;border-spacing:0;width:100%;font-size:12px}.aqt th,.aqt td{border-right:1px solid #cbd2e1;border-bottom:1px solid #cbd2e1;padding:5px 7px;text-align:left;vertical-align:top;background:#fff;color:#111;text-transform:none}
.aqt thead th{background:#1c3a5e;color:#fff;position:sticky;top:0;z-index:3}.aqt.main{width:auto}.aqt.main th,.aqt.main td{min-width:96px;max-width:260px;white-space:pre-wrap;overflow-wrap:anywhere}.aqt.main .n{min-width:48px;width:48px;max-width:48px;box-sizing:border-box;position:sticky;left:0;z-index:2;white-space:nowrap;background:#e8ecf5;color:#111}
.aqt.main .a{position:sticky;left:48px;z-index:2;min-width:220px;font-weight:600}.aqt.main thead .n,.aqt.main thead .a{z-index:4}.aqt.main thead .n{background:#1c3a5e;color:#fff}.aqt td.in{background:#e3efff}.aqt td:focus{outline:2px solid #0b3bb5;outline-offset:-2px}.aqt td.in select{border:0;background:transparent;color:#111;font-size:12px;width:100%;min-width:130px}
.aqt tr.done td{background:#e3e3e3;color:#555}.aqt td.r-OVERDUE,.aqt tr td.r-OVERDUE{background:#f4b6b6;font-weight:700}.aqt td.r-RED{background:#f8cbcb}.aqt td.r-AMBER{background:#ffe9a8}.aqt td.r-GREEN{background:#cdebc8}.aqt td.warn{color:#8a5300;font-weight:700}.aqt td.bad{color:#c00000;font-weight:700}.aqx{border:0;background:none;color:#b3261e;cursor:pointer;padding:0 0 0 4px;font-size:14px;line-height:1}
.aqn[contenteditable]{background:#e3efff;color:#111;border-radius:6px;padding:6px 8px;min-height:1.4em;white-space:pre-wrap}.aqch{margin:0 0 12px;background:#fff;border:1px solid #cbd2e1;border-radius:10px;padding:10px;color:#14202a}.aqch figcaption{font-weight:700;margin-bottom:6px}.aqch svg{max-width:640px;display:block;margin:auto}`;document.head.appendChild(st);
  if(typeof ICON!=='undefined')ICON.afs='<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>';
  [NAV.adm,NAV.emp].forEach(nav=>{const g=nav&&nav.find(x=>x[0]==='Clients');if(g&&!g[1].some(x=>x[0]==='afs'))g[1].splice(2,0,['afs','AFS tracker'])});
  window.VIRTUOSO_AFS={_state:()=>A,calc,stats};
})();
