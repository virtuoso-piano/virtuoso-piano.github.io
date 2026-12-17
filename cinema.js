// Fullscreen the player, including the score, so chapter navigation stays available.
export function installCinema(film,chapters,play,time){
  const get=id=>document.getElementById(id)
  const dialog=get('cinema'), player=get('film-player')
  const toggle=get('play-film'), seek=get('seek-film')
  const sound=get('film-sound'), volume=get('film-volume')
  const expand=get('expand-film'), status=get('film-status')
  let idleTimer, feedbackTimer
  function wake(){
    clearTimeout(idleTimer)
    player.classList.remove('quiet')
    if(dialog.open && !film.paused)idleTimer=setTimeout(()=>player.classList.add('quiet'),2400)
  }
  function notify(text){
    clearTimeout(feedbackTimer)
    status.textContent=text
    status.hidden=false
    feedbackTimer=setTimeout(()=>status.hidden=true,3300)
  }
  function refreshPlayback(){
    const paused=film.paused || film.ended
    player.classList.toggle('playing',!paused)
    toggle.setAttribute('aria-label',paused?'Play':'Pause')
    wake()
  }
  function setRange(el,value){
    el.value=value
    el.style.setProperty('--fill',el.value/el.max*100+'%')
  }
  function refreshTime(){
    if(Number.isFinite(film.duration)){
      seek.max=film.duration
      get('film-duration').textContent=time(film.duration)
    }
    const elapsed=time(Math.floor(film.currentTime))
    get('elapsed').textContent=elapsed
    setRange(seek,film.currentTime)
    seek.setAttribute('aria-valuetext',elapsed+' of '+get('film-duration').textContent)
  }
  function refreshVolume(){
    const muted=film.muted || !film.volume
    player.classList.toggle('muted',muted)
    sound.setAttribute('aria-label',muted?'Unmute':'Mute')
    setRange(volume,muted?0:film.volume)
  }
  function togglePlay(){
    if(film.paused)play()
    else film.pause()
    wake()
  }
  function toggleMute(){
    if(film.volume===0){
      film.volume=1
      film.muted=false
    }else film.muted=!film.muted
    wake()
  }
  const request=player.requestFullscreen || player.webkitRequestFullscreen
  const exit=document.exitFullscreen || document.webkitExitFullscreen
  const isFull=()=> (document.fullscreenElement || document.webkitFullscreenElement)===player
  const canExpand=Boolean(request && exit && (document.fullscreenEnabled ?? document.webkitFullscreenEnabled))
  expand.hidden=!canExpand
  function updateFullscreen(){
    player.classList.toggle('fullscreen',isFull())
    expand.setAttribute('aria-label',isFull()?'Exit fullscreen':'Enter fullscreen')
    wake()
  }
  async function toggleFullscreen(){
    if(!canExpand)return
    try{
      if(isFull())await exit.call(document)
      else await request.call(player)
      player.focus({preventScroll:true})
    }catch{
      notify('Fullscreen is unavailable in this browser. The film will keep playing here.')
    }
  }
  document.addEventListener('fullscreenchange',updateFullscreen)
  document.addEventListener('webkitfullscreenchange',updateFullscreen)
  film.addEventListener('play',refreshPlayback)
  film.addEventListener('playing',refreshPlayback)
  film.addEventListener('pause',refreshPlayback)
  film.addEventListener('ended',refreshPlayback)
  film.addEventListener('volumechange',refreshVolume)
  film.addEventListener('error',()=>notify('The film couldn’t load. Please refresh to try again.'))
  for(const event of ['timeupdate','loadedmetadata','durationchange','seeked'])film.addEventListener(event,refreshTime)
  for(const event of ['pointermove','pointerdown','keydown','focusin'])player.addEventListener(event,wake)
  toggle.onclick=togglePlay
  // Record the hidden state before the pointer event wakes the player controls.
  let revealOnly=false
  film.addEventListener('pointerdown',e=>{
    revealOnly=e.pointerType==='touch' && player.classList.contains('quiet')
  })
  film.onclick=()=>{
    if(revealOnly)wake()
    else togglePlay()
    revealOnly=false
  }
  sound.onclick=toggleMute
  volume.oninput=()=>{film.muted=false;film.volume=Number(volume.value)}
  seek.oninput=()=>{film.currentTime=Number(seek.value);refreshTime()}
  expand.onclick=toggleFullscreen
  player.onkeydown=e=>{
    if(e.metaKey||e.ctrlKey||e.altKey||e.target.closest('input,select,.chapter'))return
    switch(e.key.toLowerCase()){
      case ' ':
        if(e.target.closest('button'))return
        togglePlay();break
      case 'k':togglePlay();break
      case 'm':toggleMute();break
      case 'f':toggleFullscreen();break
      case 'arrowleft':film.currentTime=Math.max(0,film.currentTime-5);break
      case 'arrowright':film.currentTime=Math.min(Number(seek.max),film.currentTime+5);break
      default:return
    }
    e.preventDefault()
  }
  async function close(){
    film.pause()
    if(isFull())try{await exit.call(document)}catch{}
    if(dialog.open)dialog.close()
  }
  get('close').onclick=close
  dialog.oncancel=e=>{
    if(isFull()){e.preventDefault();toggleFullscreen()}
  }
  dialog.onclose=()=>{
    film.pause()
    clearTimeout(idleTimer)
    clearTimeout(feedbackTimer)
    status.hidden=true
    player.classList.remove('quiet')
  }
  function openFilm(seconds=null){
    if(!dialog.open){
      dialog.showModal()
      player.focus({preventScroll:true})
    }
    if(seconds!==null)film.currentTime=seconds
    play()
    wake()
  }
  chapters.onchange=()=>{
    openFilm(Number(chapters.value))
    player.focus({preventScroll:true})
  }
  refreshVolume()
  refreshTime()
  return openFilm
}
