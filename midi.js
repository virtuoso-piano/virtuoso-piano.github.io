import {installMenu} from './menus.js?v=1'
import {low,high,maxNotes,beats} from './policy/keys.js'

// Standard MIDI files, type 0 and 1. Work in ticks until the excerpt is chosen.
// Do not send the file to a network service or execute embedded messages.
export const maxBytes=8*1024*1024
export function parseMidi(buffer){
  const bytes=new Uint8Array(buffer)
  if(bytes.length>maxBytes)throw Error('Choose a MIDI file smaller than 8 MB.')
  let pos=0,end=bytes.length,events=0
  function check(ok){if(!ok)throw Error('Couldn’t read this MIDI file. Choose a valid .mid or .midi file.')}
  function take(n){
    check(pos+n<=end)
    const part=bytes.subarray(pos,pos+n)
    pos+=n
    return part
  }
  function read(n=1){
    check(pos+n<=end)
    let x=0
    for(let i=0;i<n;i++)x=x*256+bytes[pos++]
    return x
  }
  function variable(){
    let n=0
    for(let i=0;i<4;i++){
      const v=read()
      n=n*128+(v&127)
      if(v<128)return n
    }
    check(false)
  }
  check(read(4)===0x4d546864)
  const size=read(4),type=read(2),count=read(2),ppq=read(2)
  check(size>=6&&count>0&&count<=512&&ppq)
  if(type>1||ppq&0x8000)throw Error('Choose a type 0 or 1 MIDI file with beat-based timing.')
  take(size-6)
  const tracks=[],tempos=[{tick:0,us:500000}],text=new TextDecoder()
  let drums=0
  for(let i=0;i<count;i++){
    check(read(4)===0x4d54726b)
    const len=read(4)
    end=pos+len;check(end<=bytes.length)
    let tick=0,running=0,title=''
    const notes=[],pending=new Map(),pedal=[]
    while(pos<end){
      if(++events>500000)throw Error('This score is too large. Export a shorter passage.')
      tick+=variable()
      const first=read()
      const status=first<128?running:first
      if(first<128)pos--
      check(status>=128)
      running=status<240?status:0
      if(status===255){
        const kind=read(),payload=take(variable())
        if(kind===0x2f)break
        if(kind===3)title=text.decode(payload.subarray(0,150)).replace(/[\u0000-\u001f]/g,'').trim()
        if(kind===81&&payload.length===3){
          const us=(payload[0]<<16)+(payload[1]<<8)+payload[2]
          if(us)tempos.push({tick,us})
        }
        continue
      }
      if(status===240||status===247){take(variable());continue}
      check(status<240)
      const op=status>>4,ch=status&15,p=read(),v=op===12||op===13?0:read()
      check(p<128&&v<128)
      if(op===11&&p===64&&ch!==9)pedal.push({ch,tick,down:v>=64})
      if(op!==8&&op!==9)continue
      if(ch===9){if(op===9&&v)drums++;continue}
      const id=ch*128+p
      const held=pending.get(id)
      if(held){
        held.end=tick
        pending.delete(id)
      }
      if(op===9&&v){
        const note={p,tick,v,ch,end:null}
        pending.set(id,note);notes.push(note)
      }
    }
    for(const n of pending.values())n.end=Math.max(n.tick+1,tick)
    tracks.push({title:title||'Track '+(i+1),notes:notes.filter(n=>n.end>n.tick),pedal})
    pos=end;end=bytes.length
  }
  const notes=tracks.flatMap(t=>t.notes).sort((a,b)=>a.tick-b.tick||a.p-b.p)
  if(!notes.length)throw Error('No pitched notes found. Choose a melodic or piano track.')
  tempos.sort((a,b)=>a.tick-b.tick)
  let prev=tempos[0];prev.seconds=0
  for(const tempo of tempos){
    tempo.seconds=prev.seconds+(tempo.tick-prev.tick)*prev.us/1e6/ppq
    prev=tempo
  }
  function time(t){
    let i=0,j=tempos.length
    while(i+1<j){
      const m=(i+j)>>1
      if(tempos[m].tick<=t)i=m
      else j=m
    }
    return tempos[i].seconds+(t-tempos[i].tick)*tempos[i].us/1e6/ppq
  }
  return {notes,tracks:tracks.filter(t=>t.notes.length),time,ppq,drums,pedal:tracks.flatMap(t=>t.pedal).sort((a,b)=>a.tick-b.tick)}
}
// Playback uses the original tempo map. No editor quantization, time scaling,
// octave folding, velocity normalization or excerpt limit.
export function fullSong(midi,track=-1){
  const {time}=midi,all=track<0?midi.notes:midi.tracks[track].notes
  const notes=[],last=new Map()
  let outside=0,combined=0,duration=0
  for(const {p,tick,end,v} of all){
    if(p<21||p>108){outside++;continue}
    const t=time(tick),stop=time(end),prev=last.get(p)
    if(!(stop>t))continue
    duration=Math.max(duration,stop)
    if(prev&&prev[1]===t){
      prev[2]=Math.max(prev[2],stop-t);prev[3]=Math.max(prev[3],v);combined++;continue
    }
    if(prev&&prev[1]+prev[2]>t)prev[2]=t-prev[1]
    const n=[p,t,stop-t,v]
    notes.push(n);last.set(p,n)
  }
  const warning=[]
  if(outside)warning.push(outside+' outside A0–C8 excluded')
  if(combined)warning.push(combined+' simultaneous unisons merged')
  if(midi.drums)warning.push('Drums skipped')
  const channels=new Set(all.map(n=>n.ch))
  const pedal=midi.pedal.filter(e=>channels.has(e.ch)).map(e=>[time(e.tick),e.down])
  return {full:true,notes,duration,warning,total:all.length,pedal}
}
export function excerpt(midi,{track=-1,start=0,length=beats,shift=0}={}){
  const {time,ppq}=midi
  const all=track<0?midi.notes:midi.tracks[track].notes
  const first=start*ppq,last=Math.min((start+length)*ppq,all.reduce((a,n)=>Math.max(a,n.end),0))
  const chosen=all.filter(n=>n.tick>=first&&n.tick<last)
  if(!chosen.length)return {notes:[],total:0}
  const seconds=time(last)-time(first),span=(last-first)/ppq
  const sourceTempo=60*span/seconds
  const bpm=Math.max(48,Math.min(180,Math.round(sourceTempo*100)/100))
  const scale=tick=>Math.max(0,Math.min(span,(time(tick)-time(first))*span/seconds))
  const notes=[],lastByKey=new Map()
  let outside=0,combined=0,trimmed=0
  for(const {tick,p,v,end}of chosen){
    const k=p+shift
    if(k<low||k>high){outside++;continue}
    const t=scale(tick),stop=scale(Math.min(last,end))
    const prev=lastByKey.get(k)
    // Simultaneous unisons across tracks represent one physical key.
    if(prev&&Math.round((prev[1]*60/bpm)*50)===Math.round((t*60/bpm)*50)){
      prev[2]=Math.max(prev[2],stop-prev[1]);prev[3]=Math.max(v,prev[3])
      combined++;continue
    }
    if(prev&&prev[1]+prev[2]>t)prev[2]=t-prev[1]
    const note=[k,t,stop-t,v]
    if(end>last)trimmed++
    if(note[2]>0){notes.push(note);lastByKey.set(k,note)}
  }
  const warning=[]
  if(outside)warning.push(outside+' outside C3–C5 excluded')
  if(combined)warning.push(combined+' unisons merged')
  if(trimmed)warning.push(trimmed+' cut at the end')
  if(midi.drums)warning.push('Drums skipped')
  if(sourceTempo<48||sourceTempo>180)warning.push('Tempo adjusted to '+bpm+' bpm')
  let fit=null
  if(outside){
    // Suggest a single global octave displacement, never octave-fold notes.
    let best=chosen.length-outside
    for(let n=1;n<=6;n++)for(const delta of [-12*n,12*n]){
      const count=chosen.reduce((s,{p})=>s+Number(p+delta>=low&&p+delta<=high),0)
      if(count>best&&count<=maxNotes){best=count;fit={delta,count}}
    }
  }
  return {notes,bpm,warning,total:chosen.length,fit}
}
export function setupImport(onScore,report){
  const $=s=>document.querySelector(s)
  const open=$('#import-midi'),file=$('#midi-file'),panel=$('#midi-panel'),track=$('#midi-track')
  const start=$('#midi-start'),length=$('#midi-length'),shift=$('#midi-shift')
  const summary=$('#midi-summary'),apply=$('#midi-use'),fit=$('#midi-fit')
  const full=$('#midi-all'),clip=$('#midi-clip'),fields=panel.querySelector('.midi-fields')
  const syncTrack=installMenu(track)
  let midi,selection,request=0,whole=true,filename
  function mode(isFull){
    whole=isFull
    full.setAttribute('aria-pressed',String(whole))
    clip.setAttribute('aria-pressed',String(!whole))
    for(const input of [start,length,shift])input.disabled=whole
    fields.hidden=whole
    panel.querySelector('.midi-note').textContent=whole?
      'All 88 keys · Your file stays on this device. Your editor melody is preserved.':
      'C3–C5 · Up to 96 notes. Import replaces your editor melody.'
    apply.textContent=whole?'Play full song':'Import'
  }
  full.onclick=()=>{mode(true);review()}
  clip.onclick=()=>{mode(false);review()}
  function review(){
    apply.disabled=true;selection=null;fit.hidden=true
    if(whole){
      const song=fullSong(midi,+track.value)
      if(!song.notes.length){summary.textContent='No notes in the piano range A0–C8.';return}
      const s=Math.ceil(song.duration)
      summary.textContent=[song.notes.length.toLocaleString()+' notes',Math.floor(s/60)+':'+String(s%60).padStart(2,'0'),...song.warning].join(' · ')
      selection=song;apply.disabled=false;return
    }
    if(![start,length,shift].every(input=>input.validity.valid)){
      summary.textContent='Check the beat range and transposition.';return
    }
    const result=excerpt(midi,{track:+track.value,start:+start.value-1,length:+length.value,shift:+shift.value})
    const n=result.notes.length
    if(!result.total){summary.textContent='No notes start here. Try another beat.';return}
    if(result.fit){
      const {delta,count}=result.fit
      fit.hidden=false
      fit.textContent='Set '+(delta>0?'+':'')+delta+' semitones to fit '+count
      fit.onclick=()=>{shift.value=delta;review()}
    }
    if(!n){summary.textContent='All pitches fall outside C3–C5. Try transposing.';return}
    if(n>maxNotes){summary.textContent=n+' notes. Shorten the passage or choose one track to fit '+maxNotes+'.';return}
    summary.textContent=[n+' of '+result.total+' notes',result.bpm+' bpm',...result.warning].join(' · ')
    selection=result;apply.disabled=false
  }
  function firstBeat(){
    const notes=+track.value<0?midi.notes:midi.tracks[+track.value].notes
    start.max=Math.floor(notes.at(-1).tick/midi.ppq)+1
    start.value=Math.floor(notes[0].tick/midi.ppq)+1
    shift.value=0
    review()
  }
  async function load(f){
    if(!f)return
    const ticket=++request
    try{
      if(f.size>maxBytes)throw Error('Choose a MIDI file smaller than 8 MB.')
      const data=await f.arrayBuffer()
      if(ticket!==request)return
      midi=parseMidi(data)
      const duration=Math.ceil(midi.notes.reduce((a,n)=>Math.max(a,n.end),0)/midi.ppq)
      $('#midi-name').textContent=f.name+' · '+duration+(duration===1?' beat':' beats')
      track.replaceChildren(new Option('All tracks','-1'))
      midi.tracks.forEach((a,i)=>track.add(new Option(a.title,String(i))))
      track.parentElement.hidden=midi.tracks.length<2
      syncTrack()
      filename=f.name
      mode(true);length.value=beats;firstBeat()
      if(!panel.open)panel.showModal()
    }catch(e){report(e.message)}
  }
  open.onclick=()=>file.click()
  file.onchange=()=>{load(file.files[0]);file.value=''}
  track.onchange=firstBeat
  for(const el of [start,length,shift])el.oninput=review
  $('#midi-back').onclick=()=>panel.close()
  $('#midi-form').onsubmit=e=>{
    e.preventDefault()
    review()
    if(selection){panel.close();onScore(selection,filename)}
  }
  const host=$('#play')
  host.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy'}}
  host.ondrop=e=>{e.preventDefault();load(e.dataTransfer.files[0])}
}
