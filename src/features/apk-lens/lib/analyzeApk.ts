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
import type {
  ApkComponent,
  ApkPermission,
  DexCallSite,
  DexFileSummary,
  SecurityFinding,
  SecurityReport,
} from '../types/apkTypes';
import { isHighEntropySecret, SECRET_PATTERNS } from '../../../core/secrets';

// ── Call-site helpers ───────────────────────────────────────────────────────
// Findings about API use are based on real call instructions found in the DEX code, not
// on a type merely being mentioned somewhere in the type pool.

type FoundCall = DexCallSite & { dexFile: string };

/**
 * Calls to methods of `classDesc` (e.g. `Landroid/telephony/TelephonyManager;`), optionally
 * only to the named methods. A classDesc without a trailing `;` also matches nested classes
 * (`Landroid/provider/ContactsContract` matches `ContactsContract$Contacts`).
 */
function findCalls(dexFiles: DexFileSummary[], classDesc: string, methodNames?: string[]): FoundCall[] {
  const out: FoundCall[] = [];
  for (const dex of dexFiles) {
    for (const [key, sites] of Object.entries(dex.apiCalls ?? {})) {
      const arrow = key.indexOf('->');
      const cls = key.slice(0, arrow);
      const name = key.slice(arrow + 2);
      const classMatches = classDesc.endsWith(';') ? cls === classDesc : cls.startsWith(classDesc);
      if (!classMatches) continue;
      if (methodNames && !methodNames.includes(name)) continue;
      for (const site of sites) out.push({ ...site, dexFile: dex.fileName });
    }
  }
  return out;
}

// Packages of widely bundled libraries. A call that only appears inside these is reported,
// but as information: the library ships it whether or not the app ever uses that path.
const LIBRARY_PREFIXES = [
  'androidx.', 'android.support.', 'com.google.android.gms.', 'com.google.firebase.',
  'com.google.android.material.', 'com.google.android.play.', 'kotlin.', 'kotlinx.',
];

function isLibraryClass(className: string): boolean {
  return LIBRARY_PREFIXES.some((p) => className.startsWith(p));
}

function appCalls(calls: FoundCall[]): FoundCall[] {
  return calls.filter((c) => !isLibraryClass(c.callerClass));
}

function shortTarget(target: string): string {
  // Landroid/telephony/TelephonyManager;->getImei()Ljava/lang/String;  →  TelephonyManager.getImei()
  const m = /^L([^;]+);->([^(]+)/.exec(target);
  if (!m) return target;
  const simple = m[1].split('/').pop()!.replace(/\$/g, '.');
  return `${simple}.${m[2]}()`;
}

function formatCall(c: FoundCall): string {
  return `${c.callerClass}.${c.callerMethod} → ${shortTarget(c.target)} [${c.dexFile} @ code unit ${c.pc}, file offset 0x${c.dexOffset.toString(16)}]`;
}

const MAX_LOCATIONS = 20;

function locationsOf(calls: FoundCall[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of calls) {
    const s = formatCall(c);
    if (seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= MAX_LOCATIONS) break;
  }
  return out;
}

/**
 * Builds a finding from call sites. When every call sits in bundled library code the
 * finding is kept but lowered to info, and says so.
 */
function callFinding(f: SecurityFinding, calls: FoundCall[]): SecurityFinding {
  const own = appCalls(calls);
  const note = ` Found at ${calls.length} call site${calls.length === 1 ? '' : 's'}${calls.length > MAX_LOCATIONS ? ` (first ${MAX_LOCATIONS} listed)` : ''}.`;
  if (own.length === 0) {
    return {
      ...f,
      severity: 'info',
      title: `${f.title} — only in bundled library code`,
      detail: `Every call is inside bundled library code (${[...new Set(calls.map((c) => c.callerClass.split('.').slice(0, 3).join('.')))].join(', ')}), not the app's own classes. Libraries ship code paths the app may never use; check whether the app calls into them.${note} ${f.detail}`,
      locations: locationsOf(calls),
    };
  }
  return { ...f, detail: `${f.detail}${note}`, locations: locationsOf([...own, ...calls.filter((c) => !own.includes(c))]) };
}

function inTypePool(types: string[], classDesc: string): boolean {
  return types.some((t) => t === classDesc || t.startsWith(`[${classDesc}`));
}

// ── Secret detection patterns (shared with the website inspector) ─────────

// ── Obfuscation detection ───────────────────────────────────────────────────

function isObfuscated(className: string): boolean {
  const simple = className.split('.').at(-1) ?? className;
  if (simple.length <= 2) return true;
  if (/^[a-z]{2,4}$/.test(simple) && !/[aeiou]/.test(simple)) return true;
  if (/^[a-zA-Z]\d+$/.test(simple)) return true;
  return false;
}

// ── Known third-party SDK prefixes ──────────────────────────────────────────
// Receivers/services from these SDKs are exported by SDK design, not by the app author.
// Still worth flagging (SDK vulnerabilities are real) but origin should be noted.

const KNOWN_SDK_PREFIXES: Array<{ prefix: string; sdk: string }> = [
  { prefix: 'io.branch.',           sdk: 'Branch.io deep-link SDK' },
  { prefix: 'com.google.firebase.', sdk: 'Firebase SDK' },
  { prefix: 'com.google.android.gms.', sdk: 'Google Play Services' },
  { prefix: 'com.facebook.',        sdk: 'Facebook SDK' },
  { prefix: 'com.appsflyer.',       sdk: 'AppsFlyer attribution SDK' },
  { prefix: 'com.adjust.',          sdk: 'Adjust attribution SDK' },
  { prefix: 'com.onesignal.',       sdk: 'OneSignal push SDK' },
  { prefix: 'com.mixpanel.',        sdk: 'Mixpanel analytics SDK' },
  { prefix: 'com.amplitude.',       sdk: 'Amplitude analytics SDK' },
  { prefix: 'io.intercom.',         sdk: 'Intercom SDK' },
];

function sdkLabel(name: string): string | null {
  return KNOWN_SDK_PREFIXES.find(({ prefix }) => name.startsWith(prefix))?.sdk ?? null;
}

// ── Permission tiers ────────────────────────────────────────────────────────

const DANGEROUS = new Set([
  'android.permission.READ_CONTACTS', 'android.permission.WRITE_CONTACTS',
  'android.permission.READ_CALL_LOG', 'android.permission.WRITE_CALL_LOG',
  'android.permission.READ_SMS', 'android.permission.RECEIVE_SMS',
  'android.permission.SEND_SMS', 'android.permission.RECEIVE_MMS',
  'android.permission.RECORD_AUDIO', 'android.permission.CAMERA',
  'android.permission.ACCESS_FINE_LOCATION', 'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_BACKGROUND_LOCATION',
  'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.MANAGE_EXTERNAL_STORAGE',
  'android.permission.CALL_PHONE', 'android.permission.READ_PHONE_STATE',
  'android.permission.READ_PHONE_NUMBERS', 'android.permission.PROCESS_OUTGOING_CALLS',
  'android.permission.GET_ACCOUNTS', 'android.permission.USE_BIOMETRIC',
  'android.permission.BODY_SENSORS', 'android.permission.ACTIVITY_RECOGNITION',
  'android.permission.BLUETOOTH_SCAN', 'android.permission.BLUETOOTH_CONNECT',
  'android.permission.NEARBY_WIFI_DEVICES',
]);

const SIGNATURE = new Set([
  'android.permission.INSTALL_PACKAGES', 'android.permission.DELETE_PACKAGES',
  'android.permission.BIND_DEVICE_ADMIN', 'android.permission.MANAGE_DEVICE_ADMINS',
  'android.permission.MOUNT_UNMOUNT_FILESYSTEMS', 'android.permission.MASTER_CLEAR',
  'android.permission.REBOOT', 'android.permission.FORCE_STOP_PACKAGES',
  'android.permission.BIND_ACCESSIBILITY_SERVICE', 'android.permission.BIND_INPUT_METHOD',
  'android.permission.BIND_NOTIFICATION_LISTENER_SERVICE',
  'android.permission.INTERACT_ACROSS_USERS', 'android.permission.INTERACT_ACROSS_USERS_FULL',
  'android.permission.CHANGE_COMPONENT_ENABLED_STATE',
]);

// ── Main analysis ───────────────────────────────────────────────────────────

export function analyzeApk(
  dexFiles: DexFileSummary[],
  permissions: ApkPermission[],
  components: ApkComponent[],
  resourceStrings?: string[],
  manifestInfo?: { debuggable?: boolean; allowBackup?: boolean; hasNetworkSecurityConfig?: boolean },
): SecurityReport {
  const findings: SecurityFinding[] = [];
  const allClasses = dexFiles.flatMap((d) => d.classes);
  const allTypes = dexFiles.flatMap((d) => d.referencedTypes);
  const allStrings = dexFiles.flatMap((d) => d.likelyStrings);

  function push(f: SecurityFinding) { findings.push(f); }

  // ── Dynamic code loading ──────────────────────────────────────────────────

  const dexLoaderCalls = findCalls(dexFiles, 'Ldalvik/system/DexClassLoader;');
  const hasDexLoader = appCalls(dexLoaderCalls).length > 0;
  if (dexLoaderCalls.length > 0) {
    push(callFinding({
      id: 'dynamic-dexclassloader', severity: 'high', category: 'dynamic-code',
      title: 'Dynamic DEX class loading (DexClassLoader)',
      detail: 'Loads DEX/JAR files at runtime from arbitrary paths, enabling code not present in the original APK to execute. Static analysis — including this scan — cannot see what is loaded after installation. Common technique in dropper malware and apps that update their own logic outside the Play Store review process.',
      locations: [],
    }, dexLoaderCalls));
  }

  const execCalls = [
    ...findCalls(dexFiles, 'Ljava/lang/Runtime;', ['exec']),
    ...findCalls(dexFiles, 'Ljava/lang/ProcessBuilder;'),
  ];
  if (execCalls.length > 0) {
    push(callFinding({
      id: 'shell-exec', severity: 'high', category: 'dynamic-code',
      title: 'Shell command execution (Runtime.exec / ProcessBuilder)',
      detail: 'Executes arbitrary shell commands. On rooted devices this can escalate to root-level access. Used by malware to run su, install packages, or exfiltrate data.',
      locations: [],
    }, execCalls));
  }

  const reflectCalls = findCalls(dexFiles, 'Ljava/lang/reflect/Method;', ['invoke']);
  if (reflectCalls.length > 0) {
    push(callFinding({
      id: 'reflection-invoke', severity: 'medium', category: 'dynamic-code',
      title: 'Reflection-based method invocation',
      detail: 'Method.invoke() calls methods dynamically by name, bypassing normal access controls and making static analysis harder. Common in obfuscated code and exploit frameworks.',
      locations: [],
    }, reflectCalls));
  }

  const classForNameCalls = findCalls(dexFiles, 'Ljava/lang/Class;', ['forName']);
  if (classForNameCalls.length > 0) {
    push(callFinding({
      id: 'class-forname', severity: 'medium', category: 'dynamic-code',
      title: 'Dynamic class loading via Class.forName()',
      detail: 'Loads classes by name at runtime, which can be used to access hidden or private Android APIs.',
      locations: [],
    }, classForNameCalls));
  }

  // ── WebView ───────────────────────────────────────────────────────────────

  const jsIfaceCalls = findCalls(dexFiles, 'Landroid/webkit/WebView;', ['addJavascriptInterface']);
  if (jsIfaceCalls.length > 0) {
    push(callFinding({
      id: 'webview-js-interface', severity: 'high', category: 'network',
      title: 'WebView JavaScript bridge (addJavascriptInterface)',
      detail: 'Exposes Java objects directly to JavaScript running in a WebView. If the WebView loads untrusted URLs or content, this is a remote code execution vector (CVE-2012-6636 and variants).',
      locations: [],
    }, jsIfaceCalls));
  }

  const webViewUrlCalls = findCalls(dexFiles, 'Landroid/webkit/WebView;', ['loadUrl']);
  if (webViewUrlCalls.length > 0) {
    push(callFinding({
      id: 'webview-loadurl', severity: 'low', category: 'network',
      title: 'WebView URL loading',
      detail: 'WebView.loadUrl() renders web content in-app. Verify all loaded URLs are validated and use HTTPS.',
      locations: [],
    }, webViewUrlCalls));
  }

  // ── Device identity / privacy ─────────────────────────────────────────────

  const imeiCalls = findCalls(dexFiles, 'Landroid/telephony/TelephonyManager;', ['getDeviceId', 'getImei', 'getMeid']);
  const hasImei = appCalls(imeiCalls).length > 0;
  if (imeiCalls.length > 0) {
    push(callFinding({
      id: 'device-imei', severity: 'high', category: 'privacy',
      title: 'Device IMEI / hardware identifier read',
      detail: 'TelephonyManager.getDeviceId()/getImei() reads the IMEI — a permanent hardware identifier burned into the modem. Unlike advertising IDs, the IMEI cannot be reset by factory reset or reinstall. Banned for third-party apps on Android 10+ (throws SecurityException without system privilege). Used for permanent device fingerprinting across accounts and installs.',
      locations: [],
    }, imeiCalls));
  }

  const imsiCalls = findCalls(dexFiles, 'Landroid/telephony/TelephonyManager;', ['getSubscriberId']);
  if (imsiCalls.length > 0) {
    push(callFinding({
      id: 'device-imsi', severity: 'high', category: 'privacy',
      title: 'SIM subscriber ID (IMSI) read',
      detail: 'getSubscriberId() reads the IMSI — a unique identifier tied to the SIM card. Restricted to system/carrier apps since Android 10.',
      locations: [],
    }, imsiCalls));
  }

  const locationCalls = findCalls(dexFiles, 'Landroid/location/LocationManager;');
  if (locationCalls.length > 0) {
    push(callFinding({
      id: 'location-access', severity: 'medium', category: 'privacy',
      title: 'Location tracking (LocationManager)',
      detail: 'LocationManager is used to access device GPS or network location. Verify that location use is disclosed and justified.',
      locations: [],
    }, locationCalls));
  }

  const contactsCalls = findCalls(dexFiles, 'Landroid/provider/ContactsContract');
  if (contactsCalls.length > 0) {
    push(callFinding({
      id: 'contacts-access', severity: 'medium', category: 'privacy',
      title: 'Contacts database access',
      detail: 'ContactsContract is queried, giving access to the device address book including names, numbers, and email addresses.',
      locations: [],
    }, contactsCalls));
  }

  const callLogCalls = findCalls(dexFiles, 'Landroid/provider/CallLog');
  if (callLogCalls.length > 0) {
    push(callFinding({
      id: 'call-log-access', severity: 'high', category: 'privacy',
      title: 'Call log access',
      detail: 'The call log is read — sensitive data containing numbers called, duration, and timestamps. Restricted since Android 9.',
      locations: [],
    }, callLogCalls));
  }

  // ── SMS ───────────────────────────────────────────────────────────────────

  const smsCalls = findCalls(dexFiles, 'Landroid/telephony/SmsManager;', ['sendTextMessage', 'sendMultipartTextMessage']);
  if (smsCalls.length > 0) {
    push(callFinding({
      id: 'sms-send', severity: 'high', category: 'sms',
      title: 'SMS sending (SmsManager)',
      detail: 'SmsManager.sendTextMessage() sends SMS messages programmatically without user confirmation. Classic toll-fraud malware vector.',
      locations: [],
    }, smsCalls));
  }

  // ── Crypto ────────────────────────────────────────────────────────────────

  const cipherCalls = findCalls(dexFiles, 'Ljavax/crypto/Cipher;', ['getInstance']);
  if (cipherCalls.length > 0) {
    push(callFinding({
      id: 'crypto-cipher', severity: 'info', category: 'crypto',
      title: 'Cipher usage — verify algorithm strength',
      detail: 'Cipher.getInstance() is called. Check that strong modes are used (AES/GCM or AES/CBC with proper IV). Weak modes like ECB, DES, or 3DES are a vulnerability.',
      locations: [],
    }, cipherCalls));
  }

  // ── Device admin ──────────────────────────────────────────────────────────
  // Only methods that change the device count as device-admin control. Read-only queries
  // such as getStorageEncryptionStatus() are reported separately as information.

  const ADMIN_ACTIONS = [
    'wipeData', 'wipeDevice', 'lockNow', 'resetPassword', 'resetPasswordWithToken',
    'setCameraDisabled', 'setPasswordQuality', 'setPasswordMinimumLength',
    'setKeyguardDisabledFeatures', 'setMaximumFailedPasswordsForWipe', 'setMaximumTimeToLock',
    'setStorageEncryption', 'setLockTaskPackages', 'setUninstallBlocked', 'setApplicationHidden',
  ];
  const adminActionCalls = findCalls(dexFiles, 'Landroid/app/admin/DevicePolicyManager;', ADMIN_ACTIONS);
  const adminReceivers = components.filter((c) => c.permission === 'android.permission.BIND_DEVICE_ADMIN');
  const adminDetail = 'DevicePolicyManager can enforce policies, wipe the device, change the PIN, and disable camera. Heavily abused by ransomware, banking trojans, and stalkerware.';
  if (adminActionCalls.length > 0) {
    const f = callFinding({
      id: 'device-admin', severity: 'high', category: 'device-admin',
      title: 'Device administrator API', detail: adminDetail, locations: [],
    }, adminActionCalls);
    f.locations = [...adminReceivers.map((c) => `${c.name} (manifest: BIND_DEVICE_ADMIN receiver)`), ...f.locations];
    push(f);
  } else if (adminReceivers.length > 0) {
    push({
      id: 'device-admin', severity: 'high', category: 'device-admin',
      title: 'Device administrator receiver declared',
      detail: `${adminDetail} The manifest declares a device-admin receiver, but no calls to policy-changing methods were found in the DEX code.`,
      locations: adminReceivers.map((c) => `${c.name} (manifest: BIND_DEVICE_ADMIN receiver)`),
    });
  }
  const adminQueryCalls = findCalls(dexFiles, 'Landroid/app/admin/DevicePolicyManager;').filter((c) => !adminActionCalls.includes(c) && !ADMIN_ACTIONS.some((a) => c.target.includes(`->${a}(`)));
  if (adminQueryCalls.length > 0) {
    push({
      id: 'device-admin-query', severity: 'info', category: 'device-admin',
      title: 'Device policy read (DevicePolicyManager queries only)',
      detail: `The code reads device policy state (for example storage encryption status) without calling methods that change the device. ${adminQueryCalls.length} call site${adminQueryCalls.length === 1 ? '' : 's'}.`,
      locations: locationsOf(adminQueryCalls),
    });
  }

  // ── Package installation ──────────────────────────────────────────────────
  // Installing needs a session: createSession/openSession on PackageInstaller, then
  // commit on PackageInstaller.Session. Other calls (getAllSessions, ...) only read state.

  const installCalls = [
    ...findCalls(dexFiles, 'Landroid/content/pm/PackageInstaller;', ['createSession', 'openSession']),
    ...findCalls(dexFiles, 'Landroid/content/pm/PackageInstaller$Session;', ['commit']),
  ];
  const hasInstaller = appCalls(installCalls).length > 0;
  if (installCalls.length > 0) {
    push(callFinding({
      id: 'package-install', severity: 'high', category: 'dynamic-code',
      title: 'Programmatic APK installation (PackageInstaller)',
      detail: 'PackageInstaller installs APK files at runtime without requiring the user to visit the Play Store. Android shows a confirmation dialog on standard devices, but the APK can be downloaded entirely in the background first — often timed or disguised. On devices where "Install unknown apps" is already granted to this app, user friction is minimal. On rooted devices, the dialog can be bypassed entirely.',
      locations: [],
    }, installCalls));
  }
  const installerQueryCalls = findCalls(dexFiles, 'Landroid/content/pm/PackageInstaller;')
    .filter((c) => !/->(createSession|openSession)\(/.test(c.target));
  if (installerQueryCalls.length > 0 && installCalls.length === 0) {
    push({
      id: 'package-installer-query', severity: 'info', category: 'dynamic-code',
      title: 'PackageInstaller read-only use (no install session created)',
      detail: `The code calls PackageInstaller methods that only read install state (for example getAllSessions()). No createSession/openSession/commit calls were found, so nothing here installs an APK. ${installerQueryCalls.length} call site${installerQueryCalls.length === 1 ? '' : 's'}.`,
      locations: locationsOf(installerQueryCalls),
    });
  }

  // ── Co-occurrence of loader, installer and IMEI ───────────────────────────
  // All three in the app's own code fit the dropper profile. This scan shows they are all
  // present; it does not show that one leads to another.

  if (hasDexLoader && hasInstaller && hasImei) {
    push({
      id: 'dropper-chain', severity: 'high', category: 'dynamic-code',
      title: 'Dropper chain: DexClassLoader + PackageInstaller + IMEI read',
      detail: 'The simultaneous presence of runtime DEX loading, programmatic APK installation, and permanent device identification (IMEI) is the characteristic fingerprint of a dropper app. The pattern: (1) read IMEI to identify the specific device, (2) report to a remote server, (3) server decides which payload to deliver, (4) DexClassLoader or PackageInstaller executes it. The payload itself does not appear in this APK — it arrives after installation. Static analysis alone cannot determine what this app ultimately does. These three were found together in the app\'s own code; this scan does not trace whether one leads to another.',
      locations: locationsOf([...appCalls(dexLoaderCalls), ...appCalls(imeiCalls), ...appCalls(installCalls)]),
    });
  }

  // ── Accessibility ─────────────────────────────────────────────────────────

  const hasAccessibilityType = inTypePool(allTypes, 'Landroid/accessibilityservice/AccessibilityService;');
  const hasAccessibilityComponent = components.some(
    (c) => c.kind === 'service' && c.name.toLowerCase().includes('accessibility')
  );
  if (hasAccessibilityType || hasAccessibilityComponent) {
    const accessLocs = locationsOf(findCalls(dexFiles, 'Landroid/accessibilityservice/AccessibilityService;'));
    push({
      id: 'accessibility-service', severity: 'high', category: 'accessibility',
      title: 'Accessibility service',
      detail: 'AccessibilityService can observe all UI events, read on-screen content including passwords, and perform taps/gestures on behalf of the user. Widely abused by banking trojans and spyware (e.g. Anubis, Cerberus).',
      locations: accessLocs,
    });
  }

  // ── Media recording ───────────────────────────────────────────────────────

  const mediaCalls = findCalls(dexFiles, 'Landroid/media/MediaRecorder;');
  if (mediaCalls.length > 0) {
    push(callFinding({
      id: 'media-recorder', severity: 'medium', category: 'media',
      title: 'Audio/video recording (MediaRecorder)',
      detail: 'MediaRecorder can capture audio or video from the microphone and camera. Verify this is user-initiated and disclosed.',
      locations: [],
    }, mediaCalls));
  }

  // ── Native code bridge ────────────────────────────────────────────────────

  const jniCalls = findCalls(dexFiles, 'Ljava/lang/System;', ['loadLibrary']);
  if (jniCalls.length > 0) {
    push(callFinding({
      id: 'native-library-load', severity: 'low', category: 'dynamic-code',
      title: 'Native library loading (JNI)',
      detail: 'System.loadLibrary() loads native .so code. Native code cannot be analyzed from DEX bytecode alone — inspect the Native Libs tab for the loaded .so files. Native libraries can embed URLs, encryption keys, and logic invisible to this DEX scanner.',
      locations: [],
    }, jniCalls));
  }

  // ── String-based findings ─────────────────────────────────────────────────

  const rootStrings = allStrings.filter((s) =>
    /\/system\/bin\/su|^su$|superuser|SuperSU|Magisk|KingRoot|kingoroot/i.test(s)
  );
  if (rootStrings.length > 0) {
    push({
      id: 'root-indicators', severity: 'medium', category: 'strings',
      title: 'Root / superuser string indicators',
      detail: 'String literals reference su, SuperSU, Magisk, or similar root tools. The app may check for or require root access.',
      locations: rootStrings.slice(0, 6),
    });
  }

  const httpUrls = allStrings.filter((s) => /^http:\/\//i.test(s));
  if (httpUrls.length > 0) {
    push({
      id: 'cleartext-http', severity: 'low', category: 'network',
      title: `Cleartext HTTP URLs (${httpUrls.length} found)`,
      detail: 'String literals use http:// instead of https://. Data sent to these endpoints is unencrypted and visible to anyone on the same network.',
      locations: httpUrls.slice(0, 8),
    });
  }

  const httpsUrls = allStrings.filter((s) =>
    /^https:\/\//i.test(s) && !/schemas\.android\.com|www\.w3\.org|xmlns/i.test(s)
  );
  if (httpsUrls.length > 0) {
    push({
      id: 'network-endpoints', severity: 'info', category: 'network',
      title: `Network endpoints (${httpsUrls.length} HTTPS URLs)`,
      detail: 'HTTPS URLs found in string literals. These reveal server infrastructure the app communicates with — API hosts, CDNs, analytics endpoints, and third-party services.',
      locations: httpsUrls.slice(0, 10),
    });
  }

  // ── Manifest flags ────────────────────────────────────────────────────────
  if (manifestInfo?.debuggable === true) {
    push({
      id: 'debuggable', severity: 'high', category: 'strings',
      title: 'android:debuggable="true" in release build',
      detail: 'The app is marked debuggable. This allows ADB to attach a debugger, extract the APK, and run arbitrary code in the app\'s process via "run-as". Should never be true in a production APK — R8/ProGuard removes it in release builds unless explicitly overridden.',
      locations: ['AndroidManifest.xml'],
    });
  }
  if (manifestInfo?.allowBackup === true) {
    push({
      id: 'allow-backup', severity: 'low', category: 'strings',
      title: 'android:allowBackup="true"',
      detail: 'App data can be extracted via ADB backup (adb backup) without root. On Android 12+ this is restricted but still exploitable on older versions. Sensitive apps (banking, healthcare, security) should set android:allowBackup="false".',
      locations: ['AndroidManifest.xml'],
    });
  }
  if (manifestInfo?.hasNetworkSecurityConfig) {
    push({
      id: 'network-security-config', severity: 'info', category: 'network',
      title: 'Network security config present (res/xml/network_security_config.xml)',
      detail: 'A network security config file is bundled. It may define cleartext-permitted domains, custom certificate authorities, or certificate pins. Use JADX to decompile the binary XML and inspect its contents — look for cleartextTrafficPermitted="true" domains and debug-overrides that loosen pinning in non-production builds.',
      locations: ['res/xml/network_security_config.xml'],
    });
  }

  // ── Secrets detection ─────────────────────────────────────────────────────
  const scanStrings = [...allStrings, ...(resourceStrings ?? [])];

  for (const pat of SECRET_PATTERNS) {
    const hits = scanStrings.filter(s => pat.re.test(s));
    if (hits.length > 0) {
      push({
        id: `secret-${pat.id}`, severity: pat.severity, category: 'strings',
        title: `Hardcoded secret: ${pat.label}`,
        detail: `${hits.length} string${hits.length > 1 ? 's' : ''} match the ${pat.label} pattern. These credentials are extractable by anyone who decompiles the APK and can be used to access the associated service directly.`,
        locations: hits.slice(0, 4),
      });
    }
  }

  const entropyHits = scanStrings.filter(isHighEntropySecret);
  if (entropyHits.length > 0) {
    push({
      id: 'high-entropy-strings', severity: 'medium', category: 'strings',
      title: `High-entropy strings (${entropyHits.length}) — possible secrets or encrypted data`,
      detail: 'Strings with very high randomness (Shannon entropy > 4.2 bits/char) that resemble encoded secrets, encryption keys, or encrypted payloads. Review manually — some may be legitimate base64-encoded resources.',
      locations: entropyHits.slice(0, 6),
    });
  }

  // ── Exported component audit ──────────────────────────────────────────────
  // Activities are deliberately excluded: exported activities are the norm for launcher
  // and deep-link entry points. Flagging them generates high noise with low signal.
  // Receivers and services carry real risk when exported without a permission guard.

  for (const comp of components) {
    if (comp.kind === 'activity') continue; // launcher/deep-link activities are expected to be exported
    if (comp.exported === false) continue;

    if (comp.exported === true && !comp.permission) {
      const sdk = sdkLabel(comp.name);
      const origin = sdk ? ` This component is from the ${sdk} — it is exported by the SDK's own design, not by the app author, but SDK vulnerabilities are still exploitable by other apps on the device.` : '';
      push({
        id: `exported-unprotected-${comp.name}`,
        severity: comp.kind === 'receiver' || comp.kind === 'service' ? 'high' : 'medium',
        category: 'component-exposure',
        title: `Unprotected exported ${comp.kind}${sdk ? ` (${sdk})` : ''}`,
        detail: `${comp.name} is exported (android:exported="true") without a permission requirement. Any app on the device can start, bind, or send broadcasts to it.${origin}`,
        locations: [comp.name],
      });
    } else if (comp.exported === undefined && !comp.permission) {
      push({
        id: `implicit-exported-${comp.name}`,
        severity: 'low',
        category: 'component-exposure',
        title: `Implicitly exported ${comp.kind} (no android:exported)`,
        detail: `${comp.name} lacks android:exported. On API < 31 with an intent-filter, the component is treated as exported. Verify this is intentional.`,
        locations: [comp.name],
      });
    }
  }

  // ── Obfuscation ───────────────────────────────────────────────────────────

  const totalClasses = allClasses.length;
  const obfCount = allClasses.filter((c) => isObfuscated(c.name)).length;
  const ratio = totalClasses > 0 ? obfCount / totalClasses : 0;
  const obfVerdict: SecurityReport['obfuscationVerdict'] =
    ratio > 0.5 ? 'heavy' : ratio > 0.15 ? 'partial' : 'none';

  if (obfVerdict !== 'none') {
    push({
      id: 'obfuscation',
      severity: obfVerdict === 'heavy' ? 'medium' : 'low',
      category: 'obfuscation',
      title: `${obfVerdict === 'heavy' ? 'Heavy' : 'Partial'} code obfuscation detected`,
      detail: `${obfCount} of ${totalClasses} classes (${Math.round(ratio * 100)}%) have obfuscated single-letter or unintelligible names. Common in production apps using ProGuard/R8, but also used to conceal malicious behavior. Heavy obfuscation combined with dynamic code loading means the app's true runtime behavior is not visible from this scan alone.`,
      locations: [],
    });
  }

  // ── Permission tier grouping ──────────────────────────────────────────────

  const byTier: SecurityReport['permissionsByTier'] = {
    dangerous: [], signature: [], normal: [], unknown: [],
  };
  for (const p of permissions) {
    if (DANGEROUS.has(p.name)) byTier.dangerous.push(p.name);
    else if (SIGNATURE.has(p.name)) byTier.signature.push(p.name);
    else if (p.name.startsWith('android.permission.') || p.name.startsWith('com.android.')) byTier.normal.push(p.name);
    else byTier.unknown.push(p.name);
  }

  // ── Risk score ────────────────────────────────────────────────────────────

  let score = 0;
  for (const f of findings) {
    if (f.id === 'dropper-chain') continue; // composite — don't double-count
    score += f.severity === 'high' ? 20 : f.severity === 'medium' ? 8 : f.severity === 'low' ? 2 : 0;
  }
  // Dropper chain is worth extra weight as a composite signal
  if (hasDexLoader && hasInstaller && hasImei) score += 25;
  score += Math.round(ratio * 20);
  score += byTier.dangerous.length * 3;
  score += byTier.signature.length * 6;
  score = Math.min(100, score);

  return {
    findings,
    riskScore: score,
    obfuscationRatio: ratio,
    obfuscationVerdict: obfVerdict,
    permissionsByTier: byTier,
  };
}
