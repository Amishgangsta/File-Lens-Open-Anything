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
/* global send, recv, rpc, Process, Module, Interceptor, Memory, ptr, NULL, Thread, Backtracer, DebugSymbol, setInterval */
/**
 * File Lens trace script for PC programs (Linux). File Lens puts `const FILELENS = {...}` in front of it:
 *   linkBase: the program's first load address in the file (to give Code-view addresses),
 *   watch: true to report files, network, commands, code loading and environment reads,
 *   hooks: [{ where: name | 0x… Code-view address, replaceReturn?: number }] functions to log (and change).
 * Events with the same key are counted, not repeated; the first one keeps where it was called from.
 */
const events = new Map();
let pending = [];
const t0 = Date.now();
const main = Process.mainModule;
const codeAddr = (p) => { try { const a = ptr(p); if (a.compare(main.base) >= 0 && a.compare(main.base.add(main.size)) < 0) return '0x' + a.sub(main.base).add(FILELENS.linkBase).toString(16); } catch { /* not a pointer */ } return undefined; };
function where(addr) {
  const m = Process.findModuleByAddress(addr);
  const s = DebugSymbol.fromAddress(addr);
  return { address: addr.toString(), codeView: codeAddr(addr), module: m ? m.name : undefined, symbol: s && s.name ? s.name : undefined };
}
function callers(ctx) {
  try { return Thread.backtrace(ctx, Backtracer.ACCURATE).slice(0, 6).map(where); } catch { return []; }
}
function report(kind, api, detail, ctx, extra) {
  const key = `${kind}|${api}|${detail}`;
  const e = events.get(key);
  if (e) { e.count++; e.last = Date.now() - t0; return e; }
  const ev = Object.assign({ kind, api, detail, count: 1, first: Date.now() - t0, last: Date.now() - t0, stack: ctx ? callers(ctx) : [] }, extra || {});
  events.set(key, ev); pending.push(ev); return ev;
}
setInterval(flush, 250);
function flush() {
  if (!pending.length && !events.size) return;
  const counts = [...events.values()].filter((e) => e.count > 1).map((e) => [`${e.kind}|${e.api}|${e.detail}`, e.count, e.last]);
  send({ type: 'events', events: pending, counts });
  pending = [];
}
const str = (p) => { try { return p.isNull() ? 'NULL' : p.readUtf8String(); } catch { return '?'; } };
const fromMain = (ctx) => { const m = Process.findModuleByAddress(ctx.returnAddress); return m ? m.name : '?'; };
const hookedAt = new Set();
function hook(name, onEnter, onLeave) {
  const f = Module.findGlobalExportByName(name);
  // fopen and fopen64 (and the like) are often the same function: hook it once
  if (!f || hookedAt.has(f.toString())) return;
  hookedAt.add(f.toString());
  try { Interceptor.attach(f, { onEnter(args) { this.fl = true; onEnter.call(this, args); }, onLeave: onLeave || undefined }); } catch { /* not hookable */ }
}
function sockaddr(p) {
  try {
    const fam = p.readU16();
    if (fam === 2) { const port = (p.add(2).readU8() << 8) | p.add(3).readU8(); const b = p.add(4).readByteArray(4); return `${[...new Uint8Array(b)].join('.')}:${port}`; }
    if (fam === 10) { const port = (p.add(2).readU8() << 8) | p.add(3).readU8(); const b = new Uint8Array(p.add(8).readByteArray(16)); const h = []; for (let i = 0; i < 16; i += 2) h.push(((b[i] << 8) | b[i + 1]).toString(16)); return `[${h.join(':')}]:${port}`; }
    if (fam === 1) return `unix:${str(p.add(2))}`;
    return `family ${fam}`;
  } catch { return '?'; }
}

if (FILELENS.watch) {
  // only calls made by the program itself or its own libraries, not by libc calling itself
  const own = (ctx) => { const m = fromMain(ctx); return !/^(libc\.so|ld-linux|libfrida|frida-agent)/.test(m); };
  for (const n of ['open', 'open64', 'openat', 'openat64', 'fopen', 'fopen64', 'creat']) hook(n, function (a) { if (!own(this)) return; const path = str(n.startsWith('openat') ? a[1] : a[0]); report('file', n, path, this.context, { caller: fromMain(this) }); });
  for (const n of ['unlink', 'unlinkat', 'rename', 'renameat', 'mkdir', 'rmdir', 'chmod', 'truncate']) hook(n, function (a) { if (!own(this)) return; report('file-change', n, str(n.endsWith('at') ? a[1] : a[0]), this.context); });
  hook('connect', function (a) { report('network', 'connect', sockaddr(a[1]), this.context); });
  hook('bind', function (a) { report('network', 'bind', sockaddr(a[1]), this.context); });
  hook('getaddrinfo', function (a) { report('network', 'getaddrinfo', str(a[0]), this.context); });
  hook('sendto', function (a) { if (!a[4].isNull()) report('network', 'sendto', sockaddr(a[4]), this.context); });
  for (const n of ['execve', 'execv', 'execvp']) hook(n, function (a) { report('command', n, str(a[0]), this.context); });
  hook('system', function (a) { report('command', 'system', str(a[0]), this.context); });
  hook('popen', function (a) { report('command', 'popen', str(a[0]), this.context); });
  hook('posix_spawn', function (a) { if (own(this)) report('command', 'posix_spawn', str(a[1]), this.context); });
  hook('fork', function () { if (own(this)) report('command', 'fork', '', this.context); });
  hook('dlopen', function (a) { if (own(this)) report('code', 'dlopen', str(a[0]), this.context); });
  hook('dlsym', function (a) { if (own(this)) report('code', 'dlsym', str(a[1]), this.context); });
  hook('getenv', function (a) { if (own(this)) report('data', 'getenv', str(a[0]), this.context); });
  hook('mprotect', function (a) { if ((a[2].toInt32() & 4) !== 0) report('code', 'mprotect', `make executable ${a[1]} bytes at ${a[0]}`, this.context); });
  hook('ptrace', function (a) { report('anti-debug', 'ptrace', `request ${a[0].toInt32()}`, this.context); });
}

// The user's hooks: every call with its first four arguments and the return value (optionally changed).
// The program ending: send what is left, with the exit code, and wait until File Lens has it (else it can be lost).
for (const n of ['exit', '_exit', '_Exit', 'exit_group']) {
  const f = Module.findGlobalExportByName(n);
  if (f && !hookedAt.has(f.toString())) { hookedAt.add(f.toString()); try { Interceptor.attach(f, { onEnter(a) { flush(); send({ type: 'exit', code: a[0].toInt32(), via: n }); recv('exit-ack', () => {}).wait(); } }); } catch { /* not hookable */ } }
}

// A crash: report what and where (Code-view address, call chain), then let the program crash as it would.
Process.setExceptionHandler((d) => {
  flush();
  send({ type: 'crash', kind: d.type, at: where(d.address), memory: d.memory ? `${d.memory.operation} at ${d.memory.address}` : undefined, stack: (() => { try { const bt = [d.address, ...Thread.backtrace(d.context, Backtracer.ACCURATE)]; return bt.filter((x, i) => i === 0 || !x.equals(bt[i - 1])).slice(0, 12).map(where); } catch { return [where(d.address)]; } })() });
  recv('exit-ack', () => {}).wait();
  return false;
});

const hooked = [];
for (const h of FILELENS.hooks || []) {
  let target = null, label = String(h.where);
  if (/^0x[0-9a-f]+$/i.test(label)) target = main.base.add(ptr(label).sub(FILELENS.linkBase));
  else target = main.findExportByName(label) || main.findSymbolByName(label) || Module.findGlobalExportByName(label) || (DebugSymbol.fromName(label).address.isNull() ? null : DebugSymbol.fromName(label).address);
  if (!target) { send({ type: 'hook-missing', where: label }); continue; }
  try {
    Interceptor.attach(target, {
      onEnter(args) {
        this.args = [0, 1, 2, 3].map((i) => { const v = args[i]; const s = (() => { try { const t = v.readUtf8String(64); return t && /^[\x20-\x7e]{2,}$/.test(t) ? t : undefined; } catch { return undefined; } })(); return s !== undefined ? `${v} "${s}"` : v.toString(); });
        this.ctx = this.context;
      },
      onLeave(ret) {
        const was = ret.toString();
        if (h.replaceReturn !== undefined) ret.replace(ptr(h.replaceReturn));
        report('hook', label, `(${this.args.join(', ')}) → ${was}${h.replaceReturn !== undefined ? ` changed to ${ptr(h.replaceReturn)}` : ''}`, this.ctx, { codeView: codeAddr(target) });
      },
    });
    hooked.push({ where: label, address: target.toString(), codeView: codeAddr(target), changesReturn: h.replaceReturn !== undefined });
  } catch (e) { send({ type: 'hook-missing', where: label, error: String(e) }); }
}
send({ type: 'hooked', hooks: hooked, main: { name: main.name, base: main.base.toString(), path: main.path }, arch: Process.arch, pid: Process.id });
rpc.exports = { flush() { flush(); return true; }, modules() { return Process.enumerateModules().map((m) => ({ name: m.name, base: m.base.toString(), size: m.size, path: m.path })); } };
