// Notes are [onset ms, length ms, MIDI pitch, velocity] on the edited film clock.
export function installProgram(db, performance, player, openFilm, formatTime) {
  const get = selector => document.querySelector(selector)
  const section = get('#program')
  const title = get('#movement-title')
  const count = get('#movement')
  const credit = get('#movement-credit')
  const jump = get('#movement-jump')
  const two = n => String(n).padStart(2,'0')
  const duration = performance.duration
  const parts = db.chapters.map(([seconds,name],i,all)=>{
    const start = Math.round(seconds*1000)
    const end = i===all.length-1 ? duration : Math.round(all[i+1][0]*1000)
    return {name,start,end,seconds,composer:db.rec.find(r=>r.title===name)?.credit||'',
            notes:performance.notes.filter(([at])=>at>=start && at<end)}
  })
  let selected = 0, queued = null
  const scrollers = []
  get('#movement-total').textContent = two(parts.length)
  function showName(i) {
    const part=parts[i]
    count.textContent=two(i+1)
    title.textContent=part.name
    credit.textContent=part.composer
    jump.setAttribute('aria-label','Play '+part.name+' at '+formatTime(part.seconds))
  }
  function reveal(view,index) {
    const el=view.buttons[index]
    const left=el.offsetLeft, right=left+el.offsetWidth
    const wrap=view.viewport
    if(left<wrap.scrollLeft || right>wrap.scrollLeft+wrap.clientWidth) {
      wrap.scrollLeft=(left+right-wrap.clientWidth)/2
    }
  }
  function highlight({buttons},index) {
    buttons.forEach((button,n)=>button.classList.toggle('lit',n===index))
  }
  function select(i,revealPart=true) {
    selected=(i+parts.length)%parts.length
    showName(selected)
    for(const view of scrollers){
      view.buttons.forEach((button,n)=>{
        button.setAttribute('aria-current',String(n===selected))
        button.tabIndex=n===selected?0:-1
      })
      highlight(view,selected)
      if(revealPart)reveal(view,selected)
    }
  }
  function start(i) {
    queued=null
    select(i)
    openFilm(parts[i].seconds)
  }
  function browse(i){
    select(i)
    queued=parts[selected].seconds
  }
  get('#earlier').onclick=()=>browse(selected-1)
  get('#later').onclick=()=>browse(selected+1)
  jump.onclick=()=>start(selected)
  get('#watch').onclick=()=>{
    const next=queued
    queued=null
    openFilm(next)
  }
  const observe = new ResizeObserver(entries=>{
    for(const {target,contentRect:{width,height}} of entries) {
      if(!width||!height)continue
      const scale=Math.max(2,window.devicePixelRatio||1)
      target.width=Math.round(width*scale)
      target.height=Math.round(height*scale)
      const part=parts[Number(target.dataset.chapter)]
      const ctx=target.getContext('2d')
      ctx.scale(target.width/width,target.height/height)
      const dx=(width-10)/(part.end-part.start)
      ctx.fillStyle='#edc987'
      for(const [at,length,key,velocity] of part.notes){
        const x=5+dx*(at-part.start)
        const y=3+(95-key)/70*(height-6)
        const size=Math.max(1.4,dx*length)
        ctx.globalAlpha=.6+.4*velocity/127
        ctx.beginPath()
        ctx.roundRect(x,y-.9,Math.min(size,width-x),1.2+velocity*.008,.62)
        ctx.fill()
      }
    }
  })
  function timeline(viewport,inside) {
    const track=viewport.firstElementChild
    const view={viewport,buttons:[]}
    scrollers.push(view)
    for(const [i,part] of parts.entries()){
      const chapter=document.createElement('button')
      chapter.className='chapter'
      chapter.style.width=((part.end-part.start)*100/duration)+'%'
      chapter.setAttribute('aria-label','Play '+two(i+1)+' · '+part.name+' · '+part.composer+' · '+formatTime(part.seconds))
      const score=document.createElement('canvas')
      score.dataset.chapter=i
      score.setAttribute('aria-hidden','true')
      const stamp=document.createElement('time')
      stamp.textContent=formatTime(part.seconds)
      chapter.append(score,stamp)
      if(i===parts.length-1){
        const end=document.createElement('time')
        end.className='score-end'
        end.textContent=formatTime(duration/1000)
        chapter.append(end)
      }
      chapter.onclick=()=>start(i)
      chapter.onpointerenter=e=>{
        if(e.pointerType!=='mouse')return
        if(!inside){showName(i)}
        highlight(view,i)
      }
      chapter.onkeydown=e=>{
        const next={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:parts.length-1}[e.key]
        if(next===undefined)return
        e.preventDefault()
        const n=(next+parts.length)%parts.length
        view.buttons[n].focus({preventScroll:true})
        reveal(view,n)
        if(!inside)browse(n)
      }
      track.append(chapter)
      view.buttons.push(chapter)
      observe.observe(score)
    }
    track.onpointerleave=()=>{
      if(!inside){showName(selected)}
      highlight(view,selected)
    }
    return view
  }
  const home=timeline(section.querySelector('.score-scroll'),false)
  const slot=get('#film-score-slot')
  const copy=home.viewport.cloneNode(false)
  copy.append(home.viewport.firstElementChild.cloneNode(false))
  slot.append(copy)
  const modal=timeline(copy,true)
  const needle=document.createElement('div')
  needle.className='score-needle'
  copy.firstElementChild.append(needle)
  function sync(){
    const ms=player.currentTime*1000
    const i=Math.max(0,parts.findLastIndex(p=>p.start<=ms+.5))
    if(i!==selected && !player.paused)select(i)
    needle.style.left=Math.min(100,ms/duration*100)+'%'
  }
  player.addEventListener('timeupdate',sync)
  player.addEventListener('seeked',()=>{
    select(Math.max(0,parts.findLastIndex(p=>p.start<=player.currentTime*1000+.5)))
    queued=null
    sync()
  })
  player.addEventListener('play',()=>{queued=null;sync();reveal(modal,selected)})
  const fit = new ResizeObserver(entries=>{
    for(const entry of entries){
      const view=scrollers.find(v=>v.viewport===entry.target)
      if(entry.contentRect.width) reveal(view,selected)
    }
  })
  for(const view of scrollers)fit.observe(view.viewport)
  section.hidden=false
  select(Math.max(0,parts.findLastIndex(p=>p.start<=player.currentTime*1000+.5)),false)
}
