import { chromium } from 'playwright'
import {mkdirSync,writeFileSync} from 'node:fs'
const browser=await chromium.launch({headless:true,args:['--mute-audio','--enable-automation','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})
try {
const cdp=await browser.newBrowserCDPSession()
if(!(await cdp.send("Browser.getBrowserCommandLine")).arguments.includes('--mute-audio'))throw new Error("Audio is not muted")
console.log("Confirmed --mute-audio before navigating")
const page=await browser.newPage({viewport:{width:1392,height:836}})
mkdirSync('shots',{recursive:true})
page.on("pageerror",e=>{throw e});page.on("console",m=>{if(m.type()==='error'&&m.text().includes('Shader Error'))throw Error(m.text().slice(0,1300))})
await page.route("**/*",route=>route.request().url().startsWith('http://localhost:4198/')?route.continue():route.abort())
const k=page.keyboard,m=page.mouse
await page.goto("http://localhost:4198/",{waitUntil:'domcontentloaded'})
await page.waitForFunction(()=>typeof window.show==='function',undefined,{timeout:45000})
for(let i=0;i<258;i++){
 const url=await page.evaluate(n=>window.show(n),i)
 writeFileSync('shots/'+String(i).padStart(4,'0')+'.jpg',Buffer.from(url.split(',')[1],'base64'))
 if(i%86===0) console.log('Segment',i/86)
}
}finally{await browser.close()}
