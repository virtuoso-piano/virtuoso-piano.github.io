// A 200 response to Range makes some browsers seek only to zero, even after
// buffering. Reuse that response as a seekable local file. Only the selected
// recording and its optional MIDI track are retained.
export function recordingSource(media){
  let controller,source,request,local
  function select(url){
    controller?.abort()
    media.pause()
    if(media.hasAttribute('src')){
      media.removeAttribute('src')
      media.load()
    }
    if(local)URL.revokeObjectURL(local)
    local=request=null
    source=url
  }
  async function resolve(url,signal){
    // The video host serves byte ranges directly. Let the browser request
    // them as media, so playback and seeking need no cross-origin fetch.
    if(new URL(url,document.baseURI).origin!==location.origin){
      signal.throwIfAborted()
      media.src=url
      return
    }
    const res=await fetch(url,{signal,headers:{Range:'bytes=0-0'}})
    if(res.status===206 && res.headers.get('Content-Range')?.startsWith('bytes 0-0/')){
      await res.body?.cancel()
      signal.throwIfAborted()
      media.src=url
    }else{
      const file=res.status===200?res:await fetch(url,{signal})
      if(!file.ok)throw Error('Recording unavailable')
      const blob=await file.blob()
      signal.throwIfAborted()
      media.src=local=URL.createObjectURL(blob)
    }
  }
  function load(){
    if(!request){
      controller=new AbortController()
      const {signal}=controller
      request=resolve(source,signal).catch(err=>{
        if(!signal.aborted)request=null
        throw err
      })
    }
    return request
  }
  return {select,load}
}

// Times in recordings.json are relative to the first frame of each trimmed take.
export function installRecordingRoll(video,prepare,play,clock){
  const get=id=>document.getElementById(id)
  const section=get('recordings'),roll=get('roll')
  const canvas=roll.querySelector('canvas'),slider=roll.querySelector('input')
  const drawing=canvas.getContext('2d'),score=document.createElement('canvas')
  const pen=score.getContext('2d')
  let track,events,pending,drag
  function progress(){
    if(!track)return
    const t=drag?.target ?? pending ?? (video.readyState ? video.currentTime : 0)
    const current=clock(Math.floor(t))
    slider.value=t
    slider.setAttribute('aria-valuetext',current+' of '+clock(track.duration))
    get('elapsed-take').textContent=current
    if(!score.width||!canvas.clientWidth)return
    const w=canvas.width,h=canvas.height
    const x=Math.min(w-2,Math.floor(w*t/track.duration))
    drawing.clearRect(0,0,w,h)
    drawing.drawImage(score,0,0)
    drawing.globalCompositeOperation='source-atop'
    drawing.fillStyle='#eaba75'
    drawing.fillRect(0,0,x,h)
    drawing.globalCompositeOperation='source-over'
    drawing.fillStyle='#dfbb80'
    drawing.fillRect(x,0,Math.ceil(w/canvas.clientWidth*1.4),h)
  }
  function draw(){
    if(!track)return
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    const scale=Math.max(2,window.devicePixelRatio)
    score.width=canvas.width=Math.round(w*scale)
    score.height=canvas.height=Math.round(h*scale)
    pen.scale(scale,scale)
    const notes=events?.[track.id]
    if(notes?.length){
      const pitches=notes.map(note=>note[2])
      const low=Math.min(...pitches),high=Math.max(...pitches)
      const px=w/(1000*track.duration)
      for(const [ms,len,key,velocity] of notes){
        pen.fillStyle='rgba(231,218,196,'+(.49+.5*velocity/127)+')'
        pen.fillRect(ms*px,3+(high-key)/Math.max(1,high-low)*(h-7),Math.max(1.6,Math.min(len*px,9)),1.65)
      }
    }else{
      pen.fillStyle='#787367'
      pen.fillRect(0,h/2,w,1)
    }
    progress()
  }
  function seek(t){
    pending=t
    if(video.readyState){
      video.currentTime=Math.min(t,video.duration)
      pending=undefined
    }else if(!video.hasAttribute('src'))prepare()
    progress()
  }
  function move(e){
    if(drag?.pointer!==e.pointerId)return
    const box=slider.getBoundingClientRect()
    drag.target=track.duration*Math.min(1,Math.max(0,(e.clientX-box.left)/box.width))
    if(!video.seeking)seek(drag.target)
    else progress()
  }
  slider.onpointerdown=e=>{
    if(e.button!==0||drag)return
    e.preventDefault()
    slider.focus({preventScroll:true})
    slider.setPointerCapture(e.pointerId)
    drag={pointer:e.pointerId,resume:!video.paused}
    video.pause()
    move(e)
  }
  slider.onpointermove=move
  slider.onpointerup=slider.onpointercancel=slider.onlostpointercapture=e=>{
    if(drag?.pointer!==e.pointerId)return
    if(e.type==='pointerup')move(e)
    const {target,resume}=drag
    drag=null
    seek(target)
    if(resume)play()
  }
  slider.oninput=()=>{if(!drag)seek(Number(slider.value))}
  slider.onkeydown=e=>{
    const steps={ArrowLeft:-1,ArrowRight:1,ArrowUp:1,ArrowDown:-1}
    if(!(e.key in steps))return
    e.preventDefault()
    seek(Math.max(0,Math.min(track.duration,Number(slider.value)+steps[e.key]*(e.shiftKey?5:1))))
  }
  video.addEventListener('loadedmetadata',()=>{
    if(pending!==undefined){video.currentTime=pending;pending=undefined}
    progress()
  })
  for(const event of ['timeupdate','seeked','ended'])video.addEventListener(event,progress)
  for(const event of ['play','pause','ended'])video.addEventListener(event,()=>{
    section.classList.toggle('running',!video.paused&&!video.ended)
  })
  new ResizeObserver(draw).observe(canvas)
  fetch('recordings.json').then(r=>r.json()).then(data=>{events=data;draw()})
    .catch(()=>slider.setAttribute('aria-label','Seek through recording'))
  return next=>{
    track=next
    drag=null
    pending=undefined
    slider.max=next.duration
    get('length-take').textContent=clock(next.duration)
    draw()
  }
}
