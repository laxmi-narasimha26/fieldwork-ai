import { readFileSync } from "node:fs";
import { decision,loadRouter,retrieve,fromRetell,assessCalls } from "./engine.mjs";
const load=name=>JSON.parse(readFileSync(new URL(name,import.meta.url),"utf8"));
const [task,...args]=process.argv.slice(2);
try{
  let output;
  if(task==="audit" && args.length===1){
    const raw=JSON.parse(readFileSync(args[0],"utf8"));
    output=assessCalls(Array.isArray(raw)?raw:fromRetell(raw));
    process.exitCode=output.pass?0:2;
  }else if(task==="route" && args.length){
    const ranks=loadRouter(load("./data/model.json"))(args.join(" "));
    const {threshold,margin}=load("./results.json").validation;
    output={route:decision(ranks,threshold,margin),ranks};
  }else if(task==="evidence" && args.length){
    output=retrieve(args.join(" "),load("./data/handbook.json"));
  }else{throw Error('Use: node demo.mjs evidence "question" | route "message" | audit traces.json');}
  console.log(JSON.stringify(output,null,2));
}catch(e){console.error(e.message);process.exitCode=1}
