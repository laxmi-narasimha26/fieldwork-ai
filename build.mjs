import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadRouter, tuneRouter, decision, metrics, assessCalls, retrieve } from "./engine.mjs";
const root=dirname(fileURLToPath(import.meta.url));
const read=p=>readFileSync(join(root,p),"utf8");
const data=p=>JSON.parse(read("data/"+p+".json"));
const travel=data("travel"), docs=data("handbook"), calls=data("calls"), reader=data("reader-checks");
const model=data("model"),rank=loadRouter(model), chosen=tuneRouter(rank,travel.val);
const rows=travel.test.map(([text,actual])=>{
  const ranks=rank(text);
  return {text,actual,predicted:decision(ranks,chosen.threshold,chosen.margin)};
});
const report={splits:Object.fromEntries(Object.entries(travel).map(([k,v])=>[k,v.length])),
  validation:chosen,classification:metrics(rows),errors:rows.filter(r=>r.actual!==r.predicted).slice(0,10),
  retrieval:data("retrieval-checks").map(([question,expected])=>{
    const {evidence}=retrieve(question,docs);
    return {question,expected,actual:evidence?.id??null,pass:expected===(evidence?.id??null)};
  }),reader,calls:{approved:assessCalls(calls.approved),candidate:assessCalls(calls.candidate)}};
writeFileSync(join(root,"results.json"),JSON.stringify(report,null,2)+"\n");
const payload={docs,calls,model,report,retell:data("retell")};
const safe=JSON.stringify(payload).replaceAll("<","\\u003c");
// Inline these small modules so the downloaded demo also opens from disk.
const modules = [
  "text.mjs",
  "projects/evidence-reader/retrieve.mjs",
  "projects/intent-router/classify.mjs",
  "projects/voice-release-checks/audit.mjs"
];
const browserEngine = modules.map(path => read(path)
  .replace(/^import \{ words \} from "\.\.\/\.\.\/text\.mjs";\r?\n/m, "")
  .replace(/^export /gm, "")).join("\n");
const html=read("shell.html").replace("/* STYLES */",()=>read("style.css"))
  .replace("/* ENGINE */",()=>browserEngine)
  .replace("/* PAYLOAD */",()=>"const DATA="+safe+";")
  .replace("/* APP */",()=>read("app.js"));
writeFileSync(join(root,"index.html"),html);
console.log(JSON.stringify({cases:rows.length,macroF1:report.classification.macroF1,
  rejectedOOS:1-report.classification.falseRoute,retrieval:report.retrieval.filter(q=>q.pass).length,
  readerExact:reader.filter(r=>r.exact).length},null,2));
