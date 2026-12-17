// Frozen longFade43 transformer. One step at 50 Hz, eight observations of history.
// Operators are isolated in the worker. Only the dense products use SIMD.
const clip=(x,min=-1,max=1)=>Math.min(max,Math.max(min,x))
function gelu(v) {
  const x=Math.abs(v)*Math.SQRT1_2,t=1/(1+.3275911*x)
  const erfc=(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t*Math.exp(-x*x)
  return v*(v<0?.5*erfc:1-.5*erfc)
}
function attention(qkv,out,count) {
  const dots=new Float64Array(8)
  for(let t=8-count;t<8;t++)for(let h=0;h<256;h+=64){
    let peak=-Infinity,sum=0
    for(let k=0;k<8;k++){
      let dot=0
      for(let f=h;f<h+64;f++)dot+=qkv[768*t+f]*qkv[768*k+256+f]
      dots[k]=dot/8
      peak=Math.max(peak,dots[k])
    }
    for(let k=0;k<8;k++)sum+=(dots[k]=Math.exp(dots[k]-peak))
    for(let f=h;f<h+64;f++){
      let v=0
      for(let k=0;k<8;k++)v+=dots[k]*qkv[k*768+512+f]
      out[(t+count-8)*256+f]=v/sum
    }
  }
}
// Trained arch coordinate system. Encoder readings, setpoints and previous
// commands all use the inverse map. Thumb and abduction axes pass through.
function arch(meta,x,sensors,decode,bend) {
  const {post:p,ctrl_half:r,ctrl_center:c}=meta
  for(let j=0;j<8;j++){
    const ids=p.ix[j],offset=sensors?0:x.length===44?6:0
    const ix=sensors?p.sensor[j]:ids
    const a=ix[0]-offset,b=ix[1]-offset,d=ix[2]-offset
    const i0=ids[0]-6,i1=ids[1]-6,i2=ids[2]-6
    const m=sensors?x[a]:x[a]*r[i0]+c[i0]
    const u=sensors?x[b]:x[b]*r[i1]+c[i1]
    const v=sensors?x[d]:x[d]*r[i2]+c[i2]
    let y,z
    if(decode){
      const amount=.36*(1+.23*Math.tanh(3*bend[j]))
      y=u+amount*Math.exp(-Math.max(0,u)/.52)
      z=v+.46*amount*Math.exp(-Math.max(0,v)/.35)
    } else {
      y=Math.max(0,u-.36)
      z=Math.max(0,v-.46*.36)
      y*=1+.65*Math.exp(-y/.35)
      z*=1+.35*Math.exp(-z/.22)
    }
    const A=p.first[j],B=p.middle[j],C=p.last[j]
    const tip=A*Math.sin(m)+B*Math.sin(m+u)+C*Math.sin(m+u+v)
    const ax=A+B*Math.cos(y)+C*Math.cos(y+z),ay=B*Math.sin(y)+C*Math.sin(y+z)
    const mn=Math.asin(clip(tip/Math.sqrt(ax*ax+ay*ay+1e-6),-.995,.995))-Math.atan2(ay,ax)
    if(decode){
      x[a]=clip((mn-c[i0])/r[i0]);x[b]=clip((y-c[i1])/r[i1]);x[d]=clip((z-c[i2])/r[i2])
    } else {
      x[a]+=.66*(mn-m)/(sensors?1:r[i0])
      x[b]+=.66*(y-u)/(sensors?1:r[i1])
      x[d]+=.66*(z-v)/(sensors?1:r[i2])
    }
  }
}
export function observe(m,q,v,tips,ctrl,wrist,prev,delayed,trace,obs) {
  const robot=obs.subarray(0,58),targets=obs.subarray(322,366),last=obs.subarray(372,422)
  for(let i=0;i<58;i++){
    robot[i]=q[i+88]
    obs[i+58]=clip(v[i+88]*.05,-3,3)
  }
  for(let i=0;i<30;i++)obs[116+i]=(tips[i]-m.tip_origin[i%3])*10
  obs.set(delayed,146);obs.set(trace,234)
  for(let i=0;i<44;i++)targets[i]=(ctrl[i]-m.ctrl_center[i])/m.ctrl_half[i]
  for(let i=0;i<6;i++){
    const axis=m.wrist_axes[i%3],k=i<3?0:3
    obs[366+i]=(axis[0]*wrist[k]+axis[1]*wrist[k+1]+axis[2]*wrist[k+2])/m.wrist_ranges[i%3]
  }
  last.set(prev.subarray(0,50))
  arch(m,robot,true,false);arch(m,targets,false,false);arch(m,last,false,false)
  for(let i=0;i<58;i++)robot[i]-=m.robot_q_home[i]
  obs[1778]=prev[50]>0?1:0
  obs[1779]=prev[50]
}
export async function createActor(meta,{tensors,columns},bytes,kernel){
  const {instance:{exports:{memory,linear}}}=await WebAssembly.instantiate(kernel)
  const at=memory.buffer.byteLength
  const parts=Array.isArray(bytes)?bytes:[bytes]
  const size=parts.reduce((n,x)=>n+x.byteLength,0)
  // Reserve address space up front. Growing memory later detaches every
  // typed view. Only a full-song request downloads the remaining columns.
  const live=new Set(columns)
  const extra=Array.from({length:3653},(_,i)=>i).filter(i=>!live.has(i))
  const extraSize=extra.length*2048*4
  const extraAt=at+Math.ceil((size+4*65536)/65536)*65536
  memory.grow(Math.ceil((extraAt-at+extraSize)/65536))
  let pos=at
  for(const part of parts){
    new Uint8Array(memory.buffer,pos,part.byteLength).set(new Uint8Array(part))
    pos+=part.byteLength
  }
  const vec=n=>{const v=new Float32Array(memory.buffer,pos,n);pos+=4*n;return v}
  function view(name){
    const [start,m,n=1]=tensors[name]
    return new Float32Array(memory.buffer,at+4*start,m*n)
  }
  function dense(name,x,y,count=1,self=false){
    const prefix=name+(self?'_':'.')
    const [w,m,n]=tensors[prefix+'weight'],[b]=tensors[prefix+'bias']
    linear(at+w*4,at+b*4,x.byteOffset,y.byteOffset,n,m,count)
  }
  function norm(name,x,y,n,k=1,silu=false){
    const w=view(name+'.weight'),b=view(name+'.bias')
    for(let j=0;j<k*n;j+=n){
      let mu=0,v=0
      for(let i=j;i<j+n;i++)mu+=x[i]
      mu/=n
      for(let i=j;i<j+n;i++)v+=(x[i]-mu)**2
      const scale=1/Math.sqrt(v/n+1e-5)
      for(let i=0;i<n;i++){
        const a=(x[j+i]-mu)*scale*w[i]+b[i]
        y[j+i]=silu?a/(1+Math.exp(-a)):a
      }
    }
  }
  const input=vec(columns.length),xtra=vec(extra.length),first=vec(2048),second=vec(1024),head=vec(512)
  let expanded=false
  const hist=vec(2048),emb=vec(2048),tmp=vec(2048),qkv=vec(6144),att=vec(2048),ff=vec(4096)
  const raw=vec(51),bend=vec(8),positions=view('pos')
  function act(o,reset=false){
    for(let i=0;i<columns.length;i++)input[i]=o[columns[i]]
    dense('trunk.0',input,first)
    if(expanded){
      let active=false
      for(let i=0;i<extra.length;i++)if((xtra[i]=o[extra[i]])!==0)active=true
      // Add the remaining first-layer products to the original output.
      if(active)linear(extraAt,first.byteOffset,xtra.byteOffset,first.byteOffset,extra.length,2048,1)
    }
    norm('trunk.1',first,first,2048,1,true)
    dense('trunk.3',first,second);norm('trunk.4',second,second,1024,1,true)
    dense('trunk.6',second,first);norm('trunk.7',first,first,512,1,true)
    dense('trunk.9',first,head)
    hist.copyWithin(0,256)
    dense('emb.0',input,tmp)
    norm('emb.1',tmp,hist.subarray(1792),256)
    if(reset)for(let i=0;i<1792;i++)hist[i]=hist[1792+(i%256)]
    for(let i=0;i<2048;i++)emb[i]=hist[i]+positions[i]
    for(let j=0;j<2;j++){
      const key='seq.layers.'+j+'.',count=j===1?1:8
      norm(key+'norm1',emb,tmp,256,8)
      dense(key+'self_attn.in_proj',tmp,qkv,8,true)
      attention(qkv,att,count)
      dense(key+'self_attn.out_proj',att,tmp,count)
      const off=(8-count)*256
      for(let i=0;i<count*256;i++)emb[off+i]+=tmp[i]
      norm(key+'norm2',emb.subarray(off),tmp,256,count)
      dense(key+'linear1',tmp,ff,count)
      for(let i=0;i<count*512;i++)ff[i]=gelu(ff[i])
      dense(key+'linear2',ff,tmp,count)
      for(let i=0;i<count*256;i++)emb[off+i]+=tmp[i]
    }
    head.set(emb.subarray(1792),256)
    norm('head.0',head,head,512,1,true)
    dense('head.2',head,raw)
    dense('arch_proj',head,bend)
    for(let i=0;i<50;i++)raw[i]=Math.tanh(raw[i]+meta.home_logit[i])
    const pedal=.62*(raw[50]+meta.home_logit[50])+.62*o[3637]
    raw[50]=Math.tanh(o[3640]>.5?Math.min(pedal,-.22):pedal)
    arch(meta,raw,false,true,bend)
    return raw.slice()
  }
  act.expand=weights=>{
    if(weights.byteLength!==extraSize||pos>extraAt)throw Error('Incompatible full-key weights')
    new Uint8Array(memory.buffer,extraAt,extraSize).set(new Uint8Array(weights))
    expanded=true
  }
  return act
}
