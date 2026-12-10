// After a Pages release, run: node check-showcase.mjs
import assert from "node:assert/strict";
import {chromium} from "playwright-core";

const url = process.env.SHOWCASE_URL || "https://laxmi-narasimha26.github.io/fieldwork-ai/showcase/";
const browser = await chromium.launch({channel: process.env.CHROME_CHANNEL || "chrome"});
try {
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const home = await page.goto(url);
  assert.equal(home.status(), 200);
  const demos = await page.locator("article a").evaluateAll(links => links.map(link => ({href:link.href,title:link.textContent.trim()})));
  assert.equal(demos.length, 6);
  assert.deepEqual(demos.filter(d=>d.title==="Run demo").map(d=>new URL(d.href).hash), ["#reader","#router","#voice"]);
  const sources = demos.filter(d=>d.title==="Source");
  assert.equal(sources.length,3);
  for (const {href} of sources) {
    const res = await page.request.get(href);
    assert.equal(res.status(),200,href);
    assert(new URL(res.url()).pathname.includes("/tree/main/projects/"), href);
  }
  const videos=page.locator("video");
  assert.equal(await videos.count(), 2);
  for(const video of await videos.all()) {
    await video.scrollIntoViewIfNeeded();
    const result=await video.evaluate(async el=>{
      el.muted=true;
      const limit = new Promise((_,reject)=>setTimeout(()=>reject(new Error("Video playback timed out")),25000));
      const play=async()=>{
        await el.play();
        const wait=t=>new Promise(resolve=>setTimeout(resolve,t));
        while(el.currentTime<0.15) await wait(50);
        el.pause();
        await new Promise((resolve,reject)=>{
          el.addEventListener("seeked",resolve,{once:true});
          el.addEventListener("error",reject,{once:true});
          el.currentTime=el.duration*0.6;
        });
        return {src:el.currentSrc,duration:el.duration,width:el.videoWidth,height:el.videoHeight,seek:el.currentTime};
      };
      return Promise.race([play(),limit]);
    });
    assert(result.width>=640&&result.duration>3&&result.seek>=result.duration*0.59, JSON.stringify(result));
    console.log(new URL(result.src).pathname, result.width+"x"+result.height, result.duration.toFixed(1)+"s, playback and seek passed");
  }
  for(const width of [375,320]){
    await page.setViewportSize({width,height:740});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),"Overflow at "+width);
  }
  assert.deepEqual(errors,[]);
  console.log("Client showcase links, video playback, seeking and mobile widths passed.");
} finally { await browser.close(); }
