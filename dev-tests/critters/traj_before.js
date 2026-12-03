const { run } = require("./sim_before.js");
const G = require(process.env.CRIT || "C:/Users/D/Documents/New folder/RobertCalamari-ServerSide/games/duels/games/critters.js");
const n = +process.argv[2]||4, N=300, strat=process.argv[3]||"smart";
const avg=[], mx=[], cnt=[]; const sp={}, spw={}; let outs=0, outDay=0, halfOk=0, halfN=0, comeback=0;
for (let g=0; g<N; g++){ const {res,st,stats}=run(n,5000+g*13,Array(n).fill(strat));
  stats.pops.forEach((p,d)=>{ avg[d]=(avg[d]||0)+p.reduce((a,b)=>a+b,0)/n; mx[d]=(mx[d]||0)+Math.max(...p); cnt[d]=(cnt[d]||0)+1; });
  st.picks.forEach((k,s)=>{ sp[k]=(sp[k]||0)+1; if(res.winner===s) spw[k]=(spw[k]||0)+1; });
  st.out.forEach(o=>{ if(o!==null){outs++; outDay+=o;} });
  if (stats.half && res.winner!==null){ halfN++; const lead=stats.half.indexOf(Math.max(...stats.half)); if(lead===res.winner) halfOk++; }
}
console.log(strat,"n",n,"avg pop by night:",avg.map((v,d)=>(v/cnt[d]).toFixed(1)).join(" "));
console.log("leader pop by night:",mx.map((v,d)=>(v/cnt[d]).toFixed(1)).join(" "));
console.log("eliminations/game",(outs/N).toFixed(2),"avg day out",(outDay/Math.max(1,outs)).toFixed(1),"half-leader wins",(100*halfOk/halfN).toFixed(0)+"%");
console.log("species win% (fair "+(100/n).toFixed(0)+"):",Object.keys(sp).sort((a,b)=>(spw[b]||0)/sp[b]-(spw[a]||0)/sp[a]).map(k=>k+" "+(100*(spw[k]||0)/sp[k]).toFixed(0)).join(", "));
