import * as T from './three.js'
import {RoundedBoxGeometry} from './rounded.js'
import {fetchBuffer} from './motion.js'
import {createRig} from './rig.js'
import {studio} from './studio.js'

function instrument(scene,materials) {
  const {floor,felt}=materials
  function box(x,y,z,w,l,h,m,r=.002){
    const obj=new T.Mesh(new RoundedBoxGeometry(w,l,h,2,r),m)
    obj.position.set(x,y,z)
    scene.add(obj)
  }
  const lacquer=materials.case
  box(.02,0,.052,.44,1.286,.084,lacquer,.0025)
  box(.143,0,.094,.136,1.238,.008,materials.panel,.0005)
  box(-.157,0,.081,.132,1.30,.108,materials.panel,.003)
  box(-.0765,0,.124,.0028,1.22,.008,felt,.0006)
  box(-.015,-.633,.096,.412,.044,.084,lacquer,.003)
  box(-.015,.633,.096,.412,.044,.084,lacquer,.003)
  box(.02,0,.013,.44,1.308,.064,lacquer,.004)
  box(0,0,-.04,.44,1.304,.13,lacquer,.004)
  box(-.216,0,.089,.016,1.284,.002,materials.trim,.001)
  box(.3,0,-.142,20,20,.014,floor)
}

export async function createStage(canvas,controls) {
  const [raw,lut]=await Promise.all([fetchBuffer('scene/rig.bin'),fetchBuffer('scene/grade.bin')])
  const renderer=new T.WebGLRenderer({canvas,alpha:false,antialias:true,powerPreference:'high-performance'})
  if(!renderer.capabilities.isWebGL2)throw Error('WebGL 2 is required')
  renderer.setClearColor(0x070707)
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(29,2,.015,40)
  camera.up.set(0,0,1)
  const lighting=studio(lut)
  instrument(scene,lighting.materials)
  const rig=createRig(raw,lighting.materials)
  scene.add(rig.root)
  lighting.attach(rig)
  const target=new T.Vector3(.11,-.050,.248)
  const wide=new T.Vector3(-1.318,-.77,.924).sub(target)
  let quality=2,measured=0,windowStart=0,paused=true,stable=0
  let w=0,h=0,view='hands',yaw,tilt,zoom,drag=null,last=0
  const q=new Float32Array(146),lit=new Uint8Array(88),aim=new T.Vector3()
  function cameraView(){
    const ratio=w/h
    const far=view==='wide'
    // The hero camera is fitted to a 36 mm sensor at 48 mm focal length.
    if(far)aim.copy(target)
    else aim.set(.077,-.079,.146)
    const height=far ? wide.length()*.75/Math.min(ratio,16/9) : Math.max(.64/ratio,.337)
    camera.fov=far ? 2*Math.atan(.5*height/wide.length())*180/Math.PI : 29
    const distance=height/(2*Math.tan(camera.fov*Math.PI/360))/zoom
    camera.position.set(Math.cos(yaw)*Math.cos(tilt),Math.sin(yaw)*Math.cos(tilt),Math.sin(tilt))
      .multiplyScalar(distance).add(aim)
    camera.aspect=ratio
    camera.lookAt(aim)
    camera.updateProjectionMatrix()
  }
  function draw(){
    if(!w||!h||renderer.getContext().isContextLost())return
    const detail=paused||quality>0
    lighting.render(renderer,scene,camera,rig,detail,detail?T.MathUtils.smoothstep(1.53-tilt,0,.22):0)
  }
  function resolution(){
    const budget=[740000,1350000,2440000][quality]
    renderer.setPixelRatio(Math.min(Math.max(quality===2?1.5:1,devicePixelRatio||1),2,Math.sqrt(budget/(w*h))))
    renderer.setSize(w,h,false)
  }
  function resize(){
    const width=canvas.clientWidth,height=canvas.clientHeight
    if(!width||!height||(width===w&&height===h))return
    w=width;h=height
    resolution()
    cameraView();draw()
  }
  function choose(name) {
    view=name;zoom=1
    yaw=view==='overhead'?Math.PI:view==='hands'?Math.PI+.255:Math.atan2(wide.y,wide.x)
    tilt=view==='overhead'?1.565:view==='hands' ? 1.04 : Math.asin(wide.z/wide.length())
    for(const b of controls.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String(b.dataset.view===view))
    if(w){cameraView();draw()}
  }
  for(const b of controls.querySelectorAll('[data-view]')) b.onclick=()=>choose(b.dataset.view)
  canvas.onpointerdown=e=>{
    if(e.button!==0||drag)return
    drag={x:e.clientX,y:e.clientY,yaw,tilt,id:e.pointerId}
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return
    yaw=drag.yaw-(e.clientX-drag.x)*.006
    tilt=T.MathUtils.clamp(drag.tilt+(e.clientY-drag.y)*.006,.19,1.565)
    cameraView();draw()
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{drag=null}
  canvas.ondblclick=()=>choose(view)
  canvas.onkeydown=e=>{
    if(e.key==='Home'){choose(view);return}
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','-','='].includes(e.key))return
    e.preventDefault()
    yaw+=e.key==='ArrowLeft'?.1:e.key==='ArrowRight'?-.1:0
    tilt=T.MathUtils.clamp(tilt+(e.key==='ArrowUp'?.08:e.key==='ArrowDown'?-.08:0),.19,1.565)
    if(['+','-','='].includes(e.key))zoom=T.MathUtils.clamp(zoom*(e.key==='-'?.9:1.1),.7,1.7)
    cameraView();draw()
  }
  canvas.addEventListener('webglcontextrestored',draw)
  const observer=new ResizeObserver(resize)
  window.addEventListener('resize',()=>{if(w&&h){resolution();draw()}})
  choose(matchMedia('(max-width: 650px)').matches?'hands':'wide')
  // The small rig is interactive while the detailed one downloads.
  fetchBuffer('scene/concert.bin').then(bytes=>{
    rig.upgrade(bytes);measured=0
    if(w)draw()
  }).catch(()=>{ /* Keep the interactive, smaller geometry on a failed download. */ })
  // The editor drives every joint from the same clock that schedules the audio.
  // A paused scene does no animation work.
  function show(pose,seconds,force=false,played=[]) {
    const now=performance.now()
    if(!force && now-last<11)return
    paused=force
    // Evaluate sustained animation cadence, excluding startup, idle time,
    // tab switches and the first upload of the detailed geometry.
    if(force||now-last>300||document.hidden){
      measured=0
      stable=0
    }else if(!drag){
      if(!measured)windowStart=now
      if(++measured>=32){
        const fps=31000/(now-windowStart)
        const before=quality
        // Reduce load quickly, but require a sustained recovery before
        // bringing effects back so a borderline device does not flicker.
        stable=fps>55?stable+1:0
        if(fps<36&&quality>0)quality--
        else if(stable>=8&&quality<2){quality++;stable=0}
        measured=0
        if(quality!==before)resolution()
      }
    }
    last=now
    pose(seconds,q)
    // Use the actual simulated note latch, including unrequested notes.
    lit.fill(0)
    for(const [pitch,on,duration] of played)
      if(seconds>=on && seconds<on+Math.max(.08,duration))lit[pitch-21]=1
    rig.apply(q,lit)
    if(!w){resize();observer.observe(canvas)}
    else draw()
  }
  return {show}
}
