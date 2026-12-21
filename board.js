"use strict";
const STAGES=[["seen","Seen"],["maybe","Maybe"],["like","Shortlisted"],["price","Price Asked"],["visit","Visited"],["final","Final"]];
const PICKED=["like","price","visit","final"];
const owner=BOOT.role==="owner",buyer=BOOT.role==="buyer";
// the two fields this person writes their own view into (the owner marks stages instead)
const MY=buyer?["buyer","comment"]:["family","familyComment"];
const OUR_TABS=[["active","All Active"],["new","New"],["res","Researched"],...STAGES.slice(0,3),
  owner?["fam","Family said"]:["mine","My answers"],["buyer","Buyer said"],...STAGES.slice(3),["reject","Rejected"]];
const TABS=buyer?[["picks","Our picks"],["open","Not answered"],["Yes","Yes"],["Maybe","Maybe"],["No","No"],["out","Ruled out"],["res","Researched"],["browse","Browse all"]]:OUR_TABS;
const FILTERED=["active","new","browse"];
const REASONS=["Too far","Builder","Too small","Too expensive","Delivery","Area","Legal / papers","Other"];
const BULK="Outside filters";
const DEF={tab:TABS[0][0],q:"",budget:"2.5",km:"10",builder:"all",type:"all",carpet:"0",date:"any",sort:"km",expired:true,bhk:true,complaints:false};
const SLOT="shilpa-filters-"+BOOT.role;
let projects=[],notes={},analysis={},mine={},openA=new Set(),F={...DEF},shown=60,open=new Set(),armed=false,adding=false,pending=0;

const $=id=>document.getElementById(id);
const el=(tag,attrs={},...kids)=>{const n=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){if(k.startsWith("on"))n[k]=v;else if(v!==false&&v!=null)n.setAttribute(k,v===true?"":v)}
  n.append(...kids.filter(k=>k!==null&&k!==false&&k!==undefined&&k!==""));return n};
const link=(t,u,cls="btn")=>el("a",{class:cls,href:u,rel:"noopener noreferrer"},t);
const get=p=>mine[p.key]||{};
const status=p=>get(p).status||"";
const said=(p,who,comment)=>!!(get(p)[who]||get(p)[comment]);
const noteFor=a=>notes[a.rera.split("/").slice(-2).join("/")];
const warnings=p=>[...new Set(p.phases.map(noteFor).filter(Boolean))];
const today=()=>new Date().toISOString().slice(0,10);
const minKm=list=>Math.min(...list.map(a=>a.km===null?999:a.km));
const maxCarpet=p=>Math.max(...p.phases.map(a=>Math.max(a.c3||0,a.c4||0)));
const firstDate=p=>p.phases.map(a=>a.date).filter(d=>/^\d{4}/.test(d)).sort()[0]||"9999";
const years=list=>[...new Set(list.map(a=>(a.date||"").slice(0,4)).filter(Boolean))].sort().join(", ");

// light / dark: follows the phone or PC until the button is used once
function paint(t){document.documentElement.setAttribute("data-theme",t);$("theme").textContent=t==="dark"?"Light mode":"Dark mode"}
function themeStart(){let t=BOOT.theme;try{t=t||localStorage.getItem("shilpa-theme")}catch(e){}
  paint(t||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"))}
$("theme").onclick=()=>{const t=document.documentElement.getAttribute("data-theme")==="dark"?"light":"dark";paint(t);
  try{localStorage.setItem("shilpa-theme",t)}catch(e){}tell({shilpaTheme:t})};
// the app page around us remembers these for next time
function tell(msg){try{window.top.postMessage(msg,"*")}catch(e){}}

function sync(text,bad){const s=$("sync");s.textContent=text;s.className=bad?"bad":""}
function call(fn,done,fail,...args){
  google.script.run.withSuccessHandler(done)
    .withFailureHandler(e=>{if(fail)fail();sync("Not saved / not loaded: "+e.message,true)})[fn](BOOT.key,...args);
}
function send(changes){
  pending++;sync("Saving...");
  call("save",()=>{if(!--pending)sync("Saved")},()=>{pending--},changes);
}
function set(p,patch,redraw=true){mine[p.key]={...get(p),...patch};send({[p.key]:patch});redraw?render():tabs()}
function setMany(items,patch){const changes={};for(const p of items){mine[p.key]={...get(p),...patch};changes[p.key]=patch}armed=false;send(changes);render()}

function phaseOk(x){
  if(F.expired&&x.expired)return false;
  if(F.bhk&&x.bhk==="not stated")return false;
  if(F.complaints&&Number(x.complaints)>0)return false;
  if(F.km!=="all"){if(F.km==="unknown"){if(x.km!==null)return false}else if(x.km===null||x.km>Number(F.km))return false}
  if(F.type==="villa"&&!x.villa)return false;
  if(F.type==="flat"&&x.villa&&!/apartment/i.test(x.type))return false;
  if(Number(F.carpet)&&!(Math.max(x.c3||0,x.c4||0)>=Number(F.carpet)))return false;
  const y=Number((x.date||"").slice(0,4));
  if(F.date==="past"&&!(x.date&&x.date<today()))return false;
  if(F.date==="2028"&&!(y&&y<=2028))return false;
  if(F.date==="2030"&&!(y&&y<=2030))return false;
  if(F.date==="later"&&!(y>=2031))return false;
  return true;
}
function matches(p,t,q){
  const d=get(p),s=status(p);
  if(q){const hay=(p.name+" "+p.phases.map(a=>a.builder+" "+a.village+" "+a.rera).join(" ")).toLowerCase();if(!hay.includes(q.toLowerCase()))return false}
  // tabs made from marks ignore the filters, so nothing you marked disappears
  if(t==="res")return !!analysis[p.key];
  if(t==="out")return s==="reject";
  if(t==="picks")return PICKED.includes(s);
  if(t==="open")return PICKED.includes(s)&&!d.buyer;
  if(t==="Yes"||t==="Maybe"||t==="No")return d.buyer===t;
  if(t==="fam"||t==="mine")return said(p,"family","familyComment");
  if(t==="buyer")return said(p,"buyer","comment");
  if(!FILTERED.includes(t))return s===t;
  if(t==="new"&&s)return false;
  if(q)return true; // a search looks past the filters
  if(s==="reject")return false;
  if(p.added)return true;
  if(F.builder==="big"&&!p.big)return false;
  return p.phases.some(phaseOk);
}
function list(){
  const by={km:(a,b)=>minKm(a.phases)-minKm(b.phases),carpet:(a,b)=>maxCarpet(b)-maxCarpet(a),date:(a,b)=>firstDate(a).localeCompare(firstDate(b)),
    name:(a,b)=>a.name.localeCompare(b.name),price:(a,b)=>(Number(get(a).price)||999)-(Number(get(b).price)||999)};
  return projects.filter(p=>matches(p,F.tab,F.q)).sort(by[F.sort]||by.km);
}

function keepFilters(){const v=JSON.stringify({...F,q:""});
  try{localStorage.setItem(SLOT,v)}catch(e){}
  tell({shilpaFilters:v})}
function change(patch){Object.assign(F,patch);shown=60;armed=false;keepFilters();render()}

function tabs(){
  $("tabs").replaceChildren(...TABS.map(([k,label])=>
    el("button",{class:F.tab===k?"on":"","data-tab":k,onclick:()=>change({tab:k})},label+" ("+projects.filter(p=>matches(p,k,"")).length+")")),
    el("button",{onclick:start},"Refresh"));
  // keep the chosen tab visible in the sideways-scrolling row
  const box=$("tabs"),on=box.querySelector(".on");
  if(on){const d=on.getBoundingClientRect().left-box.getBoundingClientRect().left;
    if(d<0||d+on.offsetWidth>box.clientWidth)box.scrollLeft+=d-8}
}

function filters(){
  const pick=(label,key,opts)=>{const s=el("select",{"data-f":key,onchange:e=>change({[key]:e.target.value})},...opts.map(([v,t])=>el("option",{value:v},t)));s.value=F[key];return el("label",{},label,s)};
  const chk=(label,key)=>el("label",{class:"chk"},el("input",{"data-f":key,type:"checkbox",checked:F[key],onchange:e=>change({[key]:e.target.checked})}),label);
  $("filters").replaceChildren(
    pick("Distance","km",[["5","5 km"],["10","10 km"],["15","15 km"],["20","20 km"],["30","30 km"],["unknown","Unknown"],["all","All"]]),
    pick("Builder","builder",[["all","All"],["big","Top brands only"]]),
    pick("Type","type",[["all","Both"],["flat","Flat"],["villa","Villa / Row House"]]),
    pick("Min carpet","carpet",[["0","Any"],["900","900 sqft"],["1000","1000 sqft"],["1200","1200 sqft"],["1400","1400 sqft"],["1800","1800 sqft"]]),
    pick("Delivery","date",[["any","Any"],["past","Date passed (ready?)"],["2028","By 2028"],["2030","By 2030"],["later","2031 or later"]]),
    pick("Sort by","sort",[["km","Nearest"],["carpet","Largest size"],["date","Earliest delivery"],["price","Lowest price"],["name","Name"]]),
    chk("Hide RERA expired","expired"),chk("Confirmed 3BHK+ only","bhk"),chk("Hide with complaints","complaints"),
    el("button",{id:"reset",onclick:()=>{change({...DEF,tab:F.tab,q:F.q,budget:F.budget});filters()}},"Reset filters"));
}

function header(){
  const q=el("input",{type:"search",id:"q",placeholder:"Search name, builder, village",style:"flex:1;min-width:160px",oninput:e=>{F.q=e.target.value;shown=60;render()}});
  const row=el("div",{class:"row",style:"margin-top:4px"},q,
    el("button",{class:"phone",id:"fbtn",onclick:()=>$("filters").classList.toggle("open")},"Filters"),
    buyer?null:el("button",{id:"add",onclick:()=>{adding=!adding;addForm()}},"+ Add project"));
  document.querySelector("header").insertBefore(row,$("filters"));
}

function addForm(){
  if(!adding)return $("form").replaceChildren();
  const field=(ph,tag="input")=>el(tag,{placeholder:ph});
  const name=field("Project name (from the hoarding)"),builder=field("Builder"),area=field("Area / landmark"),note=field("Note: price on board, phone, anything","textarea");
  const btn=el("button",{class:"on",id:"saveNew",onclick:()=>{
    if(!name.value.trim())return name.focus();
    btn.disabled=true;sync("Saving...");
    call("addProject",p=>{projects.push(p);mine[p.key]={status:"seen",note:note.value};adding=false;addForm();sync("Saved");change({tab:"seen"})},
      ()=>{btn.disabled=false},{name:name.value,builder:builder.value,area:area.value,note:note.value});
  }},"Save project");
  $("form").replaceChildren(el("div",{class:"p form"},name,builder,area,note,btn));
}

function bulk(items){
  const bar=[el("span",{},items.length+" projects shown")];
  if(!FILTERED.includes(F.tab))bar.push(el("span",{},"(filters do not apply on this tab)"));
  if(owner&&F.tab==="active"&&!F.q){
    const keys=new Set(items.map(p=>p.key));
    // anything anybody has marked or written on is never removed in bulk
    const outside=projects.filter(p=>!keys.has(p.key)&&!status(p)&&!get(p).note&&!said(p,"family","familyComment")&&!said(p,"buyer","comment"));
    if(outside.length)bar.push(el("button",{id:"lock",class:armed?"on":"",onclick:()=>{if(!armed){armed=true;return render()}setMany(outside,{status:"reject",reason:BULK})}},
      armed?"Confirm: reject "+outside.length+" projects":"Lock filters (reject "+outside.length+" outside)"));
    if(armed)bar.push(el("button",{id:"cancel",onclick:()=>{armed=false;render()}},"Cancel"));
  }
  const byFilter=owner&&F.tab==="reject"?projects.filter(p=>status(p)==="reject"&&get(p).reason===BULK):[];
  if(byFilter.length)bar.push(el("button",{id:"restore",onclick:()=>setMany(byFilter,{status:"",reason:""})},"Restore all removed by filters ("+byFilter.length+")"));
  $("bar").replaceChildren(...bar);
}

function myAnswer(p){
  const d=get(p),view=MY[0];
  return ["Yes","Maybe","No"].map(v=>el("button",{class:d[view]===v?"on":"",onclick:()=>set(p,{[view]:d[view]===v?"":v})},v));
}
function commentBox(p){
  const field=MY[1];
  const box=el("textarea",{class:"comment",placeholder:"Your comment or question",onchange:e=>set(p,{[field]:e.target.value},false)});
  box.value=get(p)[field]||"";
  return el("div",{class:"act"},box);
}

const num=v=>Number(v);
const cr=v=>"Rs "+(Math.round(v*100)/100)+" Cr";
function fit(a){const B=num(F.budget),lo=a.price&&a.price.lo,hi=a.price&&a.price.hi;
  if(lo==null||hi==null)return "unknown";return hi<=B+1e-9?"fits":lo<=B+1e-9?"borderline":"over"}
const FITWORD={fits:"Fits",borderline:"Borderline",over:"Over budget",unknown:"Price not known"};
function tiered(text){
  // every [OFFICIAL] / [CREDIBLE] / [UNVERIFIED: detail] becomes a small badge, wherever it sits in the sentence
  const out=[],re=/\[(OFFICIAL|CREDIBLE|UNVERIFIED)(?::\s*([^\]]*))?\]\s*/g;let last=0,m;
  while((m=re.exec(text))){if(m.index>last)out.push(text.slice(last,m.index));
    out.push(el("span",{class:"tier "+m[1]},m[1]));if(m[2])out.push(" ("+m[2].trim()+")");if(/^[A-Za-z0-9(]/.test(text.slice(re.lastIndex)))out.push(" ");last=re.lastIndex}
  if(last<text.length)out.push(text.slice(last));
  return el("span",{},...out)}
const list_=(items,cls,title)=>items&&items.length?el("div",{class:cls||""},el("h3",{},title),el("ul",{},...items.map(t=>el("li",{},tiered(t))))):null;
function verdictBox(p,a){
  const f=fit(a),B=num(F.budget),pr=a.price||{};
  const box=el("div",{class:"verdict "+a.verdict},el("div",{},a.headline),
    el("div",{class:"hint"},el("span",{class:"chip "+f},FITWORD[f]+" at "+cr(B)),
      pr.lo!=null?"  All-in "+cr(pr.lo)+(pr.hi!=null&&pr.hi>pr.lo?" - "+cr(pr.hi):""):""));
  if(a.verdict==="ruled_out"&&a.ruled_for==="price"&&pr.lo!=null){
    box.append(el("div",{class:"hint"},f==="fits"||f==="borderline"?"At the budget you chose this is back in play: reconsider it.":"Comes back into play if the budget reaches about "+cr(pr.lo)+"."))}
  return box}
function analysisPanel(p,a){
  const pr=a.price||{},f=fit(a);
  const kv=el("div",{class:"kv"},el("b",{},"Asking price"),tiered(pr.asking||"Not found"),
    el("b",{},"All-in estimate"),el("span",{},pr.allin||"Not known"),
    el("b",{},"Budget check"),el("span",{},el("span",{class:"chip "+f},FITWORD[f]+" at "+cr(num(F.budget))),
      f==="over"&&pr.lo!=null?"  Over by "+cr(pr.lo-num(F.budget))+" at the lowest price.":""),
    ...(pr.calc?[el("b",{},"How we worked it out"),el("span",{},pr.calc)]:[]));
  return el("div",{class:"ana"},el("div",{},el("h3",{},"Price"),kv),
    list_(a.good,"g","What is good"),list_(a.bad,"b","Problems and risks"),list_(a.facts,"","Facts"),
    list_(a.check,"","Still to check"),list_(a.sources,"","Sources (researched "+(a.date||"")+")"))}
function guide(){
  const g=$("guide"),terms=[
   ["All-in price","Everything you pay to own it: the builder's price, 5% GST (only on a flat that is still being built), 7.6% stamp duty and registration, and extras such as car park, clubhouse, deposits and legal fees. Interiors are not included. Use the Budget box at the top to see how each project fits."],
   ["Carpet area vs saleable area","Carpet is the floor you can actually walk on inside the flat. 'Saleable' or 'super built-up' adds your share of corridors, lifts and clubhouse, and is usually 1.5 times the carpet. Ads show saleable; always compare the price per carpet sq ft."],
   ["OC (occupancy certificate)","The city's paper saying the building is finished and safe to live in. A ready home without an OC is a red flag."],
   ["A-khata / e-khata","The property tax record. An 'A' khata means fully approved. Banks lend and you can resell easily only with a proper khata in the seller's name."],
   ["K-RERA","The state regulator. Every project must register, show how much is built, how many units are sold and any complaints or court cases. We read these pages directly."],
   ["Borewell vs Cauvery (BWSSB)","Many projects here depend on borewells and water tankers. A real Cauvery connection from BWSSB is better; ask for it in writing."],
   ["Tags on every fact","OFFICIAL = government or the builder's own document. CREDIBLE = a major newspaper or named expert. UNVERIFIED = portals, brokers and blogs: asking prices only, not proof."],
   ["Ruled out","Projects we dropped, with the reason and numbers. If the budget or your wishes change, they can come back: tell us."]];
  g.replaceChildren(el("h3",{},"How to read this board"),el("dl",{},...terms.flatMap(([t,d])=>[el("dt",{},t),el("dd",{},d)])))}
function budgetBox(){const b=$("budget");
  b.replaceChildren(...["2.0","2.5","3.0","3.5","4.0"].map(v=>el("option",{value:v},"Rs "+v+" Cr")));
  b.value=["2.0","2.5","3.0","3.5","4.0"].includes(String(F.budget))?String(F.budget):"2.5";
  b.onchange=e=>change({budget:e.target.value})}
$("help").onclick=()=>{const g=$("guide");if(g.hidden)guide();g.hidden=!g.hidden};

function card(p){
  const d=get(p),s=status(p);
  const ok=p.phases.filter(phaseOk),use=FILTERED.includes(F.tab)&&ok.length?ok:p.phases;
  const x=[...use].sort((a,b)=>(a.km??999)-(b.km??999))[0];
  const km=minKm(use),sizes=use.map(a=>a.c3).filter(Boolean),four=use.map(a=>a.c4).filter(Boolean);
  const tags=[];const tag=(t,c="")=>tags.push(el("span",{class:"tag "+c},t));
  const stage=STAGES.find(([k])=>k===s);
  if(stage)tag(stage[1],"good");
  if(s==="reject")tag((buyer?"We ruled this out: ":"Rejected: ")+(d.reason||""),"bad");
  const viewTag=(who,v)=>tag(who+": "+v,v==="Yes"?"good":v==="No"?"bad":"warn");
  if(!buyer&&d.buyer)viewTag("Buyer",d.buyer);
  if(owner&&d.family)viewTag("Family",d.family);
  if(d.price)tag("Price "+d.price+" Cr","good");
  if(p.added)tag("Added by us");else{if(p.big)tag("Top brand","good");tag(use.some(a=>a.villa)?"Villa / Row House":"Flat")}
  if(sizes.length)tag("3BHK Carpet "+Math.round(Math.min(...sizes))+(Math.max(...sizes)>Math.min(...sizes)?"-"+Math.round(Math.max(...sizes)):"")+" sqft");
  if(four.length)tag("4BHK+ Carpet ~"+Math.round(Math.max(...four))+" sqft");
  if(years(use))tag("Delivery "+years(use));
  if(use.some(a=>a.date&&a.date<today()))tag("Date passed: check OC","warn");
  if(use.some(a=>a.expired))tag("RERA Expired","bad");
  if(use.some(a=>/^yes/i.test(a.litigation)))tag("Land Case Declared","bad");
  const comp=use.reduce((n,a)=>n+(Number(a.complaints)||0),0);
  if(comp)tag(comp+" Complaints","warn");
  if(!p.added&&use.every(a=>a.complaints==="not checked"))tag("Complaints Not Checked");

  const site=d.website?link("Website",d.website):link("Find website","https://www.google.com/search?q="+encodeURIComponent(p.name+" "+x.builder+" Bangalore official site"));
  const more=el("button",{onclick:()=>{open.has(p.key)?open.delete(p.key):open.add(p.key);render()}},open.has(p.key)?"Close":"Details");
  const why=analysis[p.key]?el("button",{class:openA.has(p.key)?"on":"","data-act":"analysis",onclick:()=>{openA.has(p.key)?openA.delete(p.key):openA.add(p.key);render()}},openA.has(p.key)?"Hide analysis":"Analysis"):null;
  const box=el("div",{class:"p "+s,"data-key":p.key},
    el("div",{class:"name"},p.name),
    el("div",{class:"meta"},[km===999?"Distance unknown":"~"+km+" km"+(x.basis!=="filed by builder"?" (estimated)":""),x.builder,x.village!=="not found"?x.village:""].filter(Boolean).join(" · ")),
    el("div",{},...tags),
    ...warnings(p).map(n=>el("div",{class:"note"},(owner?"Manager note: ":"Watch out: ")+n)));
  const A=analysis[p.key];
  if(A)box.append(verdictBox(p,A));
  const quote=(who,text)=>{if(text)box.append(el("div",{class:"note"},who+text))};
  if(!owner)quote("Our note: ",d.note);
  if(!buyer)quote("Buyer says: ",d.comment);
  if(owner)quote("Family says: ",d.familyComment);

  if(owner){
    const btn=(k,l)=>el("button",{class:s===k?"on":"",onclick:()=>set(p,{status:s===k?"":k,reason:""})},l);
    const rej=el("select",{class:"rej",onchange:e=>set(p,{status:e.target.value?"reject":"",reason:e.target.value})},
      el("option",{value:""},s==="reject"?"Restore":"Reject..."),...REASONS.map(r=>el("option",{value:r},r)));
    if(d.reason===BULK)rej.append(el("option",{value:BULK},BULK));
    rej.value=s==="reject"?d.reason:"";
    box.append(el("div",{class:"row act"},btn("seen","Seen"),btn("maybe","Maybe"),btn("like","Shortlist"),rej,site,why,more));
  }else{
    box.append(el("div",{class:"row act"},...myAnswer(p),site,why,more));
    // the comment box is on the card for projects in play, and under Details for the rest
    if(PICKED.includes(s)||d[MY[1]]||open.has(p.key))box.append(commentBox(p));
  }
  if(openA.has(p.key)&&A)box.append(analysisPanel(p,A));
  if(open.has(p.key))box.append(details(p,d,x));
  return box;
}

function details(p,d,x){
  const input=(field,attrs)=>{const n=el(attrs.tag||"input",{...attrs,"data-field":field,tag:null,onchange:e=>{
      let v=e.target.value.trim();
      if(field==="website"&&v&&!/^https?:\/\//i.test(v))v=e.target.value="https://"+v;
      set(p,{[field]:v},false)}});n.value=d[field]||"";return n};
  const map=x.lat&&x.long?link("Map","https://www.google.com/maps?q="+x.lat+","+x.long):link("Map (by name)","https://www.google.com/maps?q="+encodeURIComponent(p.name+" "+x.village+" Bangalore"));
  const edit=owner?[
    el("div",{class:"row stages"},el("span",{},"Stage:"),...STAGES.map(([k,l])=>el("button",{class:d.status===k?"on":"",onclick:()=>set(p,{status:d.status===k?"":k,reason:""})},l))),
    el("div",{class:"row"},el("span",{},"All-in price (Cr):"),input("price",{type:"number",step:"0.01",min:"0",inputmode:"decimal"})),
    input("website",{type:"url",placeholder:"Paste the project's official website"}),
    input("note",{tag:"textarea",placeholder:"Notes (family can read these; the buyer only if shortlisted)"})]:[];
  const phases=p.added?[]:p.phases.map(a=>el("div",{class:"phase"},[a.name,a.rera,a.km===null?"distance unknown":a.km+" km","delivery "+(a.date||"?"),"units "+a.units,"land "+a.acres+" acres",
      "water: "+a.water,"approval: "+a.authority,"land case: "+a.litigation,"complaints: "+a.complaints+(a.expired?" · RERA EXPIRED":"")].join(" · ")));
  return el("div",{class:"det"},...edit,el("div",{class:"row"},map,p.added?null:link("RERA portal","https://rera.karnataka.gov.in/viewAllProjects")),...phases);
}

const EMPTY={res:"Nothing researched yet.",out:"Nothing ruled out yet.",picks:"No picks from us yet. You can look around in Browse all.",open:"Nothing waiting for your answer.",
  fam:"No answers from family yet.",mine:"You have not answered on any project yet.",buyer:"No answers from the buyer yet."};
function render(){
  tabs();
  const items=list();bulk(items);
  $("list").replaceChildren(...items.slice(0,shown).map(card));
  if(!items.length)$("list").append(el("div",{class:"p"},F.q?"Nothing matches this search here.":EMPTY[F.tab]||"Nothing here yet."));
  $("more").hidden=items.length<=shown;$("more").textContent="Show more ("+(items.length-shown)+" left)";
}
// quiet update of everyone's marks when you come back to the page
function refresh(){call("getState",state=>{
  if(Object.keys(state).some(k=>!projects.find(p=>p.key===k)))return start();
  mine=state;sync("Up to date");render()},null)}
function start(){sync("Loading...");call("load",json=>{const data=JSON.parse(json);projects=data.projects;notes=data.notes;analysis=data.analysis||{};mine=data.state;sync("Up to date");filters();render()},null)}

$("more").onclick=()=>{shown+=60;render()};
themeStart();
if(!BOOT.role){sync("This link is not complete. Please ask for the full link.",true)}
else{
  try{F={...DEF,...JSON.parse(BOOT.filters||localStorage.getItem(SLOT)||"{}"),q:""}}catch(e){}
  // the buyer always starts on our picks, so a new one is not missed
  if(buyer||!TABS.some(([k])=>k===F.tab))F.tab=DEF.tab;
  budgetBox();header();start();
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&!pending&&projects.length&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))refresh()});
}
