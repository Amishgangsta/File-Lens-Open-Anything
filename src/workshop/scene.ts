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
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { tr } from '../locales/ui';
import { fill, type Activity } from './inspection';
import { FIRST_SCREEN, pictureTiles, type WebDisplay } from './webLab';
import { LAYER_SPAN, layerStart, STUFF, type Glyph, type HoloCell, type HoloData, type HoloPart, type Stuff } from './model';

const TAU = Math.PI * 2, TOP = -3.15, FLOOR = -5.25;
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
  activity?: Activity;
  focus?: (index: number) => void; pull?: (id: string | null) => void; apart?: (v: number) => void;
};
/** Where the hologram may be: across, and on an upright monitor also from where to where down. */
type Free = { x: number; w: number; y?: number; h?: number };
export type SceneEvents = { pick: (plate: string, id: string | null) => void; choose: (plate: string) => void; lens: (plate: string, cell: number) => void; empty: (plate: string) => void; lost: () => void };
type Disc = T.Group & { setFace: (map: T.Texture) => void; hit: Pick; r: number; fadeTo: (o: number, glow?: number) => void };

const VS = `varying vec2 vU;varying vec3 vW,vN,vC;void main(){vU=uv;vC=vec3(1.);vec4 p=vec4(position,1.);vec3 n=normal;
#ifdef USE_INSTANCING
p=instanceMatrix*p;
#endif
#ifdef USE_INSTANCING_COLOR
vC=instanceColor;
#endif
vec4 w=modelMatrix*p;vW=w.xyz;vN=mat3(modelMatrix)*n;gl_Position=projectionMatrix*viewMatrix*w;}`;
const FS = `uniform vec3 uC;uniform float uO,uF,uM,uT,uR,uK,uG,uB,uL;uniform sampler2D uMap;varying vec2 vU;varying vec3 vW,vN,vC;void main(){float d=uR-vW.y;if(d<0.)discard;vec3 c=uC*vC;float a=uO*uK;
if(uF>0.){float f=pow(1.-abs(dot(normalize(vN),normalize(cameraPosition-vW))),1.7);a*=mix(1.,.16+f*1.25,uF);}
if(uM>1.5){vec4 t=texture2D(uMap,vU,-.7);c=t.rgb*uC;a*=t.a;}else if(uM>.5)a*=texture2D(uMap,vU).a;
c*=uG*uL*(.93+.07*sin(vW.y*46.-uT*2.4));if(uB>.5){vec3 n=normalize(vN);c*=n.y>.5?1.15:.34+.3*abs(n.x);}c+=vec3(.5,.9,1.)*smoothstep(.22,0.,d)*(uB>.5?.4:1.4);gl_FragColor=vec4(c,a);}`;

// A picture is made in two full-size steps only, so that it can be drawn at up to 3840 × 2160 on a small graphics chip: the
// room itself, and one last step that smooths the edges, adds the glow, brings the light into the screen's range (the ACES
// curve as three.js has it) and guards the colours. The glow and the reflection in the floor are soft anyway and are worked
// out small.
const FLAT = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
/** What is bright enough to glow, small. Each of the four looks covers its own quarter, so no thin line is missed. */
const GLOWING = `uniform sampler2D tRoom;uniform vec2 d;varying vec2 v;vec3 lit(vec2 p){vec3 c=texture2D(tRoom,p).rgb;return c*smoothstep(.89,.9,dot(c,vec3(.2126,.7152,.0722)));}
void main(){gl_FragColor=vec4((lit(v+d)+lit(v-d)+lit(v+vec2(d.x,-d.y))+lit(v+vec2(-d.x,d.y)))*.25,1.);}`;
/** Colour guard: whatever light mixes with whatever, nothing drawn here can turn purple. (Plus a little grain against banding.) */
const LAST = `uniform sampler2D tRoom,tGlow;uniform vec2 e;varying vec2 v;
float most(vec3 c){return max(c.r,max(c.g,c.b));}vec3 see(vec2 p){vec3 c=texture2D(tRoom,p).rgb;return c/(1.+most(c));}float lum(vec3 c){return dot(c,vec3(.299,.587,.114));}
vec3 room(){if(e.x==0.)return texture2D(tRoom,v).rgb;vec3 m=see(v);float M=lum(m),a=lum(see(v-e)),b=lum(see(v+vec2(e.x,-e.y))),c=lum(see(v+vec2(-e.x,e.y))),d=lum(see(v+e)),lo=min(M,min(min(a,b),min(c,d))),hi=max(M,max(max(a,b),max(c,d)));
if(hi-lo>max(.03,hi*.12)){vec2 r=vec2(c+d-a-b,a+c-b-d);r=clamp(r/(min(abs(r.x),abs(r.y))+max((a+b+c+d)*.03125,.0078)),-8.,8.)*e;vec3 A=.5*(see(v-r/6.)+see(v+r/6.)),B=A*.5+.25*(see(v-r*.5)+see(v+r*.5));float k=lum(A),l=lum(B),far=.6*(hi-lo);
// Along a real edge the brightness stays about the same; around a small light it doesn't, and that one is left alone.
if(abs(k-M)<far)m=l<lo||l>hi||abs(l-M)>far?A:B;}return m/max(.001,1.-most(m));}
vec3 film(vec3 c){c*=1.1/.6;c=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*c;c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081);return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.);}
void main(){vec4 g=texture2D(tGlow,v);vec3 c=film(room()+g.rgb*g.a);c=mix(c*12.92,1.055*pow(c,vec3(.41666))-.055,step(.0031308,c));
c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/200.;float m=min(c.r,c.b);c.g=max(c.g,m+.4*max(0.,c.b-m));gl_FragColor=vec4(c,1.);}`;
/** The reflection in the floor, softened. */
const SOFT = `uniform sampler2D t;varying vec2 v;void main(){vec3 c=vec3(0.);for(int x=-1;x<=1;x++)for(int y=-2;y<=2;y++)c+=min(texture2D(t,v+vec2(float(x)*.0025,float(y)*.005)).rgb,vec3(1.4));gl_FragColor=vec4(c/15.,1.);}`;
const step = (fragmentShader: string, uniforms: Record<string, { value: unknown }>) => new T.ShaderMaterial({ vertexShader: FLAT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
const ONE = { value: 1 };
/** The letters of the 3D look, as in globals.css. */
const LETTERS = '"Saira Semi Condensed", "Arial Narrow", sans-serif';
/** The most detail that is ever drawn, in pixels. */
const FULL_4K = 3840 * 2160;

export class WorkshopScene {
  private gl: T.WebGLRenderer; private bloom: UnrealBloomPass; private quad = new FullScreenQuad();
  private seenRoom = new T.WebGLRenderTarget(4, 4, { type: T.UnsignedInt101111Type, format: T.RGBFormat }); private small = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, depthBuffer: false });
  private glowing = step(GLOWING, { tRoom: { value: this.seenRoom.texture }, d: { value: new T.Vector2() } }); private last4k = step(LAST, { tRoom: { value: this.seenRoom.texture }, tGlow: { value: null }, e: { value: new T.Vector2() } });
  private scene = new T.Scene(); private cam = new T.PerspectiveCamera(40, 1, 0.1, 400);
  private room = new T.Group(); private table = new T.Group(); private etched!: T.Mesh; private beam!: T.Mesh; private core = new T.Group(); private coreRing = new T.Group(); private coreFade = { value: 0 };
  private arms: (() => void)[] = []; private aim = new T.Vector3(0, 0.5, 0); private stations = new Map<string, Station>(); private order: string[] = [];
  private time = 0; private last = 0; private busyUntil = 0; private raf = 0; private damp = 0.12; private T0 = { value: 0 }; private wide = 1; private theta = 0; private turn = 0;
  private active = ''; private all = false; private covered = false; private free: Free = { x: 0, w: innerWidth }; private grow = 1; private mx = 0; private my = 0; private pr = 1; private top = 1; private own = 1; private tries = 0; private slow = 0; private count = 0; private calm = 0;
  private drag: { lastMove: number; x: number; y: number; lx: number; ly: number; moved: boolean } | null = null; private hov: Pick | null = null; private ray = new T.Raycaster(); private trash: { dispose: () => void }[] = []; private off: (() => void)[] = []; private still: boolean; private dead = false; private resting = false;
  private w = 1; private h = 1;

  constructor(private host: HTMLElement, private labelHost: HTMLElement, private on: SceneEvents) {
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches; this.pr = devicePixelRatio;
    this.gl = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.gl.toneMapping = T.ACESFilmicToneMapping; this.gl.toneMappingExposure = 1.1; host.append(this.gl.domElement);
    this.gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!this.dead) this.on.lost(); });
    this.scene.background = new T.Color('#04090c');
    // Signs are painted once, so their letters have to be there by then.
    for (const weight of [400, 600]) void document.fonts.load(`${weight} 90px ${LETTERS}`).catch(() => undefined);
    const pm = new T.PMREMGenerator(this.gl); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.48; pm.dispose();
    const glow = new T.PointLight('#9fe6ff', 57, 26, 1.7); glow.position.set(0, 0.5, 1); const rim = new T.DirectionalLight('#d8f3ff', 1.3); rim.position.set(-8, 10, -6); this.scene.add(glow, rim);
    // The threshold is already in `small`; the bloom only spreads that light, and the last step adds it.
    this.bloom = new UnrealBloomPass(new T.Vector2(4, 4), 0.25, 0.39, -1); this.bloom.blendMaterial.visible = false; this.last4k.uniforms.tGlow.value = this.bloom.renderTargetsHorizontal[0].texture;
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
  private light(s: Uniforms, c: string, o: { o?: number; f?: number; g?: number; map?: T.Texture; full?: boolean; solid?: boolean; normal?: boolean; bars?: boolean; line?: boolean } = {}) {
    return new T.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: !!o.solid, blending: o.solid || o.normal ? T.NormalBlending : T.AdditiveBlending, side: T.DoubleSide,
      uniforms: { uC: { value: new T.Color(c) }, uO: { value: o.o ?? 1 }, uF: { value: o.f ?? 0 }, uM: { value: o.map ? (o.full ? 2 : 1) : 0 }, uMap: { value: o.map ?? null }, uG: { value: o.g ?? 1 }, uB: { value: o.bars ? 1 : 0 }, uL: o.line ? this.thin : ONE, uT: this.T0, uR: s.rev, uK: s.fade } });
  }
  private line(s: Uniforms, pts: T.Vector3[], c: string, o = {}) { return new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), this.light(s, c, { ...o, line: true })); }
  private ringPts(r: number, z: number, n = 96) { const p: T.Vector3[] = []; for (let i = 0; i < n; i++) for (const k of [i, i + 1]) { const a = (k / n) * TAU; p.push(new T.Vector3(Math.cos(a) * r, Math.sin(a) * r, z)); } return p; }

  // ── the room ─────────────────────────────────────────────────────────────
  private buildRoom() {
    const { room } = this; this.scene.add(room);
    // The horizon stays fixed behind the windows while the turntable rotates.
    const city = this.photo(new URL('./nyc-from-above.webp', import.meta.url));
    const sky = new T.MeshBasicMaterial({ map: city, color: '#e4e8f2' });
    this.put(this.scene, new T.PlaneGeometry(152.04, 42), sky, -11, -7.7, -37).renderOrder = 2; // after the floor and the things on it: what they hide is never worked out
    const ti = this.metal('#59666d', { roughness: 0.45 }), dark = this.metal('#10181c', { roughness: 0.6 }), red = this.metal('#b3130c', { metalness: 0.55, roughness: 0.25 });
    const post = new T.BoxGeometry(0.32, 21, 0.5); for (let i = 0; i < 20; i++) { const a = ((i + 0.5) / 20) * TAU; this.put(room, post, ti, Math.sin(a) * 31, FLOOR + 10.5, Math.cos(a) * 31).rotation.y = a; }
    const hoop = (r: number, t: number, y: number, m: T.Material) => { this.put(room, new T.TorusGeometry(r, t, 8, 160), m, 0, y).rotation.x = Math.PI / 2; };
    hoop(31, 0.2, FLOOR + 0.1, dark); hoop(31, 0.1, FLOOR + 3.2, ti); hoop(31, 0.7, FLOOR + 21, dark); hoop(30.2, 0.05, FLOOR + 20.2, this.lit('#a8e6ff', 2.2));
    for (let i = 0; i < 5; i++) {
      const a = (i * TAU) / 5 + 0.5, g = new T.Group(); g.position.set(Math.sin(a) * 26, FLOOR, Math.cos(a) * 26); g.rotation.y = a + Math.PI; room.add(g);
      this.put(g, new T.BoxGeometry(8, 0.16, 2.2), ti, 0, 2.5); this.put(g, new T.BoxGeometry(7.6, 0.04, 0.04), this.lit(ICE, 1.4), 0, 2.38, 1.1); for (const x of [-3.4, 3.4]) this.put(g, new T.BoxGeometry(0.14, 2.5, 1.9), dark, x, 1.25);
      this.put(g, new T.BoxGeometry(1.9, 1.5, 1.7), dark, -2, 1.4); for (let k = 0; k < 3; k++) this.put(g, new T.BoxGeometry(1.5, 0.05, 0.05), k === 2 ? red : ti, -2, 1 + k * 0.45, 0.88);
      this.put(g, new T.CylinderGeometry(0.5, 0.5, 0.9, 32), dark, 1.2, 3); this.put(g, new T.TorusGeometry(0.42, 0.06, 10, 40), this.lit(ICE, 1.2), 1.2, 3.47).rotation.x = Math.PI / 2;
    }
    const floor = new Reflector(new T.CircleGeometry(31, 96), { textureWidth: 768, textureHeight: 432, clipBias: 0.003, multisample: 0, shader: { name: 'polish', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: 'uniform mat4 textureMatrix;varying vec4 u;varying vec3 w;void main(){u=textureMatrix*vec4(position,1.);vec4 q=modelMatrix*vec4(position,1.);w=q.xyz;gl_Position=projectionMatrix*viewMatrix*q;}',
      fragmentShader: 'uniform sampler2D tDiffuse;varying vec4 u;varying vec3 w;void main(){vec2 p=u.xy/u.w,e=vec2(.65/768.,.65/432.);vec3 c=(texture2D(tDiffuse,p+e).rgb+texture2D(tDiffuse,p-e).rgb+texture2D(tDiffuse,p+vec2(e.x,-e.y)).rgb+texture2D(tDiffuse,p+vec2(-e.x,e.y)).rgb)*.25;vec3 v=normalize(cameraPosition-w);float f=mix(.12,.6,pow(1.-abs(v.y),2.));float r=length(w.xz);float l=smoothstep(.05,0.,abs(r-9.))+.5*smoothstep(.03,0.,abs(r-9.5));gl_FragColor=vec4(vec3(.004,.010,.013)+c*f+l*vec3(.05,.2,.28),1.);}' } });
    const soft = new T.WebGLRenderTarget(768, 432, { type: T.HalfFloatType, depthBuffer: false }), soften = step(SOFT, { t: { value: floor.getRenderTarget().texture } }), mirror = floor.onBeforeRender; this.trash.push(soft, soften);
    floor.onBeforeRender = (...a) => { mirror.apply(floor, a); const to = this.gl.getRenderTarget(); this.draw(soften, soft); this.gl.setRenderTarget(to); };
    (floor.material as T.ShaderMaterial).uniforms.tDiffuse.value = soft.texture; floor.renderOrder = 1;
    floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR; this.scene.add(floor); this.trash.push(floor);
  }

  // Optical artwork is local to the renderer and shared by the moving assemblies.
  private optics = new Map<string,T.Texture>();
  /** A picture that is unpacked beside the drawing, so that a big one doesn't hold up the window. */
  private photo(url: URL) {
    const map = new T.Texture(), img = new Image(); map.colorSpace = T.SRGBColorSpace; map.flipY = false; map.anisotropy = Math.min(8, this.gl.capabilities.getMaxAnisotropy()); this.trash.push(map); img.src = url.href;
    void img.decode().then(() => createImageBitmap(img, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })).then((b) => { if (this.dead) { b.close(); return; } map.image = b; map.onUpdate = () => { map.onUpdate = null; b.close(); }; map.needsUpdate = true; this.wake(600); }, () => undefined);
    return map;
  }
  private opticalMap(url: URL) {
    const existing = this.optics.get(url.href);
    if (existing) return existing;
    const map = this.photo(url);
    this.optics.set(url.href,map);
    return map;
  }

  // Sample a photographed ellipse in the plane of a real circular surface.
  // Each radial band gets its own UVs so the rim stays round under camera tilt.
  private opticalDisc(radius:number, cx:number, cy:number, rx:number, ry:number, perspective=0) {
    const geo = new T.RingGeometry(0, radius, 96, 10);
    const {position,uv} = geo.attributes;
    for (let i=0;i<position.count;i++) {
      const x = position.getX(i)/radius, y = position.getY(i)/radius;
      const depth = 1+y*perspective;
      uv.setXY(i,cx+rx*x/depth,1-cy+ry*y/depth);
    }
    return geo;
  }

  private buildTable() {
    const { table } = this; this.scene.add(table); table.scale.set(.88,.90,.88); table.position.y = -.32;
    const steel = this.metal('#52677b',{roughness:.22});
    const graphite = this.metal('#142231',{roughness:.34});
    const lip = (r:number,t:number,y:number,m:T.Material) => {
      this.put(table,new T.TorusGeometry(r,t,8,144),m,0,TOP+y).rotation.x=Math.PI/2;
    };
    const shell = (profile:number[][], material:T.Material) => {
      const points = profile.map(([r,y]) => new T.Vector2(r,y+TOP));
      this.put(table,new T.LatheGeometry(points,144),material);
    };
    shell([[0,-2.17],[4.68,-2.17],[4.77,-2.04],[4.77,-1.92],[4.54,-1.61],
      [4.49,-1.39],[4.49,-.83],[4.74,-.57],[4.99,-.48],[5.1,-.24],[5.1,-.1],[5,0],[0,0]],graphite);
    shell([[4.75,-2.08],[4.82,-2],[4.82,-1.94],[4.76,-1.86]],steel);
    shell([[4.76,-.55],[5,-.48],[5.13,-.23],[5.13,-.15],[5.08,-.08],[4.96,-.012]],steel);
    lip(5.1,.034,-.09,steel); lip(4.86,.029,.025,this.lit('#b2e8ff',2.45));
    lip(4.61,.024,-.7,graphite); lip(4.51,.028,-1.26,steel);
    lip(4.64,.036,-1.72,this.lit('#90dbff',1.95));
    lip(4.75,.018,-1.86,steel);
    const surface = this.opticalMap(new URL('./projector.webp',import.meta.url));
    const face = this.opticalDisc(4.99,275/551,45/198,253/551,48/198,.255);
    this.put(table,face,new T.MeshBasicMaterial({map:surface}),0,TOP+.007).rotation.x=-Math.PI/2;
    // Recessed index marks rotate with the spindle and give dragging a visible reference.
    const slots = new T.InstancedMesh(new T.BoxGeometry(.23,.18,.05), this.metal('#101b26'), 60);
    const mark = new T.Object3D();
    for (let i=0; i<60; i++) {
      const angle = TAU*i/60;
      mark.position.set(Math.sin(angle)*4.49, TOP-.92, Math.cos(angle)*4.49);
      mark.rotation.y = angle; mark.updateMatrix(); slots.setMatrixAt(i,mark.matrix);
    }
    table.add(slots); this.trash.push(slots);
    this.put(table, new T.BoxGeometry(.13,.38,.08), graphite, 0, TOP-1.70, 4.65);
    const marks = this.canvas(2048, 2048, (g) => {
      const w = 1024; g.scale(2, 2); g.translate(w / 2, w / 2); g.strokeStyle = '#fff'; const u = w / 2 / 4.9; for (const [r, l, a] of [[4.4, 1.5, 0.5], [3.1, 1, 0.3], [1.7, 2.5, 0.6], [1.2, 1, 0.4]]) { g.globalAlpha = a; g.lineWidth = l; g.beginPath(); g.arc(0, 0, r * u, 0, TAU); g.stroke(); }
      for (let i = 0; i < 180; i++) { const a = (i / 180) * TAU, b = i % 15 ? 0.14 : 0.42; g.globalAlpha = i % 15 ? 0.32 : 0.8; g.lineWidth = 1.5; g.beginPath(); g.moveTo(Math.cos(a) * 4.4 * u, Math.sin(a) * 4.4 * u); g.lineTo(Math.cos(a) * (4.4 - b) * u, Math.sin(a) * (4.4 - b) * u); g.stroke(); }
      g.lineWidth = 17; g.globalAlpha = 0.32; for (let i = 0; i < 10; i++) { g.beginPath(); g.arc(0, 0, 1.45 * u, (i / 10) * TAU + 0.06, ((i + 1) / 10) * TAU - 0.06); g.stroke(); }
    });
    this.etched = this.put(table, new T.CircleGeometry(4.8, 96), new T.MeshBasicMaterial({ map: marks, color: ICE, opacity:.48, transparent: true, blending: T.AdditiveBlending, depthWrite: false }), 0, TOP + .02); this.etched.rotation.x = -Math.PI / 2;
    const ray = this.canvas(4, 128, (g, w, h) => { const l = g.createLinearGradient(0, 0, 0, h); l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(0.7, 'rgba(255,255,255,.18)'); l.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = l; g.fillRect(0, 0, w, h); });
    const pool = this.canvas(256,256,(ctx) => {
      const gradient = ctx.createRadialGradient(128,128,0,128,128,128);
      gradient.addColorStop(0, '#ffffff'); gradient.addColorStop(.17, '#99e4ffe6');
      gradient.addColorStop(.5, '#55adff45'); gradient.addColorStop(1, '#007aff00');
      ctx.fillStyle = gradient; ctx.fillRect(0,0,256,256);
    });
    this.put(table,new T.PlaneGeometry(5,5),new T.MeshBasicMaterial({map:pool,opacity:.55,transparent:true,blending:T.AdditiveBlending,depthWrite:false}),0,TOP+.04).rotation.x = -Math.PI/2;
    this.beam = this.put(table, new T.CylinderGeometry(2.85, .36, 5.4, 80, 1, true), new T.MeshBasicMaterial({ map: ray, color: '#91ddff', transparent: true, opacity: 0.085, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }), 0, TOP + 2.7);
  }

  private buildArms() {
    const key = new T.DirectionalLight('#e4efff', 1.65);
    key.position.set(5, 8, 7); this.scene.add(key);
    const bearing = this.metal('#111d28', { roughness: .24 });
    const finish = (url: URL) => new T.MeshBasicMaterial({ map: this.photo(url), alphaTest: .45, color: new T.Color(1.14,1.14,1.14) });
    const leftSkin = finish(new URL('./arm-left.webp', import.meta.url));
    const rightSkin = finish(new URL('./arm-right.webp', import.meta.url));
    const rightLinks = finish(new URL('./arm-right-upper.webp', import.meta.url));

    // Coordinates are measured in the original photographs, from the upper left.
    // Each link has a rigid profile, depth and a local origin at its bearing.
    type Point = [number,number];
    const scale = .0205;
    this.arms = [-1,1].map(sd => {
      const left = sd < 0;
      const baseSkin = left ? leftSkin : rightSkin;
      const skin = left ? leftSkin : rightLinks;
      const floor: Point = left ? [112,433] : [198,438];
      const shoulder: Point = left ? [124,299] : [181,301];
      const elbow: Point = left ? [83,119] : [245,120];
      const knuckle: Point = left ? [184,34] : [137,34];
      const wrist: Point = left ? [247,84] : [54,98];
      const mount = new T.Group();
      mount.name = left ? 'Left scanner' : 'Right scanner';
      mount.position.set(sd*6.42, FLOOR+.045, -2.45);
      this.scene.add(mount);
      const housing = new T.Group();
      mount.add(housing);
      const joint = (parent: T.Group, origin: Point, pivot: Point, radius: number) => {
        const g = new T.Group();
        g.position.set((pivot[0]-origin[0])*scale,(origin[1]-pivot[1])*scale,0);
        parent.add(g);
        this.put(g,new T.CylinderGeometry(radius,radius,.48,36),bearing,0,0,-.27).rotation.x=Math.PI/2;
        return g;
      };
      const lower = joint(housing,floor,shoulder,.67);
      const upper = joint(lower,shoulder,elbow,.47);
      const forearm = joint(upper,elbow,knuckle,.49);
      const head = joint(forearm,knuckle,wrist,.35);

      const plate = (parent:T.Group, origin:Point, outline:Point[], depth:number, front:number, material=skin) => {
        const base = material === rightSkin;
        const width = left ? 306 : base ? 312 : 282;
        const height = left ? 441 : base ? 447 : 348;
        // The right upper detail has a two-pixel offset from the full pedestal shot.
        const dx = !left && !base ? -2 : 0;
        const path = new T.Shape(outline.map(([x,y]) => new T.Vector2((x-origin[0])*scale,(origin[1]-y)*scale)));
        const geo = new T.ExtrudeGeometry(path, {depth, bevelEnabled:false});
        const {position,uv} = geo.attributes;
        for (let i=0;i<position.count;i++) {
          uv.setXY(i,(position.getX(i)/scale+origin[0]+dx)/width,1-(origin[1]-position.getY(i)/scale)/height);
        }
        const part = new T.Mesh(geo,material); // the sides too: where the outline reaches past the photograph, nothing is drawn
        part.position.z = front-depth;
        parent.add(part);
      };
      plate(housing,floor,left
        ? [[2,441],[1,403],[34,390],[34,342],[78,302],[118,289],[157,311],[194,366],[194,441]]
        : [[101,447],[99,399],[130,331],[160,302],[214,290],[283,346],[283,402],[312,407],[312,447]],.48,-.015,baseSkin);
      plate(lower,shoulder,left
        ? [[51,116],[103,104],[146,201],[173,270],[176,314],[155,333],[108,340],[79,323],[75,290]]
        : [[221,95],[280,123],[263,202],[231,283],[220,330],[188,344],[139,330],[127,300],[134,245]],.4,.025);
      plate(upper,elbow,left
        ? [[44,127],[48,87],[144,9],[185,1],[188,48],[122,125],[92,147],[64,148]]
        : [[137,9],[169,10],[267,77],[282,111],[278,146],[236,149],[210,129],[201,105],[126,50]],.34,.058);
      plate(forearm,knuckle,left
        ? [[149,19],[175,1],[211,1],[284,67],[284,94],[244,107],[226,100],[184,62],[160,63],[149,47]]
        : [[22,102],[26,70],[91,29],[110,1],[152,1],[174,25],[165,60],[134,68],[85,105],[68,115]],.31,.09);
      plate(head,wrist,left
        ? [[224,84],[234,65],[261,61],[287,80],[306,121],[306,150],[257,157],[227,103]]
        : [[1,170],[1,128],[29,79],[54,75],[78,89],[75,117],[58,173]],.27,.125);
      // Recessed light inside each cylindrical scanner. The optical face follows the wrist.
      const aperture: Point = left ? [280,134] : [30,151];
      const lens = this.put(head,new T.TorusGeometry(.49,.018,8,56),this.lit('#a8eaff',2.6),
        (aperture[0]-wrist[0])*scale,(wrist[1]-aperture[1])*scale,.14);
      lens.scale.y=.35; lens.rotation.z=left ? .48 : -.46;
      // The plate outlines share the bearing centers. Joint rotations never stretch
      // the photographs, and the turntable's pointer-controlled yaw stays separate.
      const period = left ? 6.7 : 9.1;
      return () => {
        const clock = this.still ? 0 : this.time;
        const cycle = (clock/period + (left ? .12 : .72)) % 1;
        const sweep = ease(clamp((cycle-.08)/.33,0,1)) - ease(clamp((cycle-.56)/.39,0,1));
        const station = this.stations.get(this.active);
        const inspection = !this.all && station?.activity?.state === 'working';
        const lift = this.still ? 0 : (sweep-.5)*(inspection ? .92 : .19);
        const reach = this.still ? 0 : Math.sin(clock*(left ? 1.23 : .81)+sd)*(inspection ? .16 : .036);
        const rate = left ? .36 : .49;
        const follow = clamp(this.aim.x,-2,2) * .022;
        housing.rotation.y = this.to(housing.rotation.y,-sd*.12+reach*.34,rate);
        lower.rotation.z = this.to(lower.rotation.z,-sd*(lift*.16+reach*.51)-follow,rate);
        upper.rotation.z = this.to(upper.rotation.z,-sd*(lift*.38-reach*.75),rate);
        forearm.rotation.z = this.to(forearm.rotation.z,-sd*(lift*.39+reach*.48),rate);
        head.rotation.z = this.to(head.rotation.z,sd*(lift*1.22+reach*.4),rate);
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
    s.labels.forEach((l) => l.el.remove()); s.labels = []; s.picks = []; s.dispose.forEach((f) => f()); s.dispose = []; s.focus = s.pull = s.apart = undefined; s.tick = () => {}; if (this.hov && s.id === this.active) this.hov = null;
    s.body.traverse((o) => { const m = o as T.Mesh; m.geometry?.dispose(); for (const x of [m.material].flat()) (x as T.Material | undefined)?.dispose(); }); s.body.clear();
  }
  setData(id: string, data: HoloData) {
    const s = this.stations.get(id); if (!s || s.data === data) return;
    const same = s.data?.kind === data.kind; this.clear(s); s.data = data;
    const pose = (yaw: number, tilt: number, limit: number, y = 0) => { s.yaw0 = yaw; s.tilt0 = tilt; s.limit = limit; s.y = y; if (!same) { s.yaw = yaw; s.tilt = tilt; } };
    if (data.kind === 'parts') { pose(0, .075, 0, .65); if (data.display) {
        pose(0, 0, .95, .45);
        this.webPanels(s, data.display, data.parts);
      } else if (data.web) this.webFiles(s, data.parts); else this.parts(s, data.parts); } else if (data.kind === 'xray') { pose(0.3, 0.72, 0, -0.5); this.xray(s, data.cells); }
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
    return this.canvas(1024, 1024, (g) => {
      const w = 512; g.scale(2, 2); g.translate(w / 2, w / 2); g.fillStyle = g.strokeStyle = '#fff'; const R = w / 2 - 4, arc = (r: number, a: number, b: number, l: number, o: number) => { g.globalAlpha = o; g.lineWidth = l; g.beginPath(); g.arc(0, 0, r, a, b); g.stroke(); };
      for (const r of [22,39,60,115,173,221,244]) arc(r, 0, TAU, r === 244 ? 3 : 1.4, .8);
      for (let i=0; i<144; i++) arc(i%6 ? 235 : 231, i*TAU/144, i*TAU/144+.007, i%6 ? 4 : 11, .7);
      if (kind === 'code') for (let r = 62; r < R - 6; r += 13) { let a = rnd(r, seed) * TAU; const e = a + TAU - 0.12; while (a < e) { const l = (14 + rnd(a * 9, r) * 66) / r; arc(r, a, Math.min(e, a + l), 5.5, 0.2 + rnd(r, a) * 0.75); a += l + 10 / r; } }
      if (kind === 'data') for (let r = 64; r < R - 12; r += 24) { const n = Math.floor(r / 7); for (let i = 0; i < n; i++) { const a = (i / n) * TAU, p = TAU / n; arc(r, a + 0.012, a + p * 0.86, 17, 0.14); if (rnd(i, r + seed) > 0.4) arc(r, a + 0.03, a + p * (0.2 + rnd(r, i) * 0.6), 6, 0.9); } }
      if (kind === 'text') for (let r = 66; r < R - 8; r += 20) { let a = rnd(r, seed); const e = a + TAU - 0.1; while (a < e) { const l = (8 + rnd(a, r) * 34) / r; arc(r, a, Math.min(e, a + l), 3.5, 0.5 + rnd(r, a) * 0.45); a += l + 7 / r; } }
      if (kind === 'packed') for (let r = 74; r < R - 16; r += 43) { const n = Math.floor((r * TAU) / 46); for (let i = 0; i < n; i++) { const v = rnd(i + seed, r); g.save(); g.rotate((i / n) * TAU); g.translate(0, -r); g.globalAlpha = 0.3 + v * 0.7; g.beginPath(); if (v > 0.6) g.arc(0, 0, 15, 0, TAU); else if (v > 0.3) g.rect(-14, -14, 28, 28); else { g.moveTo(0, -16); g.lineTo(16, 13); g.lineTo(-16, 13); g.closePath(); } if (rnd(r, i) > 0.5) g.fill(); else { g.lineWidth = 2.5; g.stroke(); } g.restore(); } }
      if (kind === 'head') { arc(R - 14, 0, TAU, 12, 0.9); for (let i = 0; i < 60; i++) { const a = (i / 60) * TAU; arc(R - 40, a, a + 0.03, i % 5 ? 10 : 26, 0.8); } arc(R * 0.62, 0, TAU, 2, 0.7); arc(R * 0.5, -2, 1.2, 22, 0.55); arc(R * 0.38, 1, 3.6, 10, 0.8); }
      if (kind === 'empty') for (let i = 0; i < 72; i++) { const a = (i / 72) * TAU; g.globalAlpha = 0.4; g.lineWidth = 1.5; g.beginPath(); g.moveTo(Math.cos(a) * 62, Math.sin(a) * 62); g.lineTo(Math.cos(a + 0.35) * (R - 6), Math.sin(a + 0.35) * (R - 6)); g.stroke(); }
    }, s.dispose);
  }
  private disc(s: Station, kind: Stuff, r: number, th: number, seed: number, color = STUFF[kind].color, texture?: T.Texture): Disc {
    const g = new T.Group() as Disc, mats: [T.ShaderMaterial, number][] = [], r0 = 0.24 * r;
    const mk = (geo: T.BufferGeometry, m: T.ShaderMaterial) => { const q = new T.Mesh(geo, m); mats.push([m, m.uniforms.uO.value as number]); g.add(q); return q; };
    mk(new T.CylinderGeometry(r, r, th, 72, 1, true), this.light(s, color, { f: 0.85, o: 0.8 })).rotation.x = Math.PI / 2;
    mk(new T.RingGeometry(r0, r, 72), this.light(s, '#0a2a38', { o: 0.42, normal: true })).position.z = -th / 2;
    if (texture) {
      const glass = this.opticalMap(new URL('./glass-layer.webp',import.meta.url));
      mk(this.opticalDisc(r,.5,.44,.476,.35,.10),
        this.light(s,WHITE,{map:glass,full:true,o:.76,g:1.16})).position.z=.002;
    }
    const faceMaterial = this.light(s, color, {map: texture ?? this.face(s,kind,seed),o:texture ? .46 : .8});
    g.setFace = (map) => { faceMaterial.uniforms.uMap.value = map; };
    mk(new T.CircleGeometry(r,72),faceMaterial).position.z = th/2 + .005;
    const e = this.line(s, [...this.ringPts(r, th / 2), ...this.ringPts(r, -th / 2), ...this.ringPts(r0, th / 2, 48)], color, { g: 1.15 }); mats.push([e.material as T.ShaderMaterial, 1]); g.add(e);
    const hit = this.put(g, new T.CylinderGeometry(r, r, th + 0.12, 32), new T.MeshBasicMaterial({ visible: false })); hit.rotation.x = Math.PI / 2; g.hit = hit as Pick; g.r = r;
    let op = 1, gl = 1; g.fadeTo = (o, glow = 1) => { op = this.to(op, o); gl = this.to(gl, glow); mats.forEach(([m, b]) => { m.uniforms.uO.value = b * op; m.uniforms.uG.value = gl; }); g.visible = op > 0.015; }; return g;
  }

  /** A website over the projector: what the hidden browser shows right now, one page at every width, or that page taken
      apart into what was recorded of it. A loose picture to look at; the exact numbers are in the panels. */
  private webPanels(s: Station, show: WebDisplay, parts: HoloPart[]) {
    type Pose = { x?: number; y?: number; z?: number; yaw?: number; tilt?: number; size?: number };
    const tower = show.mode === 'Layers', updates: ((t: number) => void)[] = []; let chosen: string | null = null, apart = 1, gone = false, began: number | null = null, scan = -9;
    s.dispose.push(() => { gone = true; }); s.pull = (id) => { chosen = id; }; s.apart = (v) => { apart = v; };
    /** One sheet of glass. `front` is where it goes when it is chosen; the others step back into the dark meanwhile. */
    const panel = (id: string, w: number, h: number, rest: Pose, front: Pose, map?: T.Texture, titleAt?: number) => {
      const g = new T.Group(), rim = new T.BoxGeometry(w + 0.035, h + 0.035, 0.06); s.body.add(g);
      const glass = this.light(s, map ? '#d5dce0' : '#124065', { map, full: !!map, normal: true, o: map ? 0.98 : 0.67 }), edge = this.light(s, ICE, { o: 0.95, line: true }); let hot = false, dim = 1, size = 1;
      const face = this.put(g, new T.PlaneGeometry(w, h), glass); g.add(new T.LineSegments(new T.EdgesGeometry(rim), edge)); rim.dispose();
      const click = () => this.on.pick(s.id, chosen === id ? null : id), hover = (v: boolean) => { hot = v; }; if (id) this.pickable(s, face, click, hover);
      const name = parts.find((p) => p.id === id)?.name, label = name && titleAt !== undefined ? this.label(s, name, 'web-panel', ICE, new T.Vector3(), click, hover) : null, extra: T.ShaderMaterial[] = [];
      g.position.set(rest.x ?? 0, rest.y ?? 0, rest.z ?? 0); g.rotation.set(rest.tilt ?? 0, rest.yaw ?? 0, 0);
      updates.push(() => {
        const on = !!id && chosen === id, at = on ? front : rest, y = (at.y ?? 0) * (tower && !on ? 0.38 + 0.62 * apart : 1), passed = !tower || on || scan < (rest.y ?? 0) + 0.2;
        g.position.set(this.to(g.position.x, at.x ?? 0), this.to(g.position.y, y), this.to(g.position.z, (at.z ?? 0) + (hot && !on ? 0.2 : 0))); g.rotation.set(this.to(g.rotation.x, at.tilt ?? 0), this.to(g.rotation.y, at.yaw ?? 0), 0);
        size = this.to(size, at.size ?? 1); if (id) g.scale.setScalar(size); dim = this.to(dim, chosen && !on ? 0.22 : passed ? 1 : 0.3);
        glass.uniforms.uO.value = (map ? 0.98 : 0.67) * dim; for (const m of [edge, ...extra]) m.uniforms.uO.value = 0.9 * dim; edge.uniforms.uC.value.set(on || hot ? WHITE : ICE); edge.uniforms.uG.value = (on || hot ? 2 : 1) + (tower && scan > -5 ? 2.2 * Math.exp(-Math.pow((scan - y) / 0.4, 2)) : 0);
        if (label) { label.at.set(g.position.x, g.position.y + titleAt! * size, g.position.z); label.on = !chosen || on; label.el.classList.toggle('on', on); }
      });
      return { g, extra };
    };
    /** Glass with a picture on it. Without a height the whole picture is shown and the sheet takes its shape. */
    const picture = (id: string, w: number, h: number, rest: Pose, front: Pose, titleAt?: number) => {
      const map = this.canvas(4, 4, (c) => { c.fillStyle = '#0d2b43'; c.fillRect(0, 0, 4, 4); }, s.dispose), { g } = panel(id, w, h, rest, front, map, titleAt); let last = 0;
      return (src: string, height?: number) => {
        if (!/^data:image\/(png|jpeg);base64,/.test(src)) return; const img = new Image(), mine = ++last;
        img.onload = () => {
          if (gone || mine !== last) return; const c = map.image as HTMLCanvasElement, sh = Math.min(height || img.naturalHeight, img.naturalHeight), k = Math.min(1, 1600 / img.naturalWidth, 1600 / sh), cw = Math.max(1, Math.round(img.naturalWidth * k)), ch = Math.max(1, Math.round(sh * k));
          if (cw !== c.width || ch !== c.height) { map.dispose(); c.width = cw; c.height = ch; } // a texture keeps the size of its first upload
          if (!height) g.scale.x = (img.naturalWidth / sh) * (h / w);
          c.getContext('2d')!.drawImage(img, 0, 0, img.naturalWidth, sh, 0, 0, cw, ch); map.needsUpdate = true; this.wake();
        };
        img.src = src;
      };
    };
    if (show.mode === 'Live') {
      const put = picture('', 7.8, 5.1, {}, {}), bar = this.put(s.body, new T.PlaneGeometry(7.9, 0.035), this.light(s, WHITE, { g: 2.4 }), 0, 0, 0.08); let last = '';
      updates.push((t) => { const a = s.activity; if (a?.frame && a.frame.data !== last) put(last = a.frame.data); bar.visible = !this.still && a?.state === 'working'; bar.position.y = 2.5 - ((t / 2.8) % 1) * 5; });
    } else if (show.mode === 'Devices') {
      const tall = { desktop: 3.5, tablet: 3.85, phone: 4.05 }, list = show.shots.map((v) => { const px = Math.min(v.height, FIRST_SCREEN[v.view]); return { v, px, h: tall[v.view], w: tall[v.view] * v.width / px }; });
      const gap = 0.3, wide = list.reduce((a, p) => a + p.w, 0) + gap * (list.length - 1), k = Math.min(1.25, 10.1 / wide); let x = -wide / 2;
      for (const { v, px, w, h } of list) { const mid = x + w / 2; x += w + gap; picture(v.view, w * k, h * k, { x: mid * k, yaw: -mid / wide * 0.42 }, { z: 3, size: Math.min(1.5, 5.1 / (h * k), 7.6 / (w * k)) }, (h * k) / 2 + 0.36)(v.dataUrl!, px); }
    } else if (show.shots.length) {
      const shot = show.shots[0], spec = show.spec, px = Math.min(shot.height, spec?.viewport.height ?? FIRST_SCREEN[shot.view]), ratio = shot.width / px, h = spec ? 3.15 : 4.4;
      picture(shot.view, h * ratio, h, { y: spec ? 1.66 : 0.38 }, { y: 0.5, z: 3, size: Math.min(4.7 / h, 7.4 / (h * ratio)) })(shot.dataUrl!, px);
      if (spec) {
        const tiles = pictureTiles(spec, shot.width, px), maps = tiles.map((_, i) => { const at = i - (tiles.length - 1) / 2, map = this.canvas(960, 640, () => {}, s.dispose); panel('media', 1.85, 1.23, { x: at * 2.04, y: -0.37, z: 1.08, yaw: -at * 0.24 }, { x: at * 2.95, y: 0.5, z: 3, size: 1.5 }, map); return map; });
        if (tiles.length) {
          const img = new Image(); img.onload = () => {
            if (gone) return; tiles.forEach(({ x1, x2, y1, y2 }, i) => { const c = (maps[i].image as HTMLCanvasElement).getContext('2d')!, f = Math.min(960 / (x2 - x1), 640 / (y2 - y1)), w = (x2 - x1) * f, ih = (y2 - y1) * f; c.fillStyle = '#081a2b'; c.fillRect(0, 0, 960, 640); c.drawImage(img, x1, y1, x2 - x1, y2 - y1, (960 - w) / 2, (640 - ih) / 2, w, ih); maps[i].needsUpdate = true; }); this.wake();
          }; img.src = shot.dataUrl!;
        }
        // Every measured element as an outline box: pictures stand out most, then buttons and fields.
        const W = 6.1, H = W / ratio > 3.4 ? 3.4 : W / ratio, { g, extra } = panel('layout', W, H, { y: -1.62, yaw: -0.12, tilt: -1.26 }, { y: 0.5, z: 3, size: 1.2 }), pts: number[] = [];
        for (const b of spec.elements) {
          const x1 = Math.max(0, b.x), x2 = Math.min(b.x + b.w, shot.width), y1 = Math.max(0, b.y), y2 = Math.min(b.y + b.h, px); if (x2 <= x1 || y2 <= y1) continue;
          const X = [W * (x1 / shot.width - 0.5), W * (x2 / shot.width - 0.5)], Y = [H * (0.5 - y1 / px), H * (0.5 - y2 / px)], Z = [0.04, 0.04 + (b.kind === 'media' ? 0.48 : b.kind === 'control' ? 0.27 : 0.12)];
          for (const i of [0, 1]) for (const j of [0, 1]) pts.push(X[0], Y[i], Z[j], X[1], Y[i], Z[j], X[i], Y[0], Z[j], X[i], Y[1], Z[j], X[i], Y[j], Z[0], X[i], Y[j], Z[1]);
        }
        const lines = this.light(s, ICE, { o: 0.82, line: true }); extra.push(lines); g.add(new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(pts, 3)), lines));
        // Light rings around the levels, and the plane of light that runs down once and switches each level on.
        for (const [y, r] of [[3.35, 3.75], [0.08, 3.95], [-0.98, 3.95], [-2.35, 3.95]] as const) for (const [k, o] of [[1, 0.8], [0.93, 0.35]] as const) { const q = new T.Mesh(new T.TorusGeometry(r * k, 0.017, 6, 128), this.light(s, ICE, { o, g: 1.5 })); q.rotation.x = Math.PI / 2; q.position.z = -0.35; s.body.add(q); const u = (q.material as T.ShaderMaterial).uniforms.uO; updates.push(() => { q.position.y = y * (0.38 + 0.62 * apart); u.value = this.to(u.value, chosen ? 0.1 : scan < y ? o : 0.12); }); }
        const sheet = new T.Group(), light = this.light(s, WHITE, { o: 0.16 }); s.body.add(sheet); sheet.rotation.x = Math.PI / 2; sheet.add(new T.Mesh(new T.CircleGeometry(4.15, 96), light), new T.Mesh(new T.TorusGeometry(4.15, 0.035, 8, 128), this.light(s, WHITE, { g: 2.4 }))); sheet.position.z = -0.2;
        updates.unshift((t) => { began ??= t; const p = this.still ? 1 : clamp((t - began - 0.7) / 1.9, 0, 1); scan = p === 1 ? -9 : lerp(4.1, -3.4, p); sheet.visible = p > 0 && p < 1; sheet.position.y = scan; });
      }
      const n = show.resources.length, w = Math.min(2.45, 8.65 / Math.max(1, n));
      show.resources.forEach((r, i) => {
        const x = (i - (n - 1) / 2) * w, map = this.canvas(1600, 512, (c) => { c.scale(2, 2); c.fillStyle = '#081e30'; c.fillRect(0, 0, 800, 256); c.textAlign = 'center'; c.font = `600 124px ${LETTERS}`; c.fillStyle = '#d9f6ff'; c.fillText(r.name, 400, 118, 760); c.font = `400 92px ${LETTERS}`; c.fillStyle = '#9fdfff'; c.fillText(r.count === 1 ? tr("1 request") : fill(tr("{n} requests"), { n: r.count }), 400, 222, 760); }, s.dispose);
        panel(r.id, w - 0.1, (w - 0.1) * 0.32, { x, y: -2.94, z: 1.22, yaw: -x * 0.052, tilt: -0.08 }, { y: 0.5, z: 3, size: 2.6 }, map);
      });
    }
    s.tick = (t) => { for (const f of updates) f(t); this.aim.set(0, 0.5, 0); };
  }

  private webFiles(s: Station, parts: HoloPart[]) {
    // Page paths and saved capture files share a bounded set of selectable glass cubes.
    const n = Math.min(parts.length, LAYER_SPAN);
    let first = 0, selected = -1, spacing = 1;
    const slots = parts.slice(0, n).map((_, i) => {
      const g = new T.Group();
      s.body.add(g);
      const box = this.put(g, new T.BoxGeometry(1.32, 1.32, 1.32), this.light(s, ICE, { o: .15, f: .75 }));
      const edges = this.light(s, ICE, { o: .85, line: true });
      g.add(new T.LineSegments(new T.EdgesGeometry(box.geometry), edges));
      for (let j = 0; j < 3; j++) {
        this.put(g, new T.BoxGeometry(.86, .92, .026), this.light(s, MINT, { o: .055 }), .06*j, .06*j, .14*j);
      }
      const badge = this.light(s, ICE, { o: .72 });
      for (let j = 0; j < 4; j++) this.put(g, new T.BoxGeometry(j === 3 ? .38 : .72, .035, .01),
        badge, j === 3 ? -.17 : 0, .24 - j*.16, .67);
      const slot = { g, edges, badge, hot: false };
      const pick = () => this.on.pick(s.id, selected === first+i ? null : parts[first+i].id);
      const hover = (hot: boolean) => { slot.hot = hot; };
      this.pickable(s, box, pick, hover);
      return { slot, label: this.label(s, '', '', ICE, new T.Vector3(), pick, hover) };
    });
    const focus = (index: number) => {
      first = layerStart(parts.length, index);
      slots.forEach(({ label }, i) => {
        const p = parts[first+i];
        label.el.title = label.el.textContent = p.name;
        slots[i].slot.badge.uniforms.uC.value.set(p.stuff === 'code' ? MINT : p.stuff === 'packed' ? GOLD : ICE);
        label.w = 0;
      });
    };
    focus(0);
    s.focus = focus;
    s.pull = id => { selected = parts.findIndex(p => p.id === id); if (selected >= 0) focus(selected); };
    s.apart = v => { spacing = v; };
    const cols = Math.min(3, n);
    s.tick = () => slots.forEach(({slot, label}, i) => {
      const {g, edges, hot} = slot;
      const on = first+i === selected;
      const live = s.activity?.state === 'working' && s.activity.path === parts[first+i].name;
      const x = (i % cols - (cols - 1)/2) * (1.6 + 1.5 * spacing);
      const y = ((Math.ceil(n/cols)-1)/2 - Math.floor(i/cols)) * (1.8 + .82 * spacing);
      g.position.set(x, y, this.to(g.position.z, on ? 1.65 : live || hot ? .9 : 0));
      g.rotation.set(.23, this.to(g.rotation.y, on || hot ? -.82 : -.39), 0);
      g.scale.setScalar(this.to(g.scale.x, on ? 1.2 : 1));
      edges.uniforms.uC.value.set(on || live || hot ? WHITE : ICE);
      label.at.set(x, y-1.08, g.position.z);
      label.el.classList.toggle('on', on || live);
    });
  }

  private parts(s: Station, parts: HoloPart[]) {
    const n = Math.min(parts.length, LAYER_SPAN);
    const big = parts.reduce((m,p) => Math.max(m,p.size),1);
    const gap = 5.7 / Math.max(5, n-1);
    let sel = -1, want = 1, open = this.still ? 1 : 0, first = 0;
    const radius = (part: HoloPart) => 1.4 + .8 * Math.pow(part.size / big, .38);
    // Keep one set of detailed meshes and a texture per type, even for huge archives.
    const faces = new Map<Stuff,T.Texture>();
    const face = (kind: Stuff) => {
      if (!faces.has(kind)) faces.set(kind, this.face(s, kind, faces.size+1));
      return faces.get(kind)!;
    };
    const P = parts.slice(0,n).map((p,i) => {
      const d = this.disc(s, p.stuff, 1, .046, i+1, '#89d9ff', face(p.stuff));
      s.body.add(d); d.rotation.order = 'YXZ';
      const q = { d, r: radius(p), hot: false, up: i%2 ? 1 : -1, label: null as unknown as Label,
        line: this.line(s, [new T.Vector3(),new T.Vector3(0,1,0)], ICE, {o:.58}) };
      s.body.add(q.line);
      const click = () => this.on.pick(s.id, sel === first+i ? null : parts[first+i].id);
      const hover = (v:boolean) => { q.hot = v; };
      this.pickable(s, d.hit, click, hover);
      q.label = this.label(s, '', '', ICE, new T.Vector3(), click, hover);
      return q;
    });
    // Every layer outside the current inspection area retains its own thin rim.
    // The two compressed stacks use one draw call and no per-layer textures.
    const packed = new T.InstancedMesh(new T.RingGeometry(.973,1,40),this.light(s,ICE,{o:.3}),parts.length-n);
    packed.frustumCulled = false;
    if (parts.length > n) s.body.add(packed);
    s.dispose.push(() => { packed.dispose(); if (!packed.parent) {packed.geometry.dispose(); packed.material.dispose();} });
    const rim = new T.Object3D(); rim.rotation.x = -Math.PI/2;
    const arrange = (offset:number) => {
      const step = clamp(offset-first,-1,1);
      first = offset;
      P.forEach((slot,i) => {
        const p = parts[first+i], label = slot.label;
        const own = p.id === 'head' || p.id === 'after' || p.id.startsWith('@');
        label.el.textContent = label.el.title = own ? tr(p.name) : p.name;
        label.el.style.setProperty('--k',STUFF[p.stuff].color); label.w = 0;
        slot.r = radius(p);
        slot.d.setFace(face(p.stuff));
        if (!this.still) slot.d.position.y -= step * gap;
      });
      let count = 0;
      parts.forEach((p,i) => {
        if (i >= first && i < first+n) return;
        const above = i < first;
        const depth = above ? first-i : i-first-n+1;
        rim.position.y = (above ? 1 : -1) * (3.07 + .42 * depth / (above ? first : parts.length-first-n));
        rim.scale.setScalar(radius(p)*.81); rim.updateMatrix(); packed.setMatrixAt(count++,rim.matrix);
      });
      packed.instanceMatrix.needsUpdate = true;
    };
    arrange(0);
    let browsing = false;
    s.focus = (index) => {
      browsing = index !== 0;
      const offset = layerStart(parts.length, index);
      if (offset !== first) arrange(offset);
      P.forEach((p,i) => p.label.el.classList.toggle('on',first+i === sel));
    };
    let finishedAt: number | undefined;
    let compress = 0;
    let fan = 0;
    const axis = this.line(s, [new T.Vector3(0,-3.55,0), new T.Vector3(0,3.12,0)], ICE, { o: .48 });
    s.body.add(axis);
    s.pull = (id) => { sel = parts.findIndex((p) => p.id === id); if (sel >= 0) s.focus?.(sel); else P.forEach(p => p.label.el.classList.remove('on')); }; s.apart = (v) => { want = v; };
    const v = new T.Vector3(), qi = new T.Quaternion(), eu = new T.Euler();
    s.tick = (t) => {
      // Only the resolved parser can unlock the results pose. Time interpolates
      // between poses and never decides which entry is being inspected.
      const activity = s.activity;
      const following = sel < 0 && !browsing && want === 1;
      const path = following && activity?.state === 'working' ? activity.path : undefined;
      const current = path ? parts.findIndex(p => p.id === path || (p.id.endsWith('/') && path.startsWith(p.id))) : -1;
      if (current >= 0) {
        const offset = layerStart(parts.length, current);
        if (offset !== first) arrange(offset);
      }
      const results = following && activity?.state === 'ready' && n >= 3;
      if (browsing || want !== 1 || activity?.state !== 'ready') finishedAt = undefined;
      else if (finishedAt === undefined) { finishedAt = t; const home = layerStart(parts.length, 0); if (first !== home) arrange(home); } // the results begin where the list on the left begins
      const elapsed = this.still ? 4 : t - (finishedAt ?? t);
      const phase = (from: number, duration: number) => results ? ease(clamp((elapsed-from)/duration,0,1)) : 0;
      const lead = phase(0, .8), spread = phase(.65, 1.4), settle = phase(2.1, .75);
      const compact = following && activity?.state === 'working' && current < 0;
      compress = this.still ? +compact : this.to(compress, +compact);
      open = this.still ? want : this.to(open, want, .56);
      fan = this.still ? +(sel >= 0) : this.to(fan, +(sel >= 0), .52);
      qi.copy(s.body.quaternion).invert();
      axis.visible = fan < .1 && open > .25 && lead < .6;
      packed.visible = open > .25 && fan < .92;
      packed.scale.y = Math.max(.01, open * (1 - .64 * compress));
      packed.position.y = -1.46 * compress;
      packed.rotation.z = Math.PI / 2 * spread;
      packed.scale.y *= 1 + .21 * spread - .12 * settle;
      packed.material.uniforms.uO.value = Math.min(.36, 8/Math.max(1, parts.length-n))*(1-fan);
      P.forEach((p, i) => {
        const on = first+i === sel;
        const level = ((n - 1) / 2 - i) * gap;
        const inspecting = first + i === current;
        const upright = inspecting ? 1 : 0;
        const slot = 2 * i / Math.max(1, n - 1) - 1;
        const rise = i === 0 ? lead : phase(.55 + .4 * Math.abs(slot), .8);
        const accent = upright;
        const front = i === 0 ? lead * (1 - spread) : 0;
        if (on) {
          v.set(0, .1, 2.65).applyQuaternion(qi);
          eu.setFromQuaternion(qi, 'YXZ');
        } else {
          const y = lerp(level * open, level * .36 - 1.46, compress);
          const side = first+i < sel ? -1 : 1;
          v.set(side * (3.1 + .095 * Math.abs(first+i-sel)) * fan, lerp(y, .16, fan) + (p.hot ? .13 : 0), (i - n / 2) * .04 * (1 - open));
          if (inspecting) v.set(0, 0, 2.55);
          eu.set(-Math.PI / 2 * open * (1 - fan) * (1 - upright), fan * 1.28, 0, 'YXZ');
          if (rise > 0) {
            v.x = slot * (4.05 * spread - .55 * settle);
            v.y = lerp(y, .1 + (p.hot ? .18 : 0), rise);
            v.z = front * 2.5 + accent * .94 + (p.hot ? .35 : 0);
            eu.x *= 1 - rise;
            eu.y = rise * lerp(i === 0 ? -.32 : 1.38, Math.PI / 2 + slot * .72, spread)
              + (slot < 0 ? -1 : 1) * accent * .68;
          }
        }
        p.d.position.lerp(v, Math.min(1, this.damp)); let dy = eu.y - p.d.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); p.d.rotation.y += dy * Math.min(1, this.damp); p.d.rotation.x = this.to(p.d.rotation.x, eu.x); p.d.rotation.z = this.to(p.d.rotation.z, eu.z); p.d.scale.setScalar(this.to(p.d.scale.x, on ? 2.35 : lerp(lerp(p.r * (1 - .38*fan), 2.1, upright), 1.98 + .32 * front + .17 * accent, rise)));
        const visible = on || (sel < 0 && (current < 0 || inspecting));
        p.d.fadeTo(visible ? (open < .12 && i !== 0 && !on ? .12 : 1) : .32, on ? 1.2 : p.hot ? 1.65 : 1 + .48 * (front + accent));
        const caption = inspecting || (rise > .8 && (p.hot || front > .75 || settle > .6));
        p.label.on = on || caption || (sel < 0 && open > .6 && current < 0 && compress < .15 && lead < .12);
        p.line.visible = p.label.on && !on && !caption;
        const x = p.up * 3.3;
        if (on) p.label.at.copy(v.set(0, -2.65, 2.65).applyQuaternion(qi));
        else if (caption) p.label.at.set(p.d.position.x, settle > .6 && p.up > 0 ? 2.72 : -2.52, p.d.position.z);
        else p.label.at.set(x, p.d.position.y, 0);
        p.line.position.set(p.up * p.r, p.d.position.y, 0);
        p.line.rotation.z = -p.up * Math.PI/2;
        p.line.scale.y = Math.abs(x) - p.r;
      });
      if (s.id === this.active) this.aim.set(0, sel < 0 ? 1.1 : 0, 0);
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
      g.add(new T.Mesh(box, this.light(s, '#0c3a4d', { o: 0.5, normal: true })), new T.LineSegments(new T.EdgesGeometry(box, 25), this.light(s, c, { o: x.ok === false ? 0.5 : 1, line: true })));
      if (x.picture) { const m = this.light(s, '#ffffff', { normal: true, full: true, map: this.canvas(4, 4, () => {}, s.dispose), g: 0.62 }), q = this.put(g, new T.PlaneGeometry(1.8, 1), m, 0, 0, 0.06); q.visible = false; new T.TextureLoader().load(x.picture, (t) => { if (s.data?.kind !== 'items' || this.dead) { t.dispose(); return; } t.colorSpace = T.SRGBColorSpace; m.uniforms.uMap.value = t; q.visible = true; s.dispose.push(() => t.dispose()); this.wake(); }, undefined, () => {}); }
      else if (x.ok) this.put(g, new T.CircleGeometry(0.17, 24), this.light(s, WHITE, { g: 1.5 }), 0, 0, 0.1); else this.put(g, new T.RingGeometry(0.13, 0.17, 24), this.light(s, c), 0, 0, 0.1);
      const hit = this.put(g, new T.BoxGeometry(1.9, 1.3, 0.4), new T.MeshBasicMaterial({ visible: false })), click = () => this.on.pick(s.id, x.id), hover = (v: boolean) => { it.hot = v; }; this.pickable(s, hit, click, hover); this.label(s, x.label, x.ok === false ? 'off' : '', c, new T.Vector3(px, py - (pics ? 0.86 : 0.84), it.z), click, hover);
    });
    s.tick = (t) => { all.forEach((x, i) => { x.g.position.z = this.to(x.g.position.z, x.z + (x.hot ? 0.8 : 0)); x.g.rotation.y = this.still ? 0 : Math.sin(t * 0.5 + i) * (pics ? 0.12 : 0.3); }); this.aim.set(0, 0.5, 0); };
  }

  private glyph(s: Station, kind: Glyph) {
    const g = new T.Group(); s.body.add(g); const mesh = (geo: T.BufferGeometry, c: string, o = {}, x = 0, y = 0, z = 0, p: T.Object3D = g) => this.put(p, geo, this.light(s, c, o), x, y, z), box = (w: number, h: number, d: number, x = 0, y = 0, z = 0, p: T.Object3D = g) => { const b = new T.BoxGeometry(w, h, d); mesh(b, '#0c3a4d', { o: 0.5, normal: true }, x, y, z, p); const e = new T.LineSegments(new T.EdgesGeometry(b), this.light(s, ICE)); e.position.set(x, y, z); p.add(e); };
    const lines = (n: number, w: number, y: number, z: number, p: T.Object3D = g) => { for (let i = 0; i < n; i++) { const l = w * (0.45 + rnd(i, n) * 0.5); mesh(new T.PlaneGeometry(l, 0.07), ICE, { o: i % 4 ? 0.45 : 0.95 }, (l - w) / 2, y - i * 0.26, z, p); } }; const hit = mesh(new T.SphereGeometry(2.8, 16, 12), ICE, { o: 0 }); hit.visible = true; let tick: (t: number) => void = (t) => { g.rotation.y = Math.sin(t * 0.4) * 0.35; };
    if (kind === 'lens') {
      const lens = this.opticalMap(new URL('./lens.webp',import.meta.url));
      const face = mesh(this.opticalDisc(2.79,165/336,200/370,149/336,161/370),
        WHITE,{map:lens,full:true,o:.98,g:1.25});
      // Light passes through a recessed reticle and three separate glass rings.
      const rings = [2.67,2.08,1.14].map((radius,i) => {
        const ring = new T.Group(); g.add(ring);
        mesh(new T.TorusGeometry(radius,i ? .009 : .017,8,128),i ? ICE : WHITE,{o:.85},0,0,0,ring);
        for (let k=0;k<6;k++) {
          mesh(new T.RingGeometry(radius+.046,radius+.076,18,1,k*TAU/6,.69),ICE,{o:.56},0,0,0,ring);
        }
        return ring;
      });
      mesh(new T.CircleGeometry(.084,36),WHITE,{g:1.7},0,0,.09);
      mesh(new T.RingGeometry(2.86,2.878,160),ICE,{o:.64},0,0,-.21);
      tick = t => {
        face.rotation.z = t*.042;
        rings.forEach((ring,i) => {
          ring.rotation.z=t*(.12+i*.095)*(i%2 ? -1 : 1);
          ring.position.z=Math.sin(t*.63+i)*.075+(i-1)*.16;
        });
        g.rotation.y = Math.sin(t*.37)*.18;
      };
    }
    if (kind === 'phone') { box(1.9, 3.7, 0.24); lines(11, 1.5, 1.45, 0.14); mesh(new T.TorusGeometry(0.12, 0.02, 8, 24), WHITE, {}, 0, -1.62, 0.14); }
    if (kind === 'panes' || kind === 'report') for (let i = 0; i < (kind === 'panes' ? 5 : 3); i++) { const p = new T.Group(); p.position.set(i * 0.16 - 0.4, i * 0.38 - 0.9, -i * 0.95 + 1.6); g.add(p); box(4.4, 2.9, 0.05, 0, 0, 0, p); if (i < 2) { lines(8, kind === 'panes' ? 3.8 : 1.9, 1.05, 0.04, p); if (kind === 'report') mesh(new T.RingGeometry(0.42, 0.7, 40, 1, 0.3, 4.4), i ? ICE : GOLD, { o: 0.8 }, 1.2, 0.2, 0.04, p); } }
    if (kind === 'book') { for (const sd of [-1, 1]) { const p = new T.Group(); p.rotation.y = -sd * 0.42; p.position.y = 0.1; g.add(p); box(2.1, 3, 0.1, sd * 1.05, 0, 0, p); const q = new T.Group(); q.position.x = sd * 1.05; p.add(q); lines(9, 1.6, 1.1, 0.07, q); } }
    if (kind === 'grid') for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, r = i % 2 ? 2 : 1.15; box(0.62, 0.62, 0.62, Math.cos(a) * r, Math.sin(a) * r, 0); }
    if (kind === 'globe') { for (let i = 0; i < 6; i++) { const q = mesh(new T.TorusGeometry(2, 0.014, 6, 90), ICE, { o: 0.7 }); q.rotation.y = (i / 6) * Math.PI; } for (const y of [-1.3, -0.65, 0, 0.65, 1.3]) { const q = mesh(new T.TorusGeometry(Math.sqrt(4 - y * y), 0.014, 6, 90), y ? ICE : WHITE, { o: y ? 0.6 : 1 }, 0, y); q.rotation.x = Math.PI / 2; } mesh(new T.SphereGeometry(1.98, 40, 28), ICE, { f: 0.9, o: 0.35 }); tick = (t) => { g.rotation.y = t * 0.25; }; }
    if (kind === 'cube') { for (const k of [2.8, 1.5]) { const e = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(k, k, k)), this.light(s, k > 2 ? ICE : WHITE, { line: true })); g.add(e); } mesh(new T.BoxGeometry(2.8, 2.8, 2.8), '#0c3a4d', { o: 0.3, normal: true }); tick = (t) => { g.rotation.set(0.4, t * 0.3, 0); }; }
    (hit.material as T.ShaderMaterial).uniforms.uO.value = 0; this.pickable(s, hit, () => this.on.empty(s.id)); s.tick = (t) => { if (!this.still) tick(t); this.aim.set(0, 0.5, 0); };
  }

  // ── what the app asks for ────────────────────────────────────────────────
  show(active: string, all: boolean) { if (active === this.active && all === this.all) return; if (active !== this.active) { const i = this.order.indexOf(active); this.turn += ((i - this.order.indexOf(this.active)) * TAU) / 9 || 0; } this.hov?.userData.hover?.(false); this.hov = null; this.active = active; this.all = all; this.wake(2500); }
  layout(free: Free, covered: boolean, grow = 1) {
    this.free = free; this.covered = covered; const tight = free.w / grow < 860;
    if (grow !== this.grow || tight !== this.labelHost.classList.contains('tight')) { const other = grow !== this.grow; this.grow = grow; if (other) this.resize(); this.labelHost.classList.toggle('tight', tight); this.stations.forEach((s) => s.labels.forEach((l) => { l.w = 0; l.max = undefined; })); } this.wake(1200); }
  indicate(plate: string, activity?: Activity) {
    const station = this.stations.get(plate), before = station?.activity;
    if (station) station.activity = activity;
    const disc = (a?: Activity) => `${a?.state} ${a?.path?.split('/')[0]} ${a?.frame?.view}`;
    if (!before || disc(before) !== disc(activity) || before.frame !== activity?.frame) this.wake();
  }
  focusLayer(plate: string, index: number) { this.stations.get(plate)?.focus?.(index); this.wake(1500); }
  pull(plate: string, id: string | null) { this.stations.get(plate)?.pull?.(id); this.wake(1500); }
  apart(v: number) { this.stations.get(this.active)?.apart?.(v); this.wake(2500); }
  spin() { const s = this.stations.get(this.active); if (s) s.vy = s.limit ? 1.4 : 5; this.wake(4000); }
  /** Stand still (one picture a second) while a game needs the graphics chip. */
  setMotion(enabled: boolean) {
    this.still = !enabled;
    if (!enabled) for (const s of this.stations.values()) s.vy = 0;
    this.wake(1500);
  }
  rest(v: boolean) { this.resting = v; this.wake(); }
  reset() { const s = this.stations.get(this.active); if (s) { s.yaw = s.yaw0; s.tilt = s.tilt0; s.zoom = 1; s.vy = 0; } this.wake(2000); }
  /** Facts for tests and the "is it smooth" check. */
  stats() { return { sharpness: this.pr, drawn: `${this.gl.domElement.width} × ${this.gl.domElement.height}`, own: this.own, looks: this.seenRoom.samples, ms: this.real, raw: this.cost, pace: this.best / this.pace, beat: this.beat, wait: this.wait, timer: !!this.timer, active: this.active, all: this.all, stations: [...this.stations.values()].map((s) => ({ id: s.id, kind: s.data?.kind ?? null, labels: s.labels.length, shown: s.labels.filter((l) => l.k > 0.5).length })) }; }
  dispose() {
    this.dead = true; cancelAnimationFrame(this.raf); this.off.forEach((f) => f()); this.stations.forEach((s) => this.clear(s)); this.trash.forEach((t) => t.dispose());
    this.scene.traverse((o) => { const m = o as T.Mesh; m.geometry?.dispose(); for (const x of [m.material].flat()) (x as T.Material | undefined)?.dispose?.(); }); this.scene.environment?.dispose(); for (const t of [this.seenRoom, this.small, this.glowing, this.last4k, this.quad, this.bloom]) t.dispose(); this.gl.dispose(); this.gl.forceContextLoss(); this.gl.domElement.remove();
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
    on(el, 'pointerdown', (e) => { this.drag = { lastMove: e.timeStamp, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false }; const s = this.stations.get(this.active); if (s) s.vy = 0; el.setPointerCapture(e.pointerId); });
    on(el, 'pointermove', (e) => { const d = this.drag; if (d) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) d.moved = true; const s = this.stations.get(this.active); if (d.moved && !this.all && s) { const dx = (e.clientX - d.lx) * 0.008; s.yaw += dx; s.vy = this.still ? 0 : clamp(dx * 1000 / Math.max(16, e.timeStamp-d.lastMove), -2, 2); d.lastMove = e.timeStamp; s.tilt = clamp(s.tilt + (e.clientY - d.ly) * 0.005, -0.35, 1.25); } d.lx = e.clientX; d.ly = e.clientY; } if (!d?.moved) hover(this.cast(e)); this.wake(); });
    on(el, 'pointerup', (e) => { const d = this.drag; this.drag = null;
      const current = this.stations.get(this.active);
      if (current && d && e.timeStamp-d.lastMove > 90) current.vy = 0;
      if (d && !d.moved) this.cast(e)?.object.userData.click?.(); this.wake(2500); }); on(el, 'pointercancel', () => { this.drag = null; }); on(el, 'pointerleave', () => hover(null));
    on(el, 'wheel', (e) => { if (this.all) return; e.preventDefault(); const s = this.stations.get(this.active); if (s) s.zoom = clamp(s.zoom * Math.exp(-e.deltaY * 0.0011), 0.6, 1.35); this.wake(); }, { passive: false });
    on(window, 'pointermove', (e) => { this.mx = e.clientX / innerWidth - 0.5; this.my = e.clientY / innerHeight - 0.5; });
    for (const k of ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const) on(window, k, () => { this.touched = performance.now(); }, { passive: true, capture: true });
    const ro = new ResizeObserver(() => this.resize()); ro.observe(this.host); this.off.push(() => ro.disconnect());
  }
  private resize(quiet = false) {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight); if (w !== this.w || h !== this.h) { this.pace = 0; this.best = 0; this.cost = 0; this.tries = 0; this.wait4 = 1; } this.w = w; this.h = h;
    // `own` is the screen's own pixels. Up to twice as fine is drawn, which the screen shows as clean edges, but not more than 4K.
    this.own = devicePixelRatio; const finest = Math.min(this.own * 2, Math.sqrt(FULL_4K / (w * h))); this.top = finest > this.own * 1.15 ? finest : this.own; this.pr = clamp(this.pr, this.own * 0.6, this.top);
    this.gl.setDrawingBufferSize(this.w, this.h, this.pr); Object.assign(this.gl.domElement.style, { width: `${this.w}px`, height: `${this.h}px` }); const { width, height } = this.gl.domElement, sw = Math.round(this.w / 2), sh = Math.round(this.h / 2);
    this.seenRoom.setSize(width, height); this.small.setSize(sw, sh); this.bloom.setSize(sw, sh); this.glowing.uniforms.d.value.set(0.25 / sw, 0.25 / sh);
    // Drawn much finer than the screen shows, edges come out clean by themselves. Otherwise the chip looks four times at each dot
    // when there is time for that, and if there isn't, the last step smooths them.
    const clean = this.pr >= this.own * 1.3, looks = clean ? 0 : this.looks; if (this.seenRoom.samples !== looks) { this.seenRoom.dispose(); this.seenRoom.samples = looks; }
    if (clean || looks) this.last4k.uniforms.e.value.set(0, 0); else this.last4k.uniforms.e.value.set(1 / width, 1 / height);
    this.thin.value = clamp(this.pr / this.own, 1, 1.8) * (this.grow > 1 ? 1.15 : 1); this.cam.aspect = this.w / this.h; this.cam.updateProjectionMatrix(); if (!quiet) this.wake();
  }
  /** Lines are always one drawn pixel wide: the finer the picture, the brighter they have to be to look the same. */
  private thin = { value: 1 };
  private draw(m: T.Material, to: T.WebGLRenderTarget | null) { this.quad.material = m; this.gl.setRenderTarget(to); this.quad.render(this.gl); }
  private paint(dt: number) {
    const glow = () => { this.draw(this.glowing, this.small); this.bloom.render(this.gl, this.small, this.small, dt, false); }, gauge = this.gauging;
    const all = () => { this.gl.setRenderTarget(this.seenRoom); this.gl.render(this.scene, this.cam); if (gauge) this.timed(glow); else glow(); this.draw(this.last4k, null); };
    if (gauge) all(); else this.timed(all);
  }
  private wake(ms = 900) { this.busyUntil = Math.max(this.busyUntil, performance.now() + ms); }
  private to(a: number, b: number, k = 1) { return lerp(a, b, Math.min(1, this.damp * k)); }

  // ── one picture ──────────────────────────────────────────────────────────
  private cx = 0; private cy = 0; private P = new T.Vector3(); private Q = new T.Vector3(); private A = new T.Vector3(); private B = new T.Vector3();
  private frame = (now: number) => {
    if (this.dead) return; this.raf = requestAnimationFrame(this.frame); if (now - this.tick < 400) this.beat = lerp(this.beat, now - this.tick, 0.04); this.tick = now;
    // Nothing being used: 20 to 30 pictures a second are plenty (12 behind a wide panel, or when nobody has touched anything for
    // five minutes), so other programs get the graphics chip.
    const busy = now < this.busyUntil || !!this.drag; if (busy) this.calm = 0;
    // With motion switched off a finished picture stays as it is: it is drawn once more with all the detail there is, however long
    // that takes, and after that one a second is only there to be safe.
    const held = this.still && this.calm > 30, looks = this.top > this.own ? 0 : 4; if (held && !this.resting && (this.pr < this.top || this.looks < looks)) { this.pr = this.top; this.looks = looks; this.rested = true; this.cost = 0; this.lag = 0; this.resize(true); this.last = 0; }
    // While something is being inspected the reading goes first: the room is drawn less often, and calmly as long as the same disc
    // is being read. Processor and graphics chip share one power budget on many computers.
    const reading = this.stations.get(this.active)?.activity?.state === 'working' && !this.drag;
    const away = !document.hasFocus() || (this.covered && !this.all) || now - this.touched > 300_000;
    const gapMs = this.resting || held ? 1000 : Math.max(away ? 80 : 0, reading ? (busy ? 45 : 125) : busy ? 0 : this.real > 22 ? 45 : 30); if (now - this.last < Math.max(gapMs, this.lag) || this.chipBusy(now)) return;
    const raw = (now - this.last) / 1000, dt = Math.min(raw, this.wait ? 1.2 : 0.4); this.last = now; if (!busy) this.calm++; this.time += dt; if (!this.still) this.T0.value = this.time; this.damp = this.still ? 1 : 1 - Math.exp(-dt * 7.5);
    this.tune(raw, gapMs);
    this.wide = this.still ? +this.all : clamp(this.wide + (this.all ? dt : -dt) / 1.1, 0, 1); const k = ease(this.wide); this.theta = this.to(this.theta, this.turn, 0.42); this.room.rotation.y = Math.sin(this.theta) * 0.045;
    const d = 23, perPx = (2 * Math.tan(Math.PI / 9) * d) / this.h, fit = clamp(Math.min((this.free.w * perPx) / 10.4, ((this.free.h ?? 1e9) * perPx) / 9.8), 0.34, 1.12), sx = this.still ? 0 : this.mx, sy = this.still ? 0 : this.my;
    // The table stands in the middle of the space the panels leave free.
    this.cx = this.to(this.cx, lerp(this.free.x + this.free.w / 2 - this.w / 2, 0, this.all ? 1 : 0), 0.8); this.cy = this.to(this.cy, this.all || !this.free.h ? 0 : this.free.y! + this.free.h / 2 - this.h / 2, 0.8);
    if (Math.abs(this.cx) > 0.5 || Math.abs(this.cy) > 0.5) this.cam.setViewOffset(this.w, this.h, -this.cx, -this.cy, this.w, this.h); else this.cam.clearViewOffset();
    const far = lerp(d * clamp(0.98 / Math.max(0.6, fit), 1, 1.5), Math.max(21, 30 / this.cam.aspect), k); this.P.set(sx * 1.1, 3.35 - sy * 0.6, far); this.Q.set(0, -1.05, 0); this.A.set(sx * 2.4, 3.6 - sy, far); this.B.set(0, -0.3, 0); this.cam.position.lerpVectors(this.P, this.A, k); this.cam.lookAt(this.Q.lerp(this.B, k)); this.cam.updateMatrixWorld();
    const t = this.still ? 0 : this.time; this.etched.rotation.z = t * .035;
    this.coreFade.value = k; this.core.visible = k > 0.01; this.core.scale.setScalar(0.2 + k * 0.4); this.coreRing.rotation.z = t * 0.35; (this.beam.material as T.MeshBasicMaterial).opacity = lerp(.16, .05, k);
    for (const s of this.stations.values()) {
      const on = !this.all && s.id === this.active; s.k = this.still ? +on : clamp(s.k + (on ? dt / 1.05 : -dt / 0.55), 0, 1); const e = ease(s.k), b = s.body; b.visible = s.k > 0.004 || k > 0.02; if (!b.visible) { if (s.labels.some((l) => l.k)) this.placeLabels(s, 0); continue; }
      if (!this.drag?.moved) { const decay = Math.exp(-dt * 2.8); s.yaw += s.vy * (1-decay)/2.8; s.vy *= decay; if (Math.abs(s.vy) > 0.05) this.wake(); } if (s.limit) { const c = clamp(s.yaw, s.yaw0 - s.limit, s.yaw0 + s.limit); if (c !== s.yaw) { s.yaw = c; s.vy *= -0.3; } }
      if (!on && s.k < 0.01 && !this.still) s.yaw = s.yaw0 + Math.sin(this.time * 0.4 + s.spot.x) * 0.3; b.rotation.set(this.to(b.rotation.x, s.tilt, 2.5), this.to(b.rotation.y, s.yaw, 2.5), 0); s.z = this.to(s.z, s.zoom);
      if (on) {
        if (this.drag?.moved) b.rotation.set(s.tilt, s.yaw, 0);
        this.table.rotation.y = b.rotation.y - s.yaw0;
      }
      b.position.lerpVectors(s.spot, this.P.set(0, 0.15 + s.y, 0), e); b.scale.setScalar(lerp(0.3, Math.max(fit, 0.62) * s.z, e)); s.fade.value = Math.max(k * 0.95, e); s.rev.value = on && s.k < 1 ? lerp(TOP, 5.2, clamp(s.k * 1.15 - 0.12, 0, 1)) + (k > 0.02 ? k * 20 : 0) : 99; s.tick(t); b.updateMatrixWorld(); this.placeLabels(s, on ? clamp((s.k - 0.8) * 5, 0, 1) : 0);
    }
    this.arms.forEach((f) => f()); this.paint(dt); { const gl = this.gl.getContext() as WebGL2RenderingContext; this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); this.sent = performance.now(); gl.flush(); } this.on2?.(k);
  };
  private timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null; private query: WebGLQuery | null = null; private cost = 0; private seen = 0;
  private gauging = false; private pace = 0; private best = 0;
  /** What a picture costs at the chip's full speed. A chip that isn't fully busy slows its own clock down, so the same picture
      then takes longer and longer. The glow is always the same work: how long it takes tells how fast the chip runs just now. */
  private get real() { return this.pace ? this.cost * clamp(this.best / this.pace, 0.2, 1) : this.cost; }
  /** How long the graphics chip itself worked on one picture, or on the glow only (not how long we waited for it). */
  private timed(draw: () => void) {
    const gl = this.gl.getContext() as WebGL2RenderingContext; const q = this.timer && !this.query ? gl.createQuery() : null;
    if (q) gl.beginQuery(this.timer!.TIME_ELAPSED_EXT, q);
    draw();
    if (q) { gl.endQuery(this.timer!.TIME_ELAPSED_EXT); this.query = q; return; }
    if (!this.query || !gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE)) return;
    const ms = gl.getQueryParameter(this.query, gl.QUERY_RESULT) / 1e6, good = !gl.getParameter(this.timer!.GPU_DISJOINT_EXT) && ms > 0.02 && ms < 2000; gl.deleteQuery(this.query); this.query = null;
    if (good && this.gauging) { this.pace = this.pace ? lerp(this.pace, ms, 0.25) : ms; this.best = Math.min(this.best || ms, ms); }
    else if (good && (ms < Math.max(30, this.cost * 2.5) || ++this.spikes % 4 === 0)) { this.cost = this.cost ? lerp(this.cost, ms, 0.25) : ms; this.seen++; }
    this.gauging = !this.gauging;
  }
  /** As fine a picture as the graphics chip can do, up to 4K. Finer than the screen itself is drawn while that takes about 21 ms;
      the screen's own pixels are worth up to 36 ms; only then it gets coarser. The room is drawn 20 to 30 times a second, so the
      chip is at most about two thirds busy, and typing, scrolling and other programs stay quick. */
  private tune(raw: number, gapMs: number) {
    this.count++; this.slow += Math.min(raw, 1); if (this.resting || gapMs === 1000) { this.count = 0; this.slow = 0; return; } if ((this.count < 24 && this.slow < 1) || this.time < 1.5) return;
    // When the whole window gets slow although the chip isn't, the page itself or the picture's way to the screen is the slow part:
    // then nothing finer than the screen's own pixels is drawn, and less often. Never coarser for that reason: it wouldn't help.
    const late = this.beat > 40;
    const ms = this.timer ? (this.seen > 3 && this.pace ? this.real : 0) : Math.max(0, this.slow / this.count * 1000 - gapMs) * 0.8; if (ms || this.count > 90) { this.count = 0; this.slow = 0; this.seen = 0; } if (!ms) return;
    // The cost follows the number of pixels, except for a few milliseconds that are always the same.
    const { pr, own, looks } = this, most = late ? own : this.top, always = Math.min(3, ms / 3), fits = (budget: number) => pr * Math.sqrt((budget - always) / (ms - always)), want = clamp(Math.max(fits(21), Math.min(own, fits(32))), own * 0.6, most);
    const finer = want > pr * 1.08 || (pr < own * 0.99 && want >= own), cleaner = !looks && !late && pr === own && this.top === own && ms < 17; let to = pr, look = looks;
    if (ms > (pr > own * 1.01 ? 25 : 36) || pr > most * 1.01) { if (looks) look = 0; else to = Math.min(want, Math.max(own * 0.6, pr * 0.94)); }
    else if ((finer || cleaner) && --this.wait4 <= 0) { if (finer) to = want >= own ? Math.max(own, want * 0.97) : want * 0.97; else look = 4; }
    if (to > own && to < own * 1.15) to = own; // dot for dot is sharper than a little more
    if (Math.abs(to - pr) > 0.01 || look !== looks) { if (to > pr || look > looks || this.rested) this.wait4 = 1; else this.wait4 = Math.min(40, 3 * 2 ** ++this.tries); this.rested = false; this.pr = to; this.looks = look; this.cost = 0; this.resize(); }
    const wait = Math.max(ms, late ? this.beat : 0); this.lag = wait > 40 ? Math.min(120, wait * 1.6) : 0;
  }
  private rested = false; private looks = 0; private tick = 0; private beat = 16; private touched = performance.now();
  /** How many good measurements it takes before a finer picture is tried: more after each time that was too much. */
  private wait4 = 1;
  private fence: WebGLSync | null = null; private sent = 0; private doneAt = 0; private wait = 0;
  /** Never more than one picture under way. When another program has the graphics chip (each picture takes long to come
      back), the room stands almost still, so the panels, typing and that other program keep their speed. */
  private chipBusy(now: number) {
    const gl = this.gl.getContext() as WebGL2RenderingContext;
    if (this.fence) {
      if (gl.getSyncParameter(this.fence, gl.SYNC_STATUS) !== gl.SIGNALED && now - this.sent < 8000) return true;
      gl.deleteSync(this.fence); this.fence = null; const took = now - this.sent; this.doneAt = now; this.wait = took > 180 ? 4000 : took > 90 ? took * 4 : 0;
    }
    // Wait for the GPU fence even during a drag, but skip the extra idle cooldown
    // on interactive frames. Otherwise a stalled frame can hide input for four seconds.
    return !this.drag && now >= this.busyUntil && now - this.doneAt < this.wait;
  }
  private lag = 0; private spikes = 0;
  /** Called every picture with how far "show everything" is open; Workshop.tsx places the plate names with it. */
  on2?: (k: number) => void;
  /** Where a plate's small hologram is on screen, for its name. */
  spotOf(id: string) { const s = this.stations.get(id); if (!s) return null; this.P.copy(s.spot); this.P.y -= 1.35; this.P.project(this.cam); return { x: (this.P.x + 1) / 2 * this.w, y: (1 - this.P.y) / 2 * this.h }; }
  private placeLabels(s: Station, k: number) {
    const placed: { x: number; y: number; w: number }[] = []; const mid = this.free.h ? this.free.y! + this.free.h * 0.45 : this.h * 0.45, row = 28 * this.grow; const many = s.data?.kind === 'items' && s.labels.length > 5; const spread = s.data?.kind === 'parts' || (s.data?.kind === 'items' && !many);
    // In a full grid a long name is cut to its own column (the list on the left has it whole).
    let cell = 0; if (many && k) { const at = (l: Label) => (this.P.copy(l.at).applyMatrix4(s.body.matrixWorld).project(this.cam).x + 1) / 2 * this.w; cell = Math.max(56 * this.grow, Math.round(Math.abs(at(s.labels[1]) - at(s.labels[0])) / 4) * 4 - 6); }
    for (const l of s.labels) {
      const v = l.on ? k : 0; if (!v && !l.k) continue;
      l.k = v; l.el.style.opacity = v > 0.99 ? '' : String(v); l.el.style.visibility = v ? 'visible' : 'hidden'; if (!v) continue;
      if (cell && l.max !== cell) { l.max = cell; l.el.style.maxWidth = `${cell}px`; l.el.style.fontSize = `${13 * this.grow}px`; l.el.style.paddingInline = '.4em'; l.w = 0; }
      l.w ||= l.el.offsetWidth; const half = l.w / 2; this.P.copy(l.at).applyMatrix4(s.body.matrixWorld).project(this.cam);
      const lo = this.free.x + half + 6, hi = this.free.x + this.free.w - half - 6; let x = (this.P.x + 1) / 2 * this.w, y = (1 - this.P.y) / 2 * this.h; if (lo < hi) x = clamp(x, lo, hi);
      // Names never cover each other: a later one steps outwards until it is free.
      if (spread) { const out = y < mid ? -1 : 1; for (let n = 0; n < 9; n++) { const hit = placed.find((q) => Math.abs(q.x - x) < q.w / 2 + half + 3 && Math.abs(q.y - y) < row); if (!hit) break; y = hit.y + out * (row + 0.5); } placed.push({ x, y, w: l.w }); }
      l.el.style.transform = `translate(-50%,-50%) translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    }
  }
}
