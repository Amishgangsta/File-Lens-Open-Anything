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
 * Turns an `strace -f` log into what a program did: programs it started, files it opened
 * (read or written, and whether that worked), network connections it tried, and processes.
 */

export type RuntimeEvent = { pid: number; call: string; target: string; result: 'ok' | 'failed'; error?: string; note?: string };
export type RuntimeReport = {
  executed: RuntimeEvent[];
  filesWritten: RuntimeEvent[];
  filesRead: string[];
  filesMissing: string[];
  network: RuntimeEvent[];
  deleted: RuntimeEvent[];
  processes: number;
  exitCode?: number;
  killedBy?: string;
  lines: number;
};

const LIBRARY = /^\/(usr\/)?(lib|lib64|lib32)\/|^\/etc\/ld\.so|\.so(\.\d+)*$|^\/proc\/|^\/sys\/|^\/dev\/(null|tty|urandom|random)$|locale|gconv|^\/usr\/share\/(zoneinfo|locale)/;

/** strace prints strings in C escapes; this undoes the common ones. */
function unescape(s: string): string {
  return s.replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
}

function firstString(args: string): string | undefined {
  const m = /"((?:[^"\\]|\\.)*)"/.exec(args);
  return m ? unescape(m[1]) : undefined;
}

export function parseStrace(log: string): RuntimeReport {
  const r: RuntimeReport = { executed: [], filesWritten: [], filesRead: [], filesMissing: [], network: [], deleted: [], processes: 0, lines: 0 };
  const pids = new Set<number>();
  let rootPid: number | undefined;
  const read = new Set<string>(), missing = new Set<string>();
  // "PID call(args) = result" (unfinished/resumed pairs are joined by strace -f in most cases).
  const re = /^(?:\[pid\s+)?(\d+)\]?\s+(\w+)\((.*)\)\s+=\s+(-?\d+|\?|0x[0-9a-f]+)(?:\s+(\w+)\s*\(([^)]*)\))?/;
  for (const line of log.split('\n')) {
    if (!line) continue;
    r.lines++;
    const exit = /^(?:\[pid\s+)?(\d+)\]?\s+\+\+\+ (exited with (\d+)|killed by (\w+))/.exec(line);
    if (exit) {
      // Only the first process's exit is the program's exit; children and threads exit too.
      if (Number(exit[1]) === rootPid) { if (exit[3] !== undefined) r.exitCode = Number(exit[3]); if (exit[4]) r.killedBy = exit[4]; }
      continue;
    }
    const m = re.exec(line);
    if (!m) continue;
    const pid = Number(m[1]), call = m[2], args = m[3], ret = m[4], errno = m[5], errText = m[6];
    rootPid ??= pid;
    pids.add(pid);
    const ok = ret !== '?' && !ret.startsWith('-');
    const ev = (target: string): RuntimeEvent => ({ pid, call, target, result: ok ? 'ok' : 'failed', error: ok ? undefined : `${errno ?? ''}${errText ? ` (${errText})` : ''}`.trim() || undefined });
    if (call === 'execve' || call === 'execveat') {
      const prog = firstString(args) ?? '?';
      const argv = /\[(.*?)\]/.exec(args)?.[1]?.match(/"((?:[^"\\]|\\.)*)"/g)?.map((x) => unescape(x.slice(1, -1))).join(' ');
      r.executed.push(ev(argv && argv !== prog ? `${prog}  (${argv})` : prog));
    } else if (call === 'open' || call === 'openat' || call === 'openat2' || call === 'creat') {
      const path = firstString(args);
      if (!path) continue;
      const writing = call === 'creat' || /O_WRONLY|O_RDWR|O_CREAT|O_TRUNC|O_APPEND/.test(args);
      if (writing) r.filesWritten.push(ev(path));
      else if (!LIBRARY.test(path)) (ok ? read : missing).add(path);
    } else if (call === 'unlink' || call === 'unlinkat' || call === 'rmdir' || call === 'rename' || call === 'renameat' || call === 'renameat2') {
      const path = firstString(args);
      if (path) r.deleted.push(ev(path));
    } else if (call === 'connect' || call === 'sendto' || call === 'bind') {
      const inet = /sin6?_port=htons\((\d+)\).*?(?:inet_addr\("([^"]+)"\)|inet_pton\(AF_INET6, "([^"]+)")/.exec(args);
      const unix = /sun_path="([^"]+)"/.exec(args);
      if (inet) {
        const e = ev(`${call} ${inet[2] ?? inet[3]}:${inet[1]}`);
        if (inet[1] === '53') e.note = 'DNS lookup';
        if (call === 'connect' && ok && /SOCK_DGRAM|^\d+, \{sa_family=AF_INET6?, sin6?_port=htons\(53\)/.test(args)) e.note = `${e.note ? `${e.note}; ` : ''}UDP "connect" always succeeds and sends nothing by itself`;
        r.network.push(e);
      }
      else if (unix && call === 'connect') r.network.push(ev(`${call} unix socket ${unix[1]}`));
    }
  }
  r.processes = pids.size;
  r.filesRead = [...read].sort();
  r.filesMissing = [...missing].sort();
  return r;
}
