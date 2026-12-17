import {chromatic} from './chromatic.js?v=full1'
// Retain the validated narrow, all-white-key planner. A signed digit identifies a hand
// (left negative) and finger (1 thumb ... 5 little finger).
const keys=[60,62,64,65,67,69,71]
const square=x=>x*x
// Beam search on reachable fingerings. Active notes keep their own finger,
// ordered by pitch. Penalize rapid repositioning, hand stretch, and crossings.
function fingers(notes,bpm,split,bias=0){
  const result=[]
  for(const side of [-1,1]){
    const events=notes.map(([p,t,d],i)=>({x:keys.indexOf(p),t,d,i})).filter(e=>(e.x<split?-1:1)===side)
    let beam=[{cost:0,path:[],last:[]}]
    for(const [i,n] of events.entries()){
      const next=[]
      for(const state of beam)for(let f=1;f<=5;f++){
        const home=side<0?split-1:split
        const expected=1+side*(n.x-home)+bias
        let cost=state.cost+.2*square(expected-f)+[0,.03,0,.02,.14,.17][f]
        const prev=events[i-1],prior=state.path[i-1]
        if(prev){
          const distance=(n.x-prev.x)*side,steps=f-prior
          const speed=1/(.25+(n.t-prev.t)*60/bpm)
          if(distance===0)cost+=steps ? .8 : 0
          else if(distance*steps<=0)cost+=speed*(steps===0 ? .8 : 2)
          cost+=speed*.23*square(Math.abs(distance)-Math.abs(steps))
        }
        let valid=true
        for(let j=i-1;j>=0;j--){
          const b=events[j]
          if(b.t+b.d<=n.t)continue
          const delta=(n.x-b.x)*side,df=f-state.path[j]
          if(df*delta<=0){valid=false;break}
          cost+=.55*square(Math.abs(delta)-Math.abs(df))
        }
        if(!valid)continue
        const seen=state.last[f]
        if(seen&&seen.x!==n.x)cost+=.12*Math.abs(seen.x-n.x)/(.12+(n.t-seen.t-seen.d)*60/bpm)
        const last=state.last.slice();last[f]=n
        next.push({cost,path:[...state.path,f],last})
      }
      if(!next.length)return null
      next.sort((a,b)=>a.cost-b.cost)
      beam=next.slice(0,48)
    }
    events.forEach((n,i)=>result[n.i]=side*beam[0].path[i])
  }
  return result
}
// Prefer a contiguous hand position for chord blocks. Separate independent
// voices and large jumps before asking a single hand to cover both parts.
export function plans(notes,bpm){
  if(notes.some(([p])=>!keys.includes(p)))return chromatic(notes,bpm)
  const x=notes.map(n=>keys.indexOf(n[0]))
  const low=Math.min(...x),high=Math.max(...x)
  const leaps=x.filter((k,i)=>i&&Math.abs(k-x[i-1])>=3&&notes[i][1]>notes[i-1][1]).length
  const overlaps=notes.filter(([,t],i)=>notes.slice(0,i).some(([,s,d])=>s<t&&s+d>t)).length
  const block=notes.filter(([,t],i)=>i&&t===notes[i-1][1]).length
  const wide=high-low>3
  const independent=wide&&(overlaps>0||leaps>=Math.max(2,notes.length*.3))
  const split=overlaps>0&&block>0?3:2
  const order=independent?[split,0,5-split,1,4]:[0,2,3,1,4]
  const rows=[],seen=new Set()
  function add(cut,bias=0){
    if(rows.length===4||cut&&(cut<=low||cut>high))return
    const digits=fingers(notes,bpm,cut,bias)
    if(!digits||seen.has(String(digits)))return
    seen.add(String(digits))
    rows.push({digits,guided:true})
  }
  add(order[0]);add(order[1])
  add(0,-1)
  for(const cut of order.slice(2))add(cut)
  add(0,.65)
  // A beam may have pruned the only path that leaves a later finger free.
  // A stationary position on the seven white keys is always feasible.
  if(!rows.length)rows.push({guided:true,digits:x.map(k=>[-3,-2,-1,1,2,3,4][k])})
  return rows.slice(0,4)
}

// Compare entire physical takes. Equal F1 favors fewer audible errors, then
// the first plan. No extra notes are removed or missing notes filled in.
export function better(a,b){
  if(!b)return true
  const diff=a.hit*(b.miss+b.extra)-b.hit*(a.miss+a.extra)
  return diff>0||(diff===0&&a.extra<b.extra)
}
