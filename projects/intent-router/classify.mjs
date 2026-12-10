import { words } from "../../text.mjs";

function routerFeatures(text){
  const tokens=words(text), counts=new Map();
  const add=(k,n)=>counts.set(k,(counts.get(k)||0)+n);
  tokens.forEach((word,i)=>{
    add("w/"+word,3);
    if(i)add("b/"+tokens[i-1]+" "+word,2);
    const marked="^"+word+"$";
    for(let j=0;j<marked.length-2;j++) add("c/"+marked.slice(j,j+3),1);
  });
  return counts;
}
export function loadRouter(model) {
  return text=>{
    const active=[];
    for(const [feature,count] of routerFeatures(text)){
      const row=model.features[feature];
      if(row)active.push([feature,row,count*row[0]]);
    }
    const norm=Math.sqrt(active.reduce((sum,[,,tfidf])=>sum+tfidf**2,0))||1;
    const logits=[...model.intercept];
    for(const [,row,tfidf] of active)for(let k=0;k<logits.length;k++)logits[k]+=row[k+1]*tfidf/norm;
    const max=Math.max(...logits), exps=logits.map(n=>Math.exp(n-max)),sum=exps.reduce((a,b)=>a+b,0);
    return model.classes.map((label,k)=>({label,score:exps[k]/sum,
      features:active.filter(([term])=>!term.startsWith("c/")).map(([t,row,v])=>({term:t.slice(2),weight:row[k+1]*v/norm})).filter(f=>f.weight>0).sort((a,b)=>b.weight-a.weight).slice(0,3).map(f=>f.term)})).sort((a,b)=>b.score-a.score);
  };
}
export function decision(ranked,threshold,margin){
  return ranked[0].score >= threshold && ranked[0].score-ranked[1].score >= margin ? ranked[0].label : "oos";
}
export function metrics(rows){
  const labels=[...new Set(rows.flatMap(r=>[r.actual,r.predicted]))].sort();
  const perClass=labels.map(label=>{
    const actual=rows.filter(r=>r.actual===label), called=rows.filter(r=>r.predicted===label);
    const correct=actual.filter(r=>r.predicted===label).length;
    return {label,support:actual.length,f1:(2*correct)/(actual.length+called.length||1)};
  });
  const accepted=rows.filter(r=>r.predicted!=="oos");
  const oos=rows.filter(r=>r.actual==="oos");
  return {cases:rows.length,macroF1:perClass.reduce((s,r)=>s+r.f1,0)/(perClass.length||1),
    acceptedPrecision:accepted.filter(r=>r.predicted===r.actual).length/(accepted.length||1),
    falseRoute:oos.filter(r=>r.predicted!=="oos").length/(oos.length||1),perClass};
}
export function tuneRouter(rank,valid){
  const rows=valid.map(([text,actual])=>({actual,rank:rank(text)}));
  let best;
  for(const threshold of [.35,.45,.55,.65,.75,.85,.95,1]){
    for(const margin of [0,.05,.1,.15]){
      const result=metrics(rows.map(r=>({actual:r.actual,predicted:decision(r.rank,threshold,margin)})));
      if(result.falseRoute<=.05 && (!best || result.macroF1>best.macroF1)) best={threshold,margin,macroF1:result.macroF1,validationFalseRoute:result.falseRoute};
    }
  }
  return best;
}
