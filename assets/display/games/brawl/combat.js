export const MOVES={punchA:{clip:'Unarmed_Melee_Attack_Punch_A',duration:.78,active:[.29,.66],damage:10,limb:'hand',lunge:.25,stepEnd:.33,reach:1.34},punchB:{clip:'Unarmed_Melee_Attack_Punch_B',duration:.86,active:[.24,.57],damage:12,limb:'hand',lunge:.37,stepEnd:.31,reach:1.42},kick:{clip:'Unarmed_Melee_Attack_Kick',duration:.72,active:[.30,.72],damage:17,limb:'foot',lunge:.62,stepEnd:.43,reach:1.60}};
export const CLIPS={idle:'Unarmed_Idle',advance:'Walking_A',retreat:'Walking_Backwards',guard:'Blocking',blockHit:'Block_Hit',dodge:'Dodge_Backward',hit:'Hit_A',ko:'Death_A',victory:'Cheer'};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));export const fresh=(i)=>({i,x:i?1.10:-1.10,face:i?-1:1,hp:100,state:'idle',t:0,duration:0,hit:false,held:{},combo:0});
export const MIN_GAP=1.08;
const smooth=u=>{u=clamp(u,0,1);return u*u*(3-2*u);};
export class Combat{
 constructor(){this.wins=[0,0];this.round=1;this.resetRound();}
 resetRound(){this.fighters=[fresh(0),fresh(1)];this.remaining=60;this.phase='countdown';this.count=2;this.winner=null;this.events=[];}
 restart(){this.wins=[0,0];this.round=1;this.resetRound();}
 state(p,state,duration=0){if(p.state===state&&duration===0)return;p.state=state;p.t=0;p.duration=duration;p.hit=false;this.events.push({type:'state',i:p.i,state});}
 tick(dt,commands,pose,contact){this.events=[];if(this.phase==='countdown'){this.count-=dt;if(this.count<=0)this.phase='fight';pose(this.fighters,dt);return;}
 if(this.phase==='over'||this.phase==='match'){this.count-=dt;pose(this.fighters,dt);if(this.phase==='over'&&this.count<=0){if(Math.max(...this.wins)>=2)this.phase='match';else{this.round++;this.resetRound();}}return;}
 this.remaining=Math.max(0,this.remaining-dt);
 for(const p of this.fighters){const c=commands[p.i]||{},o=this.fighters[1-p.i];p.face=o.x>p.x?1:-1;const edge=k=>!!c[k]&&!p.held[k];p.t+=dt;
 if(p.duration>0&&p.t>=p.duration){this.state(p,'idle');}
 if(p.duration===0){const atk=['punchA','punchB','kick'].find(edge);if(atk)this.state(p,atk,MOVES[atk].duration);else if(edge('dodge'))this.state(p,'dodge',.43);else if(c.guard)this.state(p,'guard');else{let dir=(c.right?1:0)-(c.left?1:0);if(dir){const toward=dir*p.face>0;this.state(p,toward?'advance':'retreat');p.x+=dir*dt*(toward?1.9:1.45);}else this.state(p,'idle');}}
 if(p.state==='dodge')p.x-=p.face*dt*1.48;
 p.x=clamp(p.x,-2.65,2.65);p.held={...c};}
 const [l,r]=this.fighters;const gap=MIN_GAP;if(r.x-l.x<gap){let m=clamp((l.x+r.x)/2,-2.65+gap/2,2.65-gap/2);l.x=m-gap/2;r.x=m+gap/2;}
 // Attack approach is a physical, eased step, not a hitbox teleport or automatic target lock.
 // Apply only the unused room between fighters; simultaneous lunges share it.
 const advance=this.fighters.map(p=>{const m=MOVES[p.state];if(!m||p.t<=0)return 0;
   const u=p.t/(p.duration*m.stepEnd),prev=Math.max(0,p.t-dt)/(p.duration*m.stepEnd);
   return m.lunge*(smooth(u)-smooth(prev));});
 const room=Math.max(0,r.x-l.x-gap),total=advance[0]+advance[1],factor=total>0?Math.min(1,room/total):0;
 l.x+=advance[0]*factor;r.x-=advance[1]*factor;
 pose(this.fighters,dt);const hits=[];
 for(const p of this.fighters){const m=MOVES[p.state],o=this.fighters[1-p.i];if(!m||p.hit||o.state==='dodge')continue;let u=p.t/p.duration;if(u>=m.active[0]&&u<=m.active[1]&&contact(p,o,m)){p.hit=true;hits.push([p,o,m,o.state==='guard'||o.state==='blockHit']);}}
 for(const [p,o,m,block] of hits){const damage=block?Math.max(1,Math.round(m.damage*.2)):m.damage;o.hp=Math.max(0,o.hp-damage);o.x=clamp(o.x+p.face*(block?.055:.22),-2.65,2.65);this.state(o,block?'blockHit':'hit',block?.32:.44);this.events.push({type:'impact',i:o.i,blocked:block,damage,move:Object.keys(MOVES).find(k=>MOVES[k]===m)});}
 if(l.hp<=0||r.hp<=0||this.remaining<=0){this.winner=l.hp===r.hp?null:l.hp>r.hp?0:1;if(this.winner!==null){this.wins[this.winner]++;let loser=this.fighters[1-this.winner];this.state(loser,loser.hp===0?'ko':'idle',loser.hp===0?1:0);this.state(this.fighters[this.winner],'victory',1.5);}this.phase='over';this.count=3;}
 }
}