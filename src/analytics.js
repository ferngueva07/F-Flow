/* F-Flow: deterministic event-log cleaning, process metrics, and scenario analysis. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.Flow=api})(globalThis,()=>{
'use strict';
const columns=['case_id','activity','timestamp','department','duration_minutes','cost','status'];
const statuses=['completed','pending','cancelled'];
const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
const sum=a=>a.reduce((s,x)=>s+x,0);
const round=(v,d=1)=>Number(v.toFixed(d));
function csvParse(text){
 const rows=[];let row=[],field='',quoted=false;
 text=text.replace(/^\uFEFF/,'');
 for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){field+='"';i++}else if(c==='"')quoted=false;else field+=c}
 else if(c==='"'&&field==='')quoted=true;else if(c===','){row.push(field);field=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(v=>v.trim()!==''))rows.push(row);row=[];field=''}else field+=c}
 if(quoted)throw Error('Unclosed quoted CSV field.');
 row.push(field);if(row.some(v=>v.trim()!==''))rows.push(row);return rows;
}
function fromMatrix(matrix){if(!matrix.length)throw Error('The file has no rows.');const headers=matrix[0].map(x=>String(x??'').trim().toLowerCase().replace(/^\uFEFF/,''));if(new Set(headers).size!==headers.length)throw Error('Column names must be unique.');const missing=columns.filter(x=>!headers.includes(x));if(missing.length)throw Error('Missing columns: '+missing.join(', '));return matrix.slice(1).map(row=>Object.fromEntries(columns.map(c=>[c,row[headers.indexOf(c)]])))}
function clean(input){
 if(!Array.isArray(input)||!input.length)throw Error('No event records were found.');
 if(input.length>30000)throw Error('Maximum dataset size is 30,000 events.');
 const cleanRows=[],issues=[],seen=new Set();let invalid=0,duplicates=0,normalized=0;
 input.forEach((raw,i)=>{
 const x=raw&&typeof raw==='object'?raw:{};
 const case_id=String(x.case_id??'').trim(),activity=String(x.activity??'').trim(),department=String(x.department??'').trim();
 const time=x.timestamp instanceof Date?x.timestamp.toISOString():String(x.timestamp??'').trim();
 // Date/time is assumed UTC if timezone is omitted; reject ambiguous formats.
 const t=/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?$/i.test(time)?Date.parse(time.replace(' ','T')+(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(time)?'':'Z')):NaN;
 const duration_minutes=(x.duration_minutes==null||String(x.duration_minutes).trim()==='')?NaN:Number(x.duration_minutes),cost=(x.cost==null||String(x.cost).trim()==='')?NaN:Number(x.cost);
 const status=String(x.status??'').trim().toLowerCase();const errors=[];
 if(!case_id||!activity||!department)errors.push('missing case ID, activity, or department');
 if(!Number.isFinite(t))errors.push('invalid timestamp (use ISO date/time)');
 if(!Number.isFinite(duration_minutes)||duration_minutes<0||duration_minutes>5256000)errors.push('invalid duration');
 if(!Number.isFinite(cost)||cost<0||cost>1e12)errors.push('invalid cost');
 if(!statuses.includes(status))errors.push('status must be completed, pending, or cancelled');
 if(errors.length){invalid++;if(issues.length<200)issues.push({row:i+1,reason:errors.join('; ')});return}
 const e={case_id,activity,timestamp:new Date(t).toISOString(),department,duration_minutes,cost,status};
 const key=JSON.stringify(e);if(seen.has(key)){duplicates++;if(issues.length<200)issues.push({row:i+1,reason:'duplicate event removed'});return}
 seen.add(key);if([case_id,activity,department,status].some((v,j)=>v!==String([x.case_id,x.activity,x.department,x.status][j])))normalized++;
 cleanRows.push(e);
 });
 if(!cleanRows.length)throw Error('No valid records remained after validation.');
 return {events:cleanRows,quality:{original:input.length,valid:cleanRows.length,invalid,duplicates,normalized,issues}};
}
function demo(){
 let seed=41379;const rand=()=>{seed=(seed*16807)%2147483647;return(seed-1)/2147483646};const events=[];
 const departments=['Finance','Operations','IT','Procurement'];
 const stages=[['Request submitted',28,50],['Manager review',48,620],['Finance approval',35,1080],['Fulfillment',145,180],['Closed',12,40]];
 const start=Date.UTC(2026,9,5,8);for(let i=0;i<280;i++){
 const dep=departments[i%4];let time=start+(i*4.8*60+Math.floor(rand()*600))*60000;
 const pending=rand()<.055, cancelled=!pending&&rand()<.035;const lead=1+(dep==='Operations'?.4:dep==='IT'?.15:0);
 for(let j=0;j<stages.length;j++){
 const [activity,base,wait]=stages[j];if((pending||cancelled)&&j>2)break;
 const minutes=Math.max(2,Math.round(base*(.55+rand()*1.0)));
 const queue=j===0?0:Math.round(wait*(.15+rand()*2.0)*lead);
 time+=(queue+minutes)*60000;
 const status=j===2&&(pending||cancelled)?pending?'pending':'cancelled':'completed';
 events.push({case_id:'REQ-'+String(1001+i),activity,timestamp:new Date(time).toISOString(),department:dep,duration_minutes:minutes,cost:Math.round((minutes/60)*(j===3?42:36)*100)/100,status});
 if(j===2&&!pending&&!cancelled&&rand()<.10){
 const m=25;time+=(Math.round(200+rand()*500)+m)*60000;
 events.push({case_id:'REQ-'+String(1001+i),activity:'Manager review',timestamp:new Date(time).toISOString(),department:dep,duration_minutes:m,cost:15,status:'completed'});
 time+=(Math.round(400+rand()*700)+30)*60000;
 events.push({case_id:'REQ-'+String(1001+i),activity:'Finance approval',timestamp:new Date(time).toISOString(),department:dep,duration_minutes:30,cost:18,status:'completed'});
 }}
 }return events;
}
function caseGroups(events){
 const groups=new Map();for(const e of events){if(!groups.has(e.case_id))groups.set(e.case_id,[]);groups.get(e.case_id).push(e)}
 return [...groups.entries()].map(([case_id,ev])=>{
 ev.sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp));const first=ev[0],last=ev.at(-1),start=Date.parse(first.timestamp)-first.duration_minutes*60000,end=Date.parse(last.timestamp);
 return {case_id,department:first.department,start:new Date(start).toISOString(),end:last.timestamp,status:last.status,cycle_hours:(end-start)/3600000,work_hours:sum(ev.map(e=>e.duration_minutes))/60,cost:sum(ev.map(e=>e.cost)),event_count:ev.length,rework:ev.length-new Set(ev.map(e=>e.activity)).size,events:ev};
 });
}
function analyze(events,{department='all',period='all',sla=48}={}){
 let cases=caseGroups(events);const latest=Math.max(...cases.map(c=>Date.parse(c.end)));if(department!=='all')cases=cases.filter(c=>c.department===department);if(period!=='all')cases=cases.filter(c=>Date.parse(c.start)>=latest-Number(period)*86400000);
 const completed=cases.filter(c=>c.status==='completed'),late=completed.filter(c=>c.cycle_hours>sla);
 const stages=new Map(),transitions=new Map(),variants=new Map();
 for(const c of cases){const path=c.events.map(e=>e.activity);const key=JSON.stringify(path);variants.set(key,(variants.get(key)||0)+1);
 c.events.forEach((e,i)=>{let s=stages.get(e.activity);if(!s){s={activity:e.activity,count:0,waitCount:0,wait:0,work:0,cost:0};stages.set(e.activity,s)}
 s.count++;s.work+=e.duration_minutes;s.cost+=e.cost;
 if(i>0){const prev=c.events[i-1];const wait=Math.max(0,(Date.parse(e.timestamp)-Date.parse(prev.timestamp))/60000-e.duration_minutes);s.wait+=wait;s.waitCount++;
 const k=JSON.stringify([prev.activity,e.activity]);transitions.set(k,(transitions.get(k)||0)+1)}
 });
 }
 const stageList=[...stages.values()].map(s=>({...s,avg_wait:s.waitCount?s.wait/s.waitCount/60:0,avg_work:s.work/s.count/60})).sort((a,b)=>b.wait-a.wait||b.work-a.work);
 const weeks=new Map();for(const c of completed){const d=new Date(c.start);d.setUTCHours(0,0,0,0);d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));const k=d.toISOString().slice(0,10);if(!weeks.has(k))weeks.set(k,[]);weeks.get(k).push(c)}
 const weekly=[...weeks.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([week,vals])=>({week,cycle:avg(vals.map(c=>c.cycle_hours)),count:vals.length,compliance:vals.filter(c=>c.cycle_hours<=sla).length/vals.length*100}));
 return {cases,completed,late,caseCount:cases.length,eventCount:sum(cases.map(c=>c.event_count)),avgCycle:avg(completed.map(c=>c.cycle_hours)),compliance:completed.length?(1-late.length/completed.length)*100:null,totalCost:sum(cases.map(c=>c.cost)),avgCost:avg(cases.map(c=>c.cost)),reworkCases:cases.filter(c=>c.rework).length,stages:stageList,bottleneck:stageList[0]?.wait>0?stageList[0]:null,transitions:[...transitions].map(([k,count])=>({from:JSON.parse(k)[0],to:JSON.parse(k)[1],count})).sort((a,b)=>b.count-a.count),variants:[...variants].map(([k,count])=>({path:JSON.parse(k),count})).sort((a,b)=>b.count-a.count),weekly,sla};
}
function simulate(analysis,{activity,waitReduction,workReduction,monthlyVolume,hourlyRate,investment}){
 const completed=analysis.completed;
 const outcomes=completed.map(c=>{let saving=0,work=0;
 c.events.forEach((e,i)=>{if(e.activity!==activity)return;const wait=i?Math.max(0,(Date.parse(e.timestamp)-Date.parse(c.events[i-1].timestamp))/60000-e.duration_minutes):0;saving+=(wait*waitReduction/100+e.duration_minutes*workReduction/100)/60;work+=e.duration_minutes*workReduction/100/60});
 return {after:Math.max(0,c.cycle_hours-saving),work};
 });
 const projected=avg(outcomes.map(c=>c.after)),workHours=avg(outcomes.map(c=>c.work)),annualSavings=workHours*monthlyVolume*12*hourlyRate;
 return {projected,cycleSaved:Math.max(0,analysis.avgCycle-projected),projectedSLA:outcomes.length?outcomes.filter(c=>c.after<=analysis.sla).length/outcomes.length*100:null,workHours,annualSavings,netSavings:annualSavings-investment,roi:investment?(annualSavings-investment)/investment*100:null,payback:annualSavings?investment/(annualSavings/12):null};
}
function toCSV(rows,cols=columns){const enc=v=>{let s=String(v??'');if(typeof v==='string'&&/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};return [cols.map(enc).join(','),...rows.map(r=>cols.map(c=>enc(r[c])).join(','))].join('\r\n')}
return {columns,avg,sum,round,csvParse,fromMatrix,clean,demo,caseGroups,analyze,simulate,toCSV};
});
