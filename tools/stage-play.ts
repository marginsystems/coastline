import { chromium } from 'playwright'
import {mkdirSync} from 'node:fs'
const browser=await chromium.launch({headless:true,args:['--mute-audio','--enable-automation','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']})
try {
const cdp=await browser.newBrowserCDPSession()
if(!(await cdp.send("Browser.getBrowserCommandLine")).arguments.includes('--mute-audio'))throw new Error("Audio is not muted")
console.log("Confirmed --mute-audio before navigating")
const page=await browser.newPage({viewport:{width:1112,height:678}})
mkdirSync('shots',{recursive:true})
page.on("pageerror",e=>{throw e});page.on("console",m=>{if(m.type()==='error')console.log(m.text().slice(0,1300))})
await page.route("**/*",route=>route.request().url().startsWith('http://localhost:4198/')?route.continue():route.abort())
const k=page.keyboard,m=page.mouse
let drawn=false
const shot=async(name,n,view='play',hide=false)=>{
  if(hide&&!drawn){drawn=true;await page.addStyleTag({content:'canvas:not(#game),body *:not(canvas):not(:has(canvas)){visibility:hidden!important}'})}
  const state=await page.evaluate(([n,v])=>window.draw(n,v),[n,view]); console.log('SHOT',name,state)
  await page.screenshot({path:'shots/'+name+'.jpg',quality:96,timeout:90000})
}
const skip=n=>page.evaluate(n=>window.draw(n,null),n)
await page.goto("http://localhost:4198/",{waitUntil:'domcontentloaded'})
await page.waitForFunction(()=>document.body.dataset.scene==='shown',undefined,{timeout:165000})
await page.waitForTimeout(700)
await k.press('KeyF');await skip(48);await k.press('Digit1');await skip(24)

await m.click(551,333);await page.waitForTimeout(350);await skip(12)
page.on('console',m=>{if(m.text().startsWith('CONTACT'))console.log(m.text())})
await k.press('Digit0');await skip(15)
await k.down('ShiftLeft');await k.down('KeyW')
await shot('free-a',19,'rear',true)
await k.down('KeyC')
await shot('free-b',15,'side')
await skip(16)
await k.up('KeyC');await shot('free-c',17,'side')
await skip(63)
await shot('blocked-a',8,'rear')
await k.down('KeyC')
await shot('blocked-b',14,'three')
await shot('blocked-c',8,'side')
await k.up('KeyC');await k.up('KeyW');await k.up('ShiftLeft')
}finally{await browser.close()}
