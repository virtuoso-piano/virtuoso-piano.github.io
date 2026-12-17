import {buildScore} from './score.js?v=full1'
import {plans} from './plan.js?v=full1'

// Work in absolute seconds. Only the reference is paged. Joint positions,
// actuator states, action history, sequence context and latches never reset.
export const packetSteps=25
const block=1000,padding=250
export function songScore(notes,m){
  const events=notes.map(([p,t,d,v])=>({k:p-21,on:1+t,off:1+t+d,velocity:v}))
  const T=Math.ceil((events.reduce((t,e)=>Math.max(t,e.off),0)+.5)*50)
  if(!events.length||!Number.isSafeInteger(T))throw Error('Invalid MIDI timing')
  const digits=[],hidden=[]
  let nextNote=0,inside=[],nextBlock=0,features
  function planAhead(until){
    while(digits.length<events.length&&events[digits.length].on<until){
      const lo=digits.length
      let end=Math.min(events.length,lo+64)
      // Favor a rest or release between phrases and keep chords intact.
      if(end<events.length){
        let gap=-Infinity
        for(let i=lo+40;i<Math.min(events.length,lo+81);i++){
          const dt=events[i].on-events[i-1].on
          if(dt>.034&&dt>=gap){gap=dt;end=i}
        }
        while(end<events.length&&events[end].on===events[end-1].on)end++
      }
      const group=notes.slice(lo,end)
      const plan=plans(group,60)[0]
      for(const f of plan.digits){digits.push(f);hidden.push(!plan.guided)}
    }
  }
  function prepare(start){
    nextBlock=start+block
    const base=Math.max(0,start-padding),until=Math.min(T,nextBlock+padding)
    planAhead(until/50)
    const lower=1+base/50,upper=until/50
    inside=inside.filter(i=>events[i].off>lower)
    while(nextNote<events.length&&events[nextNote].on<upper)inside.push(nextNote++)
    if(!inside.length){
      features=(_,o)=>{o.fill(0,422);o.fill(-1,3637,3640);o[3640]=1}
      return
    }
    const rows=[],labels=[]
    let guided=true
    for(const i of inside){
      const e=events[i],on=Math.max(lower,e.on),duration=Math.min(e.off,upper)-on
      if(duration<.000001)continue
      rows.push([e.k+21,on-lower,duration,e.velocity])
      labels.push(digits[i])
      if(hidden[i])guided=false
    }
    if(!rows.length)throw Error('Malformed note length')
    const page=buildScore(rows,60,m,{digits:labels,guided,window:until-base})
    features=(tick,o,tips)=>page.features(tick-base,o,tips)
  }
  return {T,events,features(t,o,tips){
    if(t>=nextBlock)prepare(t)
    features(t,o,tips)
  }}
}
