// A look at the whole game: the woods, the water, the open, the sky, in several lights and seasons.
const river = `const W=WG.W(); let b=null; for(const r of W.rivers) for(let i=20;i<r.length-20;i+=5){const p=r[i]; if(p.w>MINW&&p.w<MAXW&&Math.abs(p.x)<1600&&Math.abs(p.z)<1600&&(!b||Math.abs(p.curv)>Math.abs(b.p.curv))) b={p,r,i};} const {p,r,i}=b,a=r[i-4],c=r[i+4],l=Math.hypot(c.x-a.x,c.z-a.z),nx=-(c.z-a.z)/l,nz=(c.x-a.x)/l; const x=p.x+nx*(p.w+BACK)+ (c.x-a.x)/l*ALONG,z=p.z+nz*(p.w+BACK)+(c.z-a.z)/l*ALONG;`;
const riv = (minw, maxw, back, along, h) => river.replace('MINW', minw).replace('MAXW', maxw).replace(/BACK/g, back).replace(/ALONG/g, along) + `return {x,y:WG.groundAt(x,z)+${h},z,lx:p.x-(c.x-a.x)/l*12,ly:p.y??WG.groundAt(p.x,p.z),lz:p.z-(c.z-a.z)/l*12};`;
const site = (kind, dx, dz, h, i = 0) => `const s=WG.W().sites.filter(s=>/${kind}/.test(s.kind))[${i}]; const x=s.x+(${dx}),z=s.z+(${dz}); return {x,y:WG.groundAt(x,z)+${h},z,lx:s.x,ly:WG.groundAt(s.x,s.z)+1.5,lz:s.z};`;
const high = `const W=WG.W(); const s=W.sites.find(s=>/overlook|lookout/.test(s.kind)); const t=WG.site('town'); const x=s.x,z=s.z; return {x,y:WG.groundAt(x,z)+HH,z,lx:t.x,ly:WG.groundAt(t.x,t.z),lz:t.z};`;
export default [
  { name: 'woods_noon' },
  { name: 'woods_dawn', time: 0.27 },
  { name: 'creek_noon', cam: riv(2, 6, 3, 10, 1.7) },
  { name: 'creek_dusk', cam: riv(2, 6, 3, 10, 1.7), time: 0.72 },
  { name: 'river_noon', cam: riv(14, 60, 4, 30, 2.2) },
  { name: 'vista_noon', cam: high.replace('HH', 14) },
  { name: 'vista_dawn_fog', cam: high.replace('HH', 14), time: 0.27, w: 'fog' },
  { name: 'vista_dusk', cam: high.replace('HH', 14), time: 0.74 },
  { name: 'aerial', cam: high.replace('HH', 140) },
  { name: 'homestead', cam: site('homestead', 26, 22, 1.8) },
  { name: 'meadow', cam: `const W=WG.W(); const s=W.sites.find(s=>/meadow|beaver|sods|bald/.test(s.kind))||W.sites[3]; const x=s.x+30,z=s.z+20; return {x,y:WG.groundAt(x,z)+1.7,z,lx:s.x,ly:WG.groundAt(s.x,s.z)+1,lz:s.z};` },
  { name: 'night_moon', time: 0.95, cam: site('homestead', 26, 22, 1.8) },
  { name: 'storm', w: 'storm', cam: site('homestead', 26, 22, 1.8) },
  { name: 'autumn_vista', season: 'autumn', cam: high.replace('HH', 14) },
  { name: 'autumn_woods', season: 'autumn' },
  { name: 'winter_woods', season: 'winter' },
  { name: 'winter_creek', season: 'winter', cam: riv(2, 6, 3, 10, 1.7) },
  { name: 'spring_woods', season: 'spring' },
];
