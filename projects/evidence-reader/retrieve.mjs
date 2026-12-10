import { words } from "../../text.mjs";

const stop = new Set("a an the does do how can is are where when what who i my our to of or on at for and after in before about need me be we with if must it many much long you should could would was".split(" "));
const normalize = token => ({
  pickups:"pickup", late:"late", bags:"baggage", luggage:"baggage", bicycles:"bicycle",
  bikes:"bicycle", bike:"bicycle", passengers:"passenger", reservations:"reservation",
  changes:"change", groups:"group", changing:"change", dates:"date", lost:"lost",
  deadline:"window", minutes:"minute", hours:"hour", held:"hold", delayed:"late",
  reported:"report", reporting:"report", requested:"request", approved:"approve", approves:"approve"
}[token] || token);
const searchTerms = text => [...new Set(words(text).filter(x=>!stop.has(x)).map(normalize))];

export function retrieve(question, documents) {
  const query = searchTerms(question);
  const passages = documents.filter(d=>d.current).map(d=>({
    ...d, terms:searchTerms(d.title+" "+d.title+" "+d.text), titleTerms:searchTerms(d.title)
  }));
  const idf = t=>Math.log(1+(passages.length-passages.filter(p=>p.terms.includes(t)).length+.5) /
                                  (passages.filter(p=>p.terms.includes(t)).length+.5));
  const total = query.reduce((s,t)=>s+idf(t),0);
  const hits = passages.map(p=>{
    const matches=query.filter(t=>p.terms.includes(t));
    const matchedWeight=matches.reduce((s,t)=>s+idf(t),0);
    const score=matches.reduce((s,t)=>s+idf(t)*(p.titleTerms.includes(t)?1.8:1),0);
    return {id:p.id,title:p.title,revision:p.revision,text:p.text,score,matches,coverage:total?matchedWeight/total:0};
  }).filter(h=>h.score>0).sort((a,b)=>b.score-a.score || a.id.localeCompare(b.id));
  const first=hits[0];
  const ambiguous=hits.length>1 && hits[1].score>=0.93*first.score;
  const facets=[["fee","charge","cost","price","refund"],["phone","telephone","number"],["email","address"]];
  const missingFacet=first && facets.some(group=>query.some(t=>group.includes(t)) &&
    !group.some(t=>words(first.text).includes(t)));
  const accepted=Boolean(first && !ambiguous && !missingFacet && first.coverage>=0.46 && first.matches.length>=2);
  return {status:accepted?"supported":"review",reason:accepted?"Current handbook passage":ambiguous?"Multiple policies match":missingFacet?"The passage lacks the requested detail":"Insufficient matching evidence",
    evidence:accepted?first:null,candidates:hits.slice(0,3)};
}
