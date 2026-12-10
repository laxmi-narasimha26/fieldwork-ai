import { words } from "../../text.mjs";

function editDistance(a,b) {
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const next=[i];
    for(let j=1;j<=b.length;j++) next.push(Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]===b[j-1]?0:1)));
    row=next;
  }
  return row[b.length];
}
// timings in a Retell transcript are seconds from call start. A reference
// transcript and the CRM writes are independent observations supplied by QA.
export function fromRetell(envelope){
  if(envelope?.format!=="retell-v1" || !Array.isArray(envelope.records) || envelope.records.length>100) throw Error("Use a retell-v1 object with a records array.");
  return envelope.records.map(({call,referenceUserTurns,writes,expected})=>{
    if(!Array.isArray(call?.transcript_object) || !Array.isArray(referenceUserTurns)) throw Error("Provide the transcript_object and referenceUserTurns.");
    const utterances=call.transcript_object, turns=[];
    if(utterances.length>110)throw Error("Split the trace into a shorter call.");
    for(const [i,line] of utterances.entries()){
      if(line?.role==="agent")continue;
      if(line?.role!=="user")throw Error("Use alternating user and agent utterances.");
      const reply=utterances[i+1],end=line.words?.at(-1)?.end,start=reply?.words?.[0]?.start;
      if(reply?.role!=="agent" || !Number.isFinite(start)||!Number.isFinite(end)||start<end) throw Error("This adapter needs completed non-overlapping turns with word timestamps.");
      turns.push({reference:referenceUserTurns[turns.length],heard:line.content,endMs:Math.round(end*1000),replyMs:Math.round(start*1000)});
    }
    if(referenceUserTurns.length!==turns.length)throw Error("Provide one independent reference transcript per user turn.");
    return {id:call.call_id,turns,writes,expected};
  });
}
export function assessCalls(dataset,limits={p95:1100,wer:.15}) {
  if(!Array.isArray(dataset) || !dataset.length || dataset.length>100) throw Error("Supply between 1 and 100 call records.");
  if(!Number.isFinite(limits.p95)||limits.p95<=0||!Number.isFinite(limits.wer)||limits.wer<0||limits.wer>1) throw Error("Invalid latency or transcription limit.");
  const ids=new Set(); let totalWords=0,totalEdits=0;
  const latency=[],checks=[];
  for(const call of dataset){
    if(!call || typeof call.id!=="string" || !call.id.trim() || ids.has(call.id)) throw Error("Every call needs a unique text ID.");
    ids.add(call.id);
    if(!Array.isArray(call.turns)||!call.turns.length||call.turns.length>50 || !Array.isArray(call.writes)||call.writes.length>100) throw Error(call.id+" has invalid turns or writes.");
    if(!Array.isArray(call.expected) || call.expected.length>10 || ![...call.writes,...call.expected].every(v=>v && typeof v.key==="string" && v.key.length>0 && typeof v.slot==="string" && v.slot.length>0)) throw Error(call.id+" needs booking records with a key and slot.");
    let edits=0, wordCount=0,lastReply=-1;
    for(const t of call.turns){
      if(!t || typeof t.reference!=="string" || typeof t.heard!=="string" || t.reference.length>1500 || t.heard.length>1500 ||
        !Number.isSafeInteger(t.endMs)||!Number.isSafeInteger(t.replyMs)||t.endMs<0||t.endMs<lastReply||t.replyMs<t.endMs) throw Error(call.id+" contains an invalid transcript or timestamp.");
      const a=words(t.reference),b=words(t.heard);
      if(!a.length) throw Error(call.id+" needs a nonempty reference transcript.");
      edits+=editDistance(a,b); wordCount+=a.length; latency.push(t.replyMs-t.endMs); lastReply=t.replyMs;
    }
    const keys=new Set(call.writes.map(w=>w.key));
    const duplicate=keys.size!==call.writes.length;
    const sorted=a=>a.map(v=>JSON.stringify([v.key,v.slot])).sort().join("\n");
    const matches=sorted(call.writes)===sorted(call.expected);
    totalWords+=wordCount;totalEdits+=edits;
    checks.push({id:call.id,duplicate,matches,edits,wordCount,writes:call.writes,expected:call.expected});
  }
  latency.sort((a,b)=>a-b);
  const p95=latency[Math.ceil(.95*latency.length)-1], wer=totalEdits/totalWords;
  const gates=[{name:"95th percentile reply delay",pass:p95<=limits.p95,actual:p95,limit:limits.p95},
    {name:"Word error rate",pass:wer<=limits.wer,actual:wer,limit:limits.wer},
    {name:"Duplicate booking keys",pass:checks.every(c=>!c.duplicate),actual:checks.filter(c=>c.duplicate).length,limit:0},
    {name:"Calls with incorrect final writes",pass:checks.every(c=>c.matches),actual:checks.filter(c=>!c.matches).length,limit:0}];
  return {pass:gates.every(g=>g.pass),p95,wer,checks,gates,turns:latency.length,words:totalWords,edits:totalEdits};
}
