export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const DT=1/240, HEAD=18.29, WIDTH=1.054;
export const rack=()=>Array.from({length:4},(_,r)=>Array.from({length:r+1},(_,i)=>({id:r*(r+1)/2+i,x:(i-r/2)*.3048,z:HEAD+r*.264,vx:0,vz:0,m:1.59,r:.060,down:false,tilt:0,dir:0}))).flat();
export class Sim{
 constructor(pins=rack(),opts={}){this.pins=pins.map(p=>({...p,vx:0,vz:0}));this.cfg={hook:.43,friction:.42,restitution:.42,topple:.36,...opts};this.t=0;this.hits=0;this.events=[];}
 throw({x=0,angle=0,power=.65,spin=0}){const v=4+5*clamp(power,0,1);this.ball={x:clamp(x,-.43,.43),z:.22,vx:Math.sin(angle)*v,vz:Math.cos(angle)*v,m:6.2,r:.108,spin:clamp(spin,-1,1),gutter:false,active:true};this.t=0;}
 step(dt=DT){let b=this.ball;if(!b)return;this.t+=dt;let c=this.cfg;
 if(b.active){if(!b.gutter){const late=clamp((b.z-7)/10,0,1);b.vx+=b.spin*c.hook*late*dt;b.vx*=1-dt*.045;b.vz*=1-dt*.028;if(Math.abs(b.x)>.53&&b.z<HEAD-.12){b.gutter=true;this.events.push({type:'gutter'});}}else{b.x=Math.sign(b.x)*.64;b.vx=0;}b.x+=b.vx*dt;b.z+=b.vz*dt;if(b.z>20.2)b.active=false;}
 for(const p of this.pins){if(p.down){p.x+=p.vx*dt;p.z+=p.vz*dt;let speed=Math.hypot(p.vx,p.vz),f=Math.max(0,1-c.friction*dt/(speed+.12));p.vx*=f;p.vz*=f;p.tilt=Math.min(1,p.tilt+dt*3.4);if(Math.abs(p.x)>.65){p.x=clamp(p.x,-.65,.65);p.vx*=-.25;}if(p.z>20.05){p.z=20.05;p.vz*=-.1;}}}
 const bodies=this.pins;for(let k=0;k<2;k++){if(b.active&&!b.gutter)for(const p of bodies)this.collide(b,p,true);for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++)if(bodies[i].down||bodies[j].down)this.collide(bodies[i],bodies[j],false);}
 }
 collide(a,b,ball){const ar=ball?a.r:(a.down?.095:a.r),br=b.down?.095:b.r;let dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz);if(d>=ar+br||d<1e-7)return;let nx=dx/d,nz=dz/d,rv=(b.vx-a.vx)*nx+(b.vz-a.vz)*nz;if(rv>=0)return;let impulse=-(1+this.cfg.restitution)*rv/(1/a.m+1/b.m);
 a.vx-=impulse*nx/a.m;a.vz-=impulse*nz/a.m;b.vx+=impulse*nx/b.m;b.vz+=impulse*nz/b.m;
 for(const [p,ix,iz] of [[b,nx,nz],...(ball?[]:[[a,-nx,-nz]])])if(!p.down&&Math.hypot(p.vx,p.vz)>this.cfg.topple){p.down=true;p.dir=Math.atan2(ix,iz);this.hits++;this.events.push({type:'pin',id:p.id,energy:impulse});}
 if(!b.down){b.vx=0;b.vz=0;}if(!ball&&!a.down){a.vx=0;a.vz=0;}
 let sep=(ar+br-d)*.65;b.x+=nx*sep*.6;b.z+=nz*sep*.6;a.x-=nx*sep*.4;a.z-=nz*sep*.4;
 }
 get done(){return this.ball&&(!this.ball.active&&this.t>4.1||this.t>8);}
}
export function frameDone(f,last){if(!last)return f[0]===10||f.length>=2;return f.length>=3||(f.length===2&&f[0]!==10&&f[0]+f[1]<10);}
export function resetRack(f,last){return last&&(f.length===1&&f[0]===10||f.length===2&&(f[0]!==10&&f[0]+f[1]===10||f[0]===10&&f[1]===10));}
export function scoring(frames,totalFrames=10){let sums=[],total=0,pending=false;for(let i=0;i<frames.length;i++){let f=frames[i],next=frames.slice(i+1).flat(),s=null;if(i===totalFrames-1){if(frameDone(f,true))s=f.reduce((a,b)=>a+b,0);}else if(f[0]===10){if(next.length>=2)s=10+next[0]+next[1];}else if(f.length>=2){if(f[0]+f[1]===10){if(next.length)s=10+next[0];}else s=f[0]+f[1];}if(s===null)pending=true;sums.push(pending?null:(total+=s));}return{total,sums};}
export function simulate(input,pins=rack(),opts={}){let s=new Sim(pins,opts);s.throw(input);while(!s.done)s.step();return s;}
