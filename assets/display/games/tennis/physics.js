export const G=9.81;
export const STEP=1/120;
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function launchVelocity(from,to,t,g=G){return {x:(to.x-from.x)/t,y:(to.y-from.y+.5*g*t*t)/t,z:(to.z-from.z)/t}}
export function predict(p,v,t,r,g=G){
 let q={x:p.x,y:p.y,z:p.z},w={x:v.x,y:v.y,z:v.z};
 let left=t,bounces=0;
 while(left>1e-8){const dt=Math.min(STEP,left);q.x+=w.x*dt;q.y+=w.y*dt-.5*g*dt*dt;q.z+=w.z*dt;w.y-=g*dt;if(q.y<r&&w.y<0){bounces++;q.y=r;w.y=-w.y*.76;w.x*=.91;w.z*=.91}left-=dt}
 return {...q,bounces};
}
// Continuous segment against a slab surrounding the string face, then ellipse.
export function sweptString(a,b,r,halfWidth=.35,halfHeight=.42){
 const y=-.021,cz=.652,thickness=.012+r,dy=b.y-a.y;
 let lo=0,hi=1;
 if(Math.abs(dy)<1e-9){if(Math.abs(a.y-y)>thickness)return null}
 else{const t1=(y-thickness-a.y)/dy,t2=(y+thickness-a.y)/dy;lo=Math.max(0,Math.min(t1,t2));hi=Math.min(1,Math.max(t1,t2));if(lo>hi)return null}
 const wx=halfWidth+r*.35,hz=halfHeight+r*.35;
 const x=a.x/wx,z=(a.z-cz)/hz,dx=(b.x-a.x)/wx,dz=(b.z-a.z)/hz;
 const A=dx*dx+dz*dz,B=2*(x*dx+z*dz),C=x*x+z*z-1;
 if(A<1e-12)return C<=0?lo:null;
 const disc=B*B-4*A*C;if(disc<0)return null;
 const t0=(-B-Math.sqrt(disc))/(2*A),t1=(-B+Math.sqrt(disc))/(2*A);
 const enter=Math.max(lo,t0),exit=Math.min(hi,t1);
 return enter<=exit?enter:null;
}
export function gesturePower(rate,accel,sensitivity=1){return clamp((rate/180+accel/12)*.5*sensitivity,.15,1)}
