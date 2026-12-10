/**
 * Evidence records: every observation File Lens shows can be traced to what it looked at
 * (the target's SHA-256 or address), how (operation), where (source) and with which version.
 * The id is a hash of that content, so the same observation of the same target always has
 * the same id and a changed one gets a new id.
 */

export const FILE_LENS_VERSION = '0.2.0';

export type TargetRef = {
  /** File or folder name, or the website address. */
  name: string;
  kind: 'file' | 'folder' | 'website';
  /** SHA-256 of a file's bytes; for folders, of the sorted listing; for websites, of the first response body. */
  sha256: string;
  size?: number;
  path?: string;
};

export type Evidence = {
  id: string;
  target: TargetRef;
  operation: string;
  /** What was observed, as text. */
  observation: string;
  /** Where in the target it was found. */
  source: string;
  confidence: 'observed' | 'derived';
  tool: string;
  at: string;
};

/** 64-bit FNV-1a, hex. Stable, fast and dependency-free; ids only need to be unique and repeatable. */
export function fnv1a64(text: string): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const bytes = new TextEncoder().encode(text);
  for (const b of bytes) {
    h ^= BigInt(b);
    h = (h * prime) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

export function makeEvidence(
  target: TargetRef,
  operation: string,
  observation: string,
  source: string,
  confidence: Evidence['confidence'] = 'observed',
  at: Date = new Date(),
): Evidence {
  const id = 'ev_' + fnv1a64(JSON.stringify([target.sha256, operation, observation, source, FILE_LENS_VERSION])).slice(0, 12);
  return { id, target, operation, observation, source, confidence, tool: `File Lens ${FILE_LENS_VERSION}`, at: at.toISOString() };
}
