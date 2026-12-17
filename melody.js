import {studies} from './studies.js?v=2'
import {pieces} from './pieces.js'
import {installMenu} from './menus.js?v=3'
import {createRunner} from './policy/client.js?v=full1'
import {openSong,robotControls} from './song-player.js?v=stageplay2'
import {low,high,black,pitchName,maxNotes} from './policy/keys.js'
import {setupImport} from './midi.js?v=menus1'
import {replayFor} from './scene/motion.js'
const $ = q=>document.querySelector(q)
const pitches=Array.from({length:high-low+1},(_,i)=>high-i)
const names=pitches.map(pitchName)
const rowAt=(y,rect)=>pitches[clamp(Math.floor((y-rect.top)/rect.height*pitches.length),0,pitches.length-1)]
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n))
const isLocal=location.hostname==='127.0.0.1' && location.port==='8764'
let audio,master,animation,cleanup,concert,voices=[]
function context(){
  if(!audio){
    audio=new AudioContext()
    master=audio.createDynamicsCompressor()
    master.threshold.value=-12
    master.connect(audio.destination)
  }
  if(audio.state==='suspended') audio.resume()
  return audio
}
// A short hammer attack followed by two slightly detuned, inharmonic strings.
function strike(p,t,d,v=75){
  const ctx=context(), f=440*2**((p-69)/12)
  const end=t+d, vel=clamp(v/100,.12,1.18)
  const bus=ctx.createGain()
  bus.gain.setValueAtTime(.00001,t)
  bus.gain.exponentialRampToValueAtTime(.215*vel,t+.005)
  bus.gain.setTargetAtTime(.0001,Math.max(end,t+.02),.057)
  bus.connect(master)
  voices.push(bus)
  for (const [i,amp] of [1,.48,.24,.14,.058,.05,.015,.014,.01].entries()){
    const h=i+1, osc=ctx.createOscillator(), g=ctx.createGain()
    osc.frequency.value=f*h*Math.sqrt(1+.00016*h*h)
    g.gain.setValueAtTime(amp*(h<=2?1:vel),t)
    g.gain.setTargetAtTime(0,t,.09+1.45/Math.pow(h,1.22))
    osc.connect(g).connect(bus)
    osc.start(t);osc.stop(end+.45)
    if(i<2){
      const pair=ctx.createOscillator()
      pair.frequency.value=osc.frequency.value*1.0014
      pair.connect(g);pair.start(t);pair.stop(end+.45)
    }
  }
}
export function stopNotes(){
  concert?.stop()
  cancelAnimationFrame(animation)
  for(const v of voices) {
    v.gain.cancelScheduledValues(audio.currentTime)
    v.gain.setTargetAtTime(0,audio.currentTime,.008)
    window.setTimeout(()=>v.disconnect(),55)
  }
  voices=[]
  if(cleanup)cleanup()
  cleanup=null
}
function sortNotes(notes){return notes.sort((a,b)=>a[1]-b[1]||a[0]-b[0])}
function same(a,b){return JSON.stringify(a)===JSON.stringify(b)}
const clone=xs=>xs.map(n=>n.slice())
export async function setupEditor(silence){
 const presets=await (await fetch('presets.json')).json()
 const options=[...pieces,...studies]
 const select=$('#score'),roll=$('#grid'),keyboard=$('#keyboard'),hear=$('#hear'),test=$('#try'),result=$('#result'),feedback=$('#feedback')
 let notes=[],bpm=96,drag=null,mode='',version=0,pending=false,cache=null
 const canvas=$('#robot-stage'),views=$('#stage-views'),type=$('#take-type')
 let togglePreview
 const actual=$('#policy-test'),stats=$('#take-score'),strikeLabel=$('#strike')
 const digits=$('#show-digits'),legend=$('#score-key')
 const fingerNames=['','thumb','index finger','middle finger','ring finger','little finger']
 function markScore(match){
   const planned=match?.digits
   const missed=new Set(match?.missed)
   // Reserve the legend while the worker runs so the transports stay put.
   const available=Boolean(planned||(!match&&notes.length))
   legend.hidden=!available&&!missed.size
   const shown=digits.getAttribute('aria-pressed')==='true'
   digits.hidden=!available
   $('#digit-key').hidden=!available||!shown
   $('#miss-key').hidden=!missed.size
   roll.classList.toggle('numbered',Boolean(planned&&shown))
   roll.querySelectorAll('.note').forEach((el,i)=>{
     const f=planned?.[i]
     const hand=f<0?'Left':'Right'
     el.classList.toggle('left-hand',f<0)
     el.classList.toggle('missed',missed.has(i))
     el.querySelector('i').textContent=f?Math.abs(f):''
     const detail=(f?', planned for '+hand.toLowerCase()+' '+fingerNames[Math.abs(f)]:'')+(missed.has(i)?', missed':'')
     el.setAttribute('aria-label',el.dataset.label+detail)
     el.title=el.dataset.label+detail
   })
 }
 digits.onclick=()=>{
   digits.setAttribute('aria-pressed',String(digits.getAttribute('aria-pressed')!=='true'))
   markScore(find())
 }
 let stage,ready,playRequest=0,visible=false,computed=null
 const runner=createRunner(label=>{
   if(!concert&&visible&&notes.length&&!find())stats.textContent=label
 })
 function info(match) {
   markScore(match)
   type.textContent=match?.motion?'General Policy replay':match?.poseBytes?'General Policy · GPU':'General Policy · Browser'
   stats.textContent=match?match.hit+(match.hit===1?' hit · ':' hits · ')+match.miss+' missed · '+match.extra+' extra':''
   actual.hidden=!isLocal||Boolean(match?.motion)||Boolean(match?.poseBytes)||!notes.length||notes.length>32||notes.some(([p,t,d,v])=>p<60||p>71||black(p)||v||t%.5||d%.5)
 }
 const standby=()=>replayFor(presets[0])
 async function warm(){
   if(!ready){
     ready=import('./scene/stage.js').then(async module=>{
       const scene=await module.createStage(canvas,views)
       stage=scene
       result.hidden=false
       const rest=await standby().catch(()=>null)
       if(rest)scene.show(rest,-1,true)
       return scene
     }).catch(()=>{
       stage=null;ready=null
       result.hidden=true
       feedback.textContent='3D playback needs WebGL and the scene files. You can still hear your melody.'
       return null
     })
   }
   return ready
 }
 async function getTake(gen,now){
   const known=find()
   if(known){
     const pose=await replayFor(known).catch(()=>null)
     if(pose)return {take:known,pose}
   }
   if(gen!==version||!notes.length)return null
   let take=await runner.run(notes,bpm,now)
   if(gen!==version)return null
   // Offline fallback for exact published presets only.
   if(!take)take=presets.find(p=>p.bpm===bpm&&same(p.notes,notes))
   if(!take)return null
   computed=take
   return {take,pose:await replayFor(take)}
 }
 async function prepare(gen){
   if(concert)return
   const match=find()
   info(match)
   if(match||!notes.length)runner.cancel()
   const [scene,run]=await Promise.all([warm(),notes.length?getTake(gen,false):null])
   if(!scene||gen!==version||mode)return
   if(run){
     info(run.take)
     scene.show(run.pose,-.14,true)
   }else{
     const rest=await standby().catch(()=>null)
     if(gen!==version||mode)return
     if(rest)scene.show(rest,-1,true)
     if(notes.length)stats.textContent='Couldn’t run the policy. Press Play to retry.'
   }
 }
 const observer=new IntersectionObserver(entries=>{
   if(entries.some(e=>e.isIntersecting)){
     observer.disconnect()
     visible=true
     runner.warm()
     prepare(version)
   }
 },{rootMargin:'460px'})
 observer.observe($('#play'))
 const cursor=document.createElement('div')
 cursor.className='playline';cursor.hidden=true
 const bands=[]
 const keys=pitches.map((p,i)=>{
   const button=document.createElement('button')
   button.className='ivory'+(black(p)?' ebony':p%12===0?' octave':'')
   button.setAttribute('aria-label','Play '+names[i])
   button.title=names[i]
   button.innerHTML='<span>'+names[i]+'</span>'
   button.onclick=()=>preview(p)
   keyboard.append(button)
   if(black(p)||p%12===0){
     const band=document.createElement('div')
     band.className=black(p)?'black-lane':'octave-line'
     band.style.top=i*100/pitches.length+'%'
     band.setAttribute('aria-hidden','true')
     bands.push(band)
   }
   return button
 })
 function preview(p){
   playRequest++;silence()
   strike(p,context().currentTime+.012,.35)
 }
 function pulse(p,on){keys[pitches.indexOf(p)]?.classList.toggle('active',on)}
 function reset(){
   stopNotes();playRequest++
   feedback.textContent='';version++;pending=false;computed=null;runner.cancel()
 }
 function find(){
   return cache?.bpm===bpm&&same(cache.notes,notes)?cache:computed
 }
 function update(){
   const match=find()
   const composition=options.find(p=>same(p.notes,notes))
   select.value=composition?composition.id:notes.length?'edited':'blank'
   syncScore()
   $('#tempo').textContent=(Math.round(bpm*10)/10)+' bpm'
   $('#slower').disabled=bpm<=48
   $('#faster').disabled=bpm>=180
   $('#clear').disabled=!notes.length
   hear.disabled=!notes.length
   test.disabled=!notes.length
   actual.disabled=pending
   if(!notes.length)feedback.textContent='Choose a key and a time on the grid to place the first note.'
   if(!mode){
     hear.textContent='Hear melody'
     robotControls(test,'Play')
     info(match)
   }
 }
 function changed(){
   update()
   if(visible)prepare(version)
 }
 function setBox(el,[k,t,d]){
   el.style.left=t*6.25+'%';el.style.width=d*6.25+'%';el.style.top=pitches.indexOf(k)*100/pitches.length+'%'
   el.classList.toggle('short-note',d<.6)
   el.dataset.label=pitchName(k)+', bar '+(1+Math.floor(t/4))+', beat '+(1+Math.round(t%4*100)/100)+', '+Math.round(d*100)/100+(d===1?' beat':' beats')
   el.setAttribute('aria-label',el.dataset.label)
   el.querySelector('span').textContent=pitchName(k)
 }
 function safe(n,ignore){
   const [k,t,d]=n
   return t>=0&&t+d<=16+1e-9&&d>0&&!notes.some((m,i)=>i!==ignore&&m[0]===k&&Math.max(t,m[1])+1e-9<Math.min(t+d,m[1]+m[2]))
 }
 function draw(focus){
   roll.replaceChildren(...bands,cursor);cursor.hidden=true
   for (const [i,n] of notes.entries()){
     const el=document.createElement('button')
     el.className='note';el.dataset.i=i
     el.innerHTML='<span></span><i aria-hidden="true"></i><b></b>'
     setBox(el,n)
     el.onkeydown=e=>{
       let [p,t,d]=n
       switch(e.key){
        case 'Delete':case 'Backspace':case 'Enter':case ' ':e.preventDefault();remove(i);return
        case 'ArrowUp':p=Math.min(high,p+1);break
        case 'ArrowDown':p=Math.max(low,p-1);break
        case 'ArrowLeft':if(e.shiftKey)d-=.25;else t-=.25;break
        case 'ArrowRight':if(e.shiftKey)d+=.25;else t+=.25;break
        default:return
       }
       e.preventDefault()
       const proposed=[p,t,d,...n.slice(3)]
       if(safe(proposed,i)){reset();notes[i]=proposed;sortNotes(notes);draw(proposed);preview(p)}
     }
     roll.append(el)
     if(focus===n)el.focus({preventScroll:true})
   }
   changed()
 }
 function remove(i){reset();notes.splice(i,1);draw()}
 function insert(n){
   if(notes.length>=maxNotes){feedback.textContent='Use up to '+maxNotes+' notes in four bars.';return}
   if(!safe(n))return
   reset();notes.push(n);sortNotes(notes);draw(n);preview(n[0])
 }
 roll.addEventListener('keydown',e=>{
   if(e.target===roll&&e.key==='Enter'){
     e.preventDefault()
     for(let t=0;t<16;t+=.5){const n=[60,t,.5];if(safe(n)){insert(n);break}}
   }
 })
 roll.onpointerdown=e=>{
   if(e.button!==0||drag)return
   const el=e.target.closest('.note'),rect=roll.getBoundingClientRect()
   if(el){
      const i=Number(el.dataset.i)
      drag={i,el,rect,original:notes[i].slice(),resize:e.target.tagName==='B',moved:false,x:e.clientX,y:e.clientY,id:e.pointerId}
      roll.setPointerCapture(e.pointerId)
      el.classList.add('editing')
   }else{
      drag={x:e.clientX,y:e.clientY,rect,id:e.pointerId}
      roll.setPointerCapture(e.pointerId)
   }
 }
 roll.onpointermove=e=>{
   if(!drag||drag.id!==e.pointerId)return
   const {el,rect,x,y,i,original,resize}=drag
   if(Math.hypot(e.clientX-x,e.clientY-y)<5&&!drag.moved)return
   drag.moved=true
   if(!el)return
   const dx=Math.round((e.clientX-x)/rect.width*64)*.25
   let [p,t,d]=original
   if(resize)d=clamp(d+dx,Math.min(.25,d),16-t)
   else{
     p=rowAt(e.clientY,rect)
     t=clamp(t+dx,0,16-d)
   }
   if(safe([p,t,d],i)){notes[i]=[p,t,d,...original.slice(3)];setBox(el,notes[i])}
 }
 roll.onpointerup=e=>{
   if(!drag||drag.id!==e.pointerId)return
   const {el,rect,x,y,i,moved}=drag
   drag=null
   if(!el){
     if(moved)return
     const t=clamp(Math.floor((x-rect.left)/rect.width*64)*.25,0,15.75)
     const p=rowAt(y,rect)
     insert([p,t,[1,.5,.25].find(d=>safe([p,t,d]))||.25])
   }else if(!moved)remove(i)
   else{
     const n=notes[i];reset();sortNotes(notes);draw(n);preview(n[0])
   }
 }
 roll.onpointercancel=()=>{if(drag?.el)notes[drag.i]=drag.original;drag=null;draw()}
 for(const p of options){
   const option=new Option(p.title,p.id)
   option.dataset.detail=p.bpm+' bpm'
   if(p.credit)option.dataset.credit=p.credit
   select.add(option)
 }
 select.add(new Option('Blank score','blank'))
 const edited=new Option('Your melody','edited')
 edited.hidden=true;edited.disabled=true;select.add(edited)
 const syncScore=installMenu(select)
 function load(id){
   const source=options.find(x=>x.id===id)
   reset();notes=source?clone(source.notes):[];bpm=source?.bpm||bpm
   draw()
 }
 select.onchange=()=>load(select.value)
 function leaveSong(){
   concert?.close();concert=null
 }
 $('#back-editor').onclick=()=>{
   leaveSong();feedback.textContent=''
   changed()
 }
 setupImport((selection,filename)=>{
   const {notes:score,bpm:tempo}=selection
   const title=filename.replace(/\.midi?$/i,'')||'Imported MIDI'
   leaveSong()
   if(selection.full){
     reset();silence();context();visible=true
     concert=openSong(selection,title,{runner,warm,silence,context,master})
     return
   }
   const source={id:'imported',title,bpm:tempo,notes:score}
   const i=options.findIndex(p=>p.id==='imported')
   if(i<0){options.unshift(source);select.prepend(new Option(title,'imported'))}
   else{options[i]=source;select.options[0].textContent=title}
   load(source.id)
 },message=>{feedback.textContent=message})
 $('#clear').onclick=()=>load('blank')
 function tempo(d){reset();bpm=clamp(bpm+d,48,180);changed()}
 $('#slower').onclick=()=>tempo(-4)
 $('#faster').onclick=()=>tempo(4)
 function listen(data,pose=null){
   silence()
   const robot=Boolean(data)
   mode=robot?'simulation':'score'
   const events=robot?data.played:notes.map(([p,t,d,v=72])=>[p,t*60/bpm,d*60/bpm,v])
   const ctx=context()
   const offset=data?.startOffset||0
   const endBeat=Math.max(...notes.map(([,on,d])=>on+d))
   const length=Math.max(offset+endBeat*60/bpm,...events.map(n=>n[1]+n[2]),...(data?.pedal||[]).map(p=>p[1]))
   if(robot)robotControls(test,'Pause')
   else hear.innerHTML='<span class="square"></span> Stop'
   cursor.hidden=false
   if(pose) {
     stage.show(pose,-.10,true)
     if(result.getBoundingClientRect().bottom>innerHeight||result.getBoundingClientRect().top<0){
       result.scrollIntoView({block:'end',behavior:'instant'})
     }
   }
   const start=ctx.currentTime+(robot ? .082 : .035)
   for(const [k,t,d,v] of events){
     let duration=d
     for(const [a,b] of data?.pedal||[])if(t+d>=a&&t+d<b)duration=b-t
     strike(k,start+t,duration,v)
   }
   const tiles=[...roll.querySelectorAll('.note')]
   function advance(){
     const t=ctx.currentTime-start
     if(t>length+.18){stopNotes();return}
     cursor.style.left=clamp((t-offset)*bpm/960,0,1)*100+'%'
     for(const pitch of pitches)pulse(pitch,events.some(([p,on,d])=>p===pitch&&t>=on&&t<on+Math.max(.09,d)))
     const beat=(t-offset)*bpm/60
     notes.forEach(([,on,d],i)=>tiles[i].classList.toggle('sounding',beat>=on&&beat<on+d&&!(robot&&data.missed?.includes(i))))
     if(pose){
       stage.show(pose,t,false,events)
       const label=events.filter(([,on,d])=>t>=on&&t<on+Math.max(.15,d)).map(n=>pitchName(n[0])).join('  ')
       if(strikeLabel.textContent!==label)strikeLabel.textContent=label
     }
     animation=requestAnimationFrame(advance)
   }
   // Note envelopes and the pose both use this editor's Web Audio clock.
   // Suspend it in place so sustained notes resume without another attack.
   if(robot)togglePreview=()=>{
     if(mode==='simulation'){
       mode='paused'
       cancelAnimationFrame(animation)
       ctx.suspend()
       robotControls(test,'Resume')
     }else if(mode==='paused'){
       mode='simulation'
       ctx.resume()
       robotControls(test,'Pause')
       advance()
     }
   }
   cleanup=()=>{
     togglePreview=null
     if(mode==='paused')ctx.resume()
     mode='';cursor.hidden=true;keys.forEach(k=>k.classList.remove('active'))
     for(const tile of tiles)tile.classList.remove('sounding')
     strikeLabel.textContent=''
     if(pose)stage.show(pose,-.14,true)
     update()
     if(!pose&&visible)prepare(version)
   }
   advance()
 }
 hear.onclick=()=>{playRequest++;mode==='score'?stopNotes():listen(null)}
 test.onclick=async()=>{
   if(togglePreview){togglePreview();return}
   if(mode==='waiting'){stopNotes();return}
   silence();context()
   const ticket=++playRequest,gen=version
   visible=true
   mode='waiting'
   feedback.textContent=''
   robotControls(test,'Cancel')
   cleanup=()=>{playRequest++;mode='';update()}
   const [scene,run]=await Promise.all([warm(),getTake(gen,true)])
   if(ticket!==playRequest||gen!==version)return
   cleanup=null;mode=''
   if(!scene||!run){
     update()
     if(scene)feedback.textContent='Couldn’t run the general policy here. Check your connection and WebAssembly support, then retry.'
     return
   }
   info(run.take)
   listen(run.take,run.pose)
 }
 // An independent GPU check is available only to the local development server.
 if(isLocal)actual.onclick=async()=>{
   if(pending||!notes.length)return
   const generation=version
   silence();context();pending=true;update()
   feedback.textContent='Running the general policy on your simulation cluster…'
   try{
     const response=await fetch('/predict',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({bpm,notes}),signal:AbortSignal.timeout(200000)})
     if(!response.ok)throw new Error('offline')
     const prediction=await response.json()
     if(generation!==version)return
     if(!prediction.poseBytes)throw new Error('no pose')
     cache=prediction;feedback.textContent=''
     if(!mode)await test.onclick()
   }catch{
     if(generation===version)feedback.textContent='The cluster is offline. Play in 3D runs the general policy in this browser.'
   }finally{if(generation===version){pending=false;update()}}
 }
 load(options[0].id)
}
