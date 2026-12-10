import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {loadRouter,decision,retrieve,assessCalls,fromRetell,metrics} from "./engine.mjs";
const read=k=>JSON.parse(readFileSync(new URL(k,import.meta.url)));
const docs=read("./data/handbook.json"), calls=read("./data/calls.json"), report=read("./results.json");
const rank=loadRouter(read("./data/model.json"));
for(const [question,id] of read("./data/retrieval-checks.json")){
  test("Retrieval: "+(question||"empty input"),()=>assert.equal(retrieve(question,docs).evidence?.id??null,id));
}
test("Source revision, money detail and ambiguous policies",()=>{
  assert(!retrieve("How long is late pickup held?",docs).candidates.some(r=>r.id==="PICK-1"));
  assert.equal(retrieve("What is the fee for late pickup?",docs).status,"review");
  assert.equal(retrieve("Late pickup window",[...docs,{...docs[1],id:"ALTERNATIVE"}]).status,"review");
});
test("Every saved neural span has exact source provenance",()=>{
  for(const x of report.reader){
    const doc=docs.find(d=>d.current && d.id===x.source);
    assert.equal(doc.text.slice(x.start,x.end),x.answer);
  }
});
test("Cross-language model parity against scikit-learn",()=>{
  for(const p of read("./data/parity.json")) for(const {label,score} of rank(p.text))
    assert(Math.abs(score-p.scores[label])<1e-5,label+" mismatch");
});
test("Missing information goes to review and a lost bag reaches its queue",()=>{
  for(const [text,expected] of [["!!!","oos"],["I lost my luggage at the airport","lost_luggage"],["Can I change my thermostat temperature?","oos"]])
    assert.equal(decision(rank(text),report.validation.threshold,report.validation.margin),expected);
});
test("No normalized utterance appears twice across released subsets",()=>{
  const seen=new Set();
  for(const split of Object.values(read("./data/travel.json")))for(const [text] of split){
    const k=(text.toLowerCase().match(/[a-z0-9]+/g)||[]).join(" ");
    assert(!seen.has(k));seen.add(k);
  }
});
test("Recompute entire held-out report and protect acceptance criteria",()=>{
  const rows=read("./data/travel.json").test.map(([text,actual])=>({actual,predicted:decision(rank(text),report.validation.threshold,report.validation.margin)}));
  const result=metrics(rows);
  assert.deepEqual(result,report.classification);
  assert(result.macroF1>.85);assert(result.falseRoute<.05);
});
test("Passing and failing releases reflect observed trace data",()=>{
  assert(assessCalls(calls.approved).pass);
  const q=assessCalls(calls.candidate);
  assert(!q.pass);assert.equal(q.p95,1630);assert.equal(q.gates[2].actual,1);
  assert.equal(q.gates[3].actual,2);
  assert.equal(q.edits,2);assert.equal(q.turns,5);
});
test("Reject missing writes, negative durations, duplicate IDs and empty reference",()=>{
  for(const edit of [c=>{delete c[0].writes},c=>{c[0].turns[0].replyMs=0},c=>{c[1].id=c[0].id},c=>{c[0].turns[0].reference=""}]){
    const c=structuredClone(calls.approved);edit(c);assert.throws(()=>assessCalls(c));
  }
  assert.throws(()=>assessCalls([]));assert.throws(()=>assessCalls(calls.approved,{p95:NaN,wer:.15}));
});
test("Retell word timestamps and independent CRM ledger",()=>{
  const raw=read("./data/retell.json"), q=assessCalls(fromRetell(raw));
  assert.equal(q.p95,720);assert.equal(q.wer,0);assert(!q.pass);
  raw.records[0].writes.pop();assert(assessCalls(fromRetell(raw)).pass);
  raw.records[0].referenceUserTurns=[];assert.throws(()=>fromRetell(raw));
});
test("Overlapping and incomplete Retell exports need manual alignment",()=>{
  const x=read("./data/retell.json");x.records[0].call.transcript_object[1].words[0].start=0.8;
  assert.throws(()=>fromRetell(x));x.records[0].call.transcript_object.pop();assert.throws(()=>fromRetell(x));
});
