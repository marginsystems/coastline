import {loadCharacterAssetsFromDisk} from '../test/character-rig.ts'
import {createPlayerState} from '../sim/player.ts'
import {CharacterRig} from '../src/character/character-view.ts'
import {Scene,Vector3} from 'three'
const a=await loadCharacterAssetsFromDisk(),s=new Scene(),r=new CharacterRig(a,s)
const names=['footL','footR','toeL','toeR','shinL','shinR','hips','spine003','head','handL','handR']
const joints=names.map(n=>r.root.getObjectByName('DEF-'+n)),v=new Vector3()
const m=r.root.getObjectByName('Footwear'),positions=m.geometry.getAttribute('position')
const ids=[]
for(let k=0;k<positions.count;k++){m.getVertexPosition(k,v).applyMatrix4(m.matrixWorld);if(v.y<.046)ids.push(k)}
let total=0,globalMin=100,seen=0,peak=0,bad=0
for(const hz of [22,30,60])for(const speed of [1.65,2.8,5.4,7.8])for(const weapon of [null,'ar'])for(let j=0;j<8;j++) {
 const p=createPlayerState(0,0,0),yaw=j*Math.PI/4
 const dt=1/hz
 let last=null,lo=100,slip=0,count=0,near=0
 for(let i=-Math.round(hz*.5);i<hz*1.9;i++){
 const move=i>=0&&i<hz*1.5
 p.vx=move?speed*Math.sin(yaw):0;p.vz=move?speed*Math.cos(yaw):0
 p.sprinting=speed>6;p.wishing=move;p.crouched=speed===2.8
 p.x+=p.vx*dt;p.z+=p.vz*dt
 r.update({dt,player:p,weapon,activeHeal:null,hammerActive:false,hammerSwing:0,ads:false,reloading:false,openingChest:false,consuming:false,steerAngle:0,ground:()=>0})
 r.root.updateMatrixWorld(true)
 const pos=joints.map(z=>z.getWorldPosition(new Vector3()))
 const contact=[r.gaitContact.L,r.gaitContact.R],mins=[100,100]
 for(const k of ids){m.getVertexPosition(k,v).applyMatrix4(m.matrixWorld);const side=positions.getX(k)>0?0:1;mins[side]=Math.min(mins[side],v.y)}
 lo=Math.min(lo,...mins)
 if(!pos.every(q=>Number.isFinite(q.length()))||!Number.isFinite(lo))throw Error('NaN '+[speed,hz,i,j])
 if(i>hz*.5&&move)for(const z of [0,1]){
  const d=pos[2+z].clone().sub(last.pos[2+z]);const shift=Math.hypot(d.x,d.z)
  if(last.contact[z]&&contact[z]){slip=Math.max(slip,shift);count++}
  if(Math.max(last.mins[z],mins[z])<.034)near=Math.max(near,shift)
 }
 last={pos,contact,mins}
 total++
 }
 globalMin=Math.min(globalMin,lo);seen+=count;peak=Math.max(peak,slip)
 if(lo<-.003||slip>.003)bad++
 console.log('CYCLE', [hz,speed,j,weapon??'free',lo,slip,near,count].join(' '))
}
console.log('ANALYSIS',{total,globalMin,seen,peak,bad})
