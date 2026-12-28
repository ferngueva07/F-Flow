// Integration tests execute the real application in a minimal DOM test double.
// They verify state, event handlers and rendered HTML, not browser layout/focus behavior.
const {test}=require('node:test'), assert=require('node:assert/strict');
const vm=require('node:vm'), fs=require('node:fs'), path=require('node:path');
const Flow=require('../dist/analytics.js');
const source=fs.readFileSync(path.join(__dirname,'../dist/app.js'),'utf8');
const index=fs.readFileSync(path.join(__dirname,'../dist/index.html'),'utf8');
function harness(){
 const nodes=new Map(), listeners={};
 const get=(selector)=>{if(!nodes.has(selector)){
  const n={innerHTML:'',textContent:'',value:'',open:false,isConnected:true,disabled:false,
   classList:{add(){},remove(){},toggle(){}},addEventListener(event,fn){this[event+'Listener']=fn},
   focus(){document.activeElement=this},setSelectionRange(){},click(){this.clicked=true;return this.onclick?.()},
   showModal(){this.open=true},close(){this.open=false;this.closeListener?.()}};
  nodes.set(selector,n);
 }return nodes.get(selector)};
 const document={activeElement:null,querySelector(s){if(s==='.sidebar')return get(s);
   if(s.startsWith('#')&&[index,get('#content').innerHTML,get('#import-body').innerHTML,get('#case-dialog-body').innerHTML,get('#case-detail-pane').innerHTML].some(html=>html.includes('id="'+s.slice(1)+'"')))return get(s);
   return null},
  querySelectorAll(){return []},addEventListener(e,f){listeners[e]=f}};
 const context=vm.createContext({Flow,document,location:{hash:''},window:{addEventListener(){},scrollTo(){}},setTimeout(){return 1},clearTimeout(){},performance,initSqlJs:()=>require('../dist/vendor/sql-wasm.js')({locateFile:f=>path.resolve(__dirname,'../dist/vendor',f)}),console});
 vm.runInContext(source,context);
 return {get,context,read:s=>vm.runInContext(s,context),run:s=>vm.runInContext(s,context),listeners};
}
const events=[{case_id:'A',activity:'Intake',timestamp:'2026-11-01T05:27:00.123456Z',department:'Finance',duration_minutes:30,cost:10,status:'completed'},{case_id:'A',activity:'Approval',timestamp:'2026-11-02T12:00:00.654321Z',department:'Finance',duration_minutes:30,cost:20,status:'completed'}];
const file=(name,text)=>({name,size:Buffer.byteLength(text),text:async()=>text});
async function load(h,f){h.context.file=f;await h.run('importFile(file)')}
test('global import opens modal from current page, shows quality, and stays on the selected page',async()=>{
 const h=harness();h.run("navigate('process')");h.get('#top-upload').click();
 assert.equal(h.get('#import-dialog').open,true);assert.equal(h.read('state.page'),'process');
 assert.match(h.get('#import-body').innerHTML,/Choose file/);
 await load(h,file('workflow.csv',Flow.toCSV([...events,events[0],{...events[1],cost:-1}])));
 assert.equal(h.read('state.page'),'process');assert.equal(h.context.location.hash,'process');assert.equal(h.read('state.quality.valid'),2);
 assert.equal(h.read('state.quality.invalid'),1);assert.equal(h.read('state.quality.duplicates'),1);
 assert.match(h.get('#import-body').innerHTML,/Import successful/);assert.match(h.get('#import-body').innerHTML,/Invalid removed/);
 assert.match(h.get('#content').innerHTML,/Intake/);assert.ok(h.read('metrics().avgCycle')>30);
 h.get('#modal-done').click();assert.equal(h.get('#import-dialog').open,false);assert.equal(h.read('state.page'),'process');
});
test('quality review preserves cleaned rows and rejected-row log in Data Explorer',async()=>{
 const h=harness();await load(h,file('review.csv',Flow.toCSV([...events,{...events[0],status:'invalid'}])));
 h.get('#modal-review').click();assert.equal(h.read('state.page'),'data');assert.equal(h.get('#import-dialog').open,false);
 assert.match(h.get('#content').innerHTML,/Cleaning log/);assert.match(h.get('#content').innerHTML,/status must be completed/);assert.match(h.get('#content').innerHTML,/Cleaned event log/);
 assert.match(h.get('#content').innerHTML,/Download sample CSV/);assert.match(h.get('#content').innerHTML,/Export cleaned CSV/);
});
test('invalid import stays on current page, displays error, and preserves the previous dataset; retry works',async()=>{
 const h=harness();h.run("navigate('data')");h.get('#top-upload').click();await load(h,file('bad.csv','wrong,columns\nabc,def'));
 assert.equal(h.read('state.page'),'data');assert.equal(h.read('state.demo'),true);
 assert.match(h.get('#import-body').innerHTML,/Missing columns/);assert.match(h.get('#import-body').innerHTML,/previous dataset is unchanged/);
 await load(h,file('retry.json',JSON.stringify(events)));assert.equal(h.read('state.page'),'data');assert.equal(h.read('state.demo'),false);assert.equal(h.read('state.events.length'),2);
});
test('cancel and oversized file leave the previous dataset intact',async()=>{
 const h=harness();h.get('#top-upload').click();h.get('#modal-cancel').click();assert.equal(h.get('#import-dialog').open,false);
 assert.equal(h.read('state.demo'),true);await load(h,{name:'huge.csv',size:11*1024*1024,text:async()=>{throw Error('must not read')}});
 assert.match(h.get('#import-body').innerHTML,/over 10 MB/);assert.equal(h.read('state.demo'),true);
});
test('Data Explorer drop opens same validation modal and remains in Data Explorer on success',async()=>{
 const h=harness();h.run("navigate('data')");h.get('#dropzone').ondrop({preventDefault(){},dataTransfer:{files:[file('drop.csv',Flow.toCSV(events))]}});
 await new Promise(r=>setImmediate(r));assert.equal(h.read('state.page'),'data');assert.match(h.get('#import-body').innerHTML,/Import successful/);
});

test('Overview import stays on Overview and the same data appears in every analytics section and SQLite',async()=>{
 const h=harness();h.run("navigate('overview')");
 h.get('#top-upload').click();await load(h,file('shared.csv',Flow.toCSV(events)));
 assert.equal(h.read('state.page'),'overview');assert.equal(h.read('state.name'),'shared.csv');assert.match(h.get('#content').innerHTML,/shared.csv/);
 h.get('#modal-done').click();assert.equal(h.read('state.page'),'overview');
 for(const page of ['process','data','simulation','reports','sql']){
  h.run("navigate('"+page+"')");
  assert.equal(h.read('state.events.length'),2);assert.equal(h.read('metrics().caseCount'),1);
 }
 // Wait for the actual bundled SQLite module, then query the imported dataset.
 for(let i=0;i<200&&h.read('state.sqlLoading');i++)await new Promise(r=>setTimeout(r,5));
 assert.equal(h.read('state.db!==null'),true,h.read('state.sqlError'));
 h.run("state.query='SELECT COUNT(*) AS imported_events FROM event_log'");
 await h.run('runSQL()');assert.equal(h.read('state.sqlResult.rows[0][0]'),2);
 // Import while SQL is active: old SQL data must be cleared/rebuilt, not reused.
 await load(h,file('one.csv',Flow.toCSV([events[0]])));assert.equal(h.read('state.page'),'sql');
 for(let i=0;i<200&&h.read('state.sqlLoading');i++)await new Promise(r=>setTimeout(r,5));
 await h.run('runSQL()');assert.equal(h.read('state.sqlResult.rows[0][0]'),1);
});

function clickData(h,dataset){h.listeners.click({target:{closest:()=>({dataset})}})}
test('trend metric and week selections use real weekly analytics',()=>{
 const h=harness();h.run("navigate('overview')");
 const latest=h.read('metrics().weekly.at(-1).week'),first=h.read('metrics().weekly[0].week');
 assert.equal(h.read('state.trendWeek'),latest);
 clickData(h,{trend:'count'});assert.equal(h.read('state.trendMode'),'count');assert.match(h.get('#content').innerHTML,/data-trend="count" aria-pressed="true"/);
 clickData(h,{week:first});assert.equal(h.read('state.trendWeek'),first);assert.match(h.get('#content').innerHTML,/week-column selected/);
 clickData(h,{trend:'compliance'});assert.equal(h.read('state.trendMode'),'compliance');assert.match(h.get('#content').innerHTML,/data-trend="compliance" aria-pressed="true"/);
 assert.ok(h.read('metrics().weekly.every(w=>w.compliance>=0&&w.compliance<=100)'));
});
test('activity inspector selects an activity and models that same activity',()=>{
 const h=harness();clickData(h,{stage:'Manager review'});
 assert.equal(h.read('state.page'),'process');assert.equal(h.read('state.selectedStage'),'Manager review');assert.match(h.get('#content').innerHTML,/Selected activity<\/span><h3>Manager review/);
 clickData(h,{action:'simulate-stage'});assert.equal(h.read('state.page'),'simulation');assert.equal(h.read('state.sim.activity'),'Manager review');
});
test('observed path selection updates workflow; event log sorts columns both directions',()=>{
 const h=harness();h.run("navigate('process')");assert.ok(h.read('metrics().variants.length>1'));
 clickData(h,{variant:'1'});assert.equal(h.read('state.variantIndex'),1);assert.match(h.get('#content').innerHTML,/value="1" selected/);
 h.run("navigate('data')");clickData(h,{sort:'cost'});assert.equal(h.read('state.sortDirection'),1);assert.match(h.get('#content').innerHTML,/aria-sort="ascending"><button class="sort-head" data-sort="cost"/);
 clickData(h,{sort:'cost'});assert.equal(h.read('state.sortDirection'),-1);assert.match(h.get('#content').innerHTML,/aria-sort="descending"><button class="sort-head" data-sort="cost"/);
});

test('Home is the starter page with top tabs, actual case preview and direct launch',()=>{
 const h=harness();assert.equal(h.read('state.page'),'home');assert.match(index,/<nav class="top-tabs"/);assert.doesNotMatch(index,/<aside class="sidebar"/);
 assert.match(h.get('#content').innerHTML,/Understand how/);assert.match(h.get('#content').innerHTML,/Case 1 of 280/);
 const first=h.read('Flow.caseGroups(state.events)[0].case_id');
 clickData(h,{action:'case-next'});assert.equal(h.read('state.homeCase'),1);assert.equal(h.read('state.homeEvent'),0);assert.match(h.get('#content').innerHTML,/Case 2 of 280/);
 assert.notEqual(first,h.read('Flow.caseGroups(state.events)[state.homeCase].case_id'));
 clickData(h,{homeEvent:'1'});assert.equal(h.read('state.homeEvent'),1);assert.match(h.get('#content').innerHTML,/data-home-event="1" aria-pressed="true"/);
 clickData(h,{page:'overview'});assert.equal(h.read('state.page'),'overview');assert.match(h.get('#content').innerHTML,/Performance summary/);
});
test('Home import updates preview and remains on Home',async()=>{
 const h=harness();await load(h,file('own-log.csv',Flow.toCSV(events)));h.get('#modal-done').click();
 assert.equal(h.read('state.page'),'home');assert.match(h.get('#content').innerHTML,/own-log.csv/);assert.match(h.get('#content').innerHTML,/Case 1 of 1/);
 clickData(h,{page:'overview'});assert.equal(h.read('metrics().eventCount'),2);
});
test('department comparison filters the full overview and clears on second click',()=>{
 const h=harness();h.run("navigate('overview')");const initial=h.read('metrics().caseCount');
 clickData(h,{dept:'Finance'});assert.equal(h.read('state.department'),'Finance');assert.ok(h.read('metrics().caseCount')<initial);assert.match(h.get('#content').innerHTML,/data-dept="Finance" aria-pressed="true"/);
 clickData(h,{dept:'Finance'});assert.equal(h.read('state.department'),'all');assert.equal(h.read('metrics().caseCount'),initial);
});

test('global case finder opens without navigation and supports real search, status and cost sorting',()=>{
 const h=harness();h.run("navigate('process')");h.get('#find-case').click();
 assert.equal(h.get('#case-dialog').open,true);assert.equal(h.read('state.page'),'process');assert.equal(h.read('matchingCases().length'),280);
 const selected=h.read('caseView.selected');h.get('#case-search').value=selected;h.get('#case-search').selectionStart=selected.length;h.get('#case-search').oninput();
 assert.ok(h.read('matchingCases().some(c=>c.case_id===caseView.selected)'));
 h.get('#case-search').value='';h.get('#case-search').oninput();h.get('#case-status-filter').onchange({target:{value:'completed'}});
 assert.equal(h.read('matchingCases().length'),252);h.get('#case-sort').onchange({target:{value:'cost'}});
 assert.ok(h.read('matchingCases()[0].cost>=matchingCases()[1].cost'));
 h.get('#case-dialog-close').click();assert.equal(h.get('#case-dialog').open,false);assert.equal(h.read('state.page'),'process');
});
test('case ID links open the selected actual case and each event can be inspected and navigated',async()=>{
 const h=harness();await load(h,file('cases.csv',Flow.toCSV(events)));h.get('#modal-done').click();
 h.run("navigate('data')");assert.match(h.get('#content').innerHTML,/data-case-id="A"/);clickData(h,{caseId:'A'});
 assert.equal(h.read('selectedDrawerCase().case_id'),'A');assert.match(h.get('#case-dialog-body').innerHTML,/Intake/);
 clickData(h,{pickEvent:'1'});assert.equal(h.read('caseView.event'),1);assert.match(h.get('#case-detail-pane').innerHTML,/data-pick-event="1" aria-pressed="true"/);
 assert.ok(Math.abs(h.read('eventWait(selectedDrawerCase().events,1)')-1803.00885)<0.001);
});
test('weekly and SLA drilldowns use the dashboard cohort without mutating dashboard filters',()=>{
 const h=harness();h.run("navigate('overview')");const week=h.read('state.trendWeek');
 clickData(h,{action:'inspect-week'});assert.ok(h.read('caseView.cases.length')>0);
 assert.ok(h.read('caseView.cases.every(c=>c.status==="completed"&&startWeek(c)===state.trendWeek)'));h.get('#case-dialog-close').click();
 clickData(h,{action:'inspect-late'});assert.equal(h.read('caseView.cases.length'),h.read('metrics().late.length'));
 assert.ok(h.read('caseView.cases.every(c=>c.cycle_hours>state.sla)'));assert.equal(h.read('state.department'),'all');assert.equal(h.read('state.trendWeek'),week);
});
test('activity case drilldown and simulator presets are genuinely connected',()=>{
 const h=harness();clickData(h,{stage:'Manager review'});clickData(h,{action:'inspect-stage-cases'});
 assert.ok(h.read('caseView.cases.length')>0);assert.ok(h.read('caseView.cases.every(c=>c.events.some(e=>e.activity==="Manager review"))'));
 h.get('#case-dialog-close').click();clickData(h,{action:'simulate-stage'});clickData(h,{preset:'queue'});
 assert.equal(h.read('state.sim.waitReduction'),40);assert.equal(h.read('state.sim.workReduction'),0);assert.equal(h.read('F.simulate(metrics(),state.sim).annualSavings'),0);
 clickData(h,{preset:'work'});assert.equal(h.read('state.sim.waitReduction'),0);assert.equal(h.read('state.sim.workReduction'),30);
 assert.ok(h.read('F.simulate(metrics(),state.sim).annualSavings')>0);
});
