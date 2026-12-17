import * as T from './three.js'
import {RoundedBoxGeometry} from './rounded.js'

// Each part is indexed by smooth fan. Position quantization is independent
// per link, and the fourth normal component stores local ray visibility.
function unpackMeshes(buffer) {
  const len=new DataView(buffer).getUint32(0,true)
  const config=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,len)))
  if(config.version!==2) throw Error('Incompatible geometry')
  let offset=4+len
  const shapes=new Map()
  for(const [index,n,faces,min,scale] of config.parts){
    const g=new T.BufferGeometry()
    const xyz=new Uint16Array(buffer,offset,n*3)
    const positions=new Float32Array(n*3)
    for(let i=0;i<positions.length;i++)positions[i]=min[i%3]+xyz[i]*scale[i%3]
    g.setAttribute('position',new T.BufferAttribute(positions,3))
    offset=(offset+6*n+3)&~3
    const packed=new Int8Array(buffer,offset,n*4)
    const normals=new Int8Array(n*3),ao=new Uint8Array(n)
    for(let i=0;i<n;i++){
      normals[3*i]=packed[4*i]
      normals[3*i+1]=packed[4*i+1]
      normals[3*i+2]=packed[4*i+2]
      ao[i]=packed[4*i+3]*2
    }
    g.setAttribute('normal',new T.BufferAttribute(normals,3,true))
    g.setAttribute('visibilityAO',new T.BufferAttribute(ao,1,true))
    offset+=4*n
    const indices=n<65536?new Uint16Array(buffer,offset,faces*3):new Uint32Array(buffer,offset,faces*3)
    g.setIndex(new T.BufferAttribute(indices,1))
    offset=(offset+indices.byteLength+3)&~3
    g.computeBoundingSphere()
    shapes.set(index,g)
  }
  return {config,shapes}
}

export function createRig(buffer,materials) {
  const {config,shapes}=unpackMeshes(buffer)
  const nodes=[],hinges=[],keyboard=[],objects=new Map()
  const root=nodes[0]=new T.Group()
  let full,high=false
  const parts=[]
  function upgrade(bytes){
    full=unpackMeshes(bytes).shapes
    if(full.size!==config.parts.length)throw Error('Missing mesh')
    detail(true)
  }
  function detail(enable){
    if(!full||high===enable)return
    high=enable
    for(const [mesh,k] of parts)mesh.geometry=(high?full:shapes).get(k)
  }
  const v=new T.Vector3()
  for(const [index,parent,pos,rot,j,axis,pivot] of config.bodies) {
    const body=new T.Group()
    body.position.fromArray(pos)
    body.quaternion.fromArray(rot)
    nodes[parent].add(body)
    nodes[index]=body
    if(j<0)continue
    hinges[j]={body,axis:new T.Vector3(...axis),base:body.quaternion.clone()}
    if(pivot.some(x=>x)){
      body.position.add(v.fromArray(pivot).applyQuaternion(body.quaternion))
      const end=new T.Group()
      end.position.fromArray(pivot).negate()
      body.add(end)
      nodes[index]=end
    }
  }
  for(const [b,k,mat,pos,rot,half,geom] of config.objects){
    if(k<0&&!shapes.has(mat)){
      const shape=mat==='shell'?new T.CylinderGeometry(half[0],half[0],2*half[1],40).rotateX(Math.PI/2):
        new RoundedBoxGeometry(2*half[0],2*half[1],2*half[2],2,mat==='case'?.0015:.0006)
      shapes.set(mat,shape)
    }
    const mesh=new T.Mesh(shapes.get(k<0?mat:k),materials[mat])
    mesh.position.fromArray(pos)
    mesh.quaternion.fromArray(rot)
    if(k>=0)parts.push([mesh,k])
    nodes[b].add(mesh)
    if(geom>=3 && geom<91) keyboard[geom-3]={mesh,rest:mesh.material}
    objects.set(geom,mesh)
  }
  // Fit the light to the recessed circle in each curved hand cover.
  for(const [index,side]of [[113,1],[184,-1]]){
    const palm=objects.get(index)
    const probe=new T.Mesh(palm.geometry,materials.back)
    const ray=new T.Raycaster(),verts=[],indices=[]
    for(let i=0;i<80;i++){
      const angle=i*Math.PI/40
      for(const r of [.0073,.0104]){
        ray.set(v.set(-.045,side*.0054+r*Math.cos(angle),.001648+r*Math.sin(angle)),new T.Vector3(1,0,0))
        const hit=ray.intersectObject(probe,false)[0]
        verts.push((hit?.point.x??-.025)-.00042,v.y,v.z)
      }
      const a=2*i,b=(a+2)%160
      indices.push(a,b,a+1,b,b+1,a+1)
    }
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(verts,3))
    g.setIndex(indices)
    palm.add(new T.Mesh(g,materials.led))
  }
  const q=new T.Quaternion()
  function apply(angles,lit) {
    for(let i=0;i<146;i++){
      const {body,axis,base}=hinges[i]
      body.quaternion.copy(base).multiply(q.setFromAxisAngle(axis,angles[i]))
      if(i<88){
        const {mesh,rest}=keyboard[i]
        mesh.material=lit?.[i]?materials.gold:rest
      }
    }
  }
  return {root,apply,objects,detail,upgrade}
}
