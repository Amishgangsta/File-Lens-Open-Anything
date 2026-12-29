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
 * Unity game data: serialized files (scenes "levelN", "*.assets", "globalgamemanagers") and asset bundles ("UnityFS").
 * Lists every object with its kind (Unity class) and, where the layout is fixed, its name: textures, meshes, sounds,
 * materials, shaders, scripts (MonoScript: class, namespace, assembly), game objects.
 * Serialized file versions 9 to 22 (Unity 5 to 2023); bundles compressed with LZ4 or not at all (LZMA is named, not read).
 */

import { LZMA_MOST, lzmaDecode } from './lzma';

export const UNITY_CLASS: Record<number, string> = {
  1: 'GameObject', 2: 'Component', 4: 'Transform', 8: 'Behaviour', 11: 'AudioManager', 12: 'ParticleAnimator', 13: 'InputManager', 18: 'EditorExtension',
  20: 'Camera', 21: 'Material', 23: 'MeshRenderer', 25: 'Renderer', 27: 'Texture', 28: 'Texture2D', 29: 'OcclusionCullingSettings', 30: 'GraphicsSettings',
  33: 'MeshFilter', 41: 'OcclusionPortal', 43: 'Mesh', 45: 'Skybox', 47: 'QualitySettings', 48: 'Shader', 49: 'TextAsset', 50: 'Rigidbody2D',
  54: 'Rigidbody', 55: 'PhysicsManager', 56: 'Collider', 57: 'Joint', 58: 'CircleCollider2D', 59: 'HingeJoint', 60: 'PolygonCollider2D', 61: 'BoxCollider2D',
  62: 'PhysicsMaterial2D', 64: 'MeshCollider', 65: 'BoxCollider', 66: 'CompositeCollider2D', 68: 'EdgeCollider2D', 70: 'CapsuleCollider2D', 72: 'ComputeShader',
  74: 'AnimationClip', 75: 'ConstantForce', 78: 'TagManager', 81: 'AudioListener', 82: 'AudioSource', 83: 'AudioClip', 84: 'RenderTexture',
  86: 'CustomRenderTexture', 89: 'Cubemap', 90: 'Avatar', 91: 'AnimatorController', 93: 'RuntimeAnimatorController', 94: 'ScriptMapper', 95: 'Animator',
  96: 'TrailRenderer', 98: 'DelayedCallManager', 102: 'TextMesh', 104: 'RenderSettings', 108: 'Light', 109: 'CGProgram', 110: 'BaseAnimationTrack',
  111: 'Animation', 114: 'MonoBehaviour', 115: 'MonoScript', 116: 'MonoManager', 117: 'Texture3D', 118: 'NewAnimationTrack', 119: 'Projector',
  120: 'LineRenderer', 121: 'Flare', 122: 'Halo', 123: 'LensFlare', 124: 'FlareLayer', 125: 'HaloLayer', 126: 'NavMeshProjectSettings', 128: 'Font',
  129: 'PlayerSettings', 130: 'NamedObject', 134: 'PhysicMaterial', 135: 'SphereCollider', 136: 'CapsuleCollider', 137: 'SkinnedMeshRenderer',
  138: 'FixedJoint', 141: 'BuildSettings', 142: 'AssetBundle', 143: 'CharacterController', 144: 'CharacterJoint', 145: 'SpringJoint', 146: 'WheelCollider',
  147: 'ResourceManager', 150: 'PreloadData', 153: 'ConfigurableJoint', 154: 'TerrainCollider', 156: 'TerrainData', 157: 'LightmapSettings',
  158: 'WebCamTexture', 159: 'EditorSettings', 162: 'EditorUserSettings', 164: 'AudioReverbFilter', 165: 'AudioHighPassFilter', 166: 'AudioChorusFilter',
  167: 'AudioReverbZone', 168: 'AudioEchoFilter', 169: 'AudioLowPassFilter', 170: 'AudioDistortionFilter', 171: 'SparseTexture', 180: 'AudioBehaviour',
  181: 'AudioFilter', 182: 'WindZone', 183: 'Cloth', 184: 'SubstanceArchive', 185: 'ProceduralMaterial', 186: 'ProceduralTexture', 187: 'Texture2DArray',
  188: 'CubemapArray', 191: 'OffMeshLink', 192: 'OcclusionArea', 193: 'Tree', 195: 'NavMeshAgent', 196: 'NavMeshSettings', 198: 'ParticleSystem',
  199: 'ParticleSystemRenderer', 200: 'ShaderVariantCollection', 205: 'LODGroup', 206: 'BlendTree', 207: 'Motion', 208: 'NavMeshObstacle', 210: 'SortingGroup',
  212: 'SpriteRenderer', 213: 'Sprite', 214: 'CachedSpriteAtlas', 215: 'ReflectionProbe', 218: 'Terrain', 220: 'LightProbeGroup', 221: 'AnimatorOverrideController',
  222: 'CanvasRenderer', 223: 'Canvas', 224: 'RectTransform', 225: 'CanvasGroup', 226: 'BillboardAsset', 227: 'BillboardRenderer', 228: 'SpeedTreeWindAsset',
  229: 'AnchoredJoint2D', 230: 'Joint2D', 231: 'SpringJoint2D', 232: 'DistanceJoint2D', 233: 'HingeJoint2D', 234: 'SliderJoint2D', 235: 'WheelJoint2D',
  236: 'ClusterInputManager', 237: 'BaseVideoTexture', 238: 'NavMeshData', 240: 'AudioMixer', 241: 'AudioMixerController', 243: 'AudioMixerGroupController',
  244: 'AudioMixerEffectController', 245: 'AudioMixerSnapshotController', 246: 'PhysicsUpdateBehaviour2D', 247: 'ConstantForce2D', 248: 'Effector2D',
  249: 'AreaEffector2D', 250: 'PointEffector2D', 251: 'PlatformEffector2D', 252: 'SurfaceEffector2D', 253: 'BuoyancyEffector2D', 254: 'RelativeJoint2D',
  255: 'FixedJoint2D', 256: 'FrictionJoint2D', 257: 'TargetJoint2D', 258: 'LightProbes', 259: 'LightProbeProxyVolume', 271: 'SampleClip', 272: 'AudioMixerSnapshot',
  273: 'AudioMixerGroup', 290: 'AssetBundleManifest', 300: 'RuntimeInitializeOnLoadManager', 310: 'UnityConnectSettings', 319: 'AvatarMask', 320: 'PlayableDirector',
  328: 'VideoPlayer', 329: 'VideoClip', 330: 'ParticleSystemForceField', 331: 'SpriteMask', 363: 'OcclusionCullingData', 1001: 'Prefab', 1953259897: 'TerrainLayer',
  1480428607: 'LowerResBlitTexture', 687078895: 'SpriteAtlas', 2083052967: 'VisualEffect', 2058629511: 'VisualEffectAsset', 156049354: 'Grid', 1839735485: 'Tilemap',
  483693784: 'TilemapRenderer', 19719996: 'TilemapCollider2D', 1742807556: 'GridLayout', 73398921: 'VFXRenderer', 1971053207: 'SpriteShapeRenderer',
};
export const unityClassName = (id: number) => UNITY_CLASS[id] ?? `class ${id}`;

/** Classes whose data starts with their name (Unity's NamedObject family). */
const NAMED_FIRST = new Set([21, 28, 43, 48, 49, 72, 74, 83, 84, 86, 89, 90, 91, 93, 115, 117, 128, 134, 142, 150, 156, 187, 188, 200, 206, 207, 213,
  221, 238, 240, 241, 243, 244, 245, 272, 273, 290, 319, 329, 62, 687078895, 1953259897, 2058629511]);

/** One field in a type tree: Unity's own description of how an object's bytes are laid out. */
export type TypeNode = { type: string; name: string; size: number; level: number; isArray: boolean; align: boolean; children: TypeNode[] };

export type UnityObject = { pathId: bigint; classId: number; kind: string; offset: number; size: number; typeIndex: number; name?: string; script?: string;
  /** The asset's path in the Unity project, from an asset bundle's table (e.g. Assets/Art/Hero.png). */
  projectPath?: string };
export type UnitySerialized = {
  version: number; unityVersion: string; platform: number; typeTree: boolean; objects: UnityObject[]; externals: string[];
  bigEndian: boolean;
  /** Type trees by type index, when the file has them (asset bundles usually do; game data files usually don't). */
  trees: (TypeNode | undefined)[];
  scripts: { className: string; namespace: string; assembly: string }[];
  /** Project paths an asset bundle lists (scenes end in .unity). */
  containerPaths: string[];
};

/** Unity BuildTarget numbers seen in data files (only the ones that are certain; others show as "platform N"). */
export const UNITY_PLATFORM: Record<number, string> = { 2: 'macOS', 5: 'Windows (32-bit)', 9: 'iOS', 13: 'Android', 17: 'Linux (32-bit)', 19: 'Windows (64-bit)',
  20: 'WebGL', 21: 'Windows Store', 24: 'Linux (64-bit)', 25: 'Linux (32- and 64-bit)' };

class Reader {
  v: DataView; p = 0; little = false;
  constructor(public b: Uint8Array, p = 0) { this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); this.p = p; }
  u8() { return this.b[this.p++]; }
  u16() { const x = this.v.getUint16(this.p, this.little); this.p += 2; return x; }
  i16() { const x = this.v.getInt16(this.p, this.little); this.p += 2; return x; }
  u32() { const x = this.v.getUint32(this.p, this.little); this.p += 4; return x; }
  i32() { const x = this.v.getInt32(this.p, this.little); this.p += 4; return x; }
  i64() { const x = this.v.getBigInt64(this.p, this.little); this.p += 8; return x; }
  u64() { return Number(this.i64()); }
  cstr() { const s = this.p; while (this.p < this.b.length && this.b[this.p]) this.p++; return new TextDecoder().decode(this.b.subarray(s, this.p++)); }
  align(n = 4) { this.p = (this.p + n - 1) & ~(n - 1); }
  skip(n: number) { this.p += n; }
}

/** True when the bytes look like a Unity serialized file (scene, .assets, globalgamemanagers). */
export function isUnitySerialized(b: Uint8Array): boolean {
  if (b.length < 48) return false;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const ver = v.getUint32(8, false);
  if (ver < 9 || ver > 30) return false;
  const at = ver >= 22 ? 48 : 20;
  return /^\d{1,4}\.\d+\.\d+[a-z]\d+/.test(new TextDecoder().decode(b.subarray(at, at + 20)));
}

/** Unity's built-in string table for type trees (names used by many types are stored once, in the player).
 *  Unity only appends to it; this is the table of Unity 2020.3. */
const COMMON = [
  "AABB", "AnimationClip", "AnimationCurve", "AnimationState", "Array", "Base", "BitField", "bitset", "bool", "char",
  "ColorRGBA", "Component", "data", "deque", "double", "dynamic_array", "FastPropertyName", "first", "float", "Font",
  "GameObject", "Generic Mono", "GradientNEW", "GUID", "GUIStyle", "int", "list", "long long", "map", "Matrix4x4f",
  "MdFour", "MonoBehaviour", "MonoScript", "m_ByteSize", "m_Curve", "m_EditorClassIdentifier", "m_EditorHideFlags",
  "m_Enabled", "m_ExtensionPtr", "m_GameObject", "m_Index", "m_IsArray", "m_IsStatic", "m_MetaFlag", "m_Name",
  "m_ObjectHideFlags", "m_PrefabInternal", "m_PrefabParentObject", "m_Script", "m_StaticEditorFlags", "m_Type",
  "m_Version", "Object", "pair", "PPtr<Component>", "PPtr<GameObject>", "PPtr<Material>", "PPtr<MonoBehaviour>",
  "PPtr<MonoScript>", "PPtr<Object>", "PPtr<Prefab>", "PPtr<Sprite>", "PPtr<TextAsset>", "PPtr<Texture>",
  "PPtr<Texture2D>", "PPtr<Transform>", "Prefab", "Quaternionf", "Rectf", "RectInt", "RectOffset", "second", "set",
  "short", "size", "SInt16", "SInt32", "SInt64", "SInt8", "staticvector", "string", "TextAsset", "TextMesh", "Texture",
  "Texture2D", "Transform", "TypelessData", "UInt16", "UInt32", "UInt64", "UInt8", "unsigned int", "unsigned long long",
  "unsigned short", "vector", "Vector2f", "Vector3f", "Vector4f", "m_ScriptingClassIdentifier", "Gradient", "Type*",
  "int2_storage", "int3_storage", "BoundsInt", "m_CorrespondingSourceObject", "m_PrefabInstance", "m_PrefabAsset",
  "FileSize"
];
const COMMON_AT = new Map<number, string>();
{ let off = 0; for (const n of COMMON) { COMMON_AT.set(off, n); off += n.length + 1; } }
const commonString = (off: number) => COMMON_AT.get(off) ?? `?${off}`;

/** Flat node list (with levels) to a tree. */
function nest(flat: TypeNode[]): TypeNode | undefined {
  const stack: TypeNode[] = [];
  for (const n of flat) {
    while (stack.length && stack[stack.length - 1].level >= n.level) stack.pop();
    if (stack.length) stack[stack.length - 1].children.push(n);
    stack.push(n);
  }
  return flat[0];
}

export function readSerialized(b: Uint8Array): UnitySerialized {
  if (!isUnitySerialized(b)) throw new Error('Not a Unity serialized file.');
  const r = new Reader(b);
  r.skip(8);
  const version = r.u32();
  let dataOffset = r.u32();
  const bigEndian = r.u8() !== 0; r.skip(3);
  if (version >= 22) { r.skip(4); r.skip(8); dataOffset = r.u64(); r.skip(8); }
  r.little = !bigEndian;
  const unityVersion = r.cstr();
  const platform = r.i32();
  const typeTree = r.u8() !== 0;
  const typeCount = r.i32();
  const readType = (isRef: boolean) => {
    const classId = r.i32();
    if (version >= 16) r.u8();                                    // stripped
    let scriptIndex = -1;
    if (version >= 17) scriptIndex = r.i16();
    if (version >= 13) { if ((version < 16 && classId < 0) || (version >= 16 && classId === 114)) r.skip(16); r.skip(16); }
    let tree: TypeNode | undefined;
    if (typeTree) {
      if (version >= 12 || version === 10) {
        const count = r.i32(), strSize = r.i32();
        const at = r.p, strAt = at + count * (version >= 19 ? 32 : 24);
        const name = (off: number) => off & 0x80000000 ? commonString(off & 0x7fffffff) : (() => { const q = new Reader(b, strAt + off); return q.cstr(); })();
        const flat: TypeNode[] = [];
        for (let i = 0; i < count; i++) {
          r.u16(); const level = r.u8(); const flags = r.u8();
          const t = r.u32(), n = r.u32(), size = r.i32(); r.skip(4); const meta = r.i32();
          if (version >= 19) r.skip(8);
          flat.push({ type: name(t), name: name(n), size, level, isArray: (flags & 1) !== 0, align: (meta & 0x4000) !== 0, children: [] });
        }
        r.p = strAt + strSize;
        tree = nest(flat);
      } else {
        const old = (level: number): TypeNode => {
          const type = r.cstr(), name = r.cstr(), size = r.i32();
          if (version === 2) r.skip(4);
          if (version !== 3) r.skip(4);
          const isArray = r.i32() !== 0; r.skip(4);
          const meta = version !== 3 ? r.i32() : 0;
          const node: TypeNode = { type, name, size, level, isArray, align: (meta & 0x4000) !== 0, children: [] };
          const n = r.i32(); for (let i = 0; i < n; i++) node.children.push(old(level + 1));
          return node;
        };
        tree = old(0);
      }
      if (version >= 21) { if (isRef) { r.cstr(); r.cstr(); r.cstr(); } else r.skip(4 * r.i32()); }
    }
    return { classId, scriptIndex, tree };
  };
  if (!typeTree && version < 13) throw new Error(`Serialized file version ${version} without type information is not read yet.`);
  const types = [...Array(typeCount)].map(() => readType(false));
  const count = r.i32();
  const objects: UnityObject[] = [];
  for (let i = 0; i < count; i++) {
    if (version >= 14) r.align(4);
    const pathId = version >= 14 ? r.i64() : BigInt(r.i32());
    const offset = (version >= 22 ? r.u64() : r.u32()) + dataOffset;
    const size = r.u32();
    const typeIndex = r.i32();
    const classId = version >= 17 ? types[typeIndex]?.classId ?? -1 : typeIndex;
    if (version < 17) r.skip(2);
    if (version < 11) r.skip(2);
    if (version >= 15 && version <= 16) r.skip(1);
    objects.push({ pathId, classId, kind: unityClassName(classId), offset, size, typeIndex });
  }
  const externals: string[] = [];
  try {
    if (version >= 11) { const n = r.i32(); for (let i = 0; i < n; i++) { r.align(4); r.skip(12); } }
    const n = r.i32();
    for (let i = 0; i < n; i++) { if (version >= 6) r.cstr(); if (version >= 5) r.skip(20); externals.push(r.cstr()); }
  } catch { /* the list of other files is not needed for the objects */ }

  // Names, where the layout is fixed.
  const scripts: UnitySerialized['scripts'] = [];
  const containerPaths: string[] = [];
  const projectPath = new Map<bigint, string>();
  const d = new Reader(b); d.little = !bigEndian;
  const str = () => { const n = d.i32(); if (n < 0 || n > 4096 || d.p + n > b.length) throw new Error('bad'); const s = new TextDecoder().decode(b.subarray(d.p, d.p + n)); d.p += n; d.align(4); return s; };
  for (const o of objects) {
    try {
      d.p = o.offset;
      if (NAMED_FIRST.has(o.classId)) {
        o.name = str();
        if (o.classId === 142) {                                   // AssetBundle: preload table, then container (project path -> asset)
          const pre = d.i32(); if (pre < 0 || pre > 1_000_000) continue;
          d.skip(pre * 12);
          const n = d.i32(); if (n < 0 || n > 1_000_000) continue;
          for (let k = 0; k < n; k++) {
            const key = str(); d.skip(8); d.i32(); const pid = d.i64();
            containerPaths.push(key); if (!projectPath.has(pid)) projectPath.set(pid, key);
          }
        }
        if (o.classId === 115) {
          d.skip(4 + 16);                                          // execution order, properties hash
          const className = str(), namespace = str(), assembly = str();
          o.script = namespace ? `${namespace}.${className}` : className;
          scripts.push({ className, namespace, assembly });
        }
      } else if (o.classId === 1) {
        const comps = d.i32(); if (comps < 0 || comps > 10000) continue;
        d.skip(comps * (version >= 17 ? 12 : 16)); d.skip(4);       // components, layer
        o.name = str();
      } else if (o.classId === 114) {
        d.skip(12); d.u8(); d.align(4); d.skip(12);                 // game object, enabled, script
        const n = str(); if (n) o.name = n;
      }
    } catch { /* a name is optional */ }
  }
  for (const o of objects) { const p = projectPath.get(o.pathId); if (p) o.projectPath = p; }
  return { version, unityVersion, platform, typeTree, bigEndian, trees: types.map((t) => t.tree), objects, externals, scripts, containerPaths: [...new Set(containerPaths)] };
}

/** One byte of LZ4 stands for 255 bytes at most. */
const LZ4_MOST = 255;
/** LZ4 block decompression (the format Unity uses for bundles), into `into` when there is a place for it. */
export function lz4Block(src: Uint8Array, outSize: number, into?: Uint8Array): Uint8Array {
  if (outSize > src.length * LZ4_MOST) throw new Error('LZ4 data is damaged.');
  const out = into ?? new Uint8Array(outSize);
  let s = 0, o = 0;
  while (s < src.length) {
    const token = src[s++];
    let lit = token >>> 4;
    if (lit === 15) { let x; do { x = src[s++]; lit += x; } while (x === 255); }
    if (lit < 32) { for (let i = 0; i < lit; i++) out[o++] = src[s++]; } else { out.set(src.subarray(s, s + lit), o); s += lit; o += lit; }
    if (s >= src.length) break;
    const back = src[s] | (src[s + 1] << 8); s += 2;
    let len = (token & 15) + 4;
    if ((token & 15) === 15) { let x; do { x = src[s++]; len += x; } while (x === 255); }
    if (back === 0 || back > o) throw new Error('LZ4 data is damaged.');
    if (back >= len && len > 16) { out.copyWithin(o, o - back, o - back + len); o += len; }
    else for (let i = 0; i < len; i++, o++) out[o] = out[o - back];
  }
  if (o !== outSize) throw new Error(`LZ4 gave ${o} bytes, expected ${outSize}.`);
  return out;
}

export type UnityBundle = { unityVersion: string; formatVersion: number; compression: string; files: { path: string; size: number; data?: Uint8Array }[]; error?: string };

/** Bigger than any real one. A bundle that is damaged, or made to do harm, can ask for any amount of memory. */
const BUNDLE_MOST = 4e9;
/** Its list of contents has 10 bytes for every 128 KB, and a line for every file. */
const LIST_MOST = 16e6;
/** What so many stored bytes can become at most. */
const canBe = (stored: number, f: number) => stored * ((f & 0x3f) === 1 ? LZMA_MOST : LZ4_MOST);
/** Opens a UnityFS asset bundle and gives back the files inside it. `most`: how much memory they may take, all together. */
export function readBundle(b: Uint8Array, most = BUNDLE_MOST): UnityBundle {
  const r = new Reader(b);
  if (r.cstr() !== 'UnityFS') throw new Error('Not a Unity asset bundle (UnityFS).');
  const formatVersion = r.u32(); r.cstr();
  const unityVersion = r.cstr();
  r.u64();                                                          // total size
  const cInfo = r.u32(), uInfo = r.u32(), flags = r.u32();
  const kind = (f: number) => ['none', 'LZMA', 'LZ4', 'LZ4HC'][f & 0x3f] ?? `type ${f & 0x3f}`;
  if (formatVersion >= 7) r.align(16);
  const infoAt = (flags & 0x80) ? b.length - cInfo : r.p;
  if (!(flags & 0x80)) r.p += cInfo;
  if (flags & 0x200) r.align(16);
  const dataStart = r.p;
  /** Unpacks a part, right into its place when there is one: with a second copy of it, a big part would take twice the memory. */
  const unpack = (data: Uint8Array, size: number, f: number, into?: Uint8Array) => {
    const c = f & 0x3f;
    if (c === 0) { into?.set(data); return data; }
    if (c === 2 || c === 3) return lz4Block(data, size, into);
    if (c === 1) return lzmaDecode(data, size, 0, into);
    throw new Error(`Bundle data compressed with ${kind(f)}, which File Lens does not unpack yet.`);
  };
  let info: Uint8Array;
  try {
    if (cInfo > b.length || Math.max(cInfo, uInfo) > LIST_MOST || ((flags & 0x3f) ? uInfo > canBe(cInfo, flags) : uInfo !== cInfo)) throw new Error('The bundle\'s list of contents is damaged.');
    info = unpack(b.subarray(infoAt, infoAt + cInfo), uInfo, flags);
  }
  catch (e) { return { unityVersion, formatVersion, compression: kind(flags), files: [], error: e instanceof Error ? e.message : String(e) }; }
  const ir = new Reader(info); ir.skip(16);
  const list = (least: number) => { const n = ir.i32(); if (n < 0 || n * least > info.length - ir.p) throw new Error('The bundle\'s list of contents is damaged.'); return [...Array(n)]; };
  const blocks = list(10).map(() => ({ u: ir.u32(), c: ir.u32(), f: ir.u16() }));
  const nodes = list(21).map(() => ({ offset: ir.u64(), size: ir.u64(), flags: ir.u32(), path: ir.cstr() }));
  let error: string | undefined;
  let whole: Uint8Array | undefined;
  try {
    const total = blocks.reduce((n, x) => n + x.u, 0), stored = blocks.reduce((n, x) => n + x.c, 0);
    if (stored > b.length - dataStart || blocks.some((x) => ((x.f & 0x3f) === 0 ? x.u !== x.c : x.u > canBe(x.c, x.f)))) throw new Error('The bundle is damaged: its parts are not as long as it says.');
    if (total > Math.min(most, BUNDLE_MOST)) throw new Error(`It would take ${Math.ceil(total / 1e6).toLocaleString('en-US')} MB unpacked, and File Lens stops at ${Math.floor(Math.min(most, BUNDLE_MOST) / 1e6).toLocaleString('en-US')} MB${most < BUNDLE_MOST ? ' on this computer now' : ''}.`);
    whole = new Uint8Array(total);
    let s = dataStart, o = 0;
    for (const x of blocks) { unpack(b.subarray(s, s + x.c), x.u, x.f, whole.subarray(o, o + x.u)); s += x.c; o += x.u; }
  } catch (e) { error = e instanceof Error ? e.message : String(e); whole = undefined; }
  return { unityVersion, formatVersion, compression: kind(blocks[0]?.f ?? flags), error,
    files: nodes.map((n) => ({ path: n.path, size: n.size, data: whole?.subarray(n.offset, n.offset + n.size) })) };
}
