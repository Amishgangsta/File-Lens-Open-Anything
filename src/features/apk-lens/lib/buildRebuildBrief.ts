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
 * Turns File Lens's inspection of an APK into a build brief: what a person (or a coding
 * agent) needs to build a copy of the app.
 *
 * Every item records where File Lens found it, so the brief can be checked against the APK.
 * The brief describes features and structure. It never tells a builder to copy the
 * original's code, logos, artwork or brand.
 */
import type { ApkComponent, ApkReport, DexFileSummary, ResourceEntry } from '../types/apkTypes';

export type BriefItem = { label: string; detail?: string; source: string };

export type BriefSection = {
  id: string;
  title: string;
  /** One line on what this section is and how it was found. */
  summary: string;
  items: BriefItem[];
  /** True when more items exist than are listed. */
  truncated?: boolean;
  totalCount?: number;
};

export type RebuildBrief = {
  appName: string;
  packageName: string;
  version: string;
  sdk: string;
  sourceFile: string;
  generatedAt: string;
  sections: BriefSection[];
  /** What static inspection cannot see; a builder has to decide or ask. */
  unknowns: string[];
  rules: string[];
};

// ── Helpers ─────────────────────────────────────────────────────────────────

function unquote(v: string): string {
  return v.length >= 2 && v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v;
}

function allEntries(report: ApkReport): ResourceEntry[] {
  return report.resources.status === 'decoded' ? report.resources.packages.flatMap((p) => p.entries) : [];
}

/** Resolves `@pkg:string/name` or `@string/name` through the resource table. */
export function resolveStringRef(report: ApkReport, ref: string | undefined): string | undefined {
  if (!ref) return undefined;
  const m = /^@(?:[\w.]+:)?string\/(.+)$/.exec(ref);
  if (!m) return ref;
  const hit = allEntries(report).find((e) => e.typeName === 'string' && e.keyName === m[1]);
  return hit ? unquote(hit.value) : ref;
}

// Resource and class names from bundled libraries, not the app's own design.
const LIBRARY_RESOURCE_PREFIXES = [
  'abc_', 'mtrl_', 'material_', 'm3_', 'design_', 'common_google_', 'common_signin_', 'fcm_',
  'exo_', 'notification_', 'status_bar_', 'androidx_', 'compat_', 'tooltip_', 'fallback_',
  'appboy_', 'com_appboy_', 'com_braze_', 'braze_', 'tw__', 'com_facebook_', 'gcm_',
  'preference_', 'search_menu_', 'call_notification_', 'cardview_', 'browser_actions_',
  'bottomsheet_', 'icon_', 'mr_', 'offline_', 'catalyst_', 'abc', 'library_', 'leak_canary',
  'ucrop_', 'firebase_', 'google_', 'default_web_client_id', 'project_id', 'gcm_defaultSenderId',
  '$', 'ic_launcher', 'test_', 'path_password_', 'password_toggle_', 'character_counter_',
  'error_icon_', 'hide_bottom_view_', 'item_view_', 'searchview_', 'side_sheet_', 'clear_text_',
  'exposed_dropdown_', 'bottom_sheet_', 'appbar_', 'fab_', 'chip_', 'snackbar_',
];

function isLibraryResource(name: string): boolean {
  return LIBRARY_RESOURCE_PREFIXES.some((p) => name.startsWith(p));
}

// Well-known SDKs by Java package prefix: what the app uses them for.
const KNOWN_SDKS: Array<{ prefix: string; name: string; purpose: string }> = [
  { prefix: 'com.google.firebase.messaging', name: 'Firebase Cloud Messaging', purpose: 'push notifications' },
  { prefix: 'com.google.firebase.crashlytics', name: 'Firebase Crashlytics', purpose: 'crash reporting' },
  { prefix: 'com.google.firebase.analytics', name: 'Firebase Analytics', purpose: 'usage analytics' },
  { prefix: 'com.google.firebase.auth', name: 'Firebase Auth', purpose: 'sign-in' },
  { prefix: 'com.google.firebase.firestore', name: 'Cloud Firestore', purpose: 'cloud database' },
  { prefix: 'com.google.firebase.database', name: 'Firebase Realtime Database', purpose: 'cloud database' },
  { prefix: 'com.google.android.gms.auth', name: 'Google Sign-In', purpose: 'sign-in with Google' },
  { prefix: 'com.google.android.gms.ads', name: 'Google Mobile Ads', purpose: 'advertising' },
  { prefix: 'com.google.android.gms.maps', name: 'Google Maps', purpose: 'maps' },
  { prefix: 'com.braze', name: 'Braze', purpose: 'marketing messages and in-app content' },
  { prefix: 'com.appboy', name: 'Braze (Appboy)', purpose: 'marketing messages and in-app content' },
  { prefix: 'io.branch', name: 'Branch', purpose: 'deep links and install attribution' },
  { prefix: 'com.appsflyer', name: 'AppsFlyer', purpose: 'install attribution' },
  { prefix: 'com.adjust', name: 'Adjust', purpose: 'install attribution' },
  { prefix: 'com.onesignal', name: 'OneSignal', purpose: 'push notifications' },
  { prefix: 'com.mixpanel', name: 'Mixpanel', purpose: 'usage analytics' },
  { prefix: 'com.amplitude', name: 'Amplitude', purpose: 'usage analytics' },
  { prefix: 'com.segment', name: 'Segment', purpose: 'analytics routing' },
  { prefix: 'io.sentry', name: 'Sentry', purpose: 'crash reporting' },
  { prefix: 'com.twitter.sdk', name: 'Twitter Kit', purpose: 'tweet display and sharing' },
  { prefix: 'com.facebook.login', name: 'Facebook Login', purpose: 'sign-in with Facebook' },
  { prefix: 'com.google.android.exoplayer2', name: 'ExoPlayer', purpose: 'audio and video playback' },
  { prefix: 'androidx.media3', name: 'Media3', purpose: 'audio and video playback' },
  { prefix: 'com.bumptech.glide', name: 'Glide', purpose: 'image loading' },
  { prefix: 'coil', name: 'Coil', purpose: 'image loading' },
  { prefix: 'com.squareup.picasso', name: 'Picasso', purpose: 'image loading' },
  { prefix: 'com.facebook.fresco', name: 'Fresco', purpose: 'image loading' },
  { prefix: 'okhttp3', name: 'OkHttp', purpose: 'HTTP networking' },
  { prefix: 'retrofit2', name: 'Retrofit', purpose: 'REST API client' },
  { prefix: 'com.apollographql', name: 'Apollo', purpose: 'GraphQL API client' },
  { prefix: 'io.socket', name: 'Socket.IO', purpose: 'real-time messaging' },
  { prefix: 'io.grpc', name: 'gRPC', purpose: 'RPC networking' },
  { prefix: 'app.rive', name: 'Rive', purpose: 'interactive animations' },
  { prefix: 'com.airbnb.lottie', name: 'Lottie', purpose: 'animations' },
  { prefix: 'com.arthenica.ffmpegkit', name: 'FFmpegKit', purpose: 'audio/video processing' },
  { prefix: 'io.aircore', name: 'Aircore', purpose: 'live voice and video rooms' },
  { prefix: 'io.agora', name: 'Agora', purpose: 'live voice and video' },
  { prefix: 'org.webrtc', name: 'WebRTC', purpose: 'real-time audio and video' },
  { prefix: 'io.livekit', name: 'LiveKit', purpose: 'real-time audio and video' },
  { prefix: 'com.stripe', name: 'Stripe', purpose: 'payments' },
  { prefix: 'com.android.billingclient', name: 'Google Play Billing', purpose: 'in-app purchases' },
  { prefix: 'com.revenuecat', name: 'RevenueCat', purpose: 'subscriptions' },
  { prefix: 'androidx.compose', name: 'Jetpack Compose', purpose: 'UI toolkit' },
  { prefix: 'androidx.room', name: 'Room', purpose: 'local database' },
  { prefix: 'androidx.work', name: 'WorkManager', purpose: 'background jobs' },
  { prefix: 'androidx.camera', name: 'CameraX', purpose: 'camera' },
  { prefix: 'com.google.mlkit', name: 'ML Kit', purpose: 'on-device machine learning' },
  { prefix: 'io.flutter', name: 'Flutter', purpose: 'cross-platform UI framework' },
  { prefix: 'com.facebook.react', name: 'React Native', purpose: 'cross-platform UI framework' },
  { prefix: 'com.unity3d', name: 'Unity', purpose: 'game engine' },
];

// What a permission means for the features a rebuild needs.
const PERMISSION_FEATURES: Array<{ match: RegExp; feature: string }> = [
  { match: /\.CAMERA$/, feature: 'Takes photos or video with the camera' },
  { match: /\.RECORD_AUDIO$/, feature: 'Records audio (voice messages, calls or live audio)' },
  { match: /\.READ_CONTACTS$|\.WRITE_CONTACTS$/, feature: 'Reads the address book (find friends, invite contacts)' },
  { match: /\.ACCESS_(FINE|COARSE|BACKGROUND)_LOCATION$/, feature: 'Uses the device location' },
  { match: /\.POST_NOTIFICATIONS$/, feature: 'Shows notifications' },
  { match: /c2dm\.permission\.RECEIVE$/, feature: 'Receives push messages' },
  { match: /\.BLUETOOTH(_CONNECT|_ADMIN|_SCAN)?$/, feature: 'Uses Bluetooth (often headsets during calls)' },
  { match: /\.USE_BIOMETRIC$|\.USE_FINGERPRINT$/, feature: 'Biometric unlock' },
  { match: /\.READ_MEDIA_(IMAGES|VIDEO|AUDIO)$|\.READ_EXTERNAL_STORAGE$/, feature: 'Picks photos and videos from the gallery' },
  { match: /\.READ_PHONE_STATE$/, feature: 'Reacts to phone calls (for example pausing audio)' },
  { match: /\.FOREGROUND_SERVICE_MICROPHONE$/, feature: 'Keeps the microphone running in the background (live audio)' },
  { match: /\.FOREGROUND_SERVICE_MEDIA_PLAYBACK$/, feature: 'Plays media in the background' },
  { match: /\.FOREGROUND_SERVICE_DATA_SYNC$/, feature: 'Uploads or syncs data in the background' },
  { match: /\.SYSTEM_ALERT_WINDOW$/, feature: 'Draws over other apps (floating window)' },
  { match: /\.GET_ACCOUNTS$|\.USE_CREDENTIALS$/, feature: 'Uses accounts on the device for sign-in' },
  { match: /\.RECEIVE_BOOT_COMPLETED$/, feature: 'Starts work after the device restarts' },
  { match: /\.VIBRATE$/, feature: 'Vibrates' },
  { match: /\.INTERNET$/, feature: 'Needs the internet' },
  { match: /AD_ID$|ACCESS_ADSERVICES_/, feature: 'Advertising ID / ad attribution' },
  { match: /BILLING$/, feature: 'In-app purchases' },
];

// Native libraries by file name: what they provide.
const NATIVE_PURPOSES: Array<{ match: RegExp; purpose: string }> = [
  { match: /^libav(codec|format|filter|util|device)|^libsw(scale|resample)|ffmpeg/, purpose: 'FFmpeg audio/video processing' },
  { match: /^librive|jnirivebridge/, purpose: 'Rive animations' },
  { match: /^libcrashlytics/, purpose: 'Firebase Crashlytics crash reporting' },
  { match: /^libsqlite|sqlcipher/, purpose: 'SQLite database' },
  { match: /^libjingle|webrtc/, purpose: 'WebRTC real-time audio/video' },
  { match: /^libflutter/, purpose: 'Flutter engine' },
  { match: /^libapp\.so$/, purpose: 'Flutter app code (compiled Dart)' },
  { match: /^libhermes|^libjsc/, purpose: 'React Native JavaScript engine' },
  { match: /^libil2cpp|^libunity/, purpose: 'Unity game engine' },
  { match: /^libduktape/, purpose: 'Embedded JavaScript engine' },
  { match: /^libc\+\+_shared/, purpose: 'C++ runtime' },
  { match: /^libgifimage|^libimagepipeline|^libnative-imagetranscoder|^libnative-filters/, purpose: 'Image decoding (Fresco)' },
  { match: /^libandroidx\.graphics/, purpose: 'AndroidX graphics' },
];

// ── Sections ────────────────────────────────────────────────────────────────

type ActivityInfo = { name: string; launcher: boolean; deepLinks: string[]; exported?: boolean };

/** Reads activities and their intent filters from the decoded manifest text. */
export function parseActivities(xml: string): ActivityInfo[] {
  const out: ActivityInfo[] = [];
  const lines = xml.split('\n');
  let current: ActivityInfo | null = null;
  let filterData: { schemes: string[]; hosts: string[]; paths: string[] } | null = null;
  const flushFilter = () => {
    if (current && filterData && filterData.schemes.length > 0) {
      for (const scheme of filterData.schemes) {
        const hosts = filterData.hosts.length ? filterData.hosts : [''];
        for (const host of hosts) {
          const url = host ? `${scheme}://${host}${filterData.paths[0] ?? ''}` : `${scheme}:`;
          if (!current.deepLinks.includes(url)) current.deepLinks.push(url);
        }
      }
    }
    filterData = null;
  };
  const attr = (line: string, name: string) => new RegExp(`android:${name}="([^"]*)"`).exec(line)?.[1];
  for (const raw of lines) {
    const line = raw.trim();
    if (/^<(activity|activity-alias)\b/.test(line)) {
      flushFilter();
      const name = attr(line, 'name') ?? '?';
      const exported = attr(line, 'exported');
      current = { name, launcher: false, deepLinks: [], exported: exported === undefined ? undefined : exported === 'true' };
      out.push(current);
    } else if (/^<(service|receiver|provider|application|\/application)\b/.test(line)) {
      flushFilter();
      current = null;
    } else if (current && /^<intent-filter\b/.test(line)) {
      flushFilter();
      filterData = { schemes: [], hosts: [], paths: [] };
    } else if (current && /^<category\b/.test(line) && attr(line, 'name') === 'android.intent.category.LAUNCHER') {
      current.launcher = true;
    } else if (current && filterData && /^<data\b/.test(line)) {
      const scheme = attr(line, 'scheme');
      const host = attr(line, 'host');
      const path = attr(line, 'pathPrefix') ?? attr(line, 'path') ?? attr(line, 'pathPattern');
      if (scheme) filterData.schemes.push(scheme);
      if (host) filterData.hosts.push(host);
      if (path) filterData.paths.push(path);
    }
  }
  flushFilter();
  return out;
}

function screensSection(report: ApkReport): BriefSection {
  const pkg = report.manifest.packageName ?? '';
  const activities = parseActivities(report.manifest.decodedXmlText ?? '');
  const fromManifest = activities.length > 0
    ? activities
    : report.manifest.components.filter((c: ApkComponent) => c.kind === 'activity').map((c) => ({ name: c.name, launcher: false, deepLinks: [], exported: c.exported }));
  const own = fromManifest.filter((a) => a.name.startsWith(pkg) || a.name.startsWith('.'));
  const items: BriefItem[] = own.map((a) => ({
    label: a.name.replace(pkg, '') || a.name,
    detail: [a.launcher ? 'opens when the app starts' : '', a.deepLinks.length ? `deep links: ${a.deepLinks.join(', ')}` : ''].filter(Boolean).join('; ') || undefined,
    source: 'AndroidManifest.xml <activity>',
  }));
  // Layout names often describe screens and dialogs even when the code is obfuscated.
  const layouts = allEntries(report)
    .filter((e) => e.typeName === 'layout' && !isLibraryResource(e.keyName))
    .filter((e) => /^(activity|fragment|screen|dialog|view|bottom_sheet|sheet|page|item|row|cell|layout)_|_(activity|fragment|screen|dialog|sheet|page)$/.test(e.keyName));
  for (const l of layouts.slice(0, 80)) {
    items.push({ label: l.keyName, detail: 'layout', source: `resources.arsc layout/${l.keyName} → ${unquote(l.value)}` });
  }
  return {
    id: 'screens',
    title: 'Screens',
    summary: `${own.length} of the app's own activities from the manifest, and ${Math.min(layouts.length, 80)} screen-like layouts from the resource table. Apps built with Jetpack Compose or Flutter draw most screens in code, so these lists can be short; see Feature areas.`,
    items,
    truncated: layouts.length > 80,
    totalCount: own.length + layouts.length,
  };
}

function featureAreasSection(report: ApkReport): BriefSection {
  const pkg = report.manifest.packageName ?? '';
  const counts = new Map<string, number>();
  for (const dex of report.dex.decodedFiles as DexFileSummary[]) {
    for (const cls of dex.classes) {
      if (!pkg || !cls.name.startsWith(pkg + '.')) continue;
      const rest = cls.name.slice(pkg.length + 1).split('.');
      if (rest.length < 2) continue;
      // Group by the first one or two package levels under the app package.
      const area = rest.length > 2 && ['app', 'feature', 'features', 'ui', 'presentation', 'screens'].includes(rest[0])
        ? `${rest[0]}.${rest[1]}${rest.length > 3 && ['feature', 'features'].includes(rest[1]) ? '.' + rest[2] : ''}`
        : rest[0];
      counts.set(area, (counts.get(area) ?? 0) + 1);
    }
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return {
    id: 'features',
    title: 'Feature areas (from the app\'s own code)',
    summary: `Packages under ${pkg || 'the app package'} in the DEX code, with how many classes each holds. Bigger areas are usually bigger features.`,
    items: sorted.slice(0, 60).map(([area, n]) => ({ label: `${pkg}.${area}`, detail: `${n} classes`, source: 'DEX class names' })),
    truncated: sorted.length > 60,
    totalCount: sorted.length,
  };
}

function capabilitiesSection(report: ApkReport): BriefSection {
  const items: BriefItem[] = [];
  const seen = new Set<string>();
  for (const p of report.permissions) {
    const hit = PERMISSION_FEATURES.find((f) => f.match.test(p.name));
    if (!hit) continue;
    if (seen.has(hit.feature)) {
      const prev = items.find((i) => i.label === hit.feature)!;
      prev.source += `, ${p.name}`;
      continue;
    }
    seen.add(hit.feature);
    items.push({ label: hit.feature, source: `permission ${p.name}` });
  }
  return {
    id: 'capabilities',
    title: 'Device capabilities',
    summary: 'What the app asks the device for, from its permissions.',
    items,
  };
}

function sdkSection(report: ApkReport): BriefSection {
  const counts = new Map<string, number>();
  for (const dex of report.dex.decodedFiles) {
    for (const cls of dex.classes) {
      const sdk = KNOWN_SDKS.find((s) => cls.name.startsWith(s.prefix + '.') || cls.name === s.prefix);
      if (sdk) counts.set(sdk.name, (counts.get(sdk.name) ?? 0) + 1);
    }
  }
  const items = KNOWN_SDKS
    .filter((s, i, arr) => counts.has(s.name) && arr.findIndex((x) => x.name === s.name) === i)
    .map((s) => ({ label: `${s.name} — ${s.purpose}`, detail: `${counts.get(s.name)} classes`, source: `DEX classes under ${s.prefix}` }));
  return {
    id: 'sdks',
    title: 'Services and libraries',
    summary: 'Recognised SDKs found in the DEX code, and what each is for. A rebuild needs an equivalent (or a stand-in) for each service it keeps.',
    items,
  };
}

function nativeSection(report: ApkReport): BriefSection {
  const byName = new Map<string, string[]>();
  for (const f of report.nativeLibraries.files) {
    const abi = f.path.split('/')[1] ?? '?';
    const list = byName.get(f.name) ?? [];
    list.push(abi);
    byName.set(f.name, list);
  }
  const items = [...byName.entries()].sort().map(([name, abis]) => ({
    label: name,
    detail: NATIVE_PURPOSES.find((n) => n.match.test(name))?.purpose ?? 'purpose not recognised',
    source: `lib/${abis.join(', lib/')}`,
  }));
  return {
    id: 'native',
    title: 'Native libraries',
    summary: 'Compiled code shipped with the app, and what it provides where recognised.',
    items,
  };
}

function endpointsSection(report: ApkReport): BriefSection {
  const hosts = new Map<string, number>();
  for (const dex of report.dex.decodedFiles) {
    for (const s of dex.likelyStrings) {
      const m = /^https?:\/\/([a-z0-9.-]+\.[a-z]{2,})(?::\d+)?(?:\/|$)/i.exec(s);
      if (!m) continue;
      const host = m[1].toLowerCase();
      if (/(^|\.)((w3|xmlpull|apache|schemas\.android)\.org|ns\.adobe\.com|android\.com|example\.com|googleapis\.com\/auth)$/.test(host)) continue;
      hosts.set(host, (hosts.get(host) ?? 0) + 1);
    }
  }
  const sorted = [...hosts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return {
    id: 'endpoints',
    title: 'Servers the app talks to',
    summary: 'Host names in web addresses found in the DEX strings. These show which back-end services the app depends on.',
    items: sorted.slice(0, 60).map(([h, n]) => ({ label: h, detail: `${n} URL string${n === 1 ? '' : 's'}`, source: 'DEX string literals' })),
    truncated: sorted.length > 60,
    totalCount: sorted.length,
  };
}

function textSection(report: ApkReport): BriefSection {
  const strings = allEntries(report)
    .filter((e) => e.typeName === 'string' && !isLibraryResource(e.keyName))
    .map((e) => ({ key: e.keyName, text: unquote(e.value) }))
    .filter((s) => s.text.length >= 2 && !/^res\//.test(s.text) && /[a-z]/i.test(s.text));
  return {
    id: 'text',
    title: 'Interface text',
    summary: 'The app\'s own string resources (library strings removed). They name screens, buttons and messages; write new wording rather than copying it.',
    items: strings.slice(0, 200).map((s) => ({ label: s.text.length > 140 ? s.text.slice(0, 137) + '…' : s.text, detail: s.key, source: `resources.arsc string/${s.key}` })),
    truncated: strings.length > 200,
    totalCount: strings.length,
  };
}

function coloursSection(report: ApkReport): BriefSection {
  const colours = allEntries(report)
    .filter((e) => e.typeName === 'color' && !isLibraryResource(e.keyName) && /^#[0-9a-f]{6,8}$/i.test(e.value));
  return {
    id: 'colours',
    title: 'Colours',
    summary: 'The app\'s own colour resources. Use them as a guide to the mood of the design; pick your own palette for a new brand.',
    items: colours.slice(0, 80).map((c) => ({ label: c.value, detail: c.keyName, source: `resources.arsc color/${c.keyName}` })),
    truncated: colours.length > 80,
    totalCount: colours.length,
  };
}

function imagesSection(report: ApkReport): BriefSection {
  const images = report.entries
    .filter((e) => !e.isDirectory && /\.(png|webp|jpe?g|gif)$/i.test(e.path))
    .sort((a, b) => b.size - a.size);
  return {
    id: 'images',
    title: 'Largest images',
    summary: 'The biggest bitmap images in the APK — usually illustrations, onboarding art and backgrounds. Reference only: a rebuild must use its own artwork.',
    items: images.slice(0, 30).map((e) => ({ label: e.path, detail: `${Math.round(e.size / 1024)} KB`, source: e.path })),
    truncated: images.length > 30,
    totalCount: images.length,
  };
}

// ── Brief ───────────────────────────────────────────────────────────────────

export function buildRebuildBrief(report: ApkReport): RebuildBrief {
  const m = report.manifest;
  const appName = resolveStringRef(report, m.application?.label) ?? report.fileName;
  const sections = [
    screensSection(report),
    featureAreasSection(report),
    capabilitiesSection(report),
    sdkSection(report),
    endpointsSection(report),
    nativeSection(report),
    textSection(report),
    coloursSection(report),
    imagesSection(report),
  ];
  const unknowns = [
    'What the servers do: account rules, feeds, matching, moderation and any AI replies run on the back end and are not in the APK.',
    'Exact screen layouts drawn in code (Jetpack Compose, Flutter) are not stored as layout files.',
    'Network request and response formats; these need runtime observation or API documentation.',
  ];
  // With parts not read, a short or empty section does not mean the app has nothing of that kind: said before all else.
  const missed = report.security?.findings.find((f) => f.id === 'not-read')?.locations;
  if (missed) unknowns.unshift(`Parts of the app were not read, so what is listed here is not all there is (an empty section says nothing): ${missed.join('; ')}`);
  const undecoded = report.dex.decodedFiles.filter((d) => d.status !== 'decoded');
  if (undecoded.length > 0) unknowns.push(`${undecoded.length} DEX file(s) were not decoded: ${undecoded.map((d) => `${d.fileName} (${d.error ?? d.status})`).join('; ')}.`);
  return {
    appName,
    packageName: m.packageName ?? '?',
    version: `${m.versionName ?? '?'} (${m.versionCode ?? '?'})`,
    sdk: `min ${m.minSdkVersion ?? '?'}, target ${m.targetSdkVersion ?? '?'}`,
    sourceFile: report.fileName,
    generatedAt: new Date().toISOString(),
    sections,
    unknowns,
    rules: [
      'Rebuild the layout, styling and behaviour yourself from the evidence: the same screens, layout, colours, fonts and controls.',
      'Don\'t copy logos, photos, brand names or long passages of text unless the person confirms they own the original or have permission; otherwise use neutral placeholders: simple shapes or gradients for images, short sample copy for text.',
      'Never copy the original\'s code; write your own.',
      'Pictures and icons: the same number, size, shape and place; what is in them does not matter.',
      'Where a feature depends on the original\'s servers, build a stand-in or leave it clearly marked as not built.',
    ],
  };
}

export function rebuildBriefToMarkdown(b: RebuildBrief): string {
  const out: string[] = [];
  out.push(`# Build brief: ${b.appName}`, '');
  out.push(`Generated by File Lens from \`${b.sourceFile}\` on ${b.generatedAt}.`, '');
  out.push(`- **Package:** ${b.packageName}`, `- **Version:** ${b.version}`, `- **Android SDK:** ${b.sdk}`, '');
  out.push('## Rules for the builder', '', ...b.rules.map((r) => `- ${r}`), '');
  for (const s of b.sections) {
    out.push(`## ${s.title}`, '', s.summary, '');
    if (s.items.length === 0) { out.push('_Nothing found._', ''); continue; }
    for (const i of s.items) out.push(`- **${i.label}**${i.detail ? ` — ${i.detail}` : ''} _(source: ${i.source})_`);
    if (s.truncated) out.push('', `_${s.items.length} of ${s.totalCount} shown._`);
    out.push('');
  }
  out.push('## What this inspection cannot see', '', ...b.unknowns.map((u) => `- ${u}`), '');
  return out.join('\n');
}
