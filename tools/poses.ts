import { loadCharacterAssetsFromDisk } from '../test/character-rig.ts'
import {CharacterRig} from '../src/character/character-view.ts'
import {createPlayerState} from '../sim/player.ts'
import {Scene,Vector3} from 'three'
const a=await loadCharacterAssetsFromDisk(),point=new Vector3(),dt=1/30
const actions=['dance','talk','fold','standing','health','chest','phone','build','attack','swap','aim','reload','jump','slide','dive','swim','chute','mantle','fall','death']
let frames=0
for(const action of actions){
 const s=new Scene(),r=new CharacterRig(a,s),p=createPlayerState(0,0,0)
 const body=[]
 r.root.traverseVisible(o=>{if(o.isSkinnedMesh)body.push(o)})
 const pose=['head','hips','handL','handR','shinL','shinR','footL','footR'].map(n=>r.root.getObjectByName('DEF-'+n))
 const shown=new Set()
 let prev,peak=0,when,low=10,part
 for(let i=-20;i<94;i++){
  const t=Math.max(i/30,0),u=i>=0&&i<80
  const c={dt,player:p,weapon:null,activeHeal:null,hammerActive:false,hammerSwing:0,ads:false,reloading:false,openingChest:false,consuming:false,steerAngle:0,ground:()=>0}
  if(u){
   if(['dance','talk','fold'].includes(action))p.gesture=action
   if(action==='health'){c.consuming=true;c.activeHeal='bandage'}
   if(action==='chest')c.openingChest=true
   if(action==='phone')c.phone=true
   if(action==='build'){c.hammerActive=true;c.hammerSwing=t%1}
   if(['attack','aim','reload','swap'].includes(action)){
    c.weapon=action==='swap'&&i>33?'shotgun':'ar'
    if(action==='reload'){c.reloading=i>=12;c.reloadProgress=Math.max(0,(i-12)/68)}
    if(action==='attack'&&i>10&&i%6===0)r.kickGun(.08)
    c.ads=action==='aim'
   }
   if(action==='jump'&&i<=30){
    p.airTime=t;p.vy=10-20*t;p.jumpEvent=i===0;p.y=10*t*(1-t);p.grounded=i===30;p.landSpeed=p.grounded?9:0
   }
   if(action==='slide')p.sliding=true
   if(action==='swim'||action==='dive'){p.swimming=true;p.grounded=false;p.vz=action==='swim'?1.6:0;p.z+=p.vz*dt}
   if(action==='chute'){p.grounded=false;p.chute='open';p.y=8}
   if(action==='mantle'){p.grounded=false;p.mantle={t,dur:1,rise:1};p.y=Math.min(1,t)}
   if(action==='death')p.alive=false
   if(action==='fall'){p.ragdoll??={elapsed:0,spin:1,timer:2.65,pitch:0,roll:0};p.ragdoll.elapsed=t;p.ragdoll.timer=Math.max(0,2.65-t)}
  }else if(i===80){if(['chute','swim','dive','death','mantle'].includes(action))break;p.gesture=null;p.sliding=false;p.ragdoll=null}
  r.update(c);r.root.updateMatrixWorld(true)
  const current=pose.map(x=>x.getWorldPosition(new Vector3()))
  if(!current.every(x=>Number.isFinite(x.length())))throw Error(action+' '+i)
  if(i>=0){
    for(const [name,act] of r.actions)if(act.getEffectiveWeight()>.1)shown.add(name)
    for(const [k,q] of current.entries()){const d=q.distanceTo(prev[k]);if(d>peak){peak=d;when=i+' '+pose[k].name}}
    if(p.grounded)for(const mesh of body)for(let j=0;j<mesh.geometry.getAttribute('position').count;j++){
      mesh.getVertexPosition(j,point).applyMatrix4(mesh.matrixWorld)
      if(point.y<low){low=point.y;part=mesh.name+' '+i}
    }
    frames++
  }
  prev=current
 }
 console.log('ACTION',action,[...shown].join('/'),low.toFixed(3),part,peak.toFixed(3),when)
 r.dispose(s)
}
console.log('MEASURED',frames)
