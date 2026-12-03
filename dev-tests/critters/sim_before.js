const G = require(process.env.CRIT || "C:/Users/D/Documents/New folder/RobertCalamari-ServerSide/games/duels/games/critters.js");
function mulberry(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const STRATS = process.argv[3] ? process.argv[3].split(",") : ["idle","farmer","breeder","random"];
function run(n, seed, strats, opts={}) {
  const rng = mulberry(seed); let now = 0; const q = [];
  const ctx = { rng, now: () => now, later: (ms, f) => q.push({ t: now + ms, f, o: q.length + Math.random() }) };
  const st = G.init({ rng, ctx, players: n });
  const stats = { buys: strats.map(()=>0), builds: strats.map(()=>0), dead: strats.map(()=>0), byItem: {}, half: null, deaths: {}, stolen: strats.map(()=>0), firstOut: null, waitTicks:0, pops: [] };
  let lastPhase = null, lastDay = -1;
  const near = (s, lo, hi, k) => { const h = st.homes[s]; for (let i=0;i<200;i++){ const a=rng()*6.283, r=lo+rng()*(hi-lo); const p={x:h.x+Math.cos(a)*r,y:h.y+Math.sin(a)*r}; const g={x:Math.floor(p.x)+0.5,y:Math.floor(p.y)+0.5}; if(!G.canPlace(st,g,k,s)) return p;} return null; };
  const act = () => {
    if (st.phase === "pick") { const left = Object.keys(G.SPECIES).filter(k=>!st.picks.includes(k)); const s = st.turn; const want = opts.species && opts.species[s]; G.move(st, s, {act:"pick", k: want && left.includes(want) ? want : left[Math.floor(rng()*left.length)]}, ctx); return true; }
    if (st.phase === "home") { const s = st.turn; for (let i=0;i<500;i++){ const p={x:2+rng()*26,y:2+rng()*14}; if(G.move(st,s,{act:"home",x:p.x,y:p.y},ctx).ok) return true;} return false; }
    if (st.phase === "build" && !(lastPhase==="build" && lastDay===st.day)) {
      lastPhase="build"; lastDay=st.day;
      if (st.day === 7 && !stats.half) stats.half = st.critters.reduce((a,c)=>(a[c.s]++,a), new Array(n).fill(0)).map((v,s)=> st.out[s]===null? v*1000+st.stash[s] : -1);
      for (let s=0;s<n;s++){ if (st.out[s]!==null) continue; stats.builds[s]++;
        const view = G.SHOP; const offers=["seed","wall","fire"].concat(st.offers[s]); let bought=0;
        const affordable = () => offers.filter(k=> st.coins[s] >= view[k].coins - (st.picks[s]==="beaver"&&(k==="wall"||k==="gate")?1:0) && st.stash[s] >= (view[k].food||0));
        if (!affordable().length) stats.dead[s]++;
        const tryBuy = (k) => { let p = null, p2=null; const pl=view[k].place; if (pl) { p = near(s, k==="wall"?1.6:2.3, k==="tunnel"?8:5, k); if(!p) return false; if (pl==="two"){ p2=near(s,4,9,k); if(!p2) return false;} } const r = G.move(st,s,{act:"buy",k,x:p&&p.x,y:p&&p.y,x2:p2&&p2.x,y2:p2&&p2.y},ctx); if (r.ok){ bought++; stats.byItem[k]=(stats.byItem[k]||0)+1; } return !!r.ok; };
        const strat = strats[s];
        for (let guard=0; guard<10; guard++) {
          const af = affordable(); if (!af.length) break; let k=null;
          if (strat==="idle") break;
          if (strat==="farmer") k = af.includes("seed") ? "seed" : af.includes("thorn")?"thorn":null;
          if (strat==="breeder") { if (st.fire[s]===0 && af.includes("fire")) k="fire"; else if (st.fire[s]>0 && af.includes("seed")) k="seed"; else k=null; }
          if (strat==="defender") k = af.includes("tower")?"tower": af.includes("spikes")?"spikes": af.includes("scarecrow")?"scarecrow": af.includes("seed")?"seed":null;
          if (strat==="random") k = af[Math.floor(rng()*af.length)];
          if (strat==="smart") { k = (st.day<=8 && af.includes("seed"))?"seed": (st.fire[s]===0&&af.includes("fire")&&st.stash[s]>6)?"fire": af.includes("nest")&&st.day>=7?"nest": af.includes("store")?"store": af.includes("seed")&&st.day<=9?"seed": null; }
          if (!k || !tryBuy(k)) break;
        }
        stats.buys[s]+=bought;
        G.move(st,s,{act:"ready"},ctx);
      }
      return true;
    }
    if (st.phase === "night" && !(lastPhase==="night" && lastDay===st.day)) { lastPhase="night"; lastDay=st.day; stats.pops.push(st.critters.reduce((a,c)=>(a[c.s]++,a), new Array(n).fill(0)));
      for (const s of Object.keys(st.night)) { const nt=st.night[s]; stats.stolen[s]+=nt.stole; for (const [k,v] of Object.entries(nt.lost)) stats.deaths[k]=(stats.deaths[k]||0)+v; }
      for (let s=0;s<n;s++) if (st.out[s]===null) G.move(st,s,{act:"ready"},ctx); if (st.phase==="night"){ for(let s=0;s<n;s++) G.move(st,s,{act:"ready"},ctx);} return true; }
    return false;
  };
  let simDayMs = 0;
  for (let guard=0; guard<200000 && st.phase!=="done"; guard++) {
    if (act()) continue;
    q.sort((a,b)=>a.t-b.t||a.o-b.o); const e=q.shift(); if(!e) break; if (st.phase==="day") simDayMs += e.t-now; now=e.t; e.f();
  }
  const res = G.result(st);
  return { res, st, stats, simDayMs };
}
module.exports = { run, STRATS };
if (require.main === module) {
  const n = +process.argv[2] || 4; const N = +process.argv[4] || 300;
  const wins = {}, plays = {}; let days=0, halfOk=0, halfN=0, early=0, dayMs=0; const buys={}, builds={}, dead={}; const items={}, deaths={}; const finalPop={}; let stolen=0, spread=0;
  for (let g=0; g<N; g++){
    const strats = Array.from({length:n},(_,i)=>STRATS[(i+g)%STRATS.length]);
    const {res, st, stats, simDayMs} = run(n, 1000+g*7, strats);
    days += st.day; dayMs += simDayMs; if (st.day<12) early++;
    strats.forEach((x,s)=>{ plays[x]=(plays[x]||0)+1; buys[x]=(buys[x]||0)+stats.buys[s]; builds[x]=(builds[x]||0)+stats.builds[s]; dead[x]=(dead[x]||0)+stats.dead[s]; finalPop[x]=(finalPop[x]||0)+st.critters.filter(c=>c.s===s).length; });
    if (res.winner!==null) wins[strats[res.winner]]=(wins[strats[res.winner]]||0)+1; else wins.tie=(wins.tie||0)+1;
    if (stats.half && res.winner!==null){ halfN++; const lead = stats.half.indexOf(Math.max(...stats.half)); if (lead===res.winner) halfOk++; }
    for (const [k,v] of Object.entries(stats.byItem)) items[k]=(items[k]||0)+v;
    for (const [k,v] of Object.entries(stats.deaths)) deaths[k]=(deaths[k]||0)+v;
    stolen += stats.stolen.reduce((a,b)=>a+b,0);
    const pops = st.critters.reduce((a,c)=>(a[c.s]++,a), new Array(n).fill(0)); spread += Math.max(...pops)-Math.min(...pops);
  }
  console.log("n",n,"games",N,"avgDays",(days/N).toFixed(2),"early end",early, "day phase sec/game",(dayMs/N/1000).toFixed(0));
  for (const x of Object.keys(plays)) console.log(x.padEnd(9),"win%",(100*(wins[x]||0)/plays[x]*1).toFixed(1),"(fair",(100/n).toFixed(1)+")","buys/build",(buys[x]/builds[x]).toFixed(2),"deadBuild%",(100*dead[x]/builds[x]).toFixed(0),"finalPop",(finalPop[x]/plays[x]).toFixed(1));
  console.log("ties",wins.tie||0,"half-leader wins",(100*halfOk/halfN).toFixed(0)+"%","avg spread",(spread/N).toFixed(1),"stolen/game",(stolen/N).toFixed(1));
  console.log("items",JSON.stringify(items)); console.log("deaths/game",JSON.stringify(Object.fromEntries(Object.entries(deaths).map(([k,v])=>[k,(v/N).toFixed(1)]))));
}
