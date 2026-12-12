import {readFileSync,writeFileSync} from 'node:fs'
const f='src/main.ts'
let s=readFileSync(f,'utf8')
.replace('atmosphere.stepWeather(openWorld, hud.menu.settings,','atmosphere.stepWeather(openWorld, {...hud.menu.settings, ...window.forced},')
.replace('    requestAnimationFrame(frame);','')
.replace('    stage.render(dt);','    if (!sceneShown) stage.render(dt);')
.replace('sceneShown && heroVeh && vehicleProbe.update','window.rendering && sceneShown && heroVeh && vehicleProbe.update')
.replace('  requestAnimationFrame(frame);',`
  window.draw=(n,view,weather)=>{
    const p=sim.primaryHuman().player,rig=rigPool.getOrCreate(1)
    const camera=stage.camera
    for(let i=0;i<n;i++){
      window.rendering=i===n-1&&!!view;
      frame(lastFrameMs+1000/30)
      if(p.alive && p.mode.kind!=='driving'){
        const shoe=rig.root.getObjectByName('Footwear'),pos=shoe?.geometry.getAttribute('position'),v=new THREE.Vector3()
        rig.root.updateMatrixWorld(true)
        let mins=[100,100],zp=[0,0],xp=[0,0]
        if(pos)for (let k=0;k<pos.count;k++){shoe.getVertexPosition(k,v).applyMatrix4(shoe.matrixWorld);let s=pos.getX(k)>0?0:1;if(v.y<mins[s]){mins[s]=v.y;zp[s]=v.z;xp[s]=v.x}}
        const gt=mins.map((m,i)=>groundProbe(xp[i],0.42,zp[i]))
        console.log('CONTACT',JSON.stringify({mode:p.mode.kind,t:p.mode.progress,slide:p.sliding,base:p.y,recovery:p.recovery,mins,gt,xp,zp,hip:rig.root.getObjectByName('DEF-hips').getWorldPosition(v).toArray()}))
      }
    }
    const pin=rig.root.getObjectByName('DEF-head')
    const pt=pin.getWorldPosition(new THREE.Vector3())
    const x=p.x,z=p.z
    const dr=rig.facingYaw
    const dx=Math.sin(dr),dz=Math.cos(dr)
    if(view==='side'||view==='rear'||view==='three'){
      const b=view==='side'?-0.05:view==='rear'?-3.7:3.6,r=view==='side'?3.5:view==='rear'?1:2.33
      camera.position.set(x+dx*b+dz*r,p.y+1.19,z+dz*b-dx*r);camera.lookAt(x,p.y+.92,z);camera.fov=36
    }
    if(view==='drone'){
      camera.position.set(x+8,8.9,z+10);camera.lookAt(x,0.4,z-2);camera.fov=40
    }
    if(view==='portrait'||view==='front'){
      const face=view==='portrait',d=face?1.06:3.7,side=face?.19:.96
      camera.position.set(pt.x+dx*d+dz*side,face?pt.y+.15:p.y+1.38,pt.z+dz*d-dx*side);
      camera.lookAt(pt.x,face?pt.y+.095:p.y+.95,pt.z);camera.fov=face?22:37
    }
    if(typeof view==='object'&&view!==null){
      camera.position.set(...view.eye);camera.lookAt(...view.target);camera.fov=view.fov
    }
    if(view){
      camera.updateProjectionMatrix();camera.updateMatrixWorld(true);stage.render(1/30)
    }
    const v=sim.vehicles.find(v=>v.id===30001)
    return JSON.stringify({time:elapsed,mode:p.mode.kind,id:p.mode.vehicleId,xyz:[p.x,p.y,p.z],head:pt.toArray(),ads:!!(lastFrameBits&BTN.ADS),ammo:activeWeapon(sim.primaryHuman().inv)?.mag,slide:p.sliding,crouch:p.crouched,free:[controls.freeLookYaw,controls.freeLookPitch],camera:camera.position.toArray(),fov:camera.fov,wet:sim.wetness,phone:phone.open,service:document.querySelector('.coast-phone p')?.textContent,car:v?[v.car.x,v.car.z,v.car.speed,!!v.delivery]:null}).replace(/(\\.\\d{3})\\d+/g,'$1')
  }
  window.curb=()=>{const car=sim.vehicles[0].car;car.x=-4.25;car.z=188;car.yaw=Math.PI;car.vx=car.vz=0}
  window.casualty=(index)=>{const room=[...sim.world.malibu.hospitals.values()][index],p=sim.primaryHuman().player;
    Object.assign(p,{x:room.x+4,z:room.z+9,y:0,vx:0,vz:0});
    sim.applyExternalDamage(1,'Test','Test',300,p.x+1,p.z);
    return [room.name,room.x,room.z]
  };
  window.weather=w=>{window.forced=w}
  requestAnimationFrame(frame);`)
writeFileSync(f,s)
