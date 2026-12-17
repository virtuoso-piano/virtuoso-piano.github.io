import {installMenu} from './menus.js?v=3'
import { installSimulation } from './simulation.js?v=credits1'
import { installCinema } from './cinema.js'
import { installProgram } from './program.js'
import { installRecordingRoll, recordingSource } from './recordings.js?v=seek2'
import { setupEditor, stopNotes } from './melody.js?v=stageplay2'
const $ = q => document.querySelector(q)
const $$ = q => [...document.querySelectorAll(q)]
const pad = n => String(n).padStart(2,'0')
const time = n => pad(Math.floor(Math.round(n)/60))+':'+pad(Math.round(n)%60)
const option = (label,value) => new Option(label,String(value))
let timer
function message(text) {
  const box=$('#toast')
  box.hidden=false
  box.textContent=text
  clearTimeout(timer)
  timer=setTimeout(()=>box.hidden=true,4000)
}
if(location.hostname==='127.0.0.1')$('#share').hidden=true
$('#share').onclick=async()=>{
  const url=new URL(location.pathname,location.origin).href
  try {
    if(navigator.share) return await navigator.share({title:document.title,url})
    await navigator.clipboard.writeText(url)
    message('Link copied')
  } catch (e) { if(e.name!=='AbortError') prompt('Copy this link',url) }
}
const film=$('#feature'), chapters=$('#chapters')
function silence(keep) {
  if(keep!==video)takeIntent++
  for(const v of $$('video')) if(v!==keep && !v.paused) v.pause()
  stopNotes()
}
async function play(v){
  silence(v)
  if(v===video){
    const ticket=++takeIntent
    if(!v.hasAttribute('src')&&(!await prepareTake()||ticket!==takeIntent))return
  }
  v.play().catch(e=>{
    if(e.name!=='AbortError'&&e.name!=='NotAllowedError')message('Video unavailable. Try loading this page again.')
  })
}
const openFilm=installCinema(film,chapters,()=>play(film),time)
$('#watch').onclick=()=>openFilm()
const video=$('#take'),midi=$('#midi')
let index=2, midiOn=false,takeIntent=0
const takeFile=recordingSource(video),keysFile=recordingSource(midi)
const windowTake=$('#take-window'),startTake=$('#take-window .playhead')
startTake.onclick=()=>play(video)
video.addEventListener('play',()=>{silence(video);video.controls=true;startTake.hidden=true})
video.addEventListener('ended',()=>{video.controls=false;startTake.hidden=false})
video.addEventListener('seeked',()=>{
  if(!video.ended){video.controls=true;startTake.hidden=true}
})
async function prepareTake(){
  const current=index
  windowTake.setAttribute('aria-busy','true')
  try{
    await takeFile.load()
    if(index!==current)return false
    video.preload='auto'
    video.controls=true
    startTake.hidden=true
    return true
  }catch(error){
    if(error.name!=='AbortError')message('Couldn’t load this recording. Try again.')
    return false
  }finally{
    if(current===index)windowTake.removeAttribute('aria-busy')
  }
}
function sync(force=false){
  if(!midiOn||!midi.readyState||video.seeking)return
  const drift=video.currentTime-midi.currentTime
  // Small corrections by rate avoid the clicks caused by repeated seeks.
  if(force || Math.abs(drift)>.12) midi.currentTime=video.currentTime
  const correction=(!force && Math.abs(drift)>.012 && Math.abs(drift)<.12)? Math.sign(drift)*.016 : 0
  midi.playbackRate=Math.max(.25,Math.min(4,video.playbackRate+correction))
  midi.volume=video.volume
}
async function startMidi() {
  if(!midiOn||video.paused||video.ended||video.seeking)return
  if(!midi.paused){sync();return}
  try{
    if(!midi.hasAttribute('src'))await keysFile.load()
    if(!midiOn||video.paused||video.ended||video.seeking||!midi.paused)return
    sync(true)
    await midi.play()
  }catch(err){
    if(midiOn && err.name!=='AbortError'){
      audioChoice(false)
      message('MIDI audio couldn’t start. Tap MIDI to retry.')
    }
  }
}
function audioChoice(on){
  midiOn=on
  $('#keys').setAttribute('aria-pressed',String(on))
  $('#mic').setAttribute('aria-pressed',String(!on))
  midi.muted=false
  video.muted=on
  if(on) {
    midi.preload='auto'
    sync(true)
    startMidi()
  } else midi.pause()
}
$('#mic').onclick=()=>audioChoice(false)
$('#keys').onclick=()=>audioChoice(true)
video.addEventListener('play',startMidi)
video.addEventListener('playing',startMidi)
for(const event of ['waiting','seeking','pause','ended','emptied'])video.addEventListener(event,()=>midi.pause())
video.addEventListener('seeked',()=>{sync(true);startMidi()})
video.addEventListener('timeupdate',()=>sync())
video.addEventListener('ratechange',()=>sync())
video.addEventListener('volumechange',()=>{
  if(midiOn && !video.muted) audioChoice(false)
  midi.volume=video.volume
})
midi.addEventListener('loadedmetadata',()=>sync(true))
midi.addEventListener('playing',()=>{if(video.paused||!midiOn)midi.pause();else sync()})
function recordings(list){
  $('#piece-count').textContent=list.length+' pieces'
  const container=$('#songs')
  const selectRecording=installRecordingRoll(video,prepareTake,()=>play(video),time)
  function choose(i,run){
    index=i
    const d=list[i]
    const base='rec/'+d.id
    takeIntent++
    takeFile.select('https://superpianist.abrashid.chatgpt.site/recital/uhd1/'+d.id+'.mp4')
    keysFile.select(base+'.m4a')
    windowTake.removeAttribute('aria-busy')
    $('#song').textContent=d.title
    $$('.song').forEach((b,j)=>b.setAttribute('aria-current',String(i===j)))
    video.setAttribute('aria-label',d.title+' performed by the robot')
    video.poster=base+'.jpg?v=uhd1'
    video.controls=false
    startTake.hidden=false
    startTake.setAttribute('aria-label','Play '+d.title)
    selectRecording(d)
    if(run){
      play(video)
      const rect=$('.selected').getBoundingClientRect()
      if(rect.bottom<120 || rect.top< -40) $('.selected').scrollIntoView({block:'start',behavior:'smooth'})
    }
  }
  list.forEach((d,i)=>{
    const btn=document.createElement('button')
    btn.className='song'
    btn.innerHTML='<span class="index mono">'+pad(i+1)+'</span><span class="name">'+d.title+(d.excerpt?'<small> excerpt</small>':'')+'</span><span class="author">'+d.credit+'</span>'
    btn.onclick=()=>{if(i!==index)choose(i,true)
      else if(!video.paused) video.pause()
      else {
        play(video)
        if($('.selected').getBoundingClientRect().top< -40) $('.selected').scrollIntoView({block:'start'})
      }}
    container.append(btn)
  })
  choose(2,false)
}
async function init(){
  const db=await (await fetch('library.json?v=credits1')).json()
  const alignSection=()=>{
    if(['#ppo','#prediction'].includes(location.hash))$('#method').scrollIntoView({block:'start',behavior:'instant'})
    else if(['#simulation','#method','#base-policy','#single-piece','#practice','#instrument','#ablation','#play'].includes(location.hash))$(location.hash).scrollIntoView({block:'start',behavior:'instant'})
  }
  fetch('assets/program.json').then(r=>r.json())
    .then(score=>installProgram(db,score,film,openFilm,time))
    .catch(()=>message('The film program couldn’t load. You can still play the film.'))
    .finally(alignSection)
  recordings(db.rec)
  installSimulation(db.sims,silence,time,message)
  alignSection()
  for(const [t,title] of db.chapters){
    const chapter=option(time(t)+'   '+title,t)
    Object.assign(chapter.dataset,{title,detail:time(t)})
    chapters.append(chapter)
  }
  const syncChapter=installMenu(chapters)
  const matchChapter=()=>{
    const i=db.chapters.findLastIndex(([at])=>at<=film.currentTime+.0005)
    if(i>=0 && chapters.selectedIndex!==i){chapters.selectedIndex=i;syncChapter()}
  }
  film.addEventListener('timeupdate',matchChapter)
  film.addEventListener('seeked',matchChapter)
  setupEditor(silence).catch(()=>$('#feedback').textContent='The melody editor couldn’t load. Please refresh to retry.')
}
init().catch(()=>message('The library couldn’t load. Please refresh to retry.'))
