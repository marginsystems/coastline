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
await k.down("KeyD");await k.down('KeyV');await shot('01ready',10)
await m.down();await shot('02fire',8);await m.up()
await k.up("KeyV");await k.press('KeyR');await shot("03mag",23,"three",true)
await k.up("KeyD");await shot("04seat",21,"three");await skip(26)
page.on("console",m=>{if(m.text().startsWith("CONTACT"))console.log(m.text())})
for (let i=0;i<2;i++){
 const id='move'+i
 await k.press(i?'Digit0':'Digit1');await skip(16)
 await k.down('ShiftLeft');await k.down('KeyW')
 await shot(id+'a',20,'rear')
 await k.down('KeyC'); await shot(id+'b',6,'side');await shot(id+'c',11,'three')
 await shot(id+'d',10,'side');await shot(id+'e',5,'rear')
 await k.up('KeyC');await shot(id+'f',8,'side');await shot(id+'g',6,'play')
 await k.up('KeyW');await k.up('ShiftLeft');await skip(15)
}
}finally{await browser.close()}
