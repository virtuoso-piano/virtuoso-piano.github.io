import {black,lateral} from './keys.js?v=full1'
// The span cost is measured in white-key widths, not semitone count.
// Reserve the fingers holding notes. Allow a thumb pass only after release.
function assign(events,bpm,side,style){
  let states=[{path:[],cost:0,hand:0}]
  for(const [i,n] of events.entries()){
    const options=[],last=events[i-1]
    const held=events.slice(0,i).filter(x=>x.end>n.t+1e-7)
    if(held.length>=5)return null
    const speed=last?1/(.28+(n.t-last.t)*60/bpm):0
    // Local hand position follows the phrase and allows a jump after a rest.
    const nearby=events.filter(e=>Math.abs(e.t-n.t)<=bpm/60)
    const middle=(Math.max(...nearby.map(e=>e.x))+Math.min(...nearby.map(e=>e.x)))/2
    for(const state of states)for(let f=1;f<=5;f++){
      const pos=n.x-side*(f-3)
      let cost=state.cost+[0,.04,0,.03,.09,.16][f]
      if(n.black)cost+=[0,style?1.75:.78,0,0,.04,.7][f]
      cost+=.13*Math.min(8,(pos-middle)**2)
      let valid=true
      for(const h of held){
        const df=(f-state.path[h.i])*side,dx=n.x-h.x
        if(df*dx<=0){valid=false;break}
        const thumb=f===1||state.path[h.i]===1
        cost+=.6*(Math.abs(dx)-Math.abs(df))**2/(thumb?2:1)
        if(!thumb&&Math.abs(dx)>Math.abs(df)+1.6)cost+=3
      }
      if(!valid)continue
      if(last){
        const prev=state.path[i-1],steps=f-prev,delta=(n.x-last.x)*side
        if(!delta)cost+=steps ? .8 : 0
        else if(!steps)cost+=speed*1.9
        else if(delta*steps<0)cost+=speed*(prev===1||f===1 ? .55 : 1.5)
        const travel=Math.abs(pos-state.hand)
        cost+=speed*Math.min(travel**2,travel*2.5)*(style ? .16 : .33)
        if(n.black!==last.black&&f===1)cost+=.2
      }
      options.push({path:[...state.path,f],cost,hand:pos})
    }
    if(!options.length)return null
    options.sort((a,b)=>a.cost-b.cost)
    // Future transitions depend on the last finger and any sustained fingers.
    const keep=new Set();states=[]
    for(const state of options){
      let key=state.path[i]
      for(const h of held)key=key*6+state.path[h.i]
      if(keep.has(key))continue
      keep.add(key);states.push(state)
      if(states.length===48)break
    }
  }
  return states[0].path
}
function planAt(events,bpm,split,style){
  const digits=[]
  for(const side of [-1,1]){
    const row=events.filter(e=>(e.p<(typeof split==='number'?split:split[e.index])?-1:1)===side).map((e,i)=>({...e,i}))
    const path=assign(row,bpm,side,style)
    if(!path)return null
    row.forEach((e,i)=>digits[e.index]=side*path[i])
  }
  return {digits,guided:true}
}
export function chromatic(notes,bpm){
  const events=notes.map(([p,t,d],index)=>({p,index,t,end:t+d,black:black(p),x:lateral(p)/.0235}))
  const pitches=events.map(e=>e.p)
  const lo=Math.min(...pitches),hi=Math.max(...pitches)
  const mid=Math.round((lo+hi+1)/2)
  const chords=events.filter((e,i)=>events.slice(0,i).some(b=>b.end>e.t+1e-7))
  const together=hi-lo<=10||(!chords.length&&hi-lo<=14)
  const solo=mid<59?109:21
  const ranked=[]
  // Compare divisions of the keyboard using total travel, simultaneous
  // stretch, and available fingers. Splitting a close interval is expensive.
  for(let cut=lo+1;cut<=hi;cut++){
    if(!pitches.includes(cut))continue
    let cost=.11*Math.abs(cut-60)+.04*Math.abs(cut-mid)
    for(const left of [true,false]){
      const row=events.filter(n=>(n.p<cut)===left)
      for(const [i,n] of row.entries()){
        const prev=row[i-1]
        if(prev)cost+=.085*Math.max(0,Math.abs(n.x-prev.x)-3)**2/(.3+(n.t-prev.t)*60/bpm)
        const held=row.slice(0,i).filter(b=>b.end>n.t+1e-7)
        if(held.length>=5)cost+=1000
        for(const b of held)cost+=Math.max(0,Math.abs(n.x-b.x)-4)**2
      }
    }
    for(const e of chords)for(const b of events){
      if(b.index>=e.index)break
      if(b.end>e.t+1e-7&&(b.p<cut)!==(e.p<cut))cost+=.4*Math.max(0,3-Math.abs(b.x-e.x))**2
    }
    ranked.push({cut,cost})
  }
  ranked.sort((a,b)=>a.cost-b.cost)
  const rows=[],seen=new Set()
  function add(cut,style=0){
    if(cut==null||rows.length>=4)return
    const plan=planAt(events,bpm,cut,style)
    if(!plan||seen.has(String(plan.digits)))return
    seen.add(String(plan.digits));rows.push(plan)
  }
  const first=together?solo:ranked[0]?.cut
  add(first)
  // Follow moving chords by voice, avoiding opposing thumbs in close intervals.
  // Changing the cut cannot move a finger off a note it is already holding.
  if(chords.length>=events.length*.25){
    const cuts=events.map(e=>{
      const chord=events.filter(b=>b.t===e.t)
      const span=chord.at(-1).p-chord[0].p
      if(chord.length<2)return 60
      if(span<=5)return (chord.at(-1).p+chord[0].p)/2>=59?21:109
      return chord[Math.floor(chord.length/2)].p
    })
    if(!events.some((e,i)=>events.slice(0,i).some(b=>b.end>e.t+1e-7&&
      (e.p<cuts[i])!==(b.p<cuts[b.index])&&((e.p<b.p)!==(e.p<cuts[i])))))add(cuts)
  }
  add(together?ranked[0]?.cut:60);add(first,1)
  if(!together&&hi-lo<=16)add(solo)
  for(const {cut} of ranked)add(cut)
  if(!rows.length){
    // Overfull held chords have no consistent finger assignment. Keep every
    // target and ask the trained hand-only mode to choose how to release.
    const cut=ranked[0]?.cut??60
    rows.push({digits:pitches.map(p=>p<cut?-1:1),guided:false})
  }
  return rows
}
