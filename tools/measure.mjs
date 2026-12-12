import { WebSocketServer } from 'ws'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { connectOwaRealtime } from '../net/owa-realtime.ts'
import { createWorldSync } from '../src/world-sync.ts'
import { MALIBU } from '../sim/world/malibu.ts'
import { buildWorld, stepBreakableProps } from '../sim/world/world.ts'
import { collideCar } from '../sim/world/drive.ts'
import { createCar } from '../sim/car.ts'
import { DT } from '../sim/clock.ts'
import { encodePropState, readPropStates, propLayout } from '../sim/world/prop-sync.ts'
import { writeFileSync } from 'node:fs'
globalThis.window = {setInterval,clearInterval}
const host=new WebSocketServer({host:'127.0.0.1',port:0})
await once(host,'listening')
const table=new Map(), clients=[], trace=[]
const state=w=>readPropStates(w).map(encodePropState)
const wait=async fn=>{for(let i=0;i<300;i++){if(fn())return;await delay(20)}throw Error(JSON.stringify(trace))}
let baseline,pose,relayCount=0
host.on('connection',socket=>socket.on('message',buf=>{
 const m=JSON.parse(buf.toString())
 if(m.t==='hello'){
  table.set(m.ticket,socket)
  socket.send(JSON.stringify({t:'welcome',id:m.ticket,players:[]}))
  if(m.ticket==='late') socket.send(JSON.stringify(baseline))
 }
 if(m.t==='event'){
   assert.equal(socket,table.get('driver'))
   relayCount++
   const packet=JSON.stringify({t:'event',from:'driver',e:m.e})
   table.get('peer').send(packet)
   table.get('peer').send(packet)
 }
}))
async function client(id){
 const w=buildWorld(MALIBU)
 const stats={id,received:0,applied:0,loaded:0}
 const conn=connectOwaRealtime({ticket:id,server:'ws://127.0.0.1:'+host.address().port},'blue',{
  onState(s){stats.state=s},
  onEvent(from,name,e){stats.received++;if(sync.handleEvent(e,pose))stats.applied++},
  onWorld(b){stats.loaded=sync.handleBaseline(b)}
 })
 clients.push(conn)
 const sync=createWorldSync(w,{get state(){return stats.state},sendEvent:e=>conn.sendEvent(e)})
 await wait(()=>conn.connected)
 return {w,sync,stats}
}
try {
 const a=await client('driver'), b=await client('peer')
 const car=createCar(a.w.loopTrack)
 const meter=a.w.scenery.sidewalk.street.meters.find(i=>Math.hypot(i.x+6.54,i.z-165)<.01).prop
 pose={x:meter.x+2.29,z:meter.z}
 Object.assign(car,{...pose,yaw:-Math.PI/2,vx:-11,vz:0})
 collideCar(car,a.w,meter.y)
 assert(a.w.looseMotions.has(meter))
 a.sync.step()
 await wait(()=>b.stats.received>=2)
 trace.push({...b.stats,driver:state(a.w),peer:state(b.w)})
 assert.equal(b.stats.applied,1)
 assert.deepEqual(state(a.w),state(b.w))
 for(let i=0;i<600;i++)stepBreakableProps(a.w,DT)
 for(let i=0;i<120;i++)stepBreakableProps(b.w,DT)
 a.sync.step()
 await wait(()=>b.stats.received>=4)
 await delay(250)
 trace.push({...b.stats,driver:state(a.w),peer:state(b.w)})
 console.log('Trace',JSON.stringify(trace))
 assert.equal(b.stats.received,relayCount*2)
 assert.equal(b.stats.applied,relayCount)
 assert.deepEqual(state(a.w),state(b.w))
 baseline={t:'world',layout:propLayout(a.w),props:state(a.w)}
 const c=await client('late')
 await wait(()=>c.stats.loaded>0)
 assert.deepEqual(state(a.w),state(c.w))
 trace.push({...c.stats,late:state(c.w),relayCount,layout:baseline.layout})
 console.log('Socket replay passed', JSON.stringify(trace))
 writeFileSync('relay.json',JSON.stringify(trace,null,2))
} finally {
 clients.forEach(c=>c.close())
 for(const socket of host.clients)socket.terminate()
 host.close()
}
