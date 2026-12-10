// Optional browser regression check. Use CHROME_CHANNEL=msedge for Edge.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import {readFileSync} from "node:fs";
import {spawn} from "node:child_process";
import {once} from "node:events";
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const file=new URL("./index.html",import.meta.url);
const deployedUrl=process.env.PUBLIC_DEMO_URL;
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||"chrome",headless:true});
let server;
try{
  const page=await browser.newPage({viewport:{width:1320,height:960}});
  const errors=[],external=[];
  page.on("pageerror",err=>errors.push(err.message));
  page.on("request",r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith("http://127.0.0.1:"))external.push(r.url())});
  await page.goto(deployedUrl || file.href);
  if(deployedUrl) await page.getByText("Source found",{exact:true}).waitFor();
  else await page.getByText("Recorded model answer").waitFor();
  assert.match(await page.locator("#out").innerText(),/45 minutes/);
  if(deployedUrl && process.argv.includes("--on-device")){
    await page.locator("#input").fill("Who must approve reservation date changes requested within 12 hours of departure?");
    await page.getByRole("button",{name:"Find evidence"}).click();
    await page.getByRole("button",{name:"Enable on-device answers"}).click();
    await page.getByRole("heading",{name:"On-device model answer"}).waitFor({timeout:180000});
    const event=page.waitForEvent("download");
    await page.getByRole("button",{name:"Export result"}).click();
    const result=JSON.parse(readFileSync(await (await event).path(),"utf8"));
    const {source,answer,start,end,backend}=result.modelAnswer;
    assert.equal(source,"CHANGE-1");
    assert.match(answer,/desk supervisor/i);
    assert.equal(result.evidence.text.slice(start,end),answer);
    assert.equal(backend,"onnxruntime-web/wasm");
    assert(external.every(url=>new URL(url).origin===new URL(deployedUrl).origin));
    console.log("New on-device answer passed on the public deployment:",answer);
  }
  await page.getByRole("button",{name:"Outside handbook"}).click();
  assert.match(await page.locator("#out").innerText(),/Review needed/);
  await page.getByRole("link",{name:"Intent router"}).click();
  assert.match(await page.locator("#out").innerText(),/Route assigned[\s\S]*lost luggage/);
  await page.getByLabel("Traveler message").fill("Can you book a hotel room for tomorrow?");
  await page.getByRole("button",{name:"Route message"}).click();
  assert.match(await page.locator("#out").innerText(),/Route assigned[\s\S]*book hotel/);
  await page.getByRole("button",{name:"Outside travel"}).click();
  assert.match(await page.locator("#out").innerText(),/Send to review/);
  await page.getByRole("link",{name:"Voice release checks"}).click();
  assert.match(await page.locator("#out").innerText(),/Hold release/);
  if(process.argv.includes("--preview")) await page.screenshot({path:fileURLToPath(new URL("./preview.png",import.meta.url)),fullPage:true});
  await page.locator("#version").selectOption("approved");
  assert.match(await page.locator("#out").innerText(),/Release checks passed/);
  let received=page.waitForEvent("download");
  await page.getByRole("button",{name:"Export result"}).click();
  const downloaded=await received;assert(JSON.parse(readFileSync(await downloaded.path(),"utf8")).pass);
  await page.locator("#version").selectOption("retell");
  assert.match(await page.locator("#out").innerText(),/720 ms/);
  await page.locator("#version").selectOption("custom");
  await page.locator("#trace").fill("{}");await page.getByRole("button",{name:"Run release checks"}).click();
  assert.match(await page.locator("#out").innerText(),/Check the call records/);
  assert(await page.locator("#export").isDisabled());
  for(const width of [375,320]){
    await page.setViewportSize({width,height:800});
    for(const target of ["Evidence reader","Intent router","Voice release checks"]){
      await page.getByRole("link",{name:target}).click();
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"Overflow at "+width+"px on "+target);
    }
  }
  if (!deployedUrl) assert.deepEqual(external,[]);
  console.log((deployedUrl?"Deployed":"Offline")+" browser checks passed, including the export and mobile layouts.");
  if(process.argv.includes("--live")){
    const args=[fileURLToPath(new URL("./neural_reader.py",import.meta.url)),"--port","0"];
    if(process.env.READER_CACHE)args.push("--cache",process.env.READER_CACHE);
    server=spawn(process.env.PYTHON||"python",args,{stdio:["ignore","pipe","inherit"]});
    const url=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("Reader startup timed out")),150000);
      server.stdout.on("data",part=>{const m=part.toString().match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timer);resolve(m[0])}});
      server.once("error",err=>{clearTimeout(timer);reject(err)});
      server.once("exit",()=>{clearTimeout(timer);reject(Error("Reader stopped"))});
    });
    await page.goto(url);await page.getByText("Live model answer").waitFor();
    assert.match(await page.locator("#neural").innerText(),/45 minutes/);
    await page.getByRole("button",{name:"Lost baggage"}).click();
    await page.getByText("Live model answer").waitFor();
    assert.match(await page.locator("#neural").innerText(),/arrivals desk/);
    const bad=await page.request.post(url+"/api/reader",{data:{source:"PICK-1",question:"Late pickup?"}});
    assert.equal(bad.status(),400);
    console.log("Live local neural reader and archived-source rejection passed.");
  }
  assert.deepEqual(errors,[]);
}finally{
  if(server && server.exitCode===null && server.pid){const closed=once(server,"exit");server.kill();await closed}
  await browser.close();
}
