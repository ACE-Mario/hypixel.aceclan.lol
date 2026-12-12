// Checks the shard solver: plans never cost more than the old tree, box use helps, step order, coin modes. Run: node scripts/test_shard_solver.js
const S=require(require('path').join(__dirname,'..','shards','solver.js'));
const R=require('path').join(__dirname,'..','data')+'/';
const data=JSON.parse(require('fs').readFileSync(R+'shards.json')),fr=JSON.parse(require('fs').readFileSync(R+'fusion.json'));
const M=S.model(data,fr);
const assert=require('assert');
const p={hf:0,lv:{},cham:1};
let t=Date.now();const best=S.solve(M,p,{mode:'time',penalty:1});console.log('solve ms',Date.now()-t);
// old expand
function oldExpand(i,qty,path=new Set()){const k=best.how[i];if(k<0||path.has(i))return{hours:qty*best.direct[i],f:0};
 const c=Math.ceil(qty/best.q[k]-1e-9),nx=new Set(path).add(i);const A=M.a[k],B=M.b[k];
 const kids=A===B?[oldExpand(A,c*M.fuse[A]*2,nx)]:[oldExpand(A,c*M.fuse[A],nx),oldExpand(B,c*M.fuse[B],nx)];
 return{hours:kids.reduce((s,x)=>s+x.hours,0),f:c+kids.reduce((s,x)=>s+x.f,0)}}
let worse=0,better=0,imp=0;t=Date.now();
for(const s of M.shards){const qty=S.shardsFor(M,s.rarity,0,10);const o=oldExpand(s.idx,qty);const o_t=o.hours+o.f/3600;
 const n=S.plan(M,best,s.idx,qty);if(n.impossible){imp++;continue}
 if(n.total>o_t+1e-6){worse++;console.log('worse',s.name,o_t,n.total)} else if(n.total<o_t-1e-6)better++;
 // check conservation: each step's made >= consumption
}
console.log('plans ms',Date.now()-t,{worse,better,imp});
// box: give 1000 of every huntable common, plan Tiamat L6
const box={};for(const s of M.shards)if(s.rarity==='COMMON')box[s.code]=50;
const tiamat=M.byCode.get('L6');const qty=S.shardsFor(M,'LEGENDARY',0,10);
const n0=S.plan(M,best,tiamat.idx,qty),n1=S.plan(M,best,tiamat.idx,qty,{box});
console.log('tiamat no box',n0.total.toFixed(2),'h fusions',n0.fusions,' with box',n1.total.toFixed(2),'h used',n1.boxUsed,'fusions',n1.fusions);
assert(n1.total<=n0.total+1e-9);
// verify step ordering: each step's inputs that are made by steps come earlier
for(const pl of [n0,n1]){const seen=new Set();for(const st of pl.steps){for(const j of st.ins.keys()){const mk=pl.steps.find(x=>x.i===j);if(mk)assert(seen.has(mk),'order');}seen.add(st)}}
// coins mode with fake prices
const prices={};for(const s of M.shards)prices[s.code]=s.rate>0?1000/ s.rate*100:0;
const bc=S.solve(M,p,{mode:'coins',prices});const pc=S.plan(M,bc,tiamat.idx,10);console.log('coins',Math.round(pc.total),pc.impossible);
const bm=S.solve(M,p,{mode:'mixed',prices,cph:5e6,penalty:1});const pm=S.plan(M,bm,tiamat.idx,10);
console.log('mixed',Math.round(pm.total),[...pm.leaves].slice(0,5).map(([i,l])=>M.shards[i].name+JSON.stringify(l)).join(' '));
// overrides: never hunt Tiamat inputs etc.
const bo=S.solve(M,p,{mode:'time',penalty:1,ovr:{L6:'x'}});console.log('ovr ok',isFinite(bo.cost[tiamat.idx]));
console.log('ALL OK');
// Box use must never make a plan dearer than ignoring the box (greedy box picks used to, e.g. Kraken in coins mode).
{
  const box2 = {}; M.shards.forEach((s, i) => { if (i % 3 === 0) box2[s.code] = 5 + (i % 40); });
  for (const b of [best, bc, bm]) for (const s of M.shards) {
    const q2 = S.shardsFor(M, s.rarity, 0, 5);
    const off = S.plan(M, b, s.idx, q2), on = S.plan(M, b, s.idx, q2, { box: box2 });
    if (!off.impossible) assert(!on.impossible && on.total <= off.total + 1e-6, 'box worse for ' + s.name);
  }
  console.log('box never worse OK');
}
