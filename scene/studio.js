import * as T from './three.js'

// Surface parameters, linear color and disk lights from the Cycles recital.
// Integrate an approximate GGX lobe over each disk in the reflection direction.
const vertexShader=`
#ifdef CAD
  attribute float visibilityAO;
#endif
varying vec3 P,N;
varying float visible;
void main(){
  P=(modelMatrix*vec4(position,1.)).xyz;
  N=mat3(modelMatrix)*normal;
  #ifdef CAD
    visible=visibilityAO;
  #else
    visible=1.;
  #endif
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`

const fragmentShader=`
precision highp sampler3D;
uniform sampler3D displayLUT;
uniform vec3 color;
uniform float metal, rough;
uniform bool mirrorPass;
varying vec3 P,N;
varying float visible;
#ifdef PIANO
  uniform sampler2D contactMap,reflectionMap;
  uniform mat4 reflectedVP;
  uniform float mirrorWeight;
#endif
float sq(float a){return a*a;}
float sat(float a){return clamp(a,0.,1.);}
float fifth(float v){return v*v*v*v*v;}
void disk(vec3 point,float radius,vec3 intensity,vec3 n,vec3 ray,float nv,
          inout vec3 diffuse,inout vec3 specular){
  vec3 delta=point-P;
  float d2=max(dot(delta,delta),.0001);
  vec3 L=delta*inversesqrt(d2);
  vec3 front=normalize(point-vec3(.05,0.,.13));
  float facing=sat(dot(front,L));
  float s2=radius*radius/(d2+radius*radius);
  float s=sqrt(s2);
  float nl=dot(n,L);
  float cosNL=nl>s?nl:sq(max(nl+s,0.))/(4.*s);
  vec3 irradiance=intensity*facing/(9.8696044*(d2+radius*radius));
  diffuse+=irradiance*cosNL;
  // The finite radius prevents pinprick highlights. Project oblique emitters
  // into ellipses and convolve their edges with the surface roughness.
  vec3 miss=ray-L;
  float m2=dot(miss,miss)+sq(dot(miss,front))/(.17+facing*facing);
  float a=rough*rough;
  float spread=4.*a*a*(.32+.68*nv);
  float t=m2+spread-s2;
  float solid=.5*(1.-t*inversesqrt(max(t*t+4.*spread*s2,1.e-9)));
  float horizon=smoothstep(-s,s+.12,nl);
  specular+=intensity*(horizon*solid/(9.8696044*radius*radius))*smoothstep(0.,.45,facing);
}
void main(){
  vec3 n=normalize(N),v=normalize(cameraPosition-P);
  float nv=max(.005,dot(n,v));
  vec3 ray=reflect(-v,n);
  float ao=visible;
  vec3 diff=vec3(0.),spec=vec3(0.);
  disk(vec3(-.235,-.22,.72),.30,6.3*vec3(1.,.97,.935),n,ray,nv,diff,spec);
  disk(vec3(.62,.47,.81),.27,10.*vec3(.9,.94,1.),n,ray,nv,diff,spec);
  disk(vec3(-.24,.70,.30),.18,3.6*vec3(1.,.86,.67),n,ray,nv,diff,spec);
  disk(vec3(.04,-.44,.39),.09,1.5*vec3(1.,.99,.97),n,ray,nv,diff,spec);
  vec3 sky=vec3(.11,.105,.107);
  vec3 env=sky*mix(.07,1.,smoothstep(-.25,.12,ray.z));
  float reflection=0.;
  #ifdef CAD
    // A diffuse return from the key bed reaches the undersides of the fingers.
    float bounce=(1.-smoothstep(.12,.4,P.z))*(1.-smoothstep(.04,.2,abs(P.x)));
    diff+=vec3(1.,.955,.91)*(.075+.40*bounce)*sat(.5-.5*n.z);
    env+=vec3(.37,.35,.32)*bounce*smoothstep(.03,.65,-ray.z);
    // Diffuse studio return and reflections from neighboring porcelain links.
    ao=mix(1.,ao,.87)*mix(.60,1.,smoothstep(.119,.139,P.z));
    if(P.x>.45)env+=vec3(.038,.037,.036)+vec3(.095)*smoothstep(-.05,.23,P.z);
    env+=vec3(.097,.097,.104)*smoothstep(.15,.36,P.z);
    diff+=vec3(.19,.19,.20)*smoothstep(.18,.45,P.z);
  #endif
  #ifdef PIANO
    vec2 st=vec2(P.y/1.4,P.x/.56)+.5;
    vec4 occ=texture2D(contactMap,st);
    float underside=smoothstep(.072,.125,P.z);
    ao*=mix(.51,1.,underside);
    ao*=mix(1.,occ.r,smoothstep(.082,.103,P.z));
    if(P.x>.075)ao=mix(.75,1.,occ.r);
    #ifdef EBONY
      env+=vec3(.13,.125,.12)*max(.0,n.z);
      diff+=vec3(.32,.31,.30);
    #endif
    #ifdef IVORY
      ao*=occ.g;
      // Dark edge at the felt and subtle bounce from white key side walls.
      ao*=.42+.58*smoothstep(-.078,-.063,P.x);
      ao*=.86+.14*abs(n.z);
    #endif
    #ifdef LACQUER
      vec4 clipPos=reflectedVP*vec4(P,1.);
      vec2 uv=clipPos.xy/clipPos.w*.5+.5;
      vec2 edge=min(uv,1.-uv);
      float fade=smoothstep(0.,.06,min(edge.x,edge.y))*max(n.z,0.)*mirrorWeight;
      vec4 image=textureLod(reflectionMap,uv,rough>.30?3.25:2.55);
      fade*=.86;
      reflection=image.a*fade;
      env=env*(1.-reflection)+image.rgb*4.*fade;
    #endif
  #endif
  vec3 f0=mix(vec3(.04),color,metal);
  vec3 fresnel=f0+(max(vec3(1.-rough),f0)-f0)*fifth(1.-nv);
  float gloss=1.-.38*rough*rough;
  vec3 radiance=diff+sky*(.62+.38*n.z);
  vec3 c=(1.-fresnel)*(1.-metal)*color*radiance*ao+
         fresnel*gloss*(spec*(1.-reflection)+env)*ao*ao;
  #ifdef FLOOR
    // Black sweep with a little spill around the instrument.
    vec2 r=P.xy-vec2(.44,0.);
    c=c*.35+vec3(.006+.013*exp(-2.*dot(r,r)));
    c*=.62+.38*smoothstep(.08,.30,length(r-vec2(.15,0.)));
  #endif
  #ifdef EBONY
    c+=vec3(.013,.012,.011)*(.5+.5*n.z);
  #endif
  if(mirrorPass){gl_FragColor=vec4(min(c*.25,vec3(1.)),1.);return;}
  // Log-shaped Blender AgX Medium High Contrast LUT. The output is display sRGB.
  vec3 u=clamp((log2(max(c,vec3(0.))+.00048828125)+11.)/16.,0.,1.);
  gl_FragColor=vec4(texture(displayLUT,(u*47.+.5)/48.).rgb,1.);
}`

// Small world-space light map for the keyboard. The height of each moving
// linked part controls both penumbra and density. The second channel is the
// occlusion of the white keys by adjacent ebony keys and the felt strip.
const shadowShader=`
uniform vec4 probes[28];
uniform sampler2D gaps;
varying vec2 st;
void main(){
  vec2 xy=(st.yx-.5)*vec2(.56,1.4);
  float shade=0.;
  for(int i=0;i<28;i++){
    vec4 p=probes[i];
    float h=max(0.,p.z-.121-p.w*.68);
    vec2 d=xy-p.xy;
    float r=p.w+.003+.84*h;
    float v=dot(d,d)/(r*r);
    float k=p.w/r;
    shade+=k*k*2.35/((1.+.9*v)*(1.+.9*v));
  }
  gl_FragColor=vec4((.105+.895*exp(-shade)),texture2D(gaps,st).r,0.,1.);
}`
function gapsMap(rig){
  // The keys sit on a common 1.4 m × .56 m atlas. Bake their spacing once.
  const w=2048,h=768,data=new Uint8Array(w*h).fill(255)
  for(let i=3;i<=90;i++){
    const obj=rig.objects.get(i),shape=obj.geometry
    shape.computeBoundingBox()
    const b=shape.boundingBox
    if(b.max.y>.008)continue
    const center=new T.Vector3().setFromMatrixPosition(obj.matrixWorld)
    const u=(center.y/1.4+.5)*w,v=(center.x/.56+.5)*h
    for(let x=Math.round(u)-29;x<=Math.round(u)+29;x++){
      const dy=Math.max(0,Math.abs(x+.5-u)*1.4/w-b.max.y)
      for(let y=Math.floor(v)-88;y<=Math.ceil(v)+88;y++){
        const dx=Math.max(0,Math.abs(y+.5-v)*.56/h-b.max.x)
        const mult=1-.6*Math.exp(-Math.sqrt(dx*dx+dy*dy)*170)
        data[y*w+x]=Math.round(data[y*w+x]*mult)
      }
    }
  }
  const tex=new T.DataTexture(data,w,h,T.RedFormat)
  tex.minFilter=tex.magFilter=T.LinearFilter;tex.needsUpdate=true
  return tex
}
export function studio(lutBytes) {
  const lut=new T.Data3DTexture(new Uint8Array(lutBytes),48,48,48)
  lut.format=T.RGBAFormat
  lut.minFilter=lut.magFilter=T.LinearFilter
  lut.needsUpdate=true
  const field=new T.WebGLRenderTarget(768,288,{depthBuffer:false})
  const mirror=new T.WebGLRenderTarget(512,288,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
  const shared={displayLUT:{value:lut},mirrorPass:{value:false}}
  const piano={contactMap:{value:field.texture},reflectionMap:{value:mirror.texture},
    reflectedVP:{value:new T.Matrix4()},mirrorWeight:{value:0}}
  function surface(rgb,metal,rough,kind='CAD'){
    const cad=kind==='CAD'
    const defines=cad?{CAD:1}:kind==='FLOOR'?{FLOOR:1}:{PIANO:1,[kind]:1}
    return new T.ShaderMaterial({defines,uniforms:{...shared,...(cad?{}:piano),
      color:{value:new T.Color(...rgb)},metal:{value:metal},rough:{value:rough}},
      vertexShader,fragmentShader})
  }
  const materials={
    white:surface([.90,.874,.79],.04,.25,'IVORY'),
    black:surface([.012,.012,.013],.09,.225,'EBONY'),
    panel:surface([.012,.012,.013],.09,.225,'LACQUER'),
    case:surface([.008,.008,.009],.14,.34,'LACQUER'),
    gold:surface([.83,.445,.121],.32,.225,'KEY'),
    shell:surface([.91,.905,.9],.07,.265),silver:surface([.51,.52,.53],.58,.36),
    joint:surface([.115,.118,.121],.85,.25),pad:surface([.235,.25,.28],.3,.38),
    back:surface([.142,.149,.172],.47,.39),
    led:new T.MeshBasicMaterial({color:0xfffbf6,side:T.DoubleSide}),
    felt:surface([.18,.02,.01],0,.79,'FELT'),floor:surface([.002,.002,.002],0,.79,'FLOOR'),
    trim:surface([.115,.118,.121],.85,.25,'TRIM')
  }
  const reflectionCamera=new T.PerspectiveCamera()
  reflectionCamera.layers.set(1)
  const planeCamera=new T.OrthographicCamera(-1,1,1,-1,0,2)
  const pass=new T.Scene()
  const probes=[],sources=[]
  const atlasMat=new T.ShaderMaterial({uniforms:{probes:{value:probes},gaps:{value:null}},
    vertexShader:'varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:shadowShader,depthTest:false,depthWrite:false})
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),atlasMat)
  quad.frustumCulled=false;pass.add(quad)
  function attach(rig){
    rig.root.updateMatrixWorld(true)
    for(const [id,mesh]of rig.objects){
      if(id>90)mesh.layers.enable(1)
      if(!mesh.geometry.attributes.visibilityAO&&mesh.material===materials.shell){
        mesh.geometry.setAttribute('visibilityAO',new T.BufferAttribute(new Uint8Array(mesh.geometry.attributes.position.count).fill(245),1,true))
      }
    }
    atlasMat.uniforms.gaps.value=gapsMap(rig)
    for(const offset of [0,71]){
      for(const [index,r] of [[123,.010],[133,.009],[143,.009],[153,.009],[165,.008],
        [119,.013],[129,.013],[139,.013],[149,.013],[161,.011],[113,.052],[110,.05],[108,.04],[106,.052]]){
        sources.push(rig.objects.get(index+offset))
        probes.push(new T.Vector4(0,0,0,r))
      }
    }
  }
  const v=new T.Vector3()
  function render(renderer,scene,camera,rig,high,reflect){
    rig.root.updateMatrixWorld(true)
    for(let i=0;i<sources.length;i++){
      v.setFromMatrixPosition(sources[i].matrixWorld)
      probes[i].set(v.x,v.y,v.z,probes[i].w)
    }
    renderer.setRenderTarget(field)
    renderer.render(pass,planeCamera)
    piano.mirrorWeight.value=reflect
    if(reflect){
      const rc=reflectionCamera
      rc.projectionMatrix.copy(camera.projectionMatrix)
      rc.position.copy(camera.position);rc.position.z=.196-rc.position.z
      v.set(0,0,-1).applyQuaternion(camera.quaternion);v.z*=-1
      rc.up.set(0,1,0).applyQuaternion(camera.quaternion);rc.up.z*=-1
      rc.lookAt(v.add(rc.position))
      rc.updateMatrixWorld()
      piano.reflectedVP.value.multiplyMatrices(rc.projectionMatrix,rc.matrixWorldInverse)
      rig.detail(false)
      renderer.setRenderTarget(mirror)
      renderer.setClearColor(0x000000,0)
      shared.mirrorPass.value=true
      renderer.render(scene,rc)
      shared.mirrorPass.value=false
      renderer.setClearColor(0x070707,1)
    }
    rig.detail(high)
    renderer.setRenderTarget(null)
    renderer.render(scene,camera)
  }
  return {materials,attach,render}
}
