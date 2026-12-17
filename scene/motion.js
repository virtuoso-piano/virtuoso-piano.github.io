// The simulation and the score editor share the 146-coordinate MuJoCo rig.
// First the 88 hinges, then the two seven-axis arms and 22-axis hands.
const mix=(a,b,k)=>a+(b-a)*k

export async function unpack(raw) {
  if(new Uint8Array(raw)[0]!==31) return raw
  const stream=new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).arrayBuffer()
}
export async function fetchBuffer(path) {
  const response=await fetch(path)
  if(!response.ok)throw new Error('Cannot load '+path)
  return unpack(await response.arrayBuffer())
}
export function decodeReplay(bytes) {
  const view=new DataView(bytes)
  const n=view.getUint32(0,true),dt=view.getFloat32(4,true),offset=view.getFloat32(8,true)
  if(!n||n>1800||dt<.01||dt>.04||bytes.byteLength!==12+2*n*146)throw new Error('Invalid joint trace')
  const delta=new Int16Array(bytes,12),values=new Float32Array(delta.length)
  for(let i=0;i<delta.length;i++){
    if(i>=146)delta[i]+=delta[i-146]
    values[i]=delta[i]/(i%146<88?100000:10000)
  }
  return (seconds,q)=>{
    const f=Math.max(0,Math.min(n-1,(seconds+offset)/dt-1))
    const i=Math.floor(f),a=i*146,b=Math.min(n-1,i+1)*146
    for(let j=0;j<146;j++)q[j]=mix(values[a+j],values[b+j],f-i)
  }
}
const replays=new Map()
export function replayFor(data) {
  if(data.frames) {
    const values=data.frames,n=values.length/146
    return Promise.resolve((seconds,q)=>{
      const f=Math.max(0,Math.min(n-1,(seconds+data.offset)*50-1)),i=Math.floor(f)
      const a=i*146,b=Math.min(n-1,i+1)*146
      for(let j=0;j<146;j++)q[j]=mix(values[a+j],values[b+j],f-i)
    })
  }
  if(data.poseBytes) {
    const bytes=Uint8Array.from(atob(data.poseBytes),s=>s.charCodeAt(0))
    return unpack(bytes.buffer).then(decodeReplay)
  }
  if(!data.motion)return Promise.resolve(null)
  if(!replays.has(data.motion)){
    replays.set(data.motion,fetchBuffer(data.motion).then(decodeReplay).catch(err=>{
      replays.delete(data.motion)
      throw err
    }))
  }
  return replays.get(data.motion)
}
