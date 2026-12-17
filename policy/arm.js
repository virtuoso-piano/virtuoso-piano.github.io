// The station's three damped Jacobian iterations and soft joint / stand margins.
// MJ kinematics runs on a separate data instance so IK never overwrites the plant.
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
const buf=n=>new Float64Array(n)
function solve(A){
  // SPD 6 x 6 system with two right-hand sides: tracking and null projection.
  for(let j=0;j<6;j++){
    const r=8*j
    const inv=1/A[r+j]
    for(let k=j;k<8;k++)A[r+k]*=inv
    for(let i=0;i<48;i+=8)if(i!==r){
      const f=A[i+j]
      for(let k=j;k<8;k++)A[i+k]-=f*A[r+k]
    }
  }
}
export function makeArm(M,model,m){
  const aux=new M.MjData(model)
  const a=m.arm,ids=a.qadr,ik=buf(14),hist=buf(70)
  const J=buf(42),A=buf(48),g=buf(7),w=buf(9),margin=buf(9),sg=buf(14)
  const ys=buf(14),dy=buf(14),acc=buf(14),ma=buf(14),addr=ids.map(i=>model.dof_Madr[i])
  const rot=a.r_des.map(x=>x.flat()),palm=[m.statics[0][0],m.statics[4][0]]
  const q=aux.qpos,axes=aux.xaxis,anchors=aux.xanchor,xyz=aux.xpos,mat=aux.xmat
  const origin=m.wrist_home.flat(),off=a.off.flat()
  function reset(){
    ik.set(m.ik)
    for(let k=0;k<5;k++)hist.set(ik,14*k)
  }
  function command(wrist){
    for(let it=0;it<3;it++){
      for(let j=0;j<14;j++)q[ids[j]]=ik[j]
      M.mj_kinematics(model,aux)
      for(let h=0;h<2;h++){
        const base=7*h,b=palm[h],desired=rot[h],r=9*b,p=3*b
        for(let i=0;i<3;i++){
          const j=3*((i+1)%3),k=3*((i+2)%3)
          let u=0
          for(let n=0;n<3;n++)u+=mat[r+j+n]*desired[k+n]-mat[r+k+n]*desired[j+n]
          A[8*i+6]=origin[3*h+i]+wrist[3*h+i]+off[3*h+i]-xyz[p+i]
          A[8*(i+3)+6]=.075*u
        }
        const e4=3*ids[base+3],e6=3*ids[base+5]
        for(let j=0;j<7;j++){
          const id=base+j,k=3*ids[id],x=axes[k],y=axes[k+1],z=axes[k+2]
          const dx=xyz[p]-anchors[k],dy=xyz[p+1]-anchors[k+1],dz=xyz[p+2]-anchors[k+2]
          J[j]=y*dz-z*dy;J[7+j]=z*dx-x*dz;J[14+j]=x*dy-y*dx
          J[21+j]=.15*x;J[28+j]=.15*y;J[35+j]=.15*z
          const lo=ik[id]-a.lo[id],hi=a.hi[id]-ik[id]
          margin[j]=Math.min(lo,hi);g[j]=lo<hi?1:-1
          const dx4=j<3?y*(anchors[e4+2]-anchors[k+2])-z*(anchors[e4+1]-anchors[k+1]):0
          const dy4=j<3?z*(anchors[e4]-anchors[k])-x*(anchors[e4+2]-anchors[k+2]):0
          const dx6=j<5?y*(anchors[e6+2]-anchors[k+2])-z*(anchors[e6+1]-anchors[k+1]):0
          const dy6=j<5?z*(anchors[e6]-anchors[k])-x*(anchors[e6+2]-anchors[k+2]):0
          for(let n=0;n<2;n++){
            const px=(n?.5*(anchors[e4]+anchors[e6]):anchors[e4])-a.stand_xy[0]
            const py=(n?.5*(anchors[e4+1]+anchors[e6+1]):anchors[e4+1])-a.stand_xy[1]
            const rho=Math.max(1e-6,Math.sqrt(px*px+py*py))
            margin[7+n]=6*(rho-.14)
            sg[7*n+j]=6*((n?.5*(dx4+dx6):dx4)*px+(n?.5*(dy4+dy6):dy4)*py)/rho
          }
        }
        let total=0
        for(let i=0;i<9;i++)total+=(w[i]=Math.exp(-10*margin[i]))
        for(let j=0;j<7;j++)g[j]=(g[j]*w[j]+w[7]*sg[j]+w[8]*sg[j+7])/total
        for(let i=0;i<6;i++){
          for(let j=0;j<6;j++){
            let u=i===j?.0001:0
            for(let k=0;k<7;k++)u+=J[7*i+k]*J[7*j+k]
            A[8*i+j]=u
          }
          let v=0
          for(let k=0;k<7;k++)v+=J[i*7+k]*g[k]
          A[8*i+7]=v
        }
        solve(A)
        for(let j=0;j<7;j++){
          let u=0,v=g[j]
          for(let i=0;i<6;i++){u+=J[i*7+j]*A[8*i+6];v-=J[i*7+j]*A[8*i+7]}
          const k=base+j
          ik[k]=clamp(ik[k]+clamp(u,-.2,.2)+clamp(.02*v,-.004,.004),a.lo[k],a.hi[k])
        }
      }
    }
    hist.copyWithin(0,14)
    for(let j=0;j<14;j++){
      const step=a.v_max[j]*.02,last=hist[42+j]
      hist[56+j]=clamp(clamp(ik[j],m.clo[j],m.chi[j]),last-step,last+step)
    }
  }
  function drive(sub,qpos,qvel,force,mass){
    const x=(sub+9)%10*.1,l=sub?14:0,x2=x*x,x3=x2*x,y=1-x
    ma.fill(0)
    for(let j=0;j<14;j++){
      const i=l+j,c=hist[i],d=hist[i+14],e=hist[i+28],f=hist[i+42]
      ys[j]=(y*y*y*c+(3*x3-6*x2+4)*d+(-3*x3+3*x2+3*x+1)*e+x3*f)/6
      dy[j]=(-y*y*c+(3*x2-4*x)*d+(-3*x2+2*x+1)*e+x2*f)/.04
      acc[j]=(y*c+(3*x-2)*d+(1-3*x)*e+x*f)*2500
      // qM stores the diagonal and then the chain of ancestors, parent first.
      let k=addr[j]
      ma[j]+=mass[k++]*acc[j]
      for(let i=j-1;i>=j-j%7;i--){
        ma[i]+=mass[k]*acc[j];ma[j]+=mass[k++]*acc[i]
      }
    }
    for(let j=0;j<14;j++){
      const i=ids[j],v=qvel[i]
      const ff=a.ff_s[j]*(ma[j]-a.d_arm[j]*acc[j])+a.ff_c[j]*Math.tanh(dy[j]/.02)
      force[i]=clamp(a.K[j]*(ys[j]-qpos[i])+a.D[j]*(dy[j]-v)+ff,-a.tau_max[j],a.tau_max[j])+a.D[j]*v
    }
  }
  return {reset,command,drive,ik}
}
