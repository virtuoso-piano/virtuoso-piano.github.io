import {makeArm} from './arm.js'
import {observe} from './actor.js?v=full1'
import {buildScore,scoreTake} from './score.js?v=full1'
import {songScore,packetSteps} from './song.js?v=full1'

const clip=(x,a,b)=>Math.max(a,Math.min(x,b))
const floats=n=>new Float32Array(n)
export function makeStation(M,model,m,actor) {
  if(model.nq!==146||model.nu!==44||m.lag_alphas||m.tips_are_spheres)throw Error('Incompatible plant')
  const d=new M.MjData(model),arm=makeArm(M,model,m)
  const q=d.qpos,v=d.qvel,ctrl=d.ctrl,mass=d.qM,force=d.qfrc_applied,site=d.site_xpos
  const set=floats(44),wrist=floats(6),target=floats(3),tips=floats(30)
  const [press,release,dwell,ratio,lever]=m.sw,[stiff,damp]=m.bed
  const sw=floats(88),delay=floats(88),trace=floats(88),counter=floats(88),lag=floats(88)
  const start=floats(88),speed=floats(88),obs=floats(3653)
  let prev,tick,score,played,pedal,frames,latches
  let streaming,packetStart,changes
  function reset(notes,bpm,plan){
    M.mj_resetData(model,d)
    q.set(m.q);ctrl.set(m.ctrl)
    for(let j=0;j<44;j++)set[j]=ctrl[m.hand_aids[j]]
    M.mj_forward(model,d)
    tips.set(m.tips);arm.reset()
    for(const arr of [wrist,sw,delay,trace,counter,obs])arr.fill(0)
    prev=new Float32Array(m.home_action)
    streaming=Boolean(plan?.full)
    score=streaming?songScore(notes,m):buildScore(notes,bpm,m,plan)
    tick=0;played=[];pedal=[]
    packetStart=0;changes=[]
    frames=floats(146*(streaming?packetSteps:score.T));latches=streaming?null:new Uint8Array(88*score.T)
    return score.T
  }
  function filter(a) {
    for(let h=0;h<6;h+=3){
      let n=1e-12
      for(let k=0;k<3;k++){
        let goal=0
        for(let j=0;j<3;j++)goal+=a[h+j]*m.wrist_ranges[j]*m.wrist_axes[j][k]
        const delta=target[k]=(goal-wrist[h+k])*.5
        n+=delta*delta
      }
      const s=Math.min(1,.02/Math.sqrt(n))
      for(let k=0;k<3;k++)wrist[h+k]+=target[k]*s
    }
    arm.command(wrist)
    for(let j=0;j<44;j++){
      const goal=m.ctrl_center[j]+m.ctrl_half[j]*a[j+6],lim=m.finger_rate_lim[j]
      set[j]+=clip(.5*(goal-set[j]),-lim,lim)
      ctrl[m.hand_aids[j]]=set[j]
    }
    const [aa,fe,tab]=m.fw
    for(let j=0;j<aa.length;j++){
      const p=clip(q[fe[j]]*180/Math.PI+49,0,179),i=Math.min(178,Math.floor(p)),f=p-i
      const lo=tab[j][i],hi=tab[j][i+1]
      ctrl[m.hand_aids[aa[j]]]=clip(set[aa[j]],lo[0]+f*(hi[0]-lo[0]),lo[1]+f*(hi[1]-lo[1]))
    }
  }
  function physics(sub){
    arm.drive(sub,q,v,force,mass)
    for(let i=0;i<88;i++)force[i]=q[i]>m.hi[i]?-stiff[i]*(q[i]-m.hi[i])-damp[i]*v[i]:0
    M.mj_step(model,d)
    for(let k=0;k<8;k+=2){
      const i=m.pairs[k],j=m.pairs[k+1],x=v[i],y=v[j]
      const u=clip(x+y,-6.25,6.25),z=clip(x-y,-6.25,6.25)
      v[i]=(u+z)*.5;v[j]=(u-z)*.5
      q[i]+=(v[i]-x)*.002;q[j]+=(v[j]-y)*.002
    }
    for(let i=0;i<88;i++){
      if(sw[i]){
        if(q[i]<release[i]){
          sw[i]=0
          if(streaming)changes.push([i+21,(tick+1)*.02-1,0])
        }
        counter[i]=0;continue
      }
      if(q[i]<press[i]){counter[i]=0;continue}
      const n=counter[i]++
      if(!n){
        start[i]=q[i];speed[i]=Math.max(1e-7,Math.abs(v[i])*ratio[i])
        lag[i]=dwell[i]===10?.009:.027
      }
      if(dwell[i]!==10&&n<=12&&(q[i]-start[i])*lever[i]>=.003)lag[i]=Math.min(lag[i],.003+.002*n)
      if(counter[i]===dwell[i]){
        const on=tick*.02+(sub+1-n)*.002+lag[i]
        const velocity=Math.round(25+102*Math.min(1,speed[i]/12)**.7)
        played.push([i+21,on,0,velocity])
        if(streaming)changes.push([i+21,on-1,velocity])
        sw[i]=1;counter[i]=0
      }
    }
  }
  function step(){
    score.features(tick,obs,tips)
    observe(m,q,v,tips,set,wrist,prev,delay,trace,obs)
    const a=actor(obs,tick===0)
    for(let i=0;i<88;i++){
      trace[i]=Math.min(3,trace[i]*m.kfb_decay+(sw[i]>delay[i]?1:0))
      delay[i]=sw[i]
    }
    filter(a)
    for(let i=0;i<10;i++)physics(i)
    if(Math.abs(d.time-(tick+1)*.02)>1e-5||!Number.isFinite(q[88]+q[145]+a[0]))throw Error('Unstable simulation')
    for(let i=0;i<30;i++)tips[i]=site[3*m.tip_ids[Math.floor(i/3)]+i%3]
    if(a[50]>0&&prev[50]<=0)pedal.push([(tick+1)*.02,(score.T+1)*.02])
    if(a[50]<=0&&prev[50]>0)pedal[pedal.length-1][1]=(tick+1)*.02
    const prevPedal=prev[50]
    prev=a
    if(streaming&&(a[50]>0)!==(prevPedal>0))changes.push([0,(tick+1)*.02-1,a[50]>0?1:0])
    if(latches)latches.set(sw,88*tick)
    frames.set(q,146*(tick-packetStart))
    tick++
  }
  function drain(){
    const packet={first:packetStart,count:tick-packetStart,frames,changes}
    packetStart=tick;changes=[];frames=floats(146*packetSteps)
    return packet
  }
  function result(){
    const stats=scoreTake(score.events,played)
    if(streaming)return stats
    const origin=played.reduce((t,n)=>Math.min(t,n[1]),1)
    const events=played.map(([pitch,on,,velocity])=>{
      const key=pitch-21,f=Math.floor(on/.02)
      let i=f
      while(i<Math.min(f+3,score.T)&&!latches[i*88+key])i++
      const hit=i<Math.min(f+3,score.T)
      while(i<score.T&&latches[i*88+key])i++
      return [pitch,on-origin,hit?Math.max(.001,(i+1)*.02-on):.02,velocity]
    })
    return {...stats,played:events,pedal:pedal.filter(p=>p[1]>origin).map(([a,b])=>[Math.max(0,a-origin),b-origin]),
      offset:origin,startOffset:1-origin,frames}
  }
  return {reset,step,result,drain,obs,arm,q,v,set,wrist}
}
