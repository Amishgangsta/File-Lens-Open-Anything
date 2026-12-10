import { makeEvidence, type Evidence, type TargetRef } from '../../core/evidence';
import type { ElectronAppReport } from '../../../electron/electronInspect';

export function electronEvidence(ref: TargetRef, r: ElectronAppReport): Evidence[] {
  const out = r.findings.map((f) => makeEvidence(ref, 'electron-app', `${f.severity.toUpperCase()}: ${f.title}`, f.locations.slice(0, 3).join(' | ') || 'app.asar and Electron binary', 'derived'));
  if (r.packageJson) out.push(makeEvidence(ref, 'electron-app', `App ${r.packageJson.productName ?? r.packageJson.name ?? '?'} ${r.packageJson.version ?? ''}, main ${r.packageJson.main ?? '?'}`, 'package.json in app.asar'));
  if (r.electronVersion) out.push(makeEvidence(ref, 'electron-app', `Electron ${r.electronVersion} (Chromium ${r.chromeVersion ?? '?'})`, r.binary ?? 'Electron binary'));
  if (r.fuses) out.push(makeEvidence(ref, 'electron-app', `Fuses: ${r.fuses.fuses.map((f) => `${f.name}=${f.state}`).join(', ')}`, `${r.binary} (fuse wire)`));
  return out;
}
