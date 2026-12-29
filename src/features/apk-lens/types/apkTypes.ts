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
export type ApkFileCategory =
  | 'manifest'
  | 'dex'
  | 'native-lib'
  | 'asset'
  | 'resource'
  | 'certificate'
  | 'metadata'
  | 'unknown';

export type ApkFileEntry = {
  path: string;
  name: string;
  folder: string;
  size: number;
  compressedSize: number;
  category: ApkFileCategory;
  isDirectory: boolean;
  preview?: ApkFilePreview;
};

export type ApkFilePreview = {
  kind: 'text' | 'image' | 'html' | 'video' | 'unavailable';
  label: string;
  text?: string;
  htmlSource?: string;
  dataUrl?: string;
  mimeType?: string;
  warning?: string;
};

export type ApkFolderGroup = {
  folder: string;
  fileCount: number;
  totalSize: number;
};

export type ApkManifestDecodeStatus = 'decoded' | 'unsupported' | 'failed';

export type ApkComponent = {
  kind: 'activity' | 'service' | 'receiver' | 'provider';
  name: string;
  exported?: boolean;
  permission?: string;
};

export type ApkApplicationInfo = {
  /** Fully qualified Application class, when the app declares one. */
  name?: string;
  /** The activity started from the launcher (MAIN + LAUNCHER), fully qualified. */
  launcherActivity?: string;
  /** android:extractNativeLibs; false means native libraries must be stored uncompressed. */
  extractNativeLibs?: boolean;
  label?: string;
  debuggable?: boolean;
  allowBackup?: boolean;
};

export type ApkManifestSummary = {
  exists: boolean;
  status: 'missing' | 'binary-detected-decoder-pending' | ApkManifestDecodeStatus;
  note: string;
  decodeStatus?: ApkManifestDecodeStatus;
  packageName?: string;
  versionCode?: string | number;
  versionName?: string;
  minSdkVersion?: string | number;
  targetSdkVersion?: string | number;
  decodedXmlText?: string;
  decodeWarnings: string[];
  error?: string;
  application?: ApkApplicationInfo;
  components: ApkComponent[];
};

export type ApkPermission = {
  name: string;
  source: 'manifest' | 'AndroidManifest.xml';
  status: 'pending-decoder' | 'decoded';
};

export type ApkManifestDecodeResult = {
  status: ApkManifestDecodeStatus;
  packageName?: string;
  versionCode?: string | number;
  versionName?: string;
  minSdkVersion?: string | number;
  targetSdkVersion?: string | number;
  permissions: ApkPermission[];
  components: ApkComponent[];
  application?: ApkApplicationInfo;
  decodedXmlText?: string;
  warnings: string[];
  error?: string;
};

export type ApkCertificateSummary = {
  files: ApkFileEntry[];
  note: string;
  details: ApkCertificateDetail[];
};

export type ApkCertificateDetail = {
  path: string;
  size: number;
  fileType: 'rsa-signature-block' | 'dsa-signature-block' | 'ec-signature-block' | 'signature-file' | 'manifest' | 'metadata';
  sha1?: string;
  sha256?: string;
  signerName?: string;
  validFrom?: string;
  validTo?: string;
  signatureAlgorithm?: string;
  chainInfo: string;
  warning?: string;
};

export type DexMethod = {
  name: string;
  accessFlags: number;
  accessFlagsLabel: string;
  returnType: string;
  parameters: string[];
  signature: string;
  smali?: string[];
  /** Byte offset of the method's code_item in its DEX file; 0 for abstract and native methods. */
  codeOffset?: number;
};

/** One instruction that calls a method, with where it is. */
export type DexCallSite = {
  /** Class containing the call, dotted (com.example.Foo). */
  callerClass: string;
  /** Calling method, e.g. `onCreate(android.os.Bundle)`. */
  callerMethod: string;
  /** Called method with its DEX prototype, e.g. `Landroid/telephony/TelephonyManager;->getImei()Ljava/lang/String;`. */
  target: string;
  /** invoke-virtual, invoke-static, ... */
  instruction: string;
  /** Offset of the call within the calling method, in 16-bit code units. */
  pc: number;
  /** Byte offset of the call instruction in the DEX file. */
  dexOffset: number;
};

export type DexClass = {
  name: string;
  descriptor: string;
  accessFlags: number;
  accessFlagsLabel: string;
  superclass?: string;
  sourceFile?: string;
  interfaces: string[];
  directMethods: DexMethod[];
  virtualMethods: DexMethod[];
};

export type ElfFileSummary = {
  path: string;
  status: 'decoded' | 'failed' | 'unsupported';
  /** The kind of processor, or why the library was not read. */
  arch: string;
  /** null: not read, so not known. */
  bits: 32 | 64 | null;
  importedSymbols: string[];
  exportedSymbols: string[];
  rodataStrings: string[];
  dangerousImports: string[];
};

export type DexFileSummary = {
  status: 'decoded' | 'failed' | 'unsupported';
  error?: string;
  warnings: string[];
  fileName: string;
  version: string;
  fileSize: number;
  stringCount: number;
  typeCount: number;
  methodCount: number;
  classCount: number;
  classes: DexClass[];
  likelyStrings: string[];
  referencedTypes: string[];
  /** string literal value → class names that reference it (capped at 500 strings, 20 classes each) */
  stringRefs: Record<string, string[]>;
  /** type/class descriptor → class names that reference it (capped at 200 types) */
  typeRefs: Record<string, string[]>;
  /**
   * Calls to methods of classes not defined in this DEX (framework and other DEX files),
   * keyed `Lpkg/Class;->methodName`. At most MAX_SITES_PER_API sites are kept per key;
   * apiCallCounts has the full count.
   */
  apiCalls: Record<string, DexCallSite[]>;
  apiCallCounts: Record<string, number>;
  /** Methods with code, and how many of them were fully scanned for calls and strings. */
  codeScan: { methodsWithCode: number; methodsScanned: number; incomplete: number };
};

export type ApkDexSummary = {
  files: ApkFileEntry[];
  totalSize: number;
  decodedFiles: DexFileSummary[];
};

export type ApkNativeLibrarySummary = {
  files: ApkFileEntry[];
  totalSize: number;
  architectures: string[];
  elfFiles: ElfFileSummary[];
};

export type ApkSizeReport = {
  totalSize: number;
  fileCount: number;
  largestFiles: ApkFileEntry[];
  sizeByTopLevelFolder: ApkFolderGroup[];
  dexSize: number;
  nativeLibrarySize: number;
  assetSize: number;
  resourceSize: number;
  certificateSize: number;
};

export type SecurityFindingSeverity = 'high' | 'medium' | 'low' | 'info';

export type SecurityFindingCategory =
  | 'dynamic-code'
  | 'privacy'
  | 'network'
  | 'crypto'
  | 'sms'
  | 'device-admin'
  | 'accessibility'
  | 'component-exposure'
  | 'obfuscation'
  | 'strings'
  | 'media';

export type SecurityFinding = {
  id: string;
  severity: SecurityFindingSeverity;
  category: SecurityFindingCategory;
  title: string;
  detail: string;
  locations: string[];
};

export type SecurityReport = {
  findings: SecurityFinding[];
  /** Part of the app was not read, so the score and the findings say nothing about that part. */
  incomplete?: boolean;
  riskScore: number;
  obfuscationRatio: number;
  obfuscationVerdict: 'none' | 'partial' | 'heavy';
  permissionsByTier: {
    dangerous: string[];
    signature: string[];
    normal: string[];
    unknown: string[];
  };
};

export type ApkReport = {
  fileName: string;
  fileSize: number;
  generatedAt: string;
  fileCount: number;
  warnings: string[];
  entries: ApkFileEntry[];
  folderGroups: ApkFolderGroup[];
  manifest: ApkManifestSummary;
  permissions: ApkPermission[];
  dex: ApkDexSummary;
  nativeLibraries: ApkNativeLibrarySummary;
  certificates: ApkCertificateSummary;
  sizeReport: ApkSizeReport;
  resources: ResourceTableSummary;
  security: SecurityReport;
  /** Present when the app is built with Flutter (lib/<abi>/libapp.so). */
  flutter?: import('../../../core/flutter').FlutterApp;
};

export type ApkTreeNode = {
  name: string;
  path: string;
  type: 'folder' | 'file';
  children: ApkTreeNode[];
  entry?: ApkFileEntry;
};

export type ResourceValueKind = 'string' | 'boolean' | 'integer' | 'color' | 'reference' | 'float' | 'dimension' | 'other';

export type ResourceEntry = {
  id: number;
  typeName: string;
  keyName: string;
  value: string;
  kind: ResourceValueKind;
};

export type ResourcePackageSummary = {
  packageId: number;
  packageName: string;
  typeCount: number;
  keyCount: number;
  entryCount: number;
  entries: ResourceEntry[];
};

export type ResourceTableSummary = {
  status: 'decoded' | 'failed' | 'unsupported';
  error?: string;
  warnings: string[];
  packageCount: number;
  packages: ResourcePackageSummary[];
};
