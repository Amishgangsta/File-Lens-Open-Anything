// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// File Lens is distributed under the MIT License, permitting use,
// modification, redistribution, and commercial application, subject to
// preservation of the original copyright and license notices; attribution
// to File Lens by Randy Vickers is encouraged.
// See the LICENSE file.
// ============================================================
/**
 * The 3D workshop: a projector table in a dark glass room over a city at night. One hologram per plate, drawn from
 * the data in model.ts. The app's own panels sit around it as ordinary HTML (see Workshop.tsx); this file only draws.
 */
import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { tr } from '../locales/ui';
import { STUFF, type Glyph, type HoloCell, type HoloData, type HoloPart, type Stuff } from './model';

const TAU = Math.PI * 2, TOP = -3.15, FLOOR = -7;
const ICE = '#7fdcff', GOLD = '#ffc45c', WHITE = '#eaf8ff', RED = '#ff4a30', MINT = '#58e6c0', GREY = '#5d7885';
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** Repeatable scatter for decoration (city windows, engraving), never for data. */
const rnd = (i: number, j = 0) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };

type Label = { el: HTMLElement; at: T.Vector3; on: boolean; k: number; w: number; max?: number };
type Pick = T.Mesh & { userData: { click?: () => void; hover?: (on: boolean) => void; move?: (p: T.Vector3) => void } };
type Uniforms = { rev: { value: number }; fade: { value: number } };
type Station = Uniforms & {
  id: string; body: T.Group; data: HoloData | null; labels: Label[]; picks: Pick[]; tick: (t: number) => void; k: number; zoom: number; z: number;
  yaw: number; tilt: number; vy: number; yaw0: number; tilt0: number; limit: number; y: number; spot: T.Vector3; dispose: (() => void)[];
  pull?: (id: string | null) => void; apart?: (v: number) => void;
};
export type SceneEvents = { pick: (plate: string, id: string | null) => void; choose: (plate: string) => void; lens: (plate: string, cell: number) => void; empty: (plate: string) => void; lost: () => void };
type Disc = T.Group & { hit: Pick; r: number; fadeTo: (o: number, glow?: number) => void };

const VS = `varying vec2 vU;varying vec3 vW,vN,vC;void main(){vU=uv;vC=vec3(1.);vec4 p=vec4(position,1.);vec3 n=normal;
#ifdef USE_INSTANCING
p=instanceMatrix*p;
#endif
#ifdef USE_INSTANCING_COLOR
vC=instanceColor;
#endif
vec4 w=modelMatrix*p;vW=w.xyz;vN=mat3(modelMatrix)*n;gl_Position=projectionMatrix*viewMatrix*w;}`;
const FS = `uniform vec3 uC;uniform float uO,uF,uM,uT,uR,uK,uG,uB;uniform sampler2D uMap;varying vec2 vU;varying vec3 vW,vN,vC;void main(){float d=uR-vW.y;if(d<0.)discard;vec3 c=uC*vC;float a=uO*uK;
if(uF>0.){float f=pow(1.-abs(dot(normalize(vN),normalize(cameraPosition-vW))),1.7);a*=mix(1.,.16+f*1.25,uF);}
if(uM>1.5){vec4 t=texture2D(uMap,vU);c=t.rgb*uC;a*=t.a;}else if(uM>.5)a*=texture2D(uMap,vU).a;
c*=uG*(.93+.07*sin(vW.y*46.-uT*2.4));if(uB>.5){vec3 n=normalize(vN);c*=n.y>.5?1.15:.34+.3*abs(n.x);}c+=vec3(.5,.9,1.)*smoothstep(.22,0.,d)*(uB>.5?.4:1.4);gl_FragColor=vec4(c,a);}`;

export class WorkshopScene {
  private gl: T.WebGLRenderer; private composer: EffectComposer; private bloom: UnrealBloomPass; private smooth = new ShaderPass(FXAAShader); private scene = new T.Scene(); private cam = new T.PerspectiveCamera(40, 1, 0.1, 400);
  private room = new T.Group(); private table = new T.Group(); private etched!: T.Mesh; private beam!: T.Mesh; private core = new T.Group(); private coreRing = new T.Group(); private coreFade = { value: 0 };
  private arms: (() => void)[] = []; private aim = new T.Vector3(0, 0.5, 0); private stations = new Map<string, Station>(); private order: string[] = [];
  private time = 0; private last = 0; private busyUntil = 0; private raf = 0; private damp = 0.12; private T0 = { value: 0 }; private wide = 1; private theta = 0; private turn = 0;
  private active = ''; private all = false; private covered = false; private free = { x: 0, w: 1 }; private mx = 0; private my = 0; private pr: number; private top: number; private good = 0; private need = 3; private slow = 0; private count = 0;
  private drag: { x: number; y: number; lx: number; ly: number; moved: boolean } | null = null; private hov: Pick | null = null; private ray = new T.Raycaster(); private trash: { dispose: () => void }[] = []; private off: (() => void)[] = []; private still: boolean; private dead = false; private resting = false;
  private w = 1; private h = 1;

  constructor(private host: HTMLElement, private labelHost: HTMLElement, private on: SceneEvents) {
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches; this.top = Math.min(Math.max(devicePixelRatio, 1.3), 1.6); this.pr = 1;
    this.gl = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.gl.toneMapping = T.ACESFilmicToneMapping; this.gl.toneMappingExposure = 1.1; host.append(this.gl.domElement);
    this.gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!this.dead) this.on.lost(); });
    this.scene.background = new T.Color('#04090c');
    const pm = new T.PMREMGenerator(this.gl); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.22; pm.dispose();
    const glow = new T.PointLight('#9fe6ff', 90, 26, 1.7); glow.position.set(0, 0.5, 1); const rim = new T.DirectionalLight('#d8f3ff', 1.3); rim.position.set(-8, 10, -6); this.scene.add(glow, rim);
    this.composer = new EffectComposer(this.gl, new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType }));
    this.bloom = new UnrealBloomPass(new T.Vector2(4, 4), 0.42, 0.55, 0.55);
    // Colour guard: whatever light mixes with whatever, nothing drawn here can turn purple. (Plus a little grain against banding.)
    const guard = new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'uniform sampler2D tDiffuse;varying vec2 v;void main(){vec4 c=texture2D(tDiffuse,v);c.rgb+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/200.;float m=min(c.r,c.b);c.g=max(c.g,m+.4*max(0.,c.b-m));gl_FragColor=c;}' });
    this.composer.addPass(new RenderPass(this.scene, this.cam)); this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass()); this.composer.addPass(this.smooth); this.composer.addPass(guard);
    this.buildRoom(); this.buildTable(); this.buildArms(); this.buildCore(); this.listen();
    this.resize(); this.timer = this.gl.getContext().getExtension('EXT_disjoint_timer_query_webgl2'); (host as HTMLElement & { workshop?: WorkshopScene }).workshop = this; this.raf = requestAnimationFrame(this.frame);
  }

  // ── small builders ───────────────────────────────────────────────────────
  private canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, keep?: (() => void)[]) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!, w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
    if (keep) keep.push(() => t.dispose()); else this.trash.push(t); return t;
  }
  private metal(color: string, o: T.MeshStandardMaterialParameters = {}) { return new T.MeshStandardMaterial({ color, metalness: 0.9, roughness: 0.36, ...o }); }
  private lit(c: string, k = 1) { return new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k) }); }
  private put(p: T.Object3D, g: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0) { const q = new T.Mesh(g, m); q.position.set(x, y, z); p.add(q); return q; }
  private light(s: Uniforms, c: string, o: { o?: number; f?: number; g?: number; map?: T.Texture; full?: boolean; solid?: boolean; normal?: boolean; bars?: boolean } = {}) {
    return new T.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: !!o.solid, blending: o.solid || o.normal ? T.NormalBlending : T.AdditiveBlending, side: T.DoubleSide,
      uniforms: { uC: { value: new T.Color(c) }, uO: { value: o.o ?? 1 }, uF: { value: o.f ?? 0 }, uM: { value: o.map ? (o.full ? 2 : 1) : 0 }, uMap: { value: o.map ?? null }, uG: { value: o.g ?? 1 }, uB: { value: o.bars ? 1 : 0 }, uT: this.T0, uR: s.rev, uK: s.fade } });
  }
  private line(s: Uniforms, pts: T.Vector3[], c: string, o = {}) { return new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), this.light(s, c, o)); }
  private ringPts(r: number, z: number, n = 96) { const p: T.Vector3[] = []; for (let i = 0; i < n; i++) for (const k of [i, i + 1]) { const a = (k / n) * TAU; p.push(new T.Vector3(Math.cos(a) * r, Math.sin(a) * r, z)); } return p; }

  // ── the room ─────────────────────────────────────────────────────────────
  private buildRoom() {
    const { room } = this; this.scene.add(room);
    const city = this.canvas(4096, 1024, (g, w, h) => {
      const s = g.createLinearGradient(0, 0, 0, h); [[0, '#03080b'], [0.42, '#0a1d27'], [0.56, '#1b4152'], [0.62, '#0d222c'], [1, '#04090c']].forEach(([at, c]) => s.addColorStop(at as number, c as string)); g.fillStyle = s; g.fillRect(0, 0, w, h);
      for (let L = 0; L < 3; L++) for (let x = -20, i = 1; x < w; i++) {
        const bw = [34, 58, 96][L] * (0.6 + rnd(i, L) * 0.9), tall = Math.pow(rnd(i, L + 4), 2.2), y = [h * 0.55, h * 0.6, h * 0.7][L] - tall * [190, 300, 330][L]; g.fillStyle = ['#0c212b', '#08171e', '#040c10'][L]; g.fillRect(x, y, bw, h - y);
        if (tall > 0.42) { g.fillRect(x + bw * 0.3, y - 22, bw * 0.4, 24); g.fillRect(x + bw * 0.49, y - 60, 2, 60); if (rnd(i, L + 11) > 0.72) { g.fillStyle = RED; g.fillRect(x + bw * 0.49 - 1, y - 62, 4, 4); } }
        const u = [5, 7, 10][L], on = 0.14 + rnd(i, L + 8) * 0.3;
        for (let a = x + 4; a < x + bw - u; a += u) for (let b = y + 7; b < h; b += u * 1.35) if (rnd(a * 3.1, b + L) < on * (1 - (b - y) / 900)) { g.globalAlpha = 0.25 + rnd(b, a) * 0.65; g.fillStyle = rnd(a, b) > 0.42 ? '#ffd9a3' : '#c5ecff'; g.fillRect(a, b, u * 0.48, u * 0.6); }
        g.globalAlpha = 1; x += bw + rnd(i, L + 2) * [4, 14, 46][L];
      }
    }); city.wrapS = T.RepeatWrapping; city.repeat.set(-2, 1);
    const sky = new T.MeshBasicMaterial({ map: city, side: T.BackSide }); sky.color.setScalar(1.1); this.put(room, new T.CylinderGeometry(120, 120, 118, 64, 1, true), sky, 0, -4);
    const ti = this.metal('#59666d', { roughness: 0.45 }), dark = this.metal('#10181c', { roughness: 0.6 }), red = this.metal('#b3130c', { metalness: 0.55, roughness: 0.25 });
    const post = new T.BoxGeometry(0.16, 21, 0.5); for (let i = 0; i < 20; i++) { const a = ((i + 0.5) / 20) * TAU; this.put(room, post, ti, Math.sin(a) * 31, FLOOR + 10.5, Math.cos(a) * 31).rotation.y = a; }
    const hoop = (r: number, t: number, y: number, m: T.Material) => { this.put(room, new T.TorusGeometry(r, t, 8, 160), m, 0, y).rotation.x = Math.PI / 2; };
    hoop(31, 0.2, FLOOR + 0.1, dark); hoop(31, 0.1, FLOOR + 3.2, ti); hoop(31, 0.7, FLOOR + 21, dark); hoop(30.2, 0.05, FLOOR + 20.2, this.lit('#a8e6ff', 2.2));
    for (let i = 0; i < 5; i++) {
      const a = (i * TAU) / 5 + 0.5, g = new T.Group(); g.position.set(Math.sin(a) * 26, FLOOR, Math.cos(a) * 26); g.rotation.y = a + Math.PI; room.add(g);
      this.put(g, new T.BoxGeometry(8, 0.16, 2.2), ti, 0, 2.5); this.put(g, new T.BoxGeometry(7.6, 0.04, 0.04), this.lit(ICE, 1.4), 0, 2.38, 1.1); for (const x of [-3.4, 3.4]) this.put(g, new T.BoxGeometry(0.14, 2.5, 1.9), dark, x, 1.25);
      this.put(g, new T.BoxGeometry(1.9, 1.5, 1.7), dark, -2, 1.4); for (let k = 0; k < 3; k++) this.put(g, new T.BoxGeometry(1.5, 0.05, 0.05), k === 2 ? red : ti, -2, 1 + k * 0.45, 0.88);
      this.put(g, new T.CylinderGeometry(0.5, 0.5, 0.9, 32), dark, 1.2, 3); this.put(g, new T.TorusGeometry(0.42, 0.06, 10, 40), this.lit(ICE, 1.2), 1.2, 3.47).rotation.x = Math.PI / 2;
    }
    const floor = new Reflector(new T.CircleGeometry(31, 96), { textureWidth: 560, textureHeight: 334, clipBias: 0.003, multisample: 0, shader: { name: 'polish', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: 'uniform mat4 textureMatrix;varying vec4 u;varying vec3 w;void main(){u=textureMatrix*vec4(position,1.);vec4 q=modelMatrix*vec4(position,1.);w=q.xyz;gl_Position=projectionMatrix*viewMatrix*q;}',
      fragmentShader: 'uniform sampler2D tDiffuse;varying vec4 u;varying vec3 w;void main(){vec2 p=u.xy/u.w;vec3 c=vec3(0.);for(int x=-1;x<=1;x++)for(int y=-2;y<=2;y++)c+=min(texture2D(tDiffuse,p+vec2(float(x)*.0025,float(y)*.005)).rgb,vec3(1.4));c/=15.;vec3 v=normalize(cameraPosition-w);float f=mix(.12,.6,pow(1.-abs(v.y),2.));float r=length(w.xz);float l=smoothstep(.05,0.,abs(r-9.))+.5*smoothstep(.03,0.,abs(r-9.5));gl_FragColor=vec4(vec3(.004,.010,.013)+c*f+l*vec3(.05,.2,.28),1.);}' } });
    floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR; this.scene.add(floor); this.trash.push(floor);
  }

  private buildTable() {
    const { table } = this; this.scene.add(table);
    const weave = this.canvas(64, 64, (g) => { for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const k = (x + y) % 4 < 2, l = g.createLinearGradient(x * 16, y * 16, x * 16 + (k ? 16 : 0), y * 16 + (k ? 0 : 16)); l.addColorStop(0, '#0d1418'); l.addColorStop(0.5, k ? '#5b6d76' : '#26333a'); l.addColorStop(1, '#0d1418'); g.fillStyle = l; g.fillRect(x * 16, y * 16, 16, 16); } });
    weave.wrapS = weave.wrapT = T.RepeatWrapping; weave.repeat.set(44, 2);
    const carbon = new T.MeshStandardMaterial({ map: weave, roughness: 0.32, metalness: 0.35 });
    this.put(table, new T.CylinderGeometry(5.1, 4.5, 0.75, 120), carbon, 0, TOP - 0.42); this.put(table, new T.CylinderGeometry(1.5, 2.6, 3.2, 64), carbon, 0, TOP - 2.3);
    const flat = (r: number, t: number, y: number, m: T.Material) => { this.put(table, new T.TorusGeometry(r, t, 10, 160), m, 0, y).rotation.x = Math.PI / 2; };
    flat(5.1, 0.055, TOP - 0.04, this.metal('#8b989f', { roughness: 0.3 })); flat(4.86, 0.028, TOP, this.lit(ICE, 2.6)); flat(4.52, 0.03, TOP - 0.82, this.lit(ICE, 1.6)); flat(2.62, 0.05, FLOOR + 0.3, this.lit(ICE, 1.3));
    const marks = this.canvas(1024, 1024, (g, w) => {
      g.translate(w / 2, w / 2); g.strokeStyle = '#fff'; const u = w / 2 / 4.9; for (const [r, l, a] of [[4.4, 1.5, 0.5], [3.1, 1, 0.3], [1.7, 2.5, 0.6], [1.2, 1, 0.4]]) { g.globalAlpha = a; g.lineWidth = l; g.beginPath(); g.arc(0, 0, r * u, 0, TAU); g.stroke(); }
      for (let i = 0; i < 180; i++) { const a = (i / 180) * TAU, b = i % 15 ? 0.14 : 0.42; g.globalAlpha = i % 15 ? 0.32 : 0.8; g.lineWidth = 1.5; g.beginPath(); g.moveTo(Math.cos(a) * 4.4 * u, Math.sin(a) * 4.4 * u); g.lineTo(Math.cos(a) * (4.4 - b) * u, Math.sin(a) * (4.4 - b) * u); g.stroke(); }
      g.lineWidth = 17; g.globalAlpha = 0.32; for (let i = 0; i < 10; i++) { g.beginPath(); g.arc(0, 0, 1.45 * u, (i / 10) * TAU + 0.06, ((i + 1) / 10) * TAU - 0.06); g.stroke(); }
    });
    this.put(table, new T.CircleGeometry(4.86, 96), new T.MeshStandardMaterial({ color: '#05090b', roughness: 0.14, metalness: 0.4 }), 0, TOP - 0.03).rotation.x = -Math.PI / 2;
    this.etched = this.put(table, new T.CircleGeometry(4.8, 96), new T.MeshBasicMaterial({ map: marks, color: ICE, transparent: true, blending: T.AdditiveBlending, depthWrite: false }), 0, TOP); this.etched.rotation.x = -Math.PI / 2;
    const ray = this.canvas(4, 128, (g, w, h) => { const l = g.createLinearGradient(0, 0, 0, h); l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(0.7, 'rgba(255,255,255,.18)'); l.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = l; g.fillRect(0, 0, w, h); });
    this.beam = this.put(table, new T.CylinderGeometry(4.7, 1.6, 5.4, 80, 1, true), new T.MeshBasicMaterial({ map: ray, color: '#4fbfe8', transparent: true, opacity: 0.085, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }), 0, TOP + 2.7);
  }

  private buildArms() {
    const ti = this.metal('#aab6bc', { roughness: 0.3, envMapIntensity: 2.2 }), dk = this.metal('#141c20', { roughness: 0.5 }), red = this.metal('#b8140c', { metalness: 0.5, roughness: 0.22 });
    this.arms = [-1, 1].map((sd) => {
      const g = new T.Group(); g.position.set(sd * 5.6, FLOOR, -4.2); this.scene.add(g); this.put(g, new T.CylinderGeometry(0.95, 1.15, 0.5, 48), dk, 0, 0.25); this.put(g, new T.CylinderGeometry(0.62, 0.7, 3, 40), ti, 0, 1.9);
      const yaw = new T.Group(); yaw.position.y = 3.6; g.add(yaw);
      const joint = (p: T.Object3D, r: number) => { this.put(p, new T.CylinderGeometry(r, r, r * 1.9, 36), dk).rotation.x = Math.PI / 2; this.put(p, new T.TorusGeometry(r * 0.72, 0.03, 8, 40), this.lit(GOLD, 0.9), 0, 0, r * 0.96); };
      const limb = (L: number, w: number) => { const p = new T.Group(); joint(p, w * 1.35); this.put(p, new T.CapsuleGeometry(w * 0.66, L * 0.62, 6, 20), ti, L * 0.48).rotation.z = Math.PI / 2; this.put(p, new T.CapsuleGeometry(w * 0.13, L * 0.5, 4, 12), red, L * 0.48, 0, w * 0.6).rotation.z = Math.PI / 2; this.put(p, new T.CylinderGeometry(w * 0.22, w * 0.22, L, 16), dk, L / 2, w * 0.72).rotation.z = Math.PI / 2; return p; };
      const A = limb(4.3, 0.42), B = limb(3.7, 0.32), H = new T.Group(); yaw.add(A); B.position.x = 4.3; A.add(B); H.position.x = 3.7; B.add(H); joint(H, 0.28);
      this.put(H, new T.CylinderGeometry(0.46, 0.34, 0.5, 36), dk, 0.42).rotation.z = -Math.PI / 2; this.put(H, new T.TorusGeometry(0.4, 0.045, 10, 48), this.lit(ICE, 2.6), 0.69).rotation.y = Math.PI / 2;
      const v = new T.Vector3(); let y = 0, a = 1.9, b = -1.6;
      return () => {
        v.set(this.aim.x * 0.45 + sd * 2.9, 3.7 + this.aim.y * 0.12, -2.2).sub(g.position); v.y -= 3.6;
        const yw = Math.atan2(-v.z, v.x), r = Math.hypot(v.x, v.z), D = clamp(Math.hypot(r, v.y), 1.5, 7.9), a0 = Math.atan2(v.y, r), ca = (4.3 * 4.3 + D * D - 3.7 * 3.7) / (2 * 4.3 * D), cb = (4.3 * 4.3 + 3.7 * 3.7 - D * D) / (2 * 4.3 * 3.7);
        y = this.to(y, yw < -0.5 ? yw + TAU : yw, 0.4); a = this.to(a, a0 + Math.acos(clamp(ca, -1, 1)), 0.4); b = this.to(b, Math.acos(clamp(cb, -1, 1)) - Math.PI, 0.4);
        yaw.rotation.y = y; A.rotation.z = a; B.rotation.z = b; H.rotation.z = this.to(H.rotation.z, -1.15 - (a + b), 0.4);
      };
    });
  }

  private buildCore() {
    const s = { rev: { value: 99 }, fade: this.coreFade }; const { core } = this;
    for (const [r, w, c] of [[2, 0.05, ICE], [1.35, 0.03, ICE], [0.62, 0.05, WHITE]] as const) core.add(new T.Mesh(new T.TorusGeometry(r, w, 10, 96), this.light(s, c, { g: 1.5 })));
    for (let i = 0; i < 10; i++) this.coreRing.add(new T.Mesh(new T.RingGeometry(1.45, 1.88, 12, 1, (i / 10) * TAU + 0.05, TAU / 10 - 0.1), this.light(s, ICE, { o: 0.55 })));
    core.add(this.coreRing, new T.Mesh(new T.CircleGeometry(0.5, 48), this.light(s, WHITE, { g: 1.6, o: 0.9 }))); core.position.set(0, -1.1, 0); core.rotation.x = -0.2; this.scene.add(core);
  }

  // ── stations ─────────────────────────────────────────────────────────────
  setPlates(ids: string[]) {
    for (const [id, s] of this.stations) if (!ids.includes(id)) { this.clear(s); s.body.removeFromParent(); this.stations.delete(id); }
    for (const id of ids) if (!this.stations.has(id)) {
      const body = new T.Group(); this.scene.add(body);
      this.stations.set(id, { id, body, data: null, labels: [], picks: [], tick: () => {}, rev: { value: 99 }, fade: { value: 1 }, k: 0, zoom: 1, z: 1, yaw: 0, tilt: 0.08, vy: 0, yaw0: 0, tilt0: 0.08, limit: 0.8, y: 0, spot: new T.Vector3(), dispose: [] });
    }
    this.order = ids; const top = Math.ceil(ids.length / 2), rows = ids.length > 5 ? [ids.slice(0, top), ids.slice(top)] : [ids];
    rows.forEach((row, r) => row.forEach((id, i) => { const u = row.length > 1 ? i / (row.length - 1) * 2 - 1 : 0; this.stations.get(id)!.spot.set(u * Math.min(r ? 8.9 : 9.8, row.length * 1.65), rows.length > 1 ? (r ? 0.05 : 4.3) : 2.4, -2.2 + u * u * 2.4 + (r ? 1.6 : -1)); }));
    this.wake();
  }
  private clear(s: Station) {
    s.labels.forEach((l) => l.el.remove()); s.labels = []; s.picks = []; s.dispose.forEach((f) => f()); s.dispose = []; s.pull = s.apart = undefined; s.tick = () => {}; if (this.hov && s.id === this.active) this.hov = null;
    s.body.traverse((o) => { const m = o as T.Mesh; m.geometry?.dispose(); for (const x of [m.material].flat()) (x as T.Material | undefined)?.dispose(); }); s.body.clear();
  }
  setData(id: string, data: HoloData) {
    const s = this.stations.get(id); if (!s || s.data === data) return;
    const same = s.data?.kind === data.kind; this.clear(s); s.data = data;
    const pose = (yaw: number, tilt: number, limit: number, y = 0) => { s.yaw0 = yaw; s.tilt0 = tilt; s.limit = limit; s.y = y; if (!same) { s.yaw = yaw; s.tilt = tilt; } };
    if (data.kind === 'parts') { pose(-0.72, 0.12, 0); this.parts(s, data.parts); } else if (data.kind === 'xray') { pose(0.3, 0.72, 0, -0.5); this.xray(s, data.cells); }
    else if (data.kind === 'graph') { pose(0, 0, 0.7); this.graph(s, data); } else if (data.kind === 'compare') { pose(0.12, 0.36, 0.9); this.compare(s, data); }
    else if (data.kind === 'items') { pose(0, 0.05, 0.7); this.items(s, data.items); } else { pose(data.glyph === 'panes' || data.glyph === 'report' ? 0.5 : 0, 0.1, 0); this.glyph(s, data.glyph); }
    s.k = Math.min(s.k, 0.25); this.wake(2500);
  }
  private label(s: Station, text: string, cls: string, color: string, at: T.Vector3, click?: () => void, hover?: (v: boolean) => void): Label {
    const el = document.createElement(click ? 'button' : 'span'); el.className = `ws-tag ${cls}`; el.textContent = text; el.title = text; el.style.setProperty('--k', color); if (click) { (el as HTMLButtonElement).type = 'button'; el.onclick = click; }
    if (hover) { el.onpointerenter = () => { hover(true); this.wake(); }; el.onpointerleave = () => { hover(false); this.wake(); }; }
    this.labelHost.append(el); const l: Label = { el, at, on: true, k: 0, w: 0 }; s.labels.push(l); return l;
  }
  private pickable(s: Station, m: T.Mesh, click?: () => void, hover?: (v: boolean) => void, move?: (p: T.Vector3) => void) { m.userData = { click, hover, move }; s.picks.push(m as Pick); }

  /** What a layer's face looks like for its sort of contents. The pattern is a texture; the size and colour are the data. */
  private face(s: Station, kind: Stuff, seed: number) {
    return this.canvas(512, 512, (g, w) => {
      g.translate(w / 2, w / 2); g.fillStyle = g.strokeStyle = '#fff'; const R = w / 2 - 4, arc = (r: number, a: number, b: number, l: number, o: number) => { g.globalAlpha = o; g.lineWidth = l; g.beginPath(); g.arc(0, 0, r, a, b); g.stroke(); };
      if (kind === 'code') for (let r = 62; r < R - 6; r += 13) { let a = rnd(r, seed) * TAU; const e = a + TAU - 0.12; while (a < e) { const l = (14 + rnd(a * 9, r) * 66) / r; arc(r, a, Math.min(e, a + l), 5.5, 0.2 + rnd(r, a) * 0.75); a += l + 10 / r; } }
      if (kind === 'data') for (let r = 64; r < R - 12; r += 24) { const n = Math.floor(r / 7); for (let i = 0; i < n; i++) { const a = (i / n) * TAU, p = TAU / n; arc(r, a + 0.012, a + p * 0.86, 17, 0.14); if (rnd(i, r + seed) > 0.4) arc(r, a + 0.03, a + p * (0.2 + rnd(r, i) * 0.6), 6, 0.9); } }
      if (kind === 'text') for (let r = 66; r < R - 8; r += 20) { let a = rnd(r, seed); const e = a + TAU - 0.1; while (a < e) { const l = (8 + rnd(a, r) * 34) / r; arc(r, a, Math.min(e, a + l), 3.5, 0.5 + rnd(r, a) * 0.45); a += l + 7 / r; } }
      if (kind === 'packed') for (let r = 74; r < R - 16; r += 43) { const n = Math.floor((r * TAU) / 46); for (let i = 0; i < n; i++) { const v = rnd(i + seed, r); g.save(); g.rotate((i / n) * TAU); g.translate(0, -r); g.globalAlpha = 0.3 + v * 0.7; g.beginPath(); if (v > 0.6) g.arc(0, 0, 15, 0, TAU); else if (v > 0.3) g.rect(-14, -14, 28, 28); else { g.moveTo(0, -16); g.lineTo(16, 13); g.lineTo(-16, 13); g.closePath(); } if (rnd(r, i) > 0.5) g.fill(); else { g.lineWidth = 2.5; g.stroke(); } g.restore(); } }
      if (kind === 'head') { arc(R - 14, 0, TAU, 12, 0.9); for (let i = 0; i < 60; i++) { const a = (i / 60) * TAU; arc(R - 40, a, a + 0.03, i % 5 ? 10 : 26, 0.8); } arc(R * 0.62, 0, TAU, 2, 0.7); arc(R * 0.5, -2, 1.2, 22, 0.55); arc(R * 0.38, 1, 3.6, 10, 0.8); }
      if (kind === 'empty') for (let i = 0; i < 72; i++) { const a = (i / 72) * TAU; g.globalAlpha = 0.4; g.lineWidth = 1.5; g.beginPath(); g.moveTo(Math.cos(a) * 62, Math.sin(a) * 62); g.lineTo(Math.cos(a + 0.35) * (R - 6), Math.sin(a + 0.35) * (R - 6)); g.stroke(); }
    }, s.dispose);
  }
  private disc(s: Station, kind: Stuff, r: number, th: number, seed: number, color = STUFF[kind].color): Disc {
    const g = new T.Group() as Disc, mats: [T.ShaderMaterial, number][] = [], r0 = 0.24 * r;
    const mk = (geo: T.BufferGeometry, m: T.ShaderMaterial) => { const q = new T.Mesh(geo, m); mats.push([m, m.uniforms.uO.value as number]); g.add(q); return q; };
    mk(new T.CylinderGeometry(r, r, th, 72, 1, true), this.light(s, color, { f: 0.85, o: 0.8 })).rotation.x = Math.PI / 2;
    mk(new T.RingGeometry(r0, r, 72), this.light(s, '#0a2a38', { o: 0.42, normal: true })).position.z = -th / 2;
    mk(new T.CircleGeometry(r, 72), this.light(s, color, { map: this.face(s, kind, seed), o: 0.8 })).position.z = th / 2 + 0.005;
    const e = this.line(s, [...this.ringPts(r, th / 2), ...this.ringPts(r, -th / 2), ...this.ringPts(r0, th / 2, 48)], color, { g: 1.15 }); mats.push([e.material as T.ShaderMaterial, 1]); g.add(e);
    const hit = this.put(g, new T.CylinderGeometry(r, r, th + 0.12, 32), new T.MeshBasicMaterial({ visible: false })); hit.rotation.x = Math.PI / 2; g.hit = hit as Pick; g.r = r;
    let op = 1, gl = 1; g.fadeTo = (o, glow = 1) => { op = this.to(op, o); gl = this.to(gl, glow); mats.forEach(([m, b]) => { m.uniforms.uO.value = b * op; m.uniforms.uG.value = gl; }); g.visible = op > 0.015; }; return g;
  }

  private parts(s: Station, parts: HoloPart[]) {
    const n = parts.length, big = Math.max(1, ...parts.map((p) => p.size)), gap = n > 1 ? 8.6 / Math.max(5, n - 1) : 0; let sel = -1, want = 1, open = this.still ? 1 : 0;
    const P = parts.map((p, i) => {
      const r = 0.95 + 1.35 * Math.pow(p.size / big, 0.38), d = this.disc(s, p.stuff, r, 0.1 + 0.34 * Math.sqrt(p.size / big), i + 1); s.body.add(d); d.rotation.order = 'YXZ'; d.rotation.y = Math.PI / 2;
      const own = p.id === 'head' || p.id === 'after' || p.id.startsWith('@'); const q = { d, r, rank: parts.filter((x) => x.size > p.size).length, hot: false, up: i % 2 ? 1 : -1, far: n > 5 && i % 4 > 1 ? 0.62 : 0, label: null as unknown as Label, line: this.line(s, [new T.Vector3(), new T.Vector3(0, 1, 0)], STUFF[p.stuff].color, { o: 0.6 }) }; s.body.add(q.line);
      const click = () => this.on.pick(s.id, sel === i ? null : p.id); this.pickable(s, d.hit, click, (v) => { q.hot = v; }); q.label = this.label(s, own ? tr(p.name) : p.name, '', STUFF[p.stuff].color, new T.Vector3(), click, (v) => { q.hot = v; }); return q;
    });
    s.body.add(this.line(s, [new T.Vector3(-(n - 1) / 2 * gap - 0.7, 0, 0), new T.Vector3((n - 1) / 2 * gap + 0.7, 0, 0)], ICE, { o: 0.35 }));
    s.pull = (id) => { sel = parts.findIndex((p) => p.id === id); P.forEach((p, k) => p.label.el.classList.toggle('on', k === sel)); }; s.apart = (v) => { want = v; };
    const v = new T.Vector3(), qi = new T.Quaternion(), eu = new T.Euler();
    s.tick = (t) => {
      open = this.to(open, want, 0.5); qi.copy(s.body.quaternion).invert();
      P.forEach((p, i) => {
        const on = i === sel, crowded = this.free.w < 420 && p.rank > 4; if (on) { v.set(0, 0.25, 2.6).applyQuaternion(qi); eu.setFromQuaternion(qi, 'YXZ'); } else { v.set((i - (n - 1) / 2) * gap * lerp(0.16, 1, open), p.hot ? 0.18 : 0, 0); eu.set(0, Math.PI / 2, 0, 'YXZ'); }
        p.d.position.lerp(v, Math.min(1, this.damp)); let dy = eu.y - p.d.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); p.d.rotation.y += dy * Math.min(1, this.damp); p.d.rotation.x = this.to(p.d.rotation.x, eu.x); p.d.rotation.z = this.to(p.d.rotation.z, eu.z); p.d.scale.setScalar(this.to(p.d.scale.x, on ? clamp(2.35 / p.r, 1, 2) : 1));
        p.d.fadeTo(sel < 0 || on ? 1 : 0.2, on ? 1.1 : p.hot ? 1.5 : 1); const h = p.r + 0.42 + p.far; p.label.on = sel < 0 ? open > 0.5 && (!crowded || p.hot) : on; p.line.visible = open > 0.5 && sel < 0 && !crowded;
        if (on) p.label.at.lerp(v.set(0, -2.6, 2.6).applyQuaternion(qi), Math.min(1, this.damp * 1.6)); else p.label.at.set(p.d.position.x, p.up * (h + 0.22), 0); p.line.position.set(p.d.position.x, p.up * p.r, 0); p.line.scale.y = p.up * (h - p.r);
      });
      if (!this.still && sel < 0 && !this.drag && Math.abs(s.vy) < 0.02) s.yaw = this.to(s.yaw, Math.round((s.yaw - s.yaw0) / TAU) * TAU + s.yaw0 + Math.sin(t * 0.3) * 0.12, 0.06);
      if (sel >= 0) this.aim.set(0, 0.3, 2); else this.aim.set(Math.sin(t * 0.4) * 1.5, 0.5, 0);
    };
  }

  private xray(s: Station, cells: HoloCell[]) {
    const N = cells.length, step = N > 900 ? 0.176 : clamp(0.176 * Math.sqrt(2350 / N), 0.176, 0.55), pos: [number, number, number][] = [];
    for (let r = 0.62; pos.length < N; r += step) { const n = Math.floor((TAU * r) / step); for (let i = 0; i < n && pos.length < N; i++) { const a = (i / n) * TAU; pos.push([Math.cos(a - Math.PI / 2) * r, Math.sin(a - Math.PI / 2) * r, a]); } }
    const w = step * 0.67, rMax = Math.hypot(pos[N - 1][0], pos[N - 1][1]), im = new T.InstancedMesh(new T.BoxGeometry(w, 1, w), this.light(s, '#ffffff', { solid: true, bars: true }), N); im.frustumCulled = false;
    const cols = cells.map((c) => new T.Color(STUFF[c.stuff].color)), o = new T.Object3D(), hx = new Float32Array(N), tmp = new T.Color(); cols.forEach((c, i) => im.setColorAt(i, c));
    const g = new T.Group(); g.position.y = -1; s.body.add(g); g.add(im); s.dispose.push(() => im.dispose());
    const lens = new T.Group(); g.add(lens); for (const [r, t, c, y] of [[1.02, 0.03, WHITE, 0], [1.16, 0.012, ICE, 0], [1.02, 0.012, ICE, -2.4]] as const) { const q = new T.Mesh(new T.TorusGeometry(r, t, 8, 80), this.light(s, c, { g: 1.5 })); q.rotation.x = Math.PI / 2; q.position.y = y; lens.add(q); }
    this.put(lens, new T.CylinderGeometry(1.02, 1.02, 2.4, 64, 1, true), this.light(s, ICE, { f: 0.9, o: 0.2 }), 0, -1.2); lens.position.y = 2.6;
    const hit = this.put(g, new T.CircleGeometry(rMax + 0.8, 48), new T.MeshBasicMaterial({ visible: false }), 0, 0.8); hit.rotation.x = -Math.PI / 2; let want: T.Vector3 | null = null, last = -1, lt = 0, px = 9, pz = 9, calm = 0, n0 = 0, pin: number | null = null;
    this.pickable(s, hit, () => { pin = pin === null && last >= 0 ? last : null; }, (v) => { if (!v) want = null; }, (p) => { want = g.worldToLocal(p.clone()); });
    s.pull = (id) => { const i = id === null ? -1 : Number(id); pin = i >= 0 && i < N ? i : null; };
    s.tick = (t) => {
      const r0 = rMax * (0.6 + Math.sin(t * 0.21) * 0.25), tx = pin !== null ? pos[pin][0] : want ? want.x : Math.cos(t * 0.32) * r0, tz = pin !== null ? pos[pin][1] : want ? want.z : Math.sin(t * 0.32) * r0, q = Math.min(1, rMax / Math.max(0.01, Math.hypot(tx, tz)));
      lens.position.x = this.to(lens.position.x, tx * q); lens.position.z = this.to(lens.position.z, tz * q); const lx = lens.position.x, lz = lens.position.z, moved = Math.hypot(lx - px, lz - pz) > 0.004;
      if (moved || calm < 30) {
        calm = moved ? 0 : calm + 1; n0++; px = lx; pz = lz;
        for (let i = 0; i < N; i++) { const [x, z, a] = pos[i], D = Math.hypot(x - lx, z - lz), rest = 0.05 + cells[i].mix * 0.85; if (D > 1.5 && Math.abs(hx[i] - rest) < 0.004 && n0 > 40) continue; const f = clamp((1.12 - D) / 0.3, 0, 1); hx[i] = this.to(hx[i], rest * (1 + f * 1.7), 1.6); o.position.set(x, hx[i] / 2, z); o.rotation.y = -a; o.scale.y = hx[i]; o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, tmp.copy(cols[i]).multiplyScalar(lerp(0.5, 0.85, f))); }
        im.instanceMatrix.needsUpdate = true; im.instanceColor!.needsUpdate = true;
      }
      this.aim.set(lx, 0.5, 0);
      if (s.id === this.active && !this.all && t - lt > 0.12) { lt = t; let ci = 0, b = 99; for (let i = 0; i < N; i++) { const D = Math.hypot(pos[i][0] - lx, pos[i][1] - lz); if (D < b) { b = D; ci = i; } } if (ci !== last) { last = ci; this.on.lens(s.id, ci); } }
    };
  }

  private graph(s: Station, data: Extract<HoloData, { kind: 'graph' }>) {
    const levels = [...new Set(data.nodes.map((n) => n.level))].sort((a, b) => a - b), at = new Map<string, T.Vector3>();
    // Long rows are folded, so every name stays readable.
    const rows = levels.flatMap((l) => { const row = data.nodes.filter((n) => n.level === l), k = Math.ceil(row.length / 4), per = Math.ceil(row.length / k); return Array.from({ length: k }, (_, i) => row.slice(i * per, i * per + per)); });
    const gapY = Math.min(2, 6 / Math.max(1, rows.length - 1)), top = ((rows.length - 1) / 2) * gapY + 0.35;
    rows.forEach((row, r) => row.forEach((n, i) => { const x = (i - (row.length - 1) / 2) * (row.length > 3 ? 2.5 : 2.9) + (r % 2 && row.length > 2 ? 0.35 : 0); at.set(n.id, new T.Vector3(x, top - r * gapY, -x * x * 0.045)); }));
    data.nodes.forEach((n) => { const p = at.get(n.id)!; this.label(s, n.label, `fn ${n.state ?? ''}`, ICE, p, () => this.on.pick(s.id, n.id)); this.put(s.body, new T.SphereGeometry(n.state === 'focus' ? 0.1 : 0.06, 12, 8), this.light(s, n.state === 'focus' ? GOLD : ICE, { g: 1.6 }), p.x, p.y, p.z); });
    const links = data.links.filter(([a, b]) => a !== b && at.has(a) && at.has(b)).map(([a, b], i) => {
      const p = at.get(a)!, q = at.get(b)!, bend = Math.abs(p.y - q.y) < 0.1 ? 0.9 : gapY * 0.5, curve = new T.CubicBezierCurve3(p, p.clone().setY(p.y - bend), q.clone().setY(q.y + bend), q), hot = data.nodes.some((n) => n.state === 'focus' && (n.id === a || n.id === b));
      s.body.add(new T.Mesh(new T.TubeGeometry(curve, 32, 0.017, 6), this.light(s, hot ? GOLD : ICE, { o: hot ? 0.9 : 0.35 }))); const dots = hot && !this.still ? [0, 1, 2].map(() => this.put(s.body, new T.SphereGeometry(0.055, 10, 8), this.light(s, WHITE, { g: 2.2 }))) : []; return { curve, dots, i };
    });
    s.tick = (t) => { links.forEach((l) => l.dots.forEach((d, j) => l.curve.getPoint((t * 0.34 + j / 3 + l.i * 0.13) % 1, d.position))); this.aim.set(0, 0.5, 0); };
  }

  private compare(s: Station, data: Extract<HoloData, { kind: 'compare' }>) {
    const list = data.parts.slice(0, 7), n = list.length; let want = 0, slide = 0, sel = -1; const all: { d: Disc; v: number; i: number; hot: boolean; changed: boolean; base: number }[] = [];
    list.forEach((p, i) => {
      const changed = p.added + p.removed > 0, kind: Stuff = /func|import|export|code|class|script/i.test(p.name) ? 'code' : /string|text|word/i.test(p.name) ? 'text' : /section|header|manifest/i.test(p.name) ? 'head' : 'data', base = ((n - 1) / 2 - i) * 0.86 - 0.25;
      [0, 1].forEach((v) => { const d = this.disc(s, kind, 1.62, 0.16, i + 1 + v * 9), item = { d, v, i, hot: false, changed, base }; d.rotation.x = -Math.PI / 2; d.position.y = base; s.body.add(d); all.push(item); this.pickable(s, d.hit, () => this.on.pick(s.id, sel === i ? null : p.id), (h) => { item.hot = h; });
        if (changed) for (const [r, w] of [[1.74, 0.028], [1.82, 0.01]]) d.add(new T.Mesh(new T.TorusGeometry(r, w, 8, 80), this.light(s, (v ? p.added : p.removed) ? (v ? MINT : RED) : GOLD, { g: 1.3 }))); });
    });
    const caps = [data.older, data.newer].map((w) => this.label(s, w, 'cap', ICE, new T.Vector3(0, 3.5, 0)));
    s.pull = (id) => { sel = list.findIndex((p) => p.id === id); }; s.apart = (v) => { want = 1 - v; };
    s.tick = () => { slide = this.to(slide, want, 0.8); all.forEach((m) => { const sd = m.v ? 1 : -1, on = m.i === sel; m.d.position.set(sd * 2.3 * (1 - slide), this.to(m.d.position.y, m.base + (m.changed ? -sd * 0.17 * slide : 0)), this.to(m.d.position.z, on ? 1.3 : m.hot ? 0.3 : 0)); m.d.fadeTo(m.changed ? 1 : m.v ? lerp(0.7, 0.14, slide) : lerp(0.7, 0, slide), (on || m.hot ? 1.35 : 1) * (1 - slide * 0.45)); }); caps.forEach((c, v) => { c.at.x = (v ? 1 : -1) * 2.3 * (1 - slide); c.on = slide < 0.4; }); this.aim.set(0, 0.5, 0); };
  }

  private items(s: Station, items: Extract<HoloData, { kind: 'items' }>['items']) {
    const show = items.slice(0, 15), cols = show.length > 8 ? 5 : show.length > 4 ? 4 : Math.max(1, show.length), rows = Math.ceil(show.length / cols), pics = show.some((x) => x.picture), all: { g: T.Group; hot: boolean; z: number }[] = [];
    show.forEach((x, i) => {
      const r = Math.floor(i / cols), inRow = Math.min(cols, show.length - r * cols), px = (i % cols - (inRow - 1) / 2) * (9.4 / cols), py = ((rows - 1) / 2 - r) * 1.95 + 0.35, g = new T.Group(), it = { g, hot: false, z: -px * px * 0.05 }; g.position.set(px, py, it.z); s.body.add(g); all.push(it);
      const c = x.ok === false ? GREY : x.ok ? ICE : GOLD, box = pics ? new T.BoxGeometry(1.9, 1.07, 0.1) : new T.CylinderGeometry(0.52, 0.52, 0.16, 6); if (!pics) box.rotateX(Math.PI / 2);
      g.add(new T.Mesh(box, this.light(s, '#0c3a4d', { o: 0.5, normal: true })), new T.LineSegments(new T.EdgesGeometry(box, 25), this.light(s, c, { o: x.ok === false ? 0.5 : 1 })));
      if (x.picture) { const m = this.light(s, '#ffffff', { normal: true, full: true, map: this.canvas(4, 4, () => {}, s.dispose), g: 0.62 }), q = this.put(g, new T.PlaneGeometry(1.8, 1), m, 0, 0, 0.06); q.visible = false; new T.TextureLoader().load(x.picture, (t) => { if (s.data?.kind !== 'items' || this.dead) { t.dispose(); return; } t.colorSpace = T.SRGBColorSpace; m.uniforms.uMap.value = t; q.visible = true; s.dispose.push(() => t.dispose()); this.wake(); }, undefined, () => {}); }
      else if (x.ok) this.put(g, new T.CircleGeometry(0.17, 24), this.light(s, WHITE, { g: 1.5 }), 0, 0, 0.1); else this.put(g, new T.RingGeometry(0.13, 0.17, 24), this.light(s, c), 0, 0, 0.1);
      const hit = this.put(g, new T.BoxGeometry(1.9, 1.3, 0.4), new T.MeshBasicMaterial({ visible: false })), click = () => this.on.pick(s.id, x.id), hover = (v: boolean) => { it.hot = v; }; this.pickable(s, hit, click, hover); this.label(s, x.label, x.ok === false ? 'off' : '', c, new T.Vector3(px, py - (pics ? 0.86 : 0.84), it.z), click, hover);
    });
    s.tick = (t) => { all.forEach((x, i) => { x.g.position.z = this.to(x.g.position.z, x.z + (x.hot ? 0.8 : 0)); x.g.rotation.y = this.still ? 0 : Math.sin(t * 0.5 + i) * (pics ? 0.12 : 0.3); }); this.aim.set(0, 0.5, 0); };
  }

  private glyph(s: Station, kind: Glyph) {
    const g = new T.Group(); s.body.add(g); const mesh = (geo: T.BufferGeometry, c: string, o = {}, x = 0, y = 0, z = 0, p: T.Object3D = g) => this.put(p, geo, this.light(s, c, o), x, y, z), box = (w: number, h: number, d: number, x = 0, y = 0, z = 0, p: T.Object3D = g) => { const b = new T.BoxGeometry(w, h, d); mesh(b, '#0c3a4d', { o: 0.5, normal: true }, x, y, z, p); const e = new T.LineSegments(new T.EdgesGeometry(b), this.light(s, ICE)); e.position.set(x, y, z); p.add(e); };
    const lines = (n: number, w: number, y: number, z: number, p: T.Object3D = g) => { for (let i = 0; i < n; i++) { const l = w * (0.45 + rnd(i, n) * 0.5); mesh(new T.PlaneGeometry(l, 0.07), ICE, { o: i % 4 ? 0.45 : 0.95 }, (l - w) / 2, y - i * 0.26, z, p); } }; const hit = mesh(new T.SphereGeometry(2.8, 16, 12), ICE, { o: 0 }); hit.visible = true; let tick: (t: number) => void = (t) => { g.rotation.y = Math.sin(t * 0.4) * 0.35; };
    if (kind === 'lens') { const rings = [2.3, 1.7, 1.15].map((r, i) => { const q = new T.Group(); g.add(q); mesh(new T.TorusGeometry(r, i ? 0.03 : 0.06, 10, 120), i ? ICE : WHITE, { g: 1.4 }, 0, 0, 0, q); for (let k = 0; k < 12; k++) mesh(new T.RingGeometry(r + 0.1, r + 0.34, 8, 1, (k / 12) * TAU, TAU / 12 - 0.12), ICE, { o: k % 3 ? 0.22 : 0.7 }, 0, 0, 0, q); return q; }); mesh(new T.CircleGeometry(0.5, 48), WHITE, { g: 1.5, o: 0.9 }); mesh(new T.CircleGeometry(2.3, 64), ICE, { o: 0.07 }); tick = (t) => { rings.forEach((r, i) => { r.rotation.z = t * (0.15 + i * 0.12) * (i % 2 ? -1 : 1); r.position.z = Math.sin(t * 0.8 + i) * 0.12 + i * 0.3; }); g.rotation.y = Math.sin(t * 0.4) * 0.35; }; }
    if (kind === 'phone') { box(1.9, 3.7, 0.24); lines(11, 1.5, 1.45, 0.14); mesh(new T.TorusGeometry(0.12, 0.02, 8, 24), WHITE, {}, 0, -1.62, 0.14); }
    if (kind === 'panes' || kind === 'report') for (let i = 0; i < (kind === 'panes' ? 5 : 3); i++) { const p = new T.Group(); p.position.set(i * 0.16 - 0.4, i * 0.38 - 0.9, -i * 0.95 + 1.6); g.add(p); box(4.4, 2.9, 0.05, 0, 0, 0, p); if (i < 2) { lines(8, kind === 'panes' ? 3.8 : 1.9, 1.05, 0.04, p); if (kind === 'report') mesh(new T.RingGeometry(0.42, 0.7, 40, 1, 0.3, 4.4), i ? ICE : GOLD, { o: 0.8 }, 1.2, 0.2, 0.04, p); } }
    if (kind === 'book') { for (const sd of [-1, 1]) { const p = new T.Group(); p.rotation.y = -sd * 0.42; p.position.y = 0.1; g.add(p); box(2.1, 3, 0.1, sd * 1.05, 0, 0, p); const q = new T.Group(); q.position.x = sd * 1.05; p.add(q); lines(9, 1.6, 1.1, 0.07, q); } }
    if (kind === 'grid') for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, r = i % 2 ? 2 : 1.15; box(0.62, 0.62, 0.62, Math.cos(a) * r, Math.sin(a) * r, 0); }
    if (kind === 'globe') { for (let i = 0; i < 6; i++) { const q = mesh(new T.TorusGeometry(2, 0.014, 6, 90), ICE, { o: 0.7 }); q.rotation.y = (i / 6) * Math.PI; } for (const y of [-1.3, -0.65, 0, 0.65, 1.3]) { const q = mesh(new T.TorusGeometry(Math.sqrt(4 - y * y), 0.014, 6, 90), y ? ICE : WHITE, { o: y ? 0.6 : 1 }, 0, y); q.rotation.x = Math.PI / 2; } mesh(new T.SphereGeometry(1.98, 40, 28), ICE, { f: 0.9, o: 0.35 }); tick = (t) => { g.rotation.y = t * 0.25; }; }
    if (kind === 'cube') { for (const k of [2.8, 1.5]) { const e = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(k, k, k)), this.light(s, k > 2 ? ICE : WHITE)); g.add(e); } mesh(new T.BoxGeometry(2.8, 2.8, 2.8), '#0c3a4d', { o: 0.3, normal: true }); tick = (t) => { g.rotation.set(0.4, t * 0.3, 0); }; }
    (hit.material as T.ShaderMaterial).uniforms.uO.value = 0; this.pickable(s, hit, () => this.on.empty(s.id)); s.tick = (t) => { if (!this.still) tick(t); this.aim.set(0, 0.5, 0); };
  }

  // ── what the app asks for ────────────────────────────────────────────────
  show(active: string, all: boolean) { if (active === this.active && all === this.all) return; if (active !== this.active) { const i = this.order.indexOf(active); this.turn += ((i - this.order.indexOf(this.active)) * TAU) / 9 || 0; } this.hov?.userData.hover?.(false); this.hov = null; this.active = active; this.all = all; this.wake(2500); }
  layout(free: { x: number; w: number }, covered: boolean) { this.free = free; this.covered = covered; this.wake(1200); }
  pull(plate: string, id: string | null) { this.stations.get(plate)?.pull?.(id); this.wake(1500); }
  apart(v: number) { this.stations.get(this.active)?.apart?.(v); this.wake(2500); }
  spin() { const s = this.stations.get(this.active); if (s) s.vy = s.limit ? 1.4 : 5; this.wake(4000); }
  /** Stand still (one picture a second) while a game needs the graphics chip. */
  rest(v: boolean) { this.resting = v; this.wake(); }
  reset() { const s = this.stations.get(this.active); if (s) { s.yaw = s.yaw0; s.tilt = s.tilt0; s.zoom = 1; s.vy = 0; } this.wake(2000); }
  /** Facts for tests and the "is it smooth" check. */
  stats() { return { sharpness: this.pr, ms: this.cost, wait: this.wait, timer: !!this.timer, active: this.active, all: this.all, stations: [...this.stations.values()].map((s) => ({ id: s.id, kind: s.data?.kind ?? null, labels: s.labels.length, shown: s.labels.filter((l) => l.k > 0.5).length })) }; }
  dispose() {
    this.dead = true; cancelAnimationFrame(this.raf); this.off.forEach((f) => f()); this.stations.forEach((s) => this.clear(s)); this.trash.forEach((t) => t.dispose());
    this.scene.traverse((o) => { const m = o as T.Mesh; m.geometry?.dispose(); for (const x of [m.material].flat()) (x as T.Material | undefined)?.dispose?.(); }); this.scene.environment?.dispose(); this.composer.dispose(); this.bloom.dispose(); this.gl.dispose(); this.gl.forceContextLoss(); this.gl.domElement.remove();
  }

  // ── pointer ──────────────────────────────────────────────────────────────
  private cast(e: PointerEvent) {
    const b = this.gl.domElement.getBoundingClientRect(); this.ray.setFromCamera(new T.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), this.cam);
    if (this.all) { for (const s of this.stations.values()) { const h = this.ray.intersectObject(s.body, true).find((x) => !(x.object as T.Line).isLine); if (h) return { point: h.point, object: { userData: { click: () => this.on.choose(s.id) } } as unknown as Pick }; } return null; }
    const h = this.ray.intersectObjects(this.stations.get(this.active)?.picks ?? [], false).find((x) => x.object.visible && x.object.parent?.visible !== false); return h ? { point: h.point, object: h.object as Pick } : null;
  }
  private listen() {
    const el = this.gl.domElement, on = <K extends keyof HTMLElementEventMap>(t: HTMLElement | Window, k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f as EventListener, o); this.off.push(() => t.removeEventListener(k, f as EventListener)); };
    const hover = (h: ReturnType<typeof this.cast>) => { const o = this.all ? null : h?.object ?? null; if (o !== this.hov) { this.hov?.userData.hover?.(false); this.hov = o; o?.userData.hover?.(true); } if (h && o) o.userData.move?.(h.point); el.style.cursor = this.drag?.moved ? 'grabbing' : h?.object.userData.click ? 'pointer' : 'grab'; this.wake(); };
    on(el, 'pointerdown', (e) => { this.drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false }; const s = this.stations.get(this.active); if (s) s.vy = 0; el.setPointerCapture(e.pointerId); });
    on(el, 'pointermove', (e) => { const d = this.drag; if (d) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) d.moved = true; const s = this.stations.get(this.active); if (d.moved && !this.all && s) { const dx = (e.clientX - d.lx) * 0.008; s.yaw += dx; s.vy = dx * 60; s.tilt = clamp(s.tilt + (e.clientY - d.ly) * 0.005, -0.35, 1.25); } d.lx = e.clientX; d.ly = e.clientY; } if (!d?.moved) hover(this.cast(e)); this.wake(); });
    on(el, 'pointerup', (e) => { const d = this.drag; this.drag = null; if (d && !d.moved) this.cast(e)?.object.userData.click?.(); this.wake(2500); }); on(el, 'pointercancel', () => { this.drag = null; }); on(el, 'pointerleave', () => hover(null));
    on(el, 'wheel', (e) => { if (this.all) return; e.preventDefault(); const s = this.stations.get(this.active); if (s) s.zoom = clamp(s.zoom * Math.exp(-e.deltaY * 0.0011), 0.6, 1.35); this.wake(); }, { passive: false });
    on(window, 'pointermove', (e) => { this.mx = e.clientX / innerWidth - 0.5; this.my = e.clientY / innerHeight - 0.5; });
    const ro = new ResizeObserver(() => this.resize()); ro.observe(this.host); this.off.push(() => ro.disconnect());
  }
  private resize() { this.w = Math.max(1, this.host.clientWidth); this.h = Math.max(1, this.host.clientHeight); this.gl.setPixelRatio(this.pr); this.gl.setSize(this.w, this.h); this.composer.setPixelRatio(this.pr); this.composer.setSize(this.w, this.h); this.smooth.uniforms.resolution.value.set(1 / (this.w * this.pr), 1 / (this.h * this.pr)); this.bloom.setSize((this.w * this.pr) / 2, (this.h * this.pr) / 2); this.cam.aspect = this.w / this.h; this.cam.updateProjectionMatrix(); this.wake(); }
  private wake(ms = 900) { this.busyUntil = Math.max(this.busyUntil, performance.now() + ms); }
  private to(a: number, b: number, k = 1) { return lerp(a, b, Math.min(1, this.damp * k)); }

  // ── one picture ──────────────────────────────────────────────────────────
  private cx = 0; private P = new T.Vector3(); private Q = new T.Vector3(); private A = new T.Vector3(); private B = new T.Vector3();
  private frame = (now: number) => {
    if (this.dead) return; this.raf = requestAnimationFrame(this.frame);
    // Nothing being used: 30 pictures a second is plenty (12 behind a wide panel), so other programs get the graphics chip.
    const busy = now < this.busyUntil || !!this.drag, gapMs = this.resting ? 1000 : !document.hasFocus() || (this.covered && !this.all) ? 80 : busy ? 0 : 30; if (now - this.last < Math.max(gapMs, this.lag) || this.chipBusy(now)) return;
    const raw = (now - this.last) / 1000, dt = Math.min(raw, this.wait ? 1.2 : 0.4); this.last = now; this.time += dt; if (!this.still) this.T0.value = this.time; this.damp = this.still ? 1 : 1 - Math.exp(-dt * 7.5);
    this.tune(raw, gapMs);
    this.wide = this.still ? +this.all : clamp(this.wide + (this.all ? dt : -dt) / 1.1, 0, 1); const k = ease(this.wide); this.theta = this.to(this.theta, this.turn, 0.42); this.room.rotation.y = this.theta;
    const d = 19, perPx = (2 * Math.tan(Math.PI / 9) * d) / this.h, fit = clamp((this.free.w * perPx) / 10.4, 0.34, 1.12), sx = this.still ? 0 : this.mx, sy = this.still ? 0 : this.my;
    // The table stands in the middle of the space the panels leave free.
    this.cx = this.to(this.cx, lerp(this.free.x + this.free.w / 2 - this.w / 2, 0, this.all ? 1 : 0), 0.8); if (Math.abs(this.cx) > 0.5) this.cam.setViewOffset(this.w, this.h, -this.cx, 0, this.w, this.h); else this.cam.clearViewOffset();
    const far = lerp(d * clamp(0.98 / Math.max(0.6, fit), 1, 1.5), Math.max(21, 30 / this.cam.aspect), k); this.P.set(sx * 1.1, 2.6 - sy * 0.8, far); this.Q.set(0, -0.62, 0); this.A.set(sx * 2.4, 3.6 - sy, far); this.B.set(0, -0.3, 0); this.cam.position.lerpVectors(this.P, this.A, k); this.cam.lookAt(this.Q.lerp(this.B, k)); this.cam.updateMatrixWorld();
    const t = this.still ? 0 : this.time; this.etched.rotation.z = t * 0.06; this.coreFade.value = k; this.core.visible = k > 0.01; this.core.scale.setScalar(0.2 + k * 0.4); this.coreRing.rotation.z = t * 0.35; (this.beam.material as T.MeshBasicMaterial).opacity = lerp(0.085, 0.05, k);
    for (const s of this.stations.values()) {
      const on = !this.all && s.id === this.active; s.k = this.still ? +on : clamp(s.k + (on ? dt / 1.05 : -dt / 0.55), 0, 1); const e = ease(s.k), b = s.body; b.visible = s.k > 0.004 || k > 0.02; if (!b.visible) { if (s.labels.some((l) => l.k)) this.placeLabels(s, 0); continue; }
      if (!this.drag?.moved) { s.yaw += s.vy * dt; s.vy *= Math.exp(-dt * 1.9); if (Math.abs(s.vy) > 0.05) this.wake(); } if (s.limit) { const c = clamp(s.yaw, s.yaw0 - s.limit, s.yaw0 + s.limit); if (c !== s.yaw) { s.yaw = c; s.vy *= -0.3; } }
      if (!on && s.k < 0.01 && !this.still) s.yaw = s.yaw0 + Math.sin(this.time * 0.4 + s.spot.x) * 0.3; b.rotation.set(this.to(b.rotation.x, s.tilt, 2.5), this.to(b.rotation.y, s.yaw, 2.5), 0); s.z = this.to(s.z, s.zoom);
      b.position.lerpVectors(s.spot, this.P.set(0, 0.15 + s.y, 0), e); b.scale.setScalar(lerp(0.3, Math.max(fit, 0.62) * s.z, e)); s.fade.value = Math.max(k * 0.95, e); s.rev.value = on && s.k < 1 ? lerp(TOP, 5.2, clamp(s.k * 1.15 - 0.12, 0, 1)) + (k > 0.02 ? k * 20 : 0) : 99; s.tick(t); b.updateMatrixWorld(); this.placeLabels(s, on ? clamp((s.k - 0.8) * 5, 0, 1) : 0);
    }
    this.arms.forEach((f) => f()); this.timed(() => this.composer.render(dt)); { const gl = this.gl.getContext() as WebGL2RenderingContext; this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); this.sent = performance.now(); gl.flush(); } this.on2?.(k);
  };
  private timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null; private query: WebGLQuery | null = null; private cost = 0; private seen = 0;
  /** How long the graphics chip itself worked on one picture (not how long we waited for it). */
  private timed(draw: () => void) {
    const gl = this.gl.getContext() as WebGL2RenderingContext; const q = this.timer && !this.query ? gl.createQuery() : null;
    if (q) gl.beginQuery(this.timer!.TIME_ELAPSED_EXT, q);
    draw();
    if (q) { gl.endQuery(this.timer!.TIME_ELAPSED_EXT); this.query = q; return; }
    if (this.query && gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE)) { const ms = gl.getQueryParameter(this.query, gl.QUERY_RESULT) / 1e6; if (!gl.getParameter(this.timer!.GPU_DISJOINT_EXT) && ms > 0 && ms < 2000 && (ms < Math.max(30, this.cost * 2.5) || ++this.spikes % 4 === 0)) { this.cost = this.cost ? lerp(this.cost, ms, 0.25) : ms; this.seen++; } gl.deleteQuery(this.query); this.query = null; }
  }
  /** Keeps the graphics chip at most about two thirds busy, so typing, scrolling and other programs stay quick: a struggling
      computer gets a less fine picture instead of a jerky one, and the detail comes back when there is room. */
  private tune(raw: number, gapMs: number) {
    this.count++; this.slow += Math.min(raw, 1); if (this.resting || (this.count < 40 && this.slow < 1) || this.time < 1.5) return;
    const ms = this.timer && this.seen > 3 ? this.cost : Math.max(0, this.slow / this.count * 1000 - gapMs) * 0.8; const { top } = this; this.count = 0; this.slow = 0; this.seen = 0;
    if (ms > 15 && this.pr > 0.55) { this.pr = Math.max(0.55, this.pr * clamp(Math.sqrt(12 / ms), 0.6, 0.93)); this.cost = 0; this.good = 0; this.need = Math.min(60, this.need * 1.5); this.resize(); }
    else if (ms < 8.5 && this.pr < top) { if (++this.good >= this.need) { this.pr = Math.min(top, this.pr * 1.12); this.cost = 0; this.good = 0; this.resize(); } } else this.good = 0;
    this.lag = ms > 26 ? Math.min(120, ms * 1.6) : 0;
  }
  private fence: WebGLSync | null = null; private sent = 0; private doneAt = 0; private wait = 0;
  /** Never more than one picture under way. When another program has the graphics chip (each picture takes long to come
      back), the room stands almost still, so the panels, typing and that other program keep their speed. */
  private chipBusy(now: number) {
    const gl = this.gl.getContext() as WebGL2RenderingContext;
    if (this.fence) {
      if (gl.getSyncParameter(this.fence, gl.SYNC_STATUS) !== gl.SIGNALED && now - this.sent < 8000) return true;
      gl.deleteSync(this.fence); this.fence = null; const took = now - this.sent; this.doneAt = now; this.wait = took > 180 ? 4000 : took > 90 ? took * 4 : 0;
    }
    return now - this.doneAt < this.wait;
  }
  private lag = 0; private spikes = 0;
  /** Called every picture with how far "show everything" is open; Workshop.tsx places the plate names with it. */
  on2?: (k: number) => void;
  /** Where a plate's small hologram is on screen, for its name. */
  spotOf(id: string) { const s = this.stations.get(id); if (!s) return null; this.P.copy(s.spot); this.P.y -= 1.35; this.P.project(this.cam); return { x: (this.P.x + 1) / 2 * this.w, y: (1 - this.P.y) / 2 * this.h }; }
  private placeLabels(s: Station, k: number) {
    const placed: { x: number; y: number; w: number }[] = []; const mid = this.h * 0.45; const many = s.data?.kind === 'items' && s.labels.length > 5; const spread = s.data?.kind === 'parts' || (s.data?.kind === 'items' && !many);
    // In a full grid a long name is cut to its own column (the list on the left has it whole).
    let cell = 0; if (many && k) { const at = (l: Label) => (this.P.copy(l.at).applyMatrix4(s.body.matrixWorld).project(this.cam).x + 1) / 2 * this.w; cell = Math.max(56, Math.round(Math.abs(at(s.labels[1]) - at(s.labels[0])) / 4) * 4 - 6); }
    for (const l of s.labels) {
      const v = l.on ? k : 0; if (!v && !l.k) continue;
      l.k = v; l.el.style.opacity = v > 0.99 ? '' : String(v); l.el.style.visibility = v ? 'visible' : 'hidden'; if (!v) continue;
      if (cell && l.max !== cell) { l.max = cell; l.el.style.maxWidth = `${cell}px`; l.el.style.fontSize = '13px'; l.el.style.paddingInline = '5px'; l.w = 0; }
      l.w ||= l.el.offsetWidth; const half = l.w / 2; this.P.copy(l.at).applyMatrix4(s.body.matrixWorld).project(this.cam);
      const lo = this.free.x + half + 6, hi = this.free.x + this.free.w - half - 6; let x = (this.P.x + 1) / 2 * this.w, y = (1 - this.P.y) / 2 * this.h; if (lo < hi) x = clamp(x, lo, hi);
      // Names never cover each other: a later one steps outwards until it is free.
      if (spread) { const out = y < mid ? -1 : 1; for (let n = 0; n < 9; n++) { const hit = placed.find((q) => Math.abs(q.x - x) < q.w / 2 + half + 3 && Math.abs(q.y - y) < 28); if (!hit) break; y = hit.y + out * 28.5; } placed.push({ x, y, w: l.w }); }
      l.el.style.transform = `translate(-50%,-50%) translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    }
  }
}
