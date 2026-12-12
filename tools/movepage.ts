import * as THREE from 'three'
import {CharacterRig} from './character/character-view.ts'
import {loadCharacterAssets} from './character/character-assets.ts'
import {createCrowd,loadCast} from './world/open-world/civilian.ts'
import {BTN} from '../sim/input.ts'
import {createWorld} from '../sim/world.ts'
import {stepPlayerOnFoot,createPlayerState} from '../sim/player.ts'
import {nextPoseTick} from './three-kit/pose-once.ts'
import {uniform} from './world/open-world/emergency.ts'
const loader=async()=>{
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(30,1.6,.04,35),renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.setSize(768,480);renderer.shadowMap.enabled=true; camera.layers.enable(1)
renderer.toneMapping=THREE.AgXToneMapping
renderer.toneMappingExposure=1.14
scene.background=new THREE.Color(0xbac4cf)
const a=await loadCharacterAssets()
const dir=new THREE.DirectionalLight(0xfff3e8,2.7)
dir.position.set(4,6,5);scene.add(dir,new THREE.HemisphereLight(0xfffaff,0xdad6cc,1.6))
const back=new THREE.PointLight(0xffeedd,86);back.position.set(-4,2,-4);scene.add(back)
const ground=new THREE.Mesh(new THREE.PlaneGeometry(60,60),new THREE.MeshStandardMaterial({color:0x9aa6ae}));ground.rotation.x=-Math.PI*.5;scene.add(ground)
ground.receiveShadow=true
dir.castShadow=true
dir.shadow.mapSize.set(1024,1024)
dir.shadow.camera.left=-3;dir.shadow.camera.right=3
dir.shadow.camera.top=3;dir.shadow.camera.bottom=-3
dir.shadow.normalBias=.005
dir.shadow.bias=-.00025
dir.shadow.camera.updateProjectionMatrix()
scene.add(dir.target)
const grid=new THREE.GridHelper(70,140,0x5b6c7d,0x5b6c7d)
grid.position.y=.003;grid.material.opacity=.73;grid.material.transparent=true;scene.add(grid)
const p=createPlayerState(0,0,0), r=new CharacterRig(a,scene)
const world=createWorld()
world.blockedAt=()=>null
world.isDeepWater=()=>false
world.groundAt=()=>0;world.groundNormalAt=()=>({x:0,y:1,z:0})
const update=(bits,armed)=>{
  for(let j=0;j<2;j++)stepPlayerOnFoot(p,{b:BTN.ACTIVE|bits,yaw:0,pitch:0},world,1/60)
  nextPoseTick()
  r.update({dt:1/30,player:p,weapon:armed?'ar':null,ads:!!(bits&BTN.ADS),activeHeal:null,reloading:false,hammerActive:false,hammerSwing:0,openingChest:false,consuming:false,steerAngle:0,ground:()=>0})
}

window.show=(i)=>{
if(i>=258){i-=258;
 const k=i%56,which=Math.floor(i/56)
 const bits=[BTN.FWD,BTN.SPRINT|BTN.FWD,BTN.RIGHT,BTN.LEFT|BTN.FWD,BTN.FWD,BTN.BACK,BTN.RIGHT,BTN.CROUCH|BTN.RIGHT][which]
 p.walking=which===4||which===6
 const armed=which===0||which===2||which===5||which===7
 if(!k){Object.assign(p,createPlayerState(0,0,0));for(let b=0;b<18;b++)update(0,armed)}
 update(k>=4&&k<47?bits:0,armed)
 const {x,z}=p
 dir.position.set(x+3,5,4+z);dir.target.position.set(x,1,z)
 back.position.set(x-4,3,z-3)
 const angle=[1.51,-1.19,Math.PI-.12,Math.PI+.33,1.42,-1.29,.03,-2.94][which]
 camera.position.set(x+Math.sin(angle)*4.37,1.21,Math.cos(angle)*4.37+z);camera.lookAt(x,.90,z)
 renderer.render(scene,camera)
 return renderer.domElement.toDataURL('image/jpeg',.945)
}
 const k=i%86,which=Math.floor(i/86)
 let bits=k<24||k>60?BTN.FWD|BTN.SPRINT:k===24?BTN.CROUCH_P|BTN.CROUCH|BTN.FWD:k<58?BTN.FWD|BTN.CROUCH:0
 const armed=which===1
 if(which>1&&k>=25)bits=BTN.FWD
 if(!k){Object.assign(p,createPlayerState(0,0,0));for(let b=0;b<18;b++)update(0,armed)}
 update(bits,armed)
 const {x,z}=p
 dir.position.set(x+3,5,4+z);dir.target.position.set(x,1,z)
 back.position.set(x-4,3,z-3)
 const angle=[1.26,-1.82,2.89][which]
 camera.position.set(x+Math.sin(angle)*4.37,1.21,Math.cos(angle)*4.37+z);camera.lookAt(x,.90,z)
 renderer.render(scene,camera)
 return renderer.domElement.toDataURL('image/jpeg',.945)
}
}
loader()
