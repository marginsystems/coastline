import { buildWorld } from '../sim/world/world.ts';
import { MALIBU } from '../sim/world/malibu.ts';
import { buildingFaces, buildingFrontage, loadingBays } from '../sim/world/building-facade.ts';
import { planShopStreet, faceToWorld } from '../sim/world/shopfronts.ts';
function scout(){
 const world=buildWorld(MALIBU);
 const buildings=world.blocks.filter(b=>b.kind==='warehouse'&&!b.streetBuilding).map(b=>buildingFrontage(world,b)).sort((a,b)=>Math.hypot(a.x-620,a.z-162)-Math.hypot(b.x-620,b.z-162));
 const v={};
 for(const [i,f] of buildings.slice(0,2).entries()){
  const side=buildingFaces(f)[0];const bays=loadingBays(side.span,f.form);
  const u=bays[0].u;
  const point=(l,height,offset)=>{const {x,z}=faceToWorld(f,l,side.depth/2+offset);return [x,height,z]};
  v['dock'+i]=[...point(u-1.2,1.67,6.4),...point(u+0.8,2.56,0)];
  v['freight'+i]=[...point(u-1.2,2.38,12.5),...point(0,2.97,0)];
 }
 const units=planShopStreet(world).units;
 let j=0;
 for(const unit of units.sort((a,b)=>Math.abs(a.face.z-174)-Math.abs(b.face.z-174))){
  if(Math.abs(unit.face.x)>40)continue;
  const bay=unit.bays.find(b=>b.vitrine);if(!bay||j>=4)continue;
  const u=bay.vitrine.u,point=(l,y,d)=>{const {x,z}=faceToWorld(unit.face,l,d);return [x,y,z]};
  v['trade'+j++]=[...point(u-.4,1.58,3.7),...point(u,1.12,0)];
 }
 return v;
}
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { build, preview } from 'vite';
const tag = process.argv[2];
const selected=process.argv[3].split(',');
const root = resolve(tag === 'before' ? 'baseline' : '.');
mkdirSync('shots', { recursive: true });
await build({ root, plugins: [{
  name: 'world-review', enforce: 'pre', transform(body, id) {
    if(!id.endsWith('/src/main.ts')&&!id.endsWith('/src/render/quality.ts'))return;
    if(id.endsWith('/src/render/quality.ts') && process.argv[4]==='?samples=0')return body.replace('msaaSamples: 4','msaaSamples: 0');
    if(!id.endsWith('/src/main.ts'))return;
    return body
      .replace('  const stage = createStage(canvas);',m=>m+`        window.milestones = {renderer:performance.now()};
        const renderer=stage.renderer, gl=renderer.getContext();
        const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
        const data=gl.getExtension('WEBGL_debug_renderer_info');
        window.hardware={timer:!!ext,renderer:data?gl.getParameter(data.UNMASKED_RENDERER_WEBGL):'unknown',w:gl.drawingBufferWidth,h:gl.drawingBufferHeight};
        window.passes=[];
        const draw=renderer.renderBufferDirect.bind(renderer);
        const exec=renderer.render.bind(renderer);
        let stats;
        renderer.renderBufferDirect=function(...args){
          if(stats){
            const [cam,sc,g,mat,m]=args;
            const count=(m.isInstancedMesh?m.count:g.isInstancedBufferGeometry?g.instanceCount:1)*Math.min(g.drawRange.count,g.index?.count??g.attributes.position?.count??0)/3;
            const type=mat.isMeshDepthMaterial?'depth':mat.isMeshNormalMaterial?'normal':'color';
            let name=m.name||m.parent?.name||m.parent?.parent?.name||mat.name||g.type;
            if(!stats[type])stats[type]={draws:0,tris:0,models:{}};
            const s=stats[type];
            s.draws++;s.tris+=count;s.models[name]=(s.models[name]||0)+count;
          }
          return draw(...args)
        };
        renderer.render=function(...args){
          const target=renderer.getRenderTarget(), camera=args[1], scene=args[0];
          const start=performance.now();
          const record={size:target?[target.width,target.height,target.samples]:[0,0],type:camera===stage.camera?'main':target?.isWebGLCubeRenderTarget?'cube':camera?.isPerspectiveCamera?'perspective':'other'};
          const parentStats=stats;
          stats=record;
          const result=exec(...args);
          stats=parentStats;
          record.ms=performance.now()-start;
          window.passes.push(record);
          return result;
        };
        window.probe=async()=>{
          const q=ext?gl.createQuery():null;
          if(q)gl.beginQuery(ext.TIME_ELAPSED_EXT,q);
          window.passes.length=0;
          const t=performance.now();
          window.tick??=window.last;window.nextFrame(window.tick+=80);
          const submit=performance.now()-t;
          if(q)gl.endQuery(ext.TIME_ELAPSED_EXT);
          gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
          const finish=performance.now()-t;
          let gpu=null;
          if(q){
            for(let i=0;i<20&&!gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE);i++)await new Promise(r=>setTimeout(r,20));
            if(gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE)&&!gl.getParameter(ext.GPU_DISJOINT_EXT))gpu=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6;
            gl.deleteQuery(q)
          }
          return {submit,finish,gpu,passes:window.passes.slice(),programs:renderer.info.programs.length,glError:gl.getError()}
        };
`)
      .replace('const venue = openWorld.venue;',m=>m+'window.milestones.world=performance.now();')
      .replace('  await stage.compileInSlices(', 'window.milestones.compile=performance.now();await stage.compileInSlices(')
      .replace('    lastFrameMs = nowMs;',m=>m+'window.last=nowMs;')
      .replace("const input = controls.sample(true, false, isDriving, firstSubstep);", m => m+`
      if(window.cruise && isDriving && heroBefore) {
        const car=heroBefore.car;
        const bearing=Math.atan2(Math.sin(car.yaw),-Math.cos(car.yaw));
        const target=Math.max(-0.47,Math.min(0.47,(2.83-car.x)*0.16));
        const diff=target-bearing+car.yawRate*0.22+car.steer*0.10;
        input.b=BTN.ACTIVE|(car.speed<7.9?BTN.FWD:0)|(diff>0.012?BTN.RIGHT:diff<-.012?BTN.LEFT:0);
      }`)
      .replace('    const probeTex = sceneShown', '    const probeTex = !window.skip && sceneShown')
      .replace('    requestAnimationFrame(frame);', '    window.nextFrame=frame;')
       .replace('      carVisual.place(carX, carZ, carYaw);', m=>
        "if(window.rail){carX=-2.7;carY=0;carYaw=-Math.PI;carZ=220-Math.min(585,Math.max(0,elapsed-1.5)*10)}"+m)
      .replace('const focusX = ', 'const focusX = window.qa ? window.qa[0] : ')
      .replace('focusZ = ', 'focusZ = window.qa ? window.qa[2] : ')
      .replace('stage.camera.updateMatrixWorld();', `
        if(window.qa) {
          stage.camera.position.set(...window.qa.slice(0, 3));
          stage.camera.lookAt(...window.qa.slice(3));
        }
        stage.camera.updateMatrixWorld();`)
      .replace('stage.render(dt);', `
        window.mode=player.mode.kind;
        window.pos=[player.x,player.y,player.z];
        window.state=[carX,carY,carZ,carYaw];
        window.t=elapsed;
        if(window.skip)return;
        stage.render(dt);
        window.driving = isDriving;
        window.snap = () => {
          window.tick??=window.last;window.nextFrame(window.tick+=80);
          if (window.pan) {
            const canvas=stage.renderer.domElement;
            const ctx = (window.analysisCanvas??=new OffscreenCanvas(1024,576)).getContext('2d',{willReadFrequently:true});
            ctx.drawImage(canvas,0,0);
            window.micro=[];
            window.lumaStack??=[];
            for(const [id,x,y,w,h] of [[0,182,226,208,64],[1,134,31,179,190],[2,579,214,328,90],[3,388,323,227,74]]) {
              const data=ctx.getImageData(x,y,w,h).data;
              const pair=(window.lumaStack[id]??=[]);
              const cur=new Float32Array(w*h);let sum=0,peak=0,edges=0,count=0,variation=0;
              for(let i=0;i<w*h;i++){
                const a=cur[i]=data[i*4]*.2126+data[i*4+1]*.7152+data[i*4+2]*.0722;
                if(pair.length==2){
                  const jerk=Math.abs(a-2*pair[1][i]+pair[0][i]);
                  sum+=jerk;peak+=Math.max(0,jerk-9);count+=Number(jerk>14);
                  variation+=Math.abs(a-pair[1][i]);
                }
                if(i%w>0&&i>=w)edges+=(Math.abs(cur[i-1]-a)+Math.abs(cur[i-w]-a))*0.5;
              }
              pair.push(cur);if(pair.length>2)pair.shift();
              window.micro.push([sum,peak,count,edges,variation].map(v=>v/(w*h)));
            }
          }
          return stage.renderer.domElement.toDataURL('image/jpeg',0.94);
        };
        (window.times ??= []).push(performance.now());
`);
  },
}]});
const server = await preview({root,preview:{host:'127.0.0.1',port:4199,strictPort:true}});
const browser = await chromium.launch({headless:true,args:['--enable-automation','--mute-audio','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const errors = [];
try {
  const session = await browser.newBrowserCDPSession();
  const cmd = await session.send('Browser.getBrowserCommandLine');
  if (!cmd.arguments.includes('--mute-audio')) throw Error('Needs a muted browser');
  console.log('Verified --mute-audio before creating page');
  const origin = 'http://127.0.0.1:4199';
  const page = await browser.newPage({viewport:{width:1024,height:576}});
  page.setDefaultTimeout(200000);
  await page.route('**/*',route=>new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.routeWebSocket('**/*',socket=>socket.close());
  page.on('console',m=>{if(m.type()==='error'){console.log(m.text().slice(0,980));if(/WebGL|shader error/i.test(m.text()))errors.push(m.text().slice(0,500))}});
  page.on('pageerror',e=>{errors.push(e.message);console.log('ERROR',e.stack?.slice(0,500))});
  await page.goto(origin+(process.argv[4]??''),{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof window.snap==='function');
  console.log('game booted');
  const save = (k:string, obj:unknown)=>writeFileSync('shots/'+tag+'-'+k+'.json',JSON.stringify(obj,null,2));
  const metrics = [];
  async function shot(name:string,cam?:number[]) {
    const result = await page.evaluate(pos=>{
      window.qa=pos; window.pan=!!pos && pos[0]===-363;
      const t=performance.now();
      const photo=window.snap();
      return {photo,micro:window.micro,mode:window.mode,pose:window.state,player:window.pos,t:window.t,driving:window.driving,count:window.times.length,ms:performance.now()-t,at:t,shown:document.body.dataset.shownAtMs};
    },cam ?? null);
    const {photo,...info}=result;
    console.log(name,info);
    if(photo.length<5000)throw Error('empty canvas');
    writeFileSync('shots/'+tag+'-'+name+'.jpg',Buffer.from(photo.split(',')[1],'base64'));
    metrics.push({name,...info});
    save('timings',metrics);
  }

  const initial=await page.evaluate(()=>({hardware:window.hardware,boot:window.milestones,shown:document.body.dataset.shownAtMs}));
  save('boot',initial);
  if(selected.includes('probe')){
    const passes=[];
    for(let i=0;i<7;i++){
      const data=await page.evaluate(()=>window.probe());
      passes.push(data);save('profile',passes);
      console.log('time',i,data.submit,data.finish,data.gpu,data.glError);
    }
  }
  if(selected.includes('spawn'))await shot('spawn');
  const field=scout();save("field",field);const views={...field,
    main:[-2,2.2,216,-2,2.7,195],lowtide:[-4.3,1.65,169,-15,1.72,164.5],surfrider:[-363,2.35,324,-337,2.52,326],
    downtown:[-3,2.05,55,-3,3.2,10],junction:[4,1.55,204,1,3.1,189],cafe:[-8.1,1.6,145.3,-13.6,1.29,147.5],verge:[-8.9,1.32,209,-14,0.44,200],
    harbor:[448,2.45,121,500,3,117],canyon:[-475,2.45,-149,-490,2.5,-145],homes:[-1202,2.45,551,-1175,2.5,557],
    market:[16.5,2.45,86,18,2.1,55],pier:[700,2.45,542,700,2.4,597],highway:[941,2.45,553,980,2.8,557],park:[-293,1.62,220,-275,2.8,211],beach:[952,1.66,584,956.3,2.08,579.43],
    porch:[-1205.34,1.62,568,-1205.34,1.55,574],harborFoot:[460,1.62,110,464,2,101],pierDeck:[674,1.62,572,672,1.5,558],
    grade:[-2.45,1.68,149.1,-4.1,2.14,113],shadow:[-7.14,1.55,173.15,-9.28,0.65,171.9],offAxis:[-4.25,1.65,169,-15,1.72,164.5],
    breakers:[948,1.58,594,949,0.27,608],landing:[701,2.0,698,690,1.25,718],saltair:[703.3,1.65,752,722,0,760],cove:[915,2.2,596,935,1.2,606],
    harborSun:[462,1.65,112,476,2,117],corner:[-6.6,1.6,202,-3,1.2,191],gutter:[5.7,1.3,210,5.8,0.32,216],asphalt:[-1.3,1.4,211,-0.3,0.02,207.3],paint:[-2,1.5,201,-1,0.3,194.2],glassWalk:[-9,1.65,156,-12,2.2,165],
    hills:[-600,2.2,-100,-608,2.5,-112],creek:[-475,1.6,-149,-476,2,-173],coastBend:[1020,2.2,560,1035,3,555],oaks:[-650,2,-206,-663,3,-217],grove:[-299,2.5,208,-311,1.8,210],parkWest:[-292,1.67,231,-310,1.62,231],tor:[0,4,-316,0,5,-359],shallow:[714,1.6,623,701,2.2,631],
    pan0:[-363,2.35,324.0000,-337,2.52,326.0000],
    pan1:[-363,2.35,324.0340,-337,2.52,326.0340],
    pan2:[-363,2.35,324.0680,-337,2.52,326.0680],
    pan3:[-363,2.35,324.1020,-337,2.52,326.1020],
    pan4:[-363,2.35,324.1360,-337,2.52,326.1360],
    pan5:[-363,2.35,324.1700,-337,2.52,326.1700],
    pan6:[-363,2.35,324.2040,-337,2.52,326.2040],
    pan7:[-363,2.35,324.2380,-337,2.52,326.2380],
    median:[2.9,2.28,224,7,1.9,208],hedge:[8.7,1.58,221,16.5,0.8,216],gate:[-8.7,1.58,223,-16,0.88,216],

  };
  for(const name of selected)if(name in views)await shot(name,views[name]);
  if(selected.includes('drive')||selected.includes('rail')||selected.includes('cruise')){
    if(selected.includes('cruise'))await page.evaluate(()=>window.cruise=true);else if(selected.includes('rail'))await page.evaluate(()=>window.rail=true);else
    await page.keyboard.down('KeyW');
    for(const sec of [2,5,9,14,20,30,40,50,60]){
      await page.evaluate(s=>{window.skip=true;window.tick??=window.last;for(let i=0;i<185&&window.t<s-.08;i++)window.nextFrame(window.tick+=80);window.skip=false;},sec);
      await shot('drive'+sec)
    }
    if(selected.includes('drive'))await page.keyboard.up('KeyW');
  }
  if(errors.length)throw Error('render errors');
} finally {
  await browser.close();
  await server.close();
}
