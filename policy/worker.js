import initPhysics from './mujoco.js'
import {createActor} from './actor.js?v=full1'
import {makeStation} from './station.js?v=full1'
import {plans,better} from './plan.js?v=full1'
import {packetSteps} from './song.js?v=full1'
import {fetchBuffer} from '../scene/motion.js'

// No server inference. The model, physics and rollout buffers stay in this worker.
const json=async f=>(await fetch(f)).json()
async function load(){
  const [M,scene,m,layout,part0,part1,kernel]=await Promise.all([
    fetchBuffer('./physics.bin').then(wasmBinary=>initPhysics({wasmBinary:new Uint8Array(wasmBinary)})),
    fetchBuffer('./station.bin'),json('./meta.json'),json('./model.json?chromatic=1'),
    fetchBuffer('./actor-0.bin'),fetchBuffer('./actor-1.bin'),fetchBuffer('./dense.wasm')
  ])
  if(!layout.columns.includes(449)||!layout.columns.includes(1478)||layout.tensors['trunk.0.weight'][2]!==layout.columns.length)
    throw Error('Fingering inputs unavailable')
  const actor=await createActor(m,layout,[part0,part1],kernel)
  const model=M.MjModel.from_xml_string(new TextDecoder().decode(scene))
  return {station:makeStation(M,model,m,actor),actor}
}
let latest=0,station,expansion
const ready=load().then(s=>{station=s.station;postMessage({ready:true});return s.actor}).catch(e=>{
  console.error('Policy initialization failed',e)
  postMessage({error:'load'})
})
// Yield between short batches so changing a note cancels obsolete work.
onmessage=async({data:{id,notes,bpm,full}})=>{
  latest=id
  if(!notes)return
  const actor=await ready
  if(!station||id!==latest)return
  try{
    if(full){
      if(!expansion)expansion=fetchBuffer('./full-keys.bin').then(actor.expand)
      await expansion
      if(id!==latest)return
      const n=station.reset(notes,60,{full:true})
      for(let i=0;i<n;i+=packetSteps){
        for(let j=i;j<Math.min(n,i+packetSteps);j++)station.step()
        const packet=station.drain()
        postMessage({id,packet,total:n},[packet.frames.buffer])
        await new Promise(r=>setTimeout(r,0))
        if(id!==latest)return
      }
      postMessage({id,result:station.result()})
      return
    }
    const options=plans(notes,bpm)
    let result=null
    for(const [i,plan] of options.entries()){
      const n=station.reset(notes,bpm,plan)
      let tick=0,last=-Infinity
      while(tick<n){
        const start=performance.now()
        do{station.step();tick++}while(tick<n&&performance.now()-start<45)
        if(start-last>160){
          last=start
          postMessage({id,attempt:i+1,progress:Math.floor(100*tick/n)})
        }
        await new Promise(r=>setTimeout(r,0))
        if(id!==latest)return
      }
      const take=station.result()
      if(better(take,result))result={...take,digits:plan.guided?plan.digits:null}
      result.attempts=i+1
      if(!result.miss&&!result.extra)break
    }
    postMessage({id,result},[result.frames.buffer])
  }catch(e){
    console.error('Policy evaluation failed',e)
    postMessage({id,error:'run'})
  }
}
