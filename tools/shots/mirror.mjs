// Water as a mirror: the big river at a low angle by day and at dusk, and a pond.
const river = `const W=WG.W(); let b=null; for(const r of W.rivers) for(let i=20;i<r.length-20;i+=5){const p=r[i]; if(p.w>MINW&&p.w<MAXW&&Math.abs(p.x)<1600&&Math.abs(p.z)<1600&&(!b||Math.abs(p.curv)<Math.abs(b.p.curv))) b={p,r,i};} const {p,r,i}=b,a=r[i-4],c=r[i+4],l=Math.hypot(c.x-a.x,c.z-a.z),nx=-(c.z-a.z)/l,nz=(c.x-a.x)/l; const x=p.x+nx*BACK-(c.x-a.x)/l*ALONG,z=p.z+nz*BACK-(c.z-a.z)/l*ALONG;`;
const riv = (minw, maxw, back, along, h) => river.replace('MINW', minw).replace('MAXW', maxw).replace(/BACK/g, back).replace(/ALONG/g, along) + `return {x,y:(p.y??WG.groundAt(p.x,p.z))+${h},z,lx:p.x+(c.x-a.x)/l*40,ly:(p.y??WG.groundAt(p.x,p.z)),lz:p.z+(c.z-a.z)/l*40};`;
export default [
  { name: 'mirror_river_noon', cam: riv(20, 80, 0, 10, 1.5), time: 0.45 },
  { name: 'mirror_river_dusk', cam: riv(20, 80, 0, 10, 1.5), time: 0.76 },
  { name: 'mirror_river_across', cam: riv(20, 80, 14, 0, 1.8).replace('lx:p.x+(c.x-a.x)/l*40', 'lx:p.x-nx*40').replace('lz:p.z+(c.z-a.z)/l*40', 'lz:p.z-nz*40'), time: 0.4 },
  { name: 'mirror_autumn', cam: riv(20, 80, 0, 10, 1.5), season: 'autumn', time: 0.35 },
];
