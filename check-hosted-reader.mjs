// Run node build.mjs first. Uses the same Playwright/Chrome setup as check-browser.mjs.
import assert from "node:assert/strict";
import {createReadStream, readFileSync, statSync} from "node:fs";
import {createHash} from "node:crypto";
import {createServer} from "node:http";
import {createRequire} from "node:module";
import {once} from "node:events";
const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const root = new URL("./", import.meta.url);
const prefix = "/hosted-reader-check/";
const waitFor = ms => new Promise(resolve => setTimeout(resolve, ms));
const gates = () => {let open; const wait=new Promise(r=>{open=r}); return {wait,open}};
const files = new Set(["index.html", ...[
  "worker.mjs","model.onnx","tokenizer.json","vendor/ort.wasm.bundle.min.mjs","vendor/ort-wasm-simd-threaded.wasm",
  "vendor/tokenizers_wasm.js","vendor/tokenizers_wasm_bg.wasm"
].map(s=>"browser-reader/"+s)]);
const sha = path => createHash("sha256").update(readFileSync(new URL(path,root))).digest("hex");
for(const [path,digest] of [
  ["model.onnx","fb134f63a53c22ce070ccaedd3a299b57ed546e71ab391579e418e8d0bd69ee6"],
  ["tokenizer.json","343989712a36cd8b253efeaf8baf6a08b9d2583f78e395e83832e8ee9f8d8ee1"],
  ["vendor/ort.wasm.bundle.min.mjs","51bd7168175767324ab0acfcfc4ca94a096a3826e3ebac9ccc4f195eb865f8dd"],
  ["vendor/ort-wasm-simd-threaded.wasm","4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d"],
  ["vendor/tokenizers_wasm.js","d51c035c9deffcb7ca01cf89880c486e7eb1222c52ca70ba6aed0d55a15f833d"],
  ["vendor/tokenizers_wasm_bg.wasm","c40bcd5816e97c5990030356ea3ae9bba7b5170548128b5cc5b19b9137390f55"],
]) assert.equal(sha("browser-reader/"+path), digest, path);
const requests=[], invalid=[], external=[], errors=[];
let holdWeights=gates(), corrupt=false;
const server=createServer(async (req,res)=>{
  const file=req.url.startsWith(prefix) ? req.url.slice(prefix.length)||"index.html" : "";
  if(req.method!=="GET"||!files.has(file)){invalid.push(req.method+" "+req.url);res.writeHead(404).end();return}
  requests.push(file);
  const url=new URL(file,root);
  const mime=file.endsWith(".wasm")?"application/wasm":file.endsWith(".html")?"text/html":
    file.endsWith(".js")||file.endsWith(".mjs")?"text/javascript":file.endsWith(".json")?"application/json":"application/octet-stream";
  res.writeHead(200,{"Content-Type":mime,"Content-Length":statSync(url).size,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});
  if(corrupt && file.endsWith("/tokenizer.json")){
    const bytes=readFileSync(url);bytes[0]^=1;res.end(bytes);return;
  }
  if(holdWeights && file.endsWith("/model.onnx")) await holdWeights.wait;
  if(res.destroyed)return;
  const stream=createReadStream(url);res.once("close",()=>stream.destroy());stream.pipe(res);
});
server.listen(0,"127.0.0.1");await once(server,"listening");
const origin="http://127.0.0.1:"+server.address().port;
let browser;
try{
  browser=await chromium.launch({headless:true,channel:process.env.CHROME_CHANNEL||"chrome"});
  const context=await browser.newContext({serviceWorkers:"block"});
  context.on("request",r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==origin)external.push(r.url())});
  const page=await context.newPage();page.setDefaultTimeout(30000);
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto(origin+prefix);
  assert.equal(await page.evaluate(()=>crossOriginIsolated), false);
  const enable=page.getByRole("button",{name:"Enable on-device answers"}), cancel=page.getByRole("button",{name:"Use evidence only"});
  const live=page.getByRole("heading",{name:"On-device model answer"});
  const submit=async q=>{await page.locator("#input").fill(q);await page.getByRole("button",{name:"Find evidence"}).click()};
  const exportResult=async()=>{
    const event=page.waitForEvent("download");await page.getByRole("button",{name:"Export result"}).click();
    return JSON.parse(readFileSync(await (await event).path(),"utf8"));
  };
  const fixtures=JSON.parse(readFileSync(new URL("data/reader-checks.json",root))).map(r=>r.question);
  const retrieval=JSON.parse(readFileSync(new URL("data/retrieval-checks.json",root))).map(([q])=>q);
  const q="When must the coordinator provide the final passenger list for group reservations?";
  const q2="Which team confirms the wheelchair assistance meeting point?";
  const q3="How is the wheelchair assistance meeting point confirmed?";
  for(const fresh of [q,q2,q3])assert(![...fixtures,...retrieval].includes(fresh));
  async function verify(question,source,answer,start,end){
    await page.waitForFunction(()=>document.querySelector("#neural .error")||
      document.querySelector("#neural h3")?.textContent==="On-device model answer",null,{timeout:120000});
    assert.equal(await live.count(),1,await page.locator("#neural").innerText());
    const result=await exportResult();
    assert.equal(result.question,question);
    assert.equal(result.recordedAnswer,undefined);
    assert.deepEqual(result.modelAnswer,{source,answer,start,end,backend:"onnxruntime-web/wasm"});
    assert.equal(result.evidence.text.slice(start,end),answer);
    console.log(JSON.stringify({question,...result.modelAnswer}));
  }
  assert.equal(await page.getByText("Recorded model answer").count(),1);
  assert.deepEqual(requests,["index.html"]); // No model, analytics, or API lookup before opt-in.
  await enable.click();
  await page.getByText(/Loading DistilBERT weights/).waitFor({timeout:90000});
  assert((await page.locator("#reader-progress").getAttribute("value"))>0);
  // Replace the initial request while one shared cold start is still in flight.
  await submit(q);assert.match(await page.locator("#out").innerText(),/GROUP-1/);
  holdWeights.open();holdWeights=null;
  await verify(q,"GROUP-1","two days before departure",127,152);
  await submit(q2);await verify(q2,"CHAIR-2","The accessibility team",66,88);
  await submit(q3);await verify(q3,"CHAIR-2","by email",116,124);
  assert.equal(requests.filter(f=>f.endsWith("/model.onnx")).length,1);
  // Exact recorded spans provide a separate regression comparison with Python.
  const references=JSON.parse(readFileSync(new URL("data/reader-checks.json",root)));
  for(const row of references){
    await submit(row.question);await verify(row.question,row.source,row.answer,row.start,row.end);
  }
  await submit(q);
  await page.locator("#input").fill("edited before submission");
  assert(await page.getByRole("button",{name:"Export result"}).isDisabled());
  await waitFor(300);
  assert.match(await page.locator("#out").innerText(),/Question changed/);
  await submit("Can I insure a rental scooter?");
  assert.match(await page.locator("#out").innerText(),/Review needed/);
  assert.equal((await exportResult()).modelAnswer,undefined);
  await cancel.click();await submit(q);
  // Damaged tokenizer has the expected file size. Integrity must fail before inference.
  corrupt=true;await enable.click();
  await page.getByText(/Integrity check failed for the tokenizer/).waitFor();
  const fallback=await exportResult();
  assert.equal(fallback.modelAnswer,undefined);assert.equal(fallback.evidence.id,"GROUP-1");
  corrupt=false;holdWeights=gates();await enable.click();
  await page.getByText(/Loading DistilBERT weights/).waitFor();
  await cancel.click();holdWeights.open();holdWeights=null;
  assert.equal((await exportResult()).modelAnswer,undefined);
  await enable.click();await verify(q,"GROUP-1","two days before departure",127,152);
  await submit(q2);await page.getByRole("link",{name:"Intent router"}).click();
  await waitFor(300);assert.match(await page.locator("#out").innerText(),/Route assigned/);
  assert.deepEqual(invalid,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log("Chrome "+browser.version()+" passed under "+prefix+" without cross-origin isolation. All requests were project-local static GETs.");
}finally{
  holdWeights?.open();await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
}
