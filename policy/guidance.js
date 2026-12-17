// Rebuild the training-time 50 Hz fingertip trajectories (scores.build_song_ref).
import {point} from './keys.js?v=full1'
// For each finger precompute [target x,y,z, weight, sign] in world coordinates.
const pitch=.0235
const idx=(t,f)=>50*t+5*f
const finger=x=>x>0?x-1:4-x
export function guidance(events,T,m){
  const out=new Float32Array(50*T)
  const write=(t,f,a,w,depth=0)=>{
    const j=idx(t,f)
    out[j]=a[0];out[j+1]=a[1];out[j+2]=a[2]-depth
    out[j+3]=w;out[j+4]=Math.sign(depth)
  }
  for(let f=0;f<10;f++){
    const row=events.filter(e=>finger(e.digit)===f)
    if(!row.length)continue
    for(let i=0;i<=row.length;i++){
      const prev=row[i-1],next=row[i],lo=prev?.b??0,hi=next?.a??T
      const a=point((prev||next).k+21),b=point((next||prev).k+21)
      const last=next&&events.findLast(e=>e.a<hi&&e.digit*next.digit>0)
      let from=a,gs=lo,ge=hi
      if(last){
        const g=finger(last.digit)
        from=point(last.k+21)
        from[1]+=(f<5?1:-1)*pitch*(f-g)
        const start=Math.min(g===f?lo:Math.max(lo,last.a+6),hi-1)
        ge=hi-Math.min(4,Math.max(hi-start-1,0))
        gs=Math.min(ge,Math.max(start,ge-Math.ceil(Math.hypot(b[0]-from[0],b[1]-from[1])/.005)))
      }
      const lift=prev&&next&&prev.k===next.k&&hi-lo<=15?-.003:0
      for(let t=lo;t<hi;t++){
        const u=Math.min(1,Math.max(0,(t-gs+1)/(ge-gs+1)))
        const future=next?Math.exp(-Math.max(0,(last?gs:hi)-t)/15):0
        const past=prev ? .5*Math.exp(-(t-lo+1)/15) : 0
        const w=Math.max(past,future)
        write(t,f,last&&past>future?a:from.map((v,j)=>v*(1-u)+b[j]*u),w<.02?0:w,lift)
      }
      if(!next)break
      const depth=1.4*m.hi[next.k]*m.sw[4][next.k]
      for(let t=Math.max(lo,hi-3);t<hi;t++)write(t,f,b,1,depth*(t-hi+4)/4)
      for(let t=hi;t<next.b;t++)write(t,f,b,t<hi+6?1:.3,depth)
    }
  }
  return (tick,o,tips)=>{
    for(let i=0;i<m.tip_off.length;i++){
      const frame=tick+m.tip_off[i]
      if(frame>=T)continue
      for(let f=0;f<10;f++){
        const j=idx(frame,f),n=i*10+f,w=out[j+3]
        if(w)for(let k=0;k<3;k++)o[1478+3*n+k]=(out[j+k]-tips[3*f+k])*w*10
        o[1658+n]=w
        o[1718+n]=out[j+4]
      }
    }
  }
}
