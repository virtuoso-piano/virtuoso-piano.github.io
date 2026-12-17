import {pitchName} from './policy/keys.js?v=full1'
import {packetSteps} from './policy/song.js?v=full1'

const $=s=>document.querySelector(s)
const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
const tri='<span class="tri"></span>'
const pause='<span class="song-pause"></span>Pause'
const limit=(x,hi)=>Math.max(0,Math.min(hi,x))

// The editor and full MIDI player share the transport next to the camera controls.
export function robotControls(primary, action){
  const viewer=$('#stage-play')
  const icon=action==='Pause'?'<span class="song-pause"></span>':
             action==='Cancel'?'<span class="square"></span>':tri
  const suffix=action==='Pause'||action==='Cancel'?'':' in 3D'
  primary.innerHTML=icon+action+suffix
  viewer.innerHTML=icon+action
  viewer.setAttribute('aria-label',action+' 3D performance')
  viewer.disabled=primary.disabled
  viewer.onclick=()=>primary.click()
}

// A half-second packet is an uninterrupted segment of the same physics run.
// Keep poses for seeking. An attack may be reported before its release.
export function performanceTrack(){
  const chunks=[],events=[],pedal=[],pending=new Map()
  let until=0
  function push(packet){
    const {first,count,frames,changes}=packet
    if(first!==until)throw Error('Missing motion packet')
    chunks.push(frames)
    until+=count
    for(const [p,t,v] of changes){
      if(!p){pedal.push([t,Boolean(v)]);continue}
      const prior=pending.get(p)
      if(prior)prior[2]=Math.max(.001,t-prior[1])
      if(v){
        const attack=[p,t,Infinity,v]
        events.push(attack);pending.set(p,attack)
      }else pending.delete(p)
    }
  }
  function pose(t,q){
    const ix=limit((t+1)*50-1,until-1),a=Math.floor(ix),b=Math.min(until-1,a+1)
    const left=chunks[Math.floor(a/packetSteps)],right=chunks[Math.floor(b/packetSteps)]
    const x=a%packetSteps*146,y=b%packetSteps*146
    for(let i=0;i<146;i++)q[i]=left[x+i]+(right[y+i]-left[x+i])*(ix-a)
  }
  function reset(){chunks.length=events.length=pedal.length=until=0;pending.clear()}
  return {events,pedal,push,pose,reset,get seconds(){return until/50-1}}
}

// Only schedule a short lookahead. Releases follow the policy's key and
// pedal switches, even when they arrive later than the onset packet.
function sound(ctx,master){
  let live=[]
  function start(n,at,age){
    const f=440*2**((n[0]-69)/12),level=Math.max(.09,n[3]/100)
    const bus=ctx.createGain(),parts=[]
    bus.connect(master)
    bus.gain.setValueAtTime(.00001,at)
    bus.gain.exponentialRampToValueAtTime(.215*level,at+.005)
    for(const [i,amp] of [1,.48,.24,.14,.058,.05,.015,.014,.01].entries()){
      const h=i+1,hz=f*h*Math.sqrt(1+.00016*h*h)
      if(hz>=ctx.sampleRate*.48)break
      const g=ctx.createGain(),tau=.09+1.45/Math.pow(h,1.22)
      g.gain.setValueAtTime(amp*(h<=2?1:level)*Math.exp(-age/tau),at)
      g.gain.setTargetAtTime(0,at,tau);g.connect(bus)
      for(const ratio of i<2?[1,1.0014]:[1]){
        const osc=ctx.createOscillator()
        osc.frequency.value=hz*ratio;osc.connect(g);osc.start(at)
        parts.push(osc)
      }
    }
    live.push({n,at,bus,parts})
  }
  function release(v,at){
    at=Math.max(ctx.currentTime,at)
    v.bus.gain.cancelScheduledValues(at)
    v.bus.gain.setTargetAtTime(0,at,.042)
    for(const osc of v.parts)osc.stop(at+.26)
    v.parts[0].onended=()=>v.bus.disconnect()
    v.stop=at
  }
  function reset(){
    for(const v of live)release(v,ctx.currentTime)
    live=[]
  }
  function update(t,origin,pedal){
    live=live.filter(v=>!v.stop||v.stop>ctx.currentTime)
    for(const v of live){
      if(v.stop)continue
      const off=v.n[1]+v.n[2]
      if(t+.12<off)continue
      let a=0,b=pedal.length
      while(a<b){const j=(a+b)>>1;if(pedal[j][0]<=off)a=j+1;else b=j}
      const end=pedal[a-1]?.[1]?pedal[a]?.[0]??Infinity:off
      if(end<=t+.12||t>v.n[1]+10)release(v,Math.max(v.at+.022,origin+Math.min(end,v.n[1]+10)))
    }
  }
  return {start,update,reset}
}

export function openSong(song,title,{runner,warm,silence,context,master}){
  const root=$('#play'),box=$('#song-player'),time=$('#song-time'),seek=$('#song-seek')
  const test=$('#song-play'),hear=$('#song-midi'),stats=$('#take-score'),map=$('#song-map')
  const feedback=$('#feedback'),marker=$('#song-marker'),unready=$('#song-unready')
  const track=performanceTrack(),audio=sound(context(),master)
  const {duration,notes}=song
  let disposed=false,done=false,failed=false,scene,result,frame,origin=null,at=0,next=0,playing='',waiting=false
  const visible=[],ctx=context()
  root.classList.add('full-song')
  for(const id of ['song-player','back-editor','song-title'])$('#'+id).hidden=false
  $('#song-title').textContent=title
  $('#song-info').textContent=notes.length.toLocaleString()+' notes · 88 keys'
  $('#take-type').textContent='General Policy · Browser'
  $('#policy-test').hidden=true
  $('#strike').textContent=''
  stats.textContent='Loading full keyboard…'
  seek.max=duration
  function draw(){
    const w=map.width=Math.max(1,Math.floor(map.clientWidth*devicePixelRatio))
    const h=map.height=Math.max(1,Math.floor(map.clientHeight*devicePixelRatio))
    const c=map.getContext('2d'),missed=new Set(result?.missed)
    c.fillStyle='#37332d'
    for(let i=1;i<8;i++)c.fillRect(w*i/8,0,1,h)
    for(const [i,[p,t,d]] of notes.entries()){
      c.fillStyle=missed.has(i)?'#ed967e':'#d4b483'
      c.fillRect(t*w/duration,(110-p)*h/92,Math.max(2,d*w/duration),Math.max(h/94,2))
    }
  }
  const observer=new ResizeObserver(draw)
  observer.observe(map)
  const controls=()=>{
    robotControls(test,playing==='robot'?'Pause':failed?'Retry':at>0&&at<duration?'Resume':'Play')
    hear.innerHTML=playing==='midi'?pause:tri+'Hear MIDI'
  }
  function show(force=false){
    const pos=limit(at,duration)
    seek.value=pos
    time.textContent=clock(pos>=duration?Math.ceil(duration):pos)+' / '+clock(Math.ceil(duration))
    seek.setAttribute('aria-valuetext',time.textContent)
    marker.style.left=(100*pos/duration)+'%'
    if(scene&&track.seconds>=Math.min(pos,.02)&&playing!=='midi'){
      const active=visible.filter(([p,t,d])=>t<=at&&t+Math.max(.1,d)>at)
      scene.show(track.pose,Math.min(pos,track.seconds),force,active)
      $('#strike').textContent=active.map(n=>pitchName(n[0])).join('  ')
    }
  }
  function halt(){
    audio.reset();origin=null;visible.length=0;waiting=false
    cancelAnimationFrame(frame)
  }
  function stop(){
    halt();playing='';controls();show(true)
    if(!failed)feedback.textContent=''
  }
  function advance(){
    if(disposed||!playing)return
    const robot=playing==='robot',source=robot?track.events:notes
    const t=origin===null?at:Math.max(at,ctx.currentTime-origin)
    if(robot&&(!scene||(!done&&track.seconds<t+(origin===null?1.8:.26)))){
      if(!waiting){
        halt();waiting=true
        feedback.textContent=at>0?'Preparing this part of the performance…':'Preparing the first notes…'
      }
      frame=requestAnimationFrame(advance);return
    }
    if(origin===null){
      waiting=false;feedback.textContent='';origin=ctx.currentTime+.06-at
      next=0
      while(next<source.length&&source[next][1]<at){
        const n=source[next++]
        if(n[1]+n[2]>at){audio.start(n,ctx.currentTime+.06,at-n[1]);visible.push(n)}
      }
    }
    at=t
    while(next<source.length&&source[next][1]<=at+.12){
      const n=source[next++]
      if(n[1]+n[2]<at-.04)continue
      audio.start(n,Math.max(ctx.currentTime,origin+n[1]),Math.max(0,at-n[1]))
      visible.push(n)
    }
    audio.update(at,origin,robot?track.pedal:song.pedal)
    for(let i=visible.length-1;i>=0;i--)if(visible[i][1]+Math.max(.15,visible[i][2])<at)visible.splice(i,1)
    if(at>=duration+(robot ? .52 : .12)){at=duration;stop();return}
    show();frame=requestAnimationFrame(advance)
  }
  function play(kind){
    if(playing===kind){stop();return}
    silence();context()
    if(at>=duration)at=0
    playing=kind
    controls();advance()
  }
  function run(){
    failed=false;stats.textContent='Loading full keyboard…'
    runner.full(notes,(packet,total)=>{
      if(disposed)return
      track.push(packet)
      unready.style.left=limit(track.seconds/duration*100,100)+'%'
      stats.textContent='Simulating · '+Math.floor((packet.first+packet.count)*100/total)+'%'
      if(!playing&&track.seconds>=at&&track.seconds<at+.55)show(true)
    }).then(take=>{
      if(disposed)return
      if(!take){
        failed=true;stop();stats.textContent='Simulation unavailable'
        feedback.textContent='Couldn’t finish this run. Retry in 3D or listen to the MIDI.'
        return
      }
      done=true;result=take;unready.style.left='100%'
      stats.textContent=take.hit.toLocaleString()+' hits · '+take.miss+' missed · '+take.extra+' extra'
      draw()
    })
  }
  test.onclick=()=>{if(failed){retry();return}play('robot')}
  hear.onclick=()=>play('midi')
  seek.oninput=()=>{
    halt();at=Number(seek.value);show(true);controls()
    if(playing)frame=requestAnimationFrame(advance)
  }
  function retry(){
    stop();at=0;done=false;result=null
    track.reset()
    setup()
  }
  function setup(){
    unready.style.left='0';show(true);run()
    warm().then(s=>{
      if(disposed)return
      if(!s){failed=true;stop();feedback.textContent='3D playback needs WebGL. You can still hear the MIDI.';return}
      scene=s;show(true)
      const bottom=$('#result').getBoundingClientRect().bottom
      if(bottom>innerHeight){
        // Keep both the controls and the hands visible after the grid closes.
        box.scrollIntoView({behavior:'instant',block:'start'})
      }
    })
    play('robot')
  }
  function close(){
    disposed=true;halt();runner.cancel();observer.disconnect()
    root.classList.remove('full-song')
    for(const id of ['song-player','back-editor','song-title'])$('#'+id).hidden=true
    $('#strike').textContent=''
    test.onclick=hear.onclick=seek.oninput=null
  }
  setup()
  return {close,stop}
}
