// Match the hidden-fingering evaluation's 50 Hz score, CC64 prior and score cues.
import {low,high,beats,maxNotes} from './keys.js?v=full1'
import {expression} from './expression.js?v=full1'
import {guidance} from './guidance.js?v=full1'
const clip=(x,l=0,h=1)=>Math.max(l,Math.min(x,h))
function nearest(x) {
  const a=Math.floor(x)
  return x-a===.5?a+(a%2):Math.round(x)
}
function pedalPlan(events,T){
  const n=Math.ceil(T/2),cap=Math.min(n,100),stride=cap+1
  const gain=new Float32Array((n+cap+1)*stride),best=new Float64Array(n+1),length=new Int32Array(n+1)
  for(const e of events){
    const f=e.on+clip(.45*(e.off-e.on),.095,.14)
    const g=clip(Math.floor(f/.04),0,n-1)
    const rate=events.filter(x=>x.on>=e.on-.5&&x.on<e.on+.5).length
    const pressure=.8+.75*clip((rate-5)/11)
    for(let a=1;a<=cap;a++){
      const j=g+a,end=j*.04
      gain[j*stride+a]+=Math.max(0,Math.min(end,e.off)-f)-pressure*Math.max(0,Math.min(end,e.next)-Math.max(e.off,f))
    }
  }
  for(let j=3;j<=n;j++){
    let sum=0,max=-Infinity,k=0
    for(let a=1;a<=Math.min(j,cap);a++){
      sum=Math.fround(sum+gain[j*stride+a])
      if(a<3)continue
      const v=Math.fround(Math.fround(sum-Math.fround(.055+.0022*a))+(best[j-a-2]||0))
      if(v>max){k=a;max=v}
    }
    if(max>best[j-1]+1e-6){best[j]=max;length[j]=k}
    else best[j]=best[j-1]
  }
  const p=new Int8Array(T).fill(-1)
  for(let j=n;j>0;){
    if(!length[j]){j--;continue}
    const start=j-length[j]
    p.fill(1,2*start,2*j);j=start-2
  }
  return p
}
export function buildScore(notes,bpm,m,plan){
  const seconds=x=>Number((x*(60/bpm)).toFixed(6))+1
  const events=notes.map(([pitch,t,d,velocity=64],i)=>({velocity,k:pitch-21,on:seconds(t),off:seconds(t+d),digit:plan?.digits[i]??1})).sort((a,b)=>a.on-b.on||a.k-b.k)
  const window=plan?.window
  if(!events.length||(!window&&notes.length>maxNotes)||!Number.isFinite(bpm)||bpm<48||bpm>180||
     events.some(e=>!Number.isInteger(e.k)||e.k<(window?0:low-21)||e.k>(window?87:high-21)||e.on<1||!(e.off>e.on)||(!window&&e.off>seconds(beats))||
       !Number.isInteger(e.velocity)||e.velocity<1||e.velocity>127))throw Error('Unsupported score')
  const T=window||Math.ceil((Math.max(...events.map(e=>e.off))+.5)/.02)
  const roll=new Uint8Array(88*T),hand=new Int8Array(88*T)
  const nextKey=new Float64Array(88).fill(Infinity)
  for(let j=events.length-1;j>=0;j--){
    const e=events[j]
    e.next=nextKey[e.k]
    nextKey[e.k]=e.on
  }
  for(let j=0;j<events.length;j++){
    const e=events[j]
    const next=e.next
    const off=next-e.off<.08?Math.max(e.on+.04,next-.08):e.off
    const a=nearest(e.on/.02),b=Math.max(a+1,nearest(off/.02))
    e.a=a;e.b=b
    for(let t=a;t<b;t++){roll[88*t+e.k]=1;hand[88*t+e.k]=Math.sign(e.digit)}
  }
  const music=expression(events,T,m)
  const pedal=pedalPlan(events,T)
  // Match finger_latest. A sustained key remains in the score, but its finger
  // can leave to play another note when the voices change.
  if(window){
    const latest=new Map()
    for(const e of events){
      const prior=latest.get(e.digit)
      if(prior)prior.b=Math.min(prior.b,e.a)
      latest.set(e.digit,e)
    }
  }
  const guide=plan?.guided?guidance(events,T,m):null
  function features(t,o,tips){
    o.fill(0,422)
    o[1780]=guide?0:1
    if(guide)guide(t,o,tips)
    music(t,o)
    for(let i=0;i<12;i++){
      const f=t+m.key_off[i]
      if(f>=T)continue
      const keys=roll.subarray(f*88,f*88+88)
      o.set(keys,422+88*i)
      o.set(hand.subarray(f*88,f*88+88),1781+88*i)
    }
    for(let i=0;i<3;i++){
      const f=t+m.rel[i]
      if(f<T){
        o[3637+i]=pedal[f]
      }
    }
    o[3640]=pedal[t]<0&&!(pedal[t-1]>0)&&!(pedal[t+1]>0)?1:0
  }
  return {T,events,features}
}
export function scoreTake(events,played){
  // Same pitch, 150 ms tolerance and common latency search as music_metrics.match.
  let hit=-1,missed,loss=Infinity
  const buckets=Array.from({length:88},()=>[])
  for(const [i,n] of played.entries())buckets[n[0]-21].push(i)
  for(let k=-10;k<=40;k++){
    const cursor=new Int32Array(88)
    const used=new Set()
    const missing=[]
    let cost=0
    for(const [j,e] of events.entries()){
      let best=-1,dist=Infinity
      const list=buckets[e.k]
      for(let z=cursor[e.k];z<list.length;z++){
        const i=list[z],delta=played[i][1]-k/100-e.on
        if(delta<-.15){cursor[e.k]=z+1;continue}
        if(delta>.15)break
        if(used.has(i))continue
        const d=Math.abs(played[i][1]-k/100-e.on)
        if(d<=.15&&d<dist){dist=d;best=i}
      }
      if(best>=0){used.add(best);cost+=dist}
      else missing.push(j)
    }
    if(used.size>hit||(used.size===hit&&cost<loss)){
      hit=used.size;loss=cost;missed=missing
    }
  }
  return {hit,miss:events.length-hit,extra:played.length-hit,missed}
}
