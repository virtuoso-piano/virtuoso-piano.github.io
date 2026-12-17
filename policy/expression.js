// Match the checkpoint's signed velocity, salience and phrase features.
// Events are sorted by attack time. Group rolled attacks for the voice estimate.
const clamp=v=>Math.min(1,Math.max(0,v))
const contexts=[[0,1.2],[.6,1.2],[0,.30],[.28,.30]]
const groups=(events,tolerance)=>{
  const top=[],ids=[]
  for(const [j,e]of events.entries()){
    if(!j||e.on-events[j-1].on>tolerance)top.push(e.k)
    ids.push(top.length-1)
    top[top.length-1]=Math.max(top.at(-1),e.k)
  }
  return {top,ids}
}
export function expression(events,T,m){
  const vel=events.map(e=>e.velocity)
  const varying=Math.max(...vel)-Math.min(...vel)>=2
  if(!varying&&events.length>8)return ()=>{}
  const intensity=new Uint8Array(88*T),sal=new Uint8Array(88*T)
  const melody=groups(events,.034),voice=groups(events,.035)
  const n=events.length
  for(const [j,e] of events.entries()){
    const near=events.filter(x=>Math.abs(x.on-e.on)<=.48)
    const avg=f=>near.reduce((s,x)=>s+f(x),0)/near.length
    const pitch=clamp(.5+(e.k-avg(x=>x.k))/16)
    const dur=clamp(.5+Math.log2((e.off-e.on+.04)/(avg(x=>x.off-x.on)+.04))*.48)
    const rank=(g)=>clamp(1-(g.top[g.ids[j]]-e.k)/7)
    const continuity=(g,r)=>{
      let distance=24
      for(let i=-r;i<=r;i++){
        const ix=(j+i+n*6)%n,x=events[ix]
        if(g.ids[j]!==g.ids[ix]&&Math.abs(x.on-e.on)<.55)distance=Math.min(distance,Math.abs(e.k-x.k))
      }
      return clamp(1-distance/9)
    }
    const weight=.31*pitch+.26*rank(melody)+.17*clamp(.5+(e.velocity-avg(x=>x.velocity))/30)+.16*dur+.10*continuity(melody,5)
    e.foreground=.43*pitch+.28*rank(voice)+.18*dur+.11*continuity(voice,4)>=.65
    for(let f=Math.max(0,e.a-3);f<Math.min(T,e.a+7);f++){
      intensity[f*88+e.k]=e.velocity
      sal[f*88+e.k]=Math.round(weight*255)
    }
  }
  const phrase=new Float32Array(T*12)
  if(varying)for(let t=0;t<T;t++)for(const [i,[lead,width]]of contexts.entries()){
    let sum=0,sq=0,num=0,fg=0,count=0
    const time=t*.02+lead
    for(const e of events){
      if(e.on<time-width||e.on>time+width)continue
      const v=e.velocity
      sum+=v;sq+=v*v;num++
      if(e.foreground){fg+=v;count++}
    }
    if(!num)continue
    const j=t*12+3*i,level=sum/num
    phrase[j]=(level-64)*.125
    if(count&&count<num)phrase[j+1]=(fg/count-(sum-fg)/(num-count))*.125
    phrase[j+2]=Math.sqrt(Math.max(0,sq/num-level*level))*2.5/16
  }
  return (t,o)=>{
    let neg=0,pos=0,all=0
    for(let i=0;i<3;i++){
      const f=t+m.rel[i]
      if(f>=T)continue
      let lo=0,hi=0,n=0
      for(let k=0;k<88;k++){
        const a=88*f+k,v=intensity[a]
        if(!v)continue
        const delta=(v-64)/22
        o[(delta<0?2837:3369)+88*i+k]=delta
        o[3101+88*i+k]=sal[a]/255
        lo+=Math.min(0,delta);hi+=Math.max(0,delta);n++
      }
      o[3365+i]=6*lo/Math.max(n,1);o[3633+i]=6*hi/Math.max(n,1)
      neg+=lo;pos+=hi;all+=n
    }
    o[3368]=neg/Math.max(1,all);o[3636]=pos/Math.max(1,all)
    o.set(phrase.subarray(t*12,t*12+12),3641)
  }
}
