import {installMenu} from './menus.js?v=credits1'
const get = id => document.getElementById(id)

export function installSimulation(pieces,silence,clock,message){
  const player=get('sim-player'),video=get('sim'),pick=get('sim-pick')
  const toggle=get('sim-toggle')
  const seek=get('sim-seek')
  const speed=get('sim-rate'),sound=get('sim-sound'),expand=get('sim-expand')

  const selected=new URLSearchParams(location.search).get('piece')
  let current=pieces.find(d=>d.id===selected) ?? pieces[0]
  let pending,frame
  const menu=document.createElement('optgroup')
  menu.label='Full performances'
  for(const item of pieces) {
    const title=[item.title,item.credit].filter(Boolean).join(' — ')
    const option=new Option(title+'  ·  '+clock(item.duration),item.id)
    Object.assign(option.dataset,{title:item.title,credit:item.credit||'',detail:clock(item.duration)})
    menu.append(option)
  }
  pick.append(menu)
  installMenu(pick)
  get('sim-browse').textContent='Browse '+pieces.length+' pieces'

  function setLength(seconds) {
    seek.max=seconds
    get('sim-length').textContent=clock(seconds)
    seek.removeAttribute('aria-valuetext')
  }

  function paint(){
    const t=pending ?? video.currentTime
    seek.value=t
    seek.style.setProperty('--position',100*t/Number(seek.max)+'%')
    const label=clock(Math.floor(t))
    if(get('sim-time').textContent!==label||!seek.hasAttribute('aria-valuetext')){
      get('sim-time').textContent=label
      seek.setAttribute('aria-valuetext',label+' of '+get('sim-length').textContent)
    }
  }
  function tick(){
    paint()
    if(!video.paused&&!video.ended)frame=requestAnimationFrame(tick)
  }
  function state(){
    const playing=!video.paused&&!video.ended
    player.classList.toggle('playing',playing)
    const label=(playing?'Pause ':'Play ')+current.title+' in simulation'
    toggle.setAttribute('aria-label',label)
    cancelAnimationFrame(frame)
    tick()
  }
  function load(){
    if(!video.hasAttribute('src')){
      video.preload='auto'
      video.src='https://superpianist.abrashid.chatgpt.site/performances/'+current.id+'.mp4'
    }
  }
  function play(){
    silence(video)
    load()
    video.play().catch(e=>{
      if(e.name!=='AbortError'&&e.name!=='NotAllowedError')message('Couldn’t play this performance. Please try again.')
    })
  }
  function choose(piece){
    const resume=!video.paused&&!video.ended
    video.pause()
    current=piece
    pick.value=piece.id
    get('sim-title').textContent=piece.title
    get('sim-credit').textContent=piece.credit
    video.setAttribute('aria-label',piece.title+' wide view in simulation')
    video.poster='sim/wide/'+piece.id+'.jpg'
    if(video.hasAttribute('src')){
      video.removeAttribute('src')
      video.load()
    }
    pending=undefined
    setLength(piece.duration)
    state()
    if(resume)play()
  }
  function advance(direction){
    choose(pieces[(pieces.indexOf(current)+direction+pieces.length)%pieces.length])
  }
  pick.onchange=()=>choose(pieces.find(d=>d.id===pick.value))
  get('next').onclick=()=>advance(1)
  get('prev').onclick=()=>advance(-1)
  video.onclick=toggle.onclick=()=>video.paused?play():video.pause()
  video.onplay=()=>{silence(video);state()}
  video.onpause=video.onended=state
  video.onseeked=video.ontimeupdate=paint
  seek.oninput=()=>{
    const target=Number(seek.value)
    load()
    if(video.readyState)video.currentTime=target
    else pending=target
    paint()
  }
  video.onloadedmetadata=()=>{
    if(Number.isFinite(video.duration))setLength(video.duration)
    if(pending!==undefined){video.currentTime=pending;pending=undefined}
    paint()
  }
  speed.onclick=()=>{
    const slow=video.defaultPlaybackRate!==.5
    video.playbackRate=video.defaultPlaybackRate=slow ? .5 : 1
    speed.textContent=slow?'½×':'1×'
    speed.classList.toggle('slow',slow)
    speed.title=slow?'Return to normal speed':'Play at half speed'
    speed.setAttribute('aria-label',speed.title)
  }
  sound.onclick=()=>{
    if(!video.volume){video.volume=1;video.muted=false}
    else video.muted=!video.muted
  }
  video.onvolumechange=()=>{
    const muted=video.muted||!video.volume
    player.classList.toggle('muted',muted)
    sound.setAttribute('aria-label',muted?'Unmute simulation':'Mute simulation')
  }
  const request=player.requestFullscreen||player.webkitRequestFullscreen
  const exit=document.exitFullscreen||document.webkitExitFullscreen
  const native=()=> (document.fullscreenElement||document.webkitFullscreenElement)===player
  // Embedded browsers may advertise fullscreen but reject the request. Keep
  // the same video and controls mounted so the in-page view never restarts it.
  const spacer=document.createElement('div')
  spacer.hidden=true
  player.after(spacer)
  const covered=[]
  function fillPage(on){
    if(on){
      spacer.style.height=player.offsetHeight+'px'
      for(let node=player;node!==document.body;node=node.parentElement){
        for(const other of node.parentElement.children){
          if(other!==node&&!other.inert&&other instanceof HTMLElement){
            other.inert=true
            covered.push(other)
          }
        }
      }
    }else{
      for(const el of covered)el.inert=false
      covered.length=0
    }
    spacer.hidden=!on
    player.classList.toggle('in-page',on)
    updateView()
    expand.focus({preventScroll:true})
  }
  function updateView(){
    const full=native()||!spacer.hidden
    player.classList.toggle('fullscreen',full)
    expand.setAttribute('aria-label',full?'Exit fullscreen':'Enter fullscreen')
  }
  expand.hidden=false
  expand.onclick=async()=>{
    if(!spacer.hidden)return fillPage(false)
    if(native())return exit.call(document)
    if(request&&exit&&(document.fullscreenEnabled??document.webkitFullscreenEnabled)){
      try{await request.call(player);return}catch{}
    }
    fillPage(true)
  }
  player.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!spacer.hidden){e.preventDefault();fillPage(false)}
  })
  for(const type of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(type,updateView)
  choose(current)
}
