import * as THREE from 'three';
import { TREES } from '../world/floraDefs.js';
import { makeImpostorMaterial } from './materials.js';

// The far trees: each kind of tree drawn once, from two sides, in leaf and bare, into a sheet of pictures; past about
// 120 m (world/florapool.js) a tree is one of those pictures on a quad that stands where the trunk does and turns to
// face you. Two triangles for a tree that had several hundred, and the same tree: its own limbs, its own crown. The pictures
// hold the colours alone; light, season, snow, wind and leaf-fall are worked out on the quad as on any other tree
// (materials.js makeImpostorMaterial).
const TW = 128, TH = 256, COLS = 8, BIG = 4;

export class Impostors {
  constructor(renderer, flora, leafAtlas) {
    const n = TREES.length * 2, rows = Math.ceil(n / COLS), W = COLS * TW, H = rows * TH;
    this.index = {}; const dims = [];
    TREES.forEach((t, i) => {
      this.index[t] = i;
      let r = 0, y1 = 0; for (const g of [flora.near[t], flora.bare0[t]]) if (g) { const p = g.attributes.position; for (let v = 0; v < p.count; v++) { r = Math.max(r, Math.abs(p.getX(v)), Math.abs(p.getZ(v))); y1 = Math.max(y1, p.getY(v)); } }
      dims.push(new THREE.Vector4(r * 1.03, -0.4, y1 * 1.01, 0));
    });
    const sheet = () => {
      const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 2 });
      return rt;
    };
    this.leafed = sheet(); this.bare = sheet();
    // (drawn once, and again when a lost graphics context has taken them)
    this.redraw = () => this.draw(renderer, flora, leafAtlas, dims, W, H);
    this.redraw();
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 1.2);
    this.mat = makeImpostorMaterial(this.leafed.texture, this.bare.texture, dims, new THREE.Vector2(COLS, rows), new THREE.Vector2(TW, TH));
  }
  // each picture is taken four times over size and brought down by the averages the GPU makes for its smaller
  // copies, so a spray or a twig finer than a texel still counts for what it covers; the colours are kept multiplied
  // by the coverage, so nothing of the empty sky round the tree bleeds in further down
  draw(renderer, flora, leafAtlas, dims, W, H) {
    const big = new THREE.WebGLRenderTarget(TW * BIG, TH * BIG, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const tree = new THREE.ShaderMaterial({
      uniforms: { map: { value: leafAtlas } }, side: THREE.DoubleSide, vertexColors: true,
      vertexShader: 'varying vec2 vU; varying vec3 vC; void main(){ vU = uv; vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D map; varying vec2 vU; varying vec3 vC; void main(){
        if (vC.r > 0.93 && abs(vC.g - 0.5) < 0.06) discard; // (blossom: in flower for a fortnight; not in the picture)
        vec4 t = texture2D(map, vU); if (t.a < 0.5) discard; gl_FragColor = vec4(vC * t.rgb, 1.0); }`,
    });
    const down = new THREE.ShaderMaterial({ uniforms: { t: { value: big.texture } }, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `uniform sampler2D t; varying vec2 vU; void main(){ gl_FragColor = textureLod(t, vU, ${Math.log2(BIG).toFixed(1)}); }` });
    const s = new THREE.Scene(), q = new THREE.Scene(), m = new THREE.Mesh(flora.near[TREES[0]], tree), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    m.frustumCulled = false; s.add(m); const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), down); quad.frustumCulled = false; q.add(quad);
    const was = renderer.getRenderTarget(), col = renderer.getClearColor(new THREE.Color()), al = renderer.getClearAlpha(), ac = renderer.autoClear, sh = renderer.shadowMap.needsUpdate;
    renderer.setClearColor(0, 0); renderer.autoClear = true;
    for (const rt of [this.leafed, this.bare]) { renderer.setRenderTarget(rt); renderer.clear(); }
    const pad = 3; // (texels kept clear round each picture, for the smaller copies)
    TREES.forEach((t, i) => {
      for (const [rt, geo] of [[this.leafed, flora.near[t]], [this.bare, flora.bare0[t] || flora.near[t]]]) for (let v = 0; v < 2; v++) {
        const D = dims[i], k = i * 2 + v, px = D.x * TW / (TW - 2 * pad), h = D.z - D.y, py = h * pad / (TH - 2 * pad);
        cam.left = -px; cam.right = px; cam.bottom = D.y - py; cam.top = D.z + py; cam.updateProjectionMatrix();
        m.geometry = geo; m.rotation.y = v * Math.PI / 2; cam.position.set(0, 0, 50); cam.updateMatrixWorld();
        renderer.setRenderTarget(big); renderer.render(s, cam);
        rt.viewport.set((k % COLS) * TW, Math.floor(k / COLS) * TH, TW, TH); rt.scissor.copy(rt.viewport); rt.scissorTest = true;
        renderer.autoClear = false; renderer.setRenderTarget(rt); renderer.render(q, cam); renderer.autoClear = true;
      }
    });
    for (const rt of [this.leafed, this.bare]) { rt.viewport.set(0, 0, W, H); rt.scissorTest = false; }
    renderer.setRenderTarget(was); renderer.setClearColor(col, al); renderer.autoClear = ac; renderer.shadowMap.needsUpdate = sh;
    big.dispose(); tree.dispose(); down.dispose(); quad.geometry.dispose();
  }
}
