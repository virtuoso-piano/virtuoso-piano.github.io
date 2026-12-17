export function createRunner(status){
  let thread=null,loaded=false,serial=0,active=null,timer
  const cache=new Map()
  function cancel(){
    clearTimeout(timer)
    if(active){
      active.finish(null)
      active=null
      thread?.postMessage({id:++serial})
    }
  }
  function fail(){
    cancel()
    thread?.terminate()
    thread=null;loaded=false
    status('Unavailable')
  }
  function warm(){
    if(thread)return true
    try{
      thread=new Worker(new URL('./worker.js?v=full1',import.meta.url),{type:'module'})
    }catch{fail();return false}
    thread.onerror=thread.onmessageerror=fail
    thread.onmessage=({data})=>{
      if(data.ready){loaded=true;if(active)status('Simulating…');return}
      if(data.error==='load'){fail();return}
      if(!active||active.id!==data.id)return
      if(data.error){fail();return}
      if(data.packet){active.chunk?.(data.packet,data.total);return}
      if(data.result){
        const {key,finish}=active
        active=null
        if(!key){finish(data.result);return}
        const take={...data.result,live:true}
        cache.set(key,take)
        if(cache.size>5)cache.delete(cache.keys().next().value)
        finish(take)
      }else status((data.attempt>1?'Trying fingering '+data.attempt:'Simulating')+' · '+data.progress+'%')
    }
    return true
  }
  function run(notes,bpm,immediate=false){
    const key=JSON.stringify([bpm,notes])
    if(active?.key===key){
      if(immediate)active.start()
      return active.promise
    }
    cancel()
    if(cache.has(key))return Promise.resolve(cache.get(key))
    if(!warm())return Promise.resolve(null)
    const id=++serial
    let finish,started=false
    const promise=new Promise(resolve=>{finish=resolve})
    const start=()=>{
      if(started||!active||active.id!==id)return
      clearTimeout(timer)
      started=true
      thread.postMessage({id,notes,bpm})
    }
    active={id,key,promise,finish,start}
    status(loaded?'Simulating…':'Loading policy…')
    if(immediate)start()
    else timer=setTimeout(start,155)
    return promise
  }
  function full(notes,chunk){
    cancel()
    if(!warm())return Promise.resolve(null)
    const id=++serial
    return new Promise(finish=>{
      active={id,finish,chunk}
      thread.postMessage({id,notes,full:true})
    })
  }
  return {warm,run,full,cancel}
}
