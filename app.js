const main=document.getElementById("main");
const el=id=>document.getElementById(id);
const esc=value=>String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt=x=>(x*100).toFixed(1)+"%";
const label=s=>s==="oos"?"Send to review":s.replaceAll("_"," ");
const badge=(text,good)=>'<span class="status '+(good?"pass":"fail")+'">'+esc(text)+'</span>';
const dl=rows=>'<dl>'+rows.map(([a,b])=>'<div><dt>'+esc(a)+'</dt><dd>'+esc(b)+'</dd></div>').join("")+'</dl>';
const table=(head,rows)=>'<table><thead><tr>'+head.map(x=>'<th scope="col">'+esc(x)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+esc(x)+'</td>').join("")+'</tr>').join("")+'</tbody></table>';
const shell=(title,sub,body,aside)=>{
  main.innerHTML='<section class="intro"><h1>'+esc(title)+'</h1><p>'+esc(sub)+'</p></section><div class="grid"><section class="bench">'+body+'</section><aside class="notes">'+aside+'</aside></div>';
};
const resultBox='<div id="out" class="out" aria-live="polite"></div>';
let latest, rank, readerRunning=false, sequence=0;
function examples(samples,action){
  const box=el("examples");
  for(const [name,text] of samples){
    const b=document.createElement("button"); b.type="button"; b.textContent=name;
    b.onclick=()=>{el("input").value=text;action()};box.appendChild(b);
  }
}
function download(){
  if(!latest)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="fieldwork-"+currentPage()+".json";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const saveButton='<button type="button" class="secondary" id="export">Export result</button>';
function bindForm(action){
  el("form").onsubmit=e=>{e.preventDefault();action()};el("export").onclick=download;
}
function showReader(){
  const report=DATA.report;
  shell("Find the policy behind an answer.",
    "Search a versioned travel-desk handbook. Open the source, inspect the revision, and see which questions need a person.",
    '<h2>Ask the operations desk</h2><form id="form"><label for="input">Policy question</label><textarea id="input" rows="2" maxlength="280">How long is an unattended pickup held?</textarea><div id="examples" class="examples"></div><div class="actions"><button>Find evidence</button>'+saveButton+'</div></form>'+resultBox,
    '<h2>Reader evaluation</h2>'+dl([["Active policies",DATA.docs.filter(d=>d.current).length],["Retrieval fixtures passing",report.retrieval.filter(r=>r.pass).length+" / "+report.retrieval.length],["Exact neural answers",report.reader.filter(r=>r.exact).length+" / "+report.reader.length]])+
    '<p>The browser ranks current passages using weighted lexical overlap. The optional local DistilBERT service extracts an answer span. Example policies are fictional.</p>'+
    '<details><summary>Browse handbook revisions</summary>'+DATA.docs.map(d=>'<h3>'+esc(d.id+" · "+d.title)+'</h3><p>'+esc((d.current?"Current. ":"Archived. ")+d.text)+'</p>').join("")+'</details>'+
    '<details><summary>See neural test results</summary><p>Six fixed questions, each given its reference passage. Exact match ignores case. This test measures the reader separately from retrieval.</p>'+table(["Expected","Model span"],report.reader.map(r=>[r.expected,r.answer]))+'</details>');
  async function ask(){
    const ticket=++sequence;const question=el("input").value.trim();
    const match=retrieve(question,DATA.docs); latest={question,...match};
    const box=el("out");
    if(!match.evidence){box.innerHTML=badge("Review needed",false)+'<h3>'+esc(match.reason)+'</h3><p>Try a specific policy topic or ask the desk for a decision.</p>';return}
    const hit=match.evidence;
    box.innerHTML=badge("Source found",true)+'<h3>'+esc(hit.title)+'</h3><blockquote>'+esc(hit.text)+'</blockquote><div class="source">'+esc(hit.id+' · Revision '+hit.revision)+'</div><div id="neural" class="help"></div>';
    const note=el("neural");
    function offline(){
      const saved=report.reader.find(r=>r.question.toLowerCase()===question.toLowerCase() && r.source===hit.id);
      note.innerHTML=saved?'<h3>Recorded model answer</h3><p>'+esc(saved.answer)+'</p><p class="source">Verified local ONNX run · characters '+saved.start+'–'+saved.end+' in this passage.</p>':'<p class="subtle">Run the included Python reader to extract a neural answer for new questions. Source retrieval works offline here.</p>';
      if(saved)latest.recordedAnswer=saved;
    }
    if(!readerRunning){offline();return}
    note.textContent="Reading the selected passage…";
    try{
      const response=await fetch("/api/reader",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question,source:hit.id})});
      if(!response.ok)throw Error("Reader unavailable");const answer=await response.json();
      if(ticket!==sequence)return;
      if(hit.text.slice(answer.start,answer.end)!==answer.answer)throw Error("Evidence offsets do not match");
      latest.modelAnswer=answer;note.innerHTML='<h3>Live model answer</h3><p>'+esc(answer.answer)+'</p><p class="source">Local DistilBERT · characters '+answer.start+'–'+answer.end+'</p>';
    }catch{if(ticket===sequence){offline();note.insertAdjacentHTML("beforeend",'<p class="error">Live reader unavailable. The source passage is still accessible.</p>')}}
  }
  examples([["Late pickup","How long is an unattended pickup held?"],["Lost baggage","Where should lost baggage be reported?"],["Outside handbook","Can I insure a rental scooter?"]],ask);
  bindForm(ask);ask();
}
function showRouter(){
  rank??=loadRouter(DATA.model);
  const report=DATA.report,m=report.classification;
  shell("Route a request, or ask for review.",
    "A small trained model assigns travel requests to eight queues. Try an unfamiliar request to see when the router hands it to a person.",
    '<h2>Classify an incoming request</h2><form id="form"><label for="input">Traveler message</label><textarea id="input" rows="2" maxlength="1400">I lost my luggage at the airport</textarea><div class="examples" id="examples"></div><div class="actions"><button>Route message</button>'+saveButton+'</div></form>'+resultBox,
    '<h2>Held-out evaluation</h2>'+dl([["Training utterances",report.splits.train],["Test utterances",m.cases.toLocaleString("en-US")],["Macro F1",m.macroF1.toFixed(3)],["Out-of-scope false route",fmt(m.falseRoute)]])+
    '<p>Multinomial logistic regression learns from word and character features in CLINC150. A validation sweep chooses a threshold and margin with at most 5% false routing on validation examples.</p>'+
    '<details><summary>Results by queue</summary>'+table(["Queue","Cases","F1"],m.perClass.map(r=>[label(r.label),r.support,r.f1.toFixed(2)]))+'</details>'+
    '<details><summary>Inspect a held-out mistake</summary>'+report.errors.slice(0,3).map(r=>'<blockquote>'+esc(r.text)+'</blockquote><p class="source">'+esc("Expected "+label(r.actual)+" · Predicted "+label(r.predicted))+'</p>').join("")+'</details><p class="help"><a href="https://github.com/clinc/oos-eval">Larson et al., CLINC150</a> · <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a>. English travel subset and transformed features.</p>');
  const classify=()=>{
    const text=el("input").value.trim();const list=rank(text);
    const picked=decision(list,report.validation.threshold,report.validation.margin);
    latest={text,predicted:picked,ranks:list,threshold:report.validation.threshold,margin:report.validation.margin};
    el("out").innerHTML=badge(picked==="oos"?"Needs review":"Route assigned",picked!=="oos")+'<h3>'+esc(label(picked))+'</h3><p class="subtle">Top three model scores. Review is a learned class and the fallback for uncertain decisions.</p>'+
      list.slice(0,3).map(r=>'<div class="measure"><span>'+esc(label(r.label))+'</span><span>'+r.score.toFixed(3)+'</span><div class="track"><i style="width:'+Math.max(0,Math.min(100,100*r.score))+'%"></i></div></div>').join("")+
      (list[0].features.length?'<p class="source">Words supporting the leading class</p><blockquote>'+esc(list[0].features.join(" · "))+'</blockquote>':'');
  };
  examples([["Lost bag","I lost my luggage at the airport"],["Flight status","Is flight 302 delayed today?"],["Outside travel","How can I change the thermostat temperature?"]],classify);bindForm(classify);classify();
}
function showVoice(){
  shell("Catch a broken booking before release.",
    "Replay call records against latency, transcription and booking checks. A caller correction and a retried write expose two different failure modes.",
    '<h2>Replay a batch of calls</h2><form id="form"><label for="version">Trace set</label><select id="version"><option value="candidate">Candidate with regressions</option><option value="approved">Passing reference</option><option value="retell">Retell export with CRM ledger</option><option value="custom">Custom call records</option></select><details id="editor"><summary>Inspect or edit the call JSON</summary><label for="trace">Normalized calls or Retell envelope</label><textarea spellcheck="false" id="trace" rows="9" maxlength="160000"></textarea></details><div class="actions"><button>Run release checks</button>'+saveButton+'</div></form>'+resultBox,
    '<h2>Release thresholds</h2>'+dl([["P95 reply delay","≤ 1,100 ms"],["Word error rate","≤ 15%"],["Duplicate booking keys","0"],["Calls with wrong writes","0"]])+'<p>Delay runs from the end of the caller’s turn to the first agent reply. Word error rate weights every reference word equally. Booking checks compare saved records with the expected final state.</p><p class="help">Examples use synthetic calls. For Retell, pair a call export with an independent reference transcript and the observed CRM writes. This adapter supports completed, non-overlapping English turns.</p>');
  const trace=el("trace"),select=el("version");
  const load=()=>{if(select.value!=="custom")trace.value=JSON.stringify(select.value==="retell"?DATA.retell:DATA.calls[select.value],null,2);else el("editor").open=true};
  const run=()=>{
    try{
      if(trace.value.length>160000)throw Error("Keep call JSON under 160,000 characters.");
      const raw=JSON.parse(trace.value);const result=assessCalls(Array.isArray(raw)?raw:fromRetell(raw));latest=result;el("export").disabled=false;
      el("out").innerHTML=badge(result.pass?"Release checks passed":"Hold release",result.pass)+
        '<p class="subtle">'+result.checks.length+' calls · '+result.turns+' turns · '+result.edits+' word edits across '+result.words+' reference words</p>'+
        table(["Gate","Observed","Result"],result.gates.map((g,i)=>[g.name,i===0?g.actual+" ms":i===1?fmt(g.actual):g.actual,g.pass?"Pass":"Fail"]))+
        '<details open><summary>Booking discrepancies</summary>'+(
          result.checks.filter(c=>!c.matches||c.duplicate).map(c=>'<h3>'+esc(c.id)+'</h3><p>'+esc(c.duplicate?"Repeated booking key":"Final booking differs from caller intent")+'</p><p class="source">'+esc("Expected "+(c.expected.map(w=>w.slot).join(", ")||"no write")+" · Observed "+(c.writes.map(w=>w.slot).join(", ")||"no write"))+'</p>').join("")||'<p>Every booking matches the expected final state.</p>')+'</details>';
    }catch(e){latest=null;el("export").disabled=true;el("out").innerHTML='<p class="error">'+esc("Check the call records. "+e.message)+'</p>'}
  };
  select.onchange=()=>{load();run()};trace.oninput=()=>{select.value="custom";latest=null;el("export").disabled=true;el("out").textContent="Records changed. Run release checks to update the result."};
  bindForm(run);load();run();
}
const pages={reader:showReader,router:showRouter,voice:showVoice};
function currentPage(){const k=location.hash.slice(1);return Object.hasOwn(pages,k)?k:"reader"}
function render(){
  sequence++;latest=null;const page=currentPage();pages[page]();
  document.querySelectorAll("nav a").forEach(a=>{if(a.dataset.page===page)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current")});
}
window.addEventListener("hashchange",render);render();
if(location.protocol==="http:" && ["127.0.0.1","localhost"].includes(location.hostname)){
  fetch("/api/reader").then(r=>r.ok?r.json():null).then(data=>{if(data?.ready){readerRunning=true;if(currentPage()==="reader")el("form").requestSubmit()}}).catch(()=>{});
}
