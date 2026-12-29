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
 * "Explain this": plain answers about a program or a web recording, each with its proof. PlainSight shows them as its first page.
 * Rules: "can" for what a file is able to do, "did" only for what a recording shows; the maker is never guessed; nothing is
 * worked out from recovered code; what cannot be told is said.
 */
import { LIBRARY_HINTS } from './brief';
import type { ElfReport } from './elf';
import { elfFindings } from './elf';
import type { PeReport } from './pe';
import { programFindings } from './pe';
import { entryKind, maskUrl, summariseRecording, type WebEntry, type WebRecording } from './netrec';

export type AnswerTag = 'fact' | 'says' | 'can' | 'did' | 'none' | 'unknown';
export interface Answer { tag: AnswerTag; text: string; proof: string[] }
export interface Answers {
  format: 'filelens-answers'; version: 1; madeBy: string;
  kind: 'program' | 'recording'; title: string; label: string; path: string; sha256: string;
  intro: string; questions: { title: string; answers: Answer[] }[];
}
export interface ExplainFile { name: string; path: string; size: number; sha256: string; madeBy: string }
type Signature = Parameters<typeof programFindings>[1];

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const num = (n: number) => WORDS[n] ?? n.toLocaleString('en-US');
const count = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const cap = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);
const list = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
/** The first few names, then how many more there are. The proof has them all. */
const some = (a: string[], n: number, all = true) => (a.length <= n ? list(a) : `${a.slice(0, n).join(', ')} and ${all ? '' : 'at least '}${num(a.length - n)} more`);
/** File Lens looks for text in this much of a file. In a larger file it cannot say that something is missing. */
const SEARCHED = 64 * 1024 * 1024;
/** pe.ts keeps at most this many web addresses and paths of a file, so a full list may not be all of them. */
const MOST = { urls: 300, paths: 200 };
const quote = (s: string) => `“${s}”`;
const a = (tag: AnswerTag, text: string, ...proof: string[]): Answer => ({ tag, text, proof });

/** An encryption library is also used for work that hides nothing, so its name alone does not show encryption. */
const TOOLKIT: [string, string] = ['Use an encryption library. Such a library also makes fingerprints of files and checks certificates.', 'use an encryption library'];
/** What a program can do, in everyday words: finding id → [sentence, words for the introduction]. Shown in this order. */
const CAN: Record<string, [string, string]> = {
  'cap-network': ['Use the network.', 'use the network'],
  'cap-download': ['Download files or web pages.', 'download files'],
  'cap-exec': ['Start other programs.', 'start other programs'],
  'cap-run': ['Start other programs.', 'start other programs'],
  'cap-injection': ['Put its own code into other running programs.', 'put code into other running programs'],
  'cap-ptrace': ['Attach to other running programs and control them.', 'control other running programs'],
  'cap-keyboard': ['Follow keyboard, mouse or window events, possibly outside its own window.', 'follow keyboard, mouse or window events'],
  'cap-clipboard': ['Read the clipboard, which holds what was last copied.', 'read the clipboard'],
  'cap-screen': ['Draw on the screen. The same functions can also copy a picture of the screen.', 'draw on the screen'],
  'cap-registry': ['Save settings in the Windows registry.', 'save settings in the Windows registry'],
  'cap-service': ['Set up or change Windows services, which can start with the computer.', 'set up Windows services'],
  'cap-privilege': ['Ask Windows for extra rights.', 'ask Windows for extra rights'],
  'cap-setuid': ['Switch to a different user or group on this computer.', 'switch to a different user'],
  'cap-kernel-module': ['Load code into the heart of Linux (the kernel).', 'load code into the kernel'],
  'cap-memexec': ['Run a file kept only in memory.', 'run a file kept only in memory'],
  'cap-antidebug': ['Check whether someone is examining it with a debugger.', 'check for a debugger'],
  'cap-crypto': ['Use encryption.', 'use encryption'],
  'cap-dlopen': ['Load extra code while it runs.', 'load extra code'],
  'cap-dynamic': ['Load extra code while it runs.', 'load extra code'],
};
/** Abilities whose functions prove different things: each gets the sentence it proves. No words: left out of the introduction. */
const SPLIT: Record<string, (hits: string[]) => { text: string; words?: string; hits: string[] }[]> = {
  'cap-memexec': (hits) => {
    const both = hits.includes('memfd_create') && hits.includes('fexecve'); const of = (n: string) => hits.filter((x) => x === n);
    return [
      ...(both ? [{ text: CAN['cap-memexec'][0], words: CAN['cap-memexec'][1], hits: [...of('memfd_create'), ...of('fexecve')] }] : [
        { text: 'Keep a file only in memory.', hits: of('memfd_create') }, { text: 'Start a program from a file it already has open.', hits: of('fexecve') }]),
      { text: 'Change the rules for parts of its own memory, such as whether code there may run.', hits: of('mprotect') },
    ];
  },
  'cap-kernel-module': (hits) => [
    { text: CAN['cap-kernel-module'][0], words: CAN['cap-kernel-module'][1], hits: hits.filter((x) => x !== 'delete_module') },
    { text: 'Remove code from the heart of Linux (the kernel).', words: 'remove code from the kernel', hits: hits.filter((x) => x === 'delete_module') },
  ],
  'cap-crypto': (hits) => {
    const real = hits.filter((x) => /Encrypt|Decrypt|ProtectData|EVP_(?:Cipher|Seal|Open)|^AES_|^SSL_connect$|_(?:encrypt|decrypt)$/.test(x));
    return real.length ? [{ text: CAN['cap-crypto'][0], words: CAN['cap-crypto'][1], hits: real }] : [{ text: TOOLKIT[0], words: TOOLKIT[1], hits }];
  },
  'cap-keyboard': (hits) => [
    { text: 'Check whether a key is pressed, also while another window is in use.', words: 'check for pressed keys', hits: hits.filter((x) => /\bGetAsyncKeyState$/.test(x)) },
    { text: CAN['cap-keyboard'][0], words: CAN['cap-keyboard'][1], hits: hits.filter((x) => !/\bGetAsyncKeyState$/.test(x)) },
  ],
};
/** The same from the libraries it uses (LIBRARY_HINTS in brief.ts): hint → [finding ids that already say it, sentence, introduction]. */
const BY_LIBRARY: Record<string, [string[], string, string]> = {
  'network access': [['cap-network', 'cap-download'], 'Use the network.', 'use the network'],
  'encryption or certificates': [['cap-crypto'], TOOLKIT[0], TOOLKIT[1]],
  'a desktop window interface': [[], 'Show windows and buttons.', 'show windows'],
  '3D or accelerated graphics': [[], 'Draw fast or 3D graphics.', 'draw 3D graphics'],
  sound: [[], 'Use sound.', 'use sound'],
  'a local database': [[], 'Keep data in a database file.', 'keep data in a database file'],
  'an embedded web view': [[], 'Show web pages inside its own window.', 'show web pages'],
  'an embedded Python interpreter': [[], 'Run Python code.', 'run Python code'],
};

interface Program {
  system: 'Linux' | 'Windows'; label: string; what: string; what2: string[]; libraries: string[]; findings: { id: string; locations: string[] }[];
  names: Answer[]; urls: string[]; files: string[]; allFiles: boolean; hidden: Answer[]; loads: boolean; stripped: boolean; opaque: boolean;
}

function programAnswers(f: ExplainFile, p: Program): Answers {
  // A bracket or full stop right after an address belongs to the sentence around it.
  const urls = [...new Set(p.urls.map((u) => (u.includes('(') ? u : u.replace(/[).,;:]+$/, ''))))];
  const can: Answer[] = []; const short: string[] = [];
  const whole = f.size <= SEARCHED; const part = whole ? '' : ' in its first 64 MB'; const allUrls = whole && p.urls.length < MOST.urls;
  for (const [id, [text, words]] of Object.entries(CAN)) {
    const hit = p.findings.find((x) => x.id === id); if (!hit) continue;
    const proof = `The file names these ${p.system} functions: ${hit.locations.join(', ')}`;
    if (SPLIT[id]) {
      for (const s of SPLIT[id](hit.locations)) if (s.hits.length) { can.push(a('can', s.text, `The file names ${s.hits.length === 1 ? 'this' : 'these'} ${p.system} ${s.hits.length === 1 ? 'function' : 'functions'}: ${s.hits.join(', ')}`)); if (s.words) short.push(s.words); }
      continue;
    }
    // Linux programs also use sockets among themselves; only looking up a computer's name shows that the network is meant.
    if (id === 'cap-network' && p.system === 'Linux' && !hit.locations.some((x) => /^(getaddrinfo|gethostbyname)$/.test(x)) && !p.libraries.some((l) => /^(libcurl|libssl)/i.test(l))) {
      can.push(a('can', 'Use the network, or talk to other programs on this computer.', proof, 'The same functions do both.')); short.push(`${words} or talk to other programs on this computer`);
    } else { can.push(a('can', text, proof)); short.push(words); }
  }
  const byHint = new Map<string, string[]>();
  // libcrypto alone encrypts and makes fingerprints of files. It says nothing about the network.
  const hintsOf = (l: string) => (/^libcrypto/i.test(l) ? ['encryption or certificates'] : LIBRARY_HINTS.filter(([re]) => re.test(l)).map(([, hint]) => hint));
  for (const l of p.libraries) for (const hint of hintsOf(l)) if (BY_LIBRARY[hint]) byHint.set(hint, [...(byHint.get(hint) ?? []), l]);
  for (const [hint, libs] of byHint) {
    const [same, text, words] = BY_LIBRARY[hint]; if (same.some((id) => p.findings.some((x) => x.id === id))) continue;
    const row = a('can', text, `The file names these libraries: ${libs.join(', ')}`);
    if (hint === 'network access') { can.unshift(row); short.unshift(words); } else { can.push(row); short.push(words); }
  }
  // The introduction names three. What matters less to most people comes last.
  const less = ['switch to a different user', 'load extra code', 'show windows']; const first = [...short].sort((x, y) => less.indexOf(x) - less.indexOf(y));
  const network = !!short[0]?.startsWith('use the network') || short.includes('download files');
  if (!can.length) can.push(p.opaque ? a('unknown', 'What it can do. The file does not show enough to tell.', ...(p.hidden.length ? p.hidden.flatMap((h) => h.proof) : ['File Lens found no list of the functions it uses.'])) : a('none', 'None of the abilities File Lens looks for.', `It looked for signs that a program can: ${[...new Set(Object.values(CAN).map(([, w]) => w))].join('; ')}.`));

  const contact = urls.length
    ? [a('fact', `The file contains ${allUrls ? '' : 'at least '}${count(urls.length, 'web address', 'web addresses')}: ${some(urls, 2, allUrls)}.`, ...urls), a('unknown', 'Whether it contacts them. An address in a file can also be a help link.', 'File Lens read the file and did not run it.')]
    : [a('none', `File Lens found no web address (http or https) ${whole ? 'inside it' : 'in its first 64 MB'}.`, `File Lens searched ${whole ? 'the whole file' : 'the first 64 MB of the file'} for text starting with http:// or https://. Names of standards that only look like addresses, such as www.w3.org, are not counted.`),
      ...(network || p.opaque ? [a('unknown', `Which addresses it can contact. File Lens found none in ${whole ? 'this file' : 'the part it searched'}.`, 'An address can also be typed in, read from a settings file or put together while the program runs.')] : [])];
  const files = p.files.length
    ? [a('fact', `The file contains the text ${some(p.files, 3, p.allFiles && whole)}.`, ...p.files), a('unknown', 'What it does with files of those names.', 'A name inside a file shows neither reading nor saving.')]
    : [a('none', `File Lens found no names of files or folders${part} that it recognises.`, 'It looked for full paths and for names in hidden folders. Other names, such as "settings.txt", are not recognised.'), a('unknown', 'Which files it reads or saves.', 'File Lens read the file and did not run it.')];
  const open = [...p.hidden];
  if (p.loads) open.push(a('unknown', 'What any extra code can do.', 'Code loaded while the program runs is not part of this file.'));
  if (p.stripped) open.push(a('fact', 'The full list of its own function names is not in the file, so the code is harder to follow.', 'The file has no symbol table, the part that holds that list.'));
  if (!open.length) open.push(a('unknown', 'What it does when it runs. Nothing was run to make this page.', 'File Lens read the file and did not run it.'));

  return {
    format: 'filelens-answers', version: 1, madeBy: f.madeBy, kind: 'program', title: f.name, label: p.label, path: f.path, sha256: f.sha256,
    intro: `${p.what} for ${p.system} computers.${short.length ? ` It can ${list(first.slice(0, 3))}.` : ''} Nothing was run to make this page.`,
    questions: [
      { title: 'What is it?', answers: [a('fact', `A ${p.label} (${p.what2[0]}), ${f.size.toLocaleString('en-US')} bytes.`, ...p.what2.slice(1), `SHA-256: ${f.sha256}`)] },
      { title: 'What does it say about itself?', answers: p.names },
      { title: 'What can it do?', answers: can },
      { title: 'Who can it contact?', answers: contact },
      { title: 'What can it read, save or send?', answers: files },
      { title: 'What could not be checked?', answers: open },
    ],
  };
}

/** Printable text in a file (first 64 MB), each piece once. */
function texts(bytes: Uint8Array): string[] {
  return [...new Set(new TextDecoder('latin1').decode(bytes.subarray(0, SEARCHED)).match(/[\x20-\x7e]{4,300}/g) ?? [])];
}
/** Text that gives a name with a version number, where the name holds the file's own name: "OpenSSH_9.6p1 Ubuntu-3" in ssh. */
export function ownNames(all: string[], fileName: string): string[] {
  const own = fileName.toLowerCase().replace(/\.(exe|dll|so|bin|appimage).*$/, '').replace(/[-_.]?\d.*$/, '');
  if (own.length < 2) return [];
  return all.filter((s) => s.length <= 80 && !/[*%,;<>=(){}[\]\\]/.test(s) && s.toLowerCase().includes(own) && /^[A-Za-z][\w+-]*(?: [A-Za-z][\w+-]*){0,3}?[ _/-]v?\d+\.\d+[\w.+~-]*(?: [\w.+~:/-]+){0,4}$/.test(s)).slice(0, 5);
}
/** Text that is a full path or a name in a hidden folder. Those of the person's own folders come first. */
export function fileNames(all: string[]): string[] {
  const rank = (s: string) => (/^(~\/)?\./.test(s) || s.startsWith('~/') ? 0 : s.startsWith('/etc/') ? 1 : 2);
  return all.filter((s) => /^(?:~\/|\/(?:etc|var|home|root|tmp|dev|run|opt|usr|srv|mnt|media)\/|\.[a-z][\w-]*\/)[\w.@+/-]*[\w-]$/i.test(s) && !s.includes('//') && !/^\/usr\/(?:lib|include|src)\/|\/ld-linux/.test(s)).sort((x, y) => rank(x) - rank(y));
}

export function explainLinux(f: ExplainFile, r: ElfReport, bytes: Uint8Array): Answers {
  const all = texts(bytes); const findings = elfFindings(r); const has = (id: string) => findings.some((x) => x.id === id);
  const names = ownNames(all, f.name); const library = !!r.soname || (r.type === 'shared' && !r.interpreter); const label = library ? 'Linux library' : 'Linux program';
  const packed = r.builtWith.includes('UPX packer'); const hidden: Answer[] = [];
  if (packed) hidden.push(a('unknown', 'What is packed inside. The real code is only unpacked when the program runs.', 'The file is packed with UPX.'));
  else if (r.staticallyLinked) hidden.push(a('unknown', 'What else it can do. It carries its own copies of the functions it uses, so this page cannot list them.', 'The file is statically linked.'));
  const signaturePart = r.sections.map((x) => x.name).find((n) => /^\.(?:sha256_sig|sig_key|sig|signature|note\.signature|gnu\.sig)$/i.test(n));
  return programAnswers(f, {
    system: 'Linux', label, what: library ? 'Code that other programs use,' : 'A program', what2: [`${r.bits}-bit`, `Kind: ${r.type}`, `Processor: ${r.machine}`, ...(r.compiler.length ? [`Made with: ${r.compiler.join(', ')}`] : [])],
    libraries: r.needed, findings, urls: r.strings.urls, files: fileNames(all), allFiles: true, hidden, loads: has('cap-dlopen'), stripped: r.stripped, opaque: packed || r.staticallyLinked,
    names: [
      ...(names.length ? [a('says', `The file contains the text ${list(names.slice(0, 2).map(quote))}.`, ...names)] : [a('none', `File Lens found no name with a version number${f.size <= SEARCHED ? '' : ' in its first 64 MB'}.`, 'File Lens looked for text that holds the file’s own name and a version number.')]),
      signaturePart ? a('unknown', 'Whether it is signed. It has a part for a signature, which File Lens did not check.', `Part of the file: ${signaturePart}`)
        : a('none', 'A signature that proves who made it.', 'File Lens looked for a part of the file meant for a signature, such as .signature or .sha256_sig. The place you got the file from may have one.'),
    ],
  });
}

export function explainWindows(f: ExplainFile, r: PeReport, signature?: Signature): Answers {
  const findings = programFindings(r, signature); const has = (id: string) => findings.some((x) => x.id === id);
  const v = r.version; const label = r.isDll ? 'Windows library' : 'Windows program';
  const said = ([['ProductName', 'product'], ['FileDescription', 'description'], ['CompanyName', 'company'], ['FileVersion', 'version']] as const).filter(([k]) => v[k]?.trim());
  const packed = has('packed'); const hidden: Answer[] = [];
  if (packed) hidden.push(a('unknown', 'What is packed inside. The real code is only unpacked when the program runs.', `Packed with: ${findings.find((x) => x.id === 'packed')!.locations.join(', ')}`));
  if (r.sfx) hidden.push(a('unknown', 'What the files packed inside it can do.', `It is a ${r.sfx.kind} archive that unpacks itself.`));
  if (r.dotnet) hidden.push(a('unknown', 'What its .NET code can do. This page looks only at the Windows functions the file names.', `Made for .NET${r.dotnetRuntime ? ` (${r.dotnetRuntime})` : ''}.`));
  const signed: Answer[] = !signature ? [a('unknown', 'Whether it is signed.', 'The signature was not read.')]
    : !signature.present ? [a('none', 'A signature that proves who made it.', 'The file has no Authenticode signature. Windows files are sometimes signed in a separate list, which is not part of this file.')]
      : signature.fileHashMatches === false ? [a('fact', 'The file does not match the signature inside it, so the signature proves nothing about this file.', 'The file’s fingerprint differs from the one in the signature.')]
        : signature.signatureValid === true && signature.fileHashMatches === true
          ? [a('fact', `It carries a signature that matches the file, made with a certificate in the name ${quote(signature.signer?.subject ?? 'not given')}.`, 'The signature matches the file and the certificate’s key.')]
          : [a('unknown', 'Whether its signature is genuine.', 'File Lens could not confirm the signature.')];
  if (signature?.signatureValid && signature.fileHashMatches) hidden.push(a('unknown', 'Whether the certificate is trusted by Windows.', 'File Lens did not check who issued it or whether it was withdrawn.'));
  return programAnswers(f, {
    system: 'Windows', label, what: r.isDll ? 'Code that other programs use,' : 'A program', what2: [`${r.bits}-bit`, `Kind: ${r.subsystem}`, `Processor: ${r.machine}`, ...(r.builtWith.length ? [`Made with: ${r.builtWith.join(', ')}`] : [])],
    libraries: r.imports.map((i) => i.dll.replace(/\.dll$/i, '')), findings, urls: r.strings.urls, files: r.strings.paths, allFiles: r.strings.paths.length < MOST.paths, hidden, loads: has('cap-dynamic'), stripped: false, opaque: packed || r.dotnet || !r.imports.length,
    names: [...(said.length ? [a('says', `Its version details give the ${list(said.slice(0, 3).map(([k, w]) => `${w} ${quote(v[k].trim())}`))}.`, ...said.map(([k]) => `${k}: ${v[k].trim()}`))] : [a('none', 'No name, maker or version.', 'The file has no version details.')]), ...signed],
  });
}

const KIND: Record<string, [string, string]> = { image: ['picture', 'pictures'], script: ['script', 'scripts'], style: ['style sheet', 'style sheets'], font: ['font', 'fonts'], media: ['sound or video', 'sounds or videos'], text: ['text answer', 'text answers'], other: ['other file', 'other files'] };
const kindOf = (e: WebEntry) => {
  const k = entryKind(e); if (k !== 'other' && KIND[k]) return k;
  const mime = e.resBody?.mime ?? e.resHeaders.find(([h]) => h.toLowerCase() === 'content-type')?.[1] ?? '';
  return mime ? (/^\s*text\/|json|xml|html|javascript|graphql|x-www-form/i.test(mime) ? 'text' : 'other') : e.resBody?.text ? 'text' : 'other';
};
const answered = (e: WebEntry) => !e.error && !!e.status;
const line = (e: WebEntry, more = '') => `Entry ${e.n}: ${e.method} ${maskUrl(e.url)}   ${more || (answered(e) ? `answer ${e.status}` : 'no answer')}`;
/** The fields of an upload. Each part names its field in its heading; the name of an uploaded file, and all text inside it, are not fields. */
function uploadNames(t: string, mime: string): string[] {
  const mark = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(mime); const line1 = /^\s*--([^\r\n]+)/.exec(t);
  const edge = mark?.[1] ?? mark?.[2] ?? line1?.[1].trimEnd(); if (!edge) return [];
  return `\n${t}`.split(`\n--${edge}`).slice(1).flatMap((part) => {
    const heading = part.replace(/^[^\n]*\n/, '').split(/\r?\n\r?\n/, 1)[0]; if (part.startsWith('--')) return [];
    const m = /^content-disposition:\s*form-data\b[^\r\n]*?;\s*name=(?:"([^"\r\n]{1,80})"|([^;\s"]{1,80}))/im.exec(heading); return m ? [m[1] ?? m[2]] : [];
  });
}
/** Names of the values in a request's body: the top level of JSON, or form fields. */
function bodyNames(e: WebEntry): string[] {
  const t = e.reqBody?.text; if (!t) return [];
  try { const v: unknown = JSON.parse(t); return v && typeof v === 'object' ? [...new Set((Array.isArray(v) ? v : [v]).flatMap((x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x) : [])))] : []; } catch { /* not JSON */ }
  const mime = e.reqBody?.mime ?? '';
  if (/form-data/i.test(mime) && /^\s*--/.test(t)) return uploadNames(t, mime);
  // Said to be a form, or plainly written like one: "name=value". A code that merely ends in "=" is not.
  const pairs = () => [...new Set([...new URLSearchParams(t.split('&').filter((x) => x.indexOf('=') > 0).join('&')).keys()])];
  return /form/i.test(mime) || (/^[\w.[\]-]{1,80}=[^=&\s]/.test(t) && !/json|xml|html|octet|protobuf/i.test(mime)) ? pairs() : [];
}

const LEFT_OUT = 'A browser can leave cookies and keys out when it saves a recording.';
const AUTH = /^(?:authorization|proxy-authorization|x-api-key|api-key|x-auth-token|x-access-token|x-goog-api-key)$/i;
/** The browser's own saved copy was used: the server was not asked. */
const fromCache = (e: WebEntry) => !!e.producer?._fromCache;
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n.toLocaleString('en-US')} times`);
const hostsOf = (es: WebEntry[]) => some([...new Set(es.map((e) => e.host))], 3);

/** What a group of requests sent. Requests without an answer are "tried": the recording does not show that anything arrived. */
function sentBy(es: WebEntry[], tried: boolean, names: Set<string>): Answer[] {
  const out: Answer[] = [];
  const say = (text: string, ...proof: string[]) => { out.push(a('did', tried ? `Tried to send ${text.slice(0, 1).toLowerCase()}${text.slice(1)} No answer came back.` : text, ...proof)); };
  const values = (n: string[]) => { n.forEach((x) => names.add(x)); return `${n.length === 1 ? 'A value named' : 'Values named'} ${some(n.map(quote), 5)}`; };
  for (const host of new Set(es.map((e) => e.host))) {
    const by = es.filter((e) => e.host === host).map((e) => ({ e, n: bodyNames(e) })).filter((x) => x.n.length); if (!by.length) continue;
    say(`${values([...new Set(by.flatMap((x) => x.n))])} to ${host}.`, ...by.map(({ e, n }) => line(e, `sends ${n.join(', ')}`)));
  }
  const unread = es.filter((e) => (e.reqBody?.size ?? 0) > 0 && !bodyNames(e).length);
  if (unread.length) say(`Data to ${hostsOf(unread)}. File Lens found no names for the values in it.`, ...unread.map((e) => line(e, `sends ${e.reqBody!.size.toLocaleString('en-US')} bytes`)));
  const asked = es.filter((e) => e.query.some(([k]) => k)); const keys = [...new Set(asked.flatMap((e) => e.query.map(([k]) => k)))].filter(Boolean);
  if (keys.length) say(`${values(keys)} inside ${count(asked.length, 'web address', 'web addresses')}.`, ...asked.map((e) => line(e)));
  const header = (re: RegExp) => es.filter((e) => e.reqHeaders.some(([k]) => re.test(k)));
  const auth = header(AUTH); if (auth.length) say(`A sign-in or access key to ${hostsOf(auth)}.`, ...auth.map((e) => line(e, `header ${e.reqHeaders.filter(([k]) => AUTH.test(k)).map(([k]) => k).join(', ')}`)));
  const cookies = header(/^cookie$/i); if (cookies.length) say(`Cookies to ${hostsOf(cookies)}.`, ...cookies.map((e) => line(e, 'sends cookies')));
  const live = es.filter((e) => e.messages?.some((m) => m.dir === 'sent'));
  if (live.length) say(`Live messages to ${hostsOf(live)}.`, ...live.map((e) => line(e, `${e.messages!.filter((m) => m.dir === 'sent').length} sent`)));
  return out;
}
/** The cookies an answer asks the browser to keep or to delete. */
function cookieOrders(e: WebEntry): { name: string; remove: boolean }[] {
  return e.resHeaders.filter(([k]) => /^set-cookie$/i.test(k)).flatMap(([, v]) => v.split('\n')).filter((v) => v.includes('=')).map((v) => {
    const age = /;\s*max-age\s*=\s*"?(-?\d+)/i.exec(v)?.[1]; const until = Date.parse(/;\s*expires\s*=\s*([^;]+)/i.exec(v)?.[1] ?? '');
    return { name: v.split('=')[0].trim(), remove: age !== undefined ? Number(age) <= 0 : until <= (e.start ?? 0) };
  });
}

export function explainRecording(f: ExplainFile, rec: WebRecording): Answers {
  const es = rec.entries; const own = es.filter((e) => e.host && fromCache(e)); const inner = es.filter((e) => !e.host);
  const net = es.filter((e) => e.host && !fromCache(e)); const lost = net.filter((e) => !answered(e)); const asked = new Set(net.map((e) => e.host)).size;
  const hosts = summariseRecording(rec).hosts.filter((h) => h.host).map((h) => ({ host: h.host, es: es.filter((e) => e.host === h.host) }));
  const contact = hosts.slice(0, 20).map(({ host, es: all }) => {
    const net = all.filter((e) => !fromCache(e)); const got = net.filter(answered).length; const saved = all.length - net.length;
    if (!net.length) return a('did', `Used the browser’s own saved copy of ${count(saved, 'answer')} from ${host}. It did not ask the server.`, ...all.map((e) => line(e, 'from the browser’s saved copy')));
    const kinds = new Set(net.map(kindOf)); const [one, many] = KIND[[...kinds][0]] ?? KIND.text;
    const what = kinds.size === 1 && !kinds.has('text') && !kinds.has('other') && got ? `, for ${net.length === 1 ? `a ${one}` : many}` : '';
    const none = got ? (got < net.length ? ` ${cap(count(net.length - got, 'request'))} got no answer.` : '') : net.length === 1 ? ' It got no answer.' : ' None got an answer.';
    return a('did', `${got ? '' : 'Tried to reach '}${host}, ${times(net.length)}${what}.${none}${saved ? ` ${cap(count(saved, 'more answer'))} came from the browser’s own saved copy.` : ''}`, ...all.map((e) => line(e, fromCache(e) ? 'from the browser’s saved copy' : '')));
  });
  if (hosts.length > 20) contact.push(a('did', `Requests for ${count(hosts.length - 20, 'more server')}.`, ...hosts.slice(20).map((h) => `${h.host}: ${count(h.es.length, 'request')}`)));
  if (inner.length) contact.push(a('fact', `${cap(count(inner.length, hosts.length ? 'more item' : 'item'))} had no server, such as a picture stored inside the page itself.`, ...inner.map((e) => `Entry ${e.n}: ${e.method} ${e.url.slice(0, 80)}`)));
  if (!contact.length) contact.push(a('none', 'No requests are in this recording.', `Format: ${rec.format}`));

  // With parts of the recording not read, what was looked at is not all of it.
  const names = new Set<string>(); const looked = rec.unread ? `Part of the recording was not read. File Lens looked only at what it could read (${net.length.toLocaleString('en-US')} ${net.length === 1 ? 'request' : 'requests'} to a server).`
    : net.length ? `File Lens looked at ${net.length === 1 ? 'the only request' : `all ${net.length.toLocaleString('en-US')} requests`} to a server, and the answers.` : 'File Lens found no request to a server in it.';
  const sent = [...sentBy(net.filter(answered), false, names), ...sentBy(net.filter((e) => !answered(e)), true, names)];
  if (!sent.length) sent.push(a('none', 'File Lens found no named values, keys or cookies sent to a server.', looked, LEFT_OUT));
  if (names.size) sent.push(a('unknown', `What ${names.size < 4 ? list([...names].map(quote)) : 'those values'} ${names.size === 1 ? 'means' : 'mean'}. The recording does not say.`, 'Only the names and the values themselves are recorded.'));

  const back: Answer[] = []; const ok = net.filter(answered);
  const expected = (e: WebEntry) => !(e.method === 'HEAD' || e.status === 204 || e.status === 101 || (e.status! >= 300 && e.status! < 400));
  const kept = ok.filter((e) => e.resBody && (e.resBody.text || e.resBody.bytes?.length)); const groups = new Map<string, WebEntry[]>();
  for (const e of kept) groups.set(kindOf(e), [...(groups.get(kindOf(e)) ?? []), e]);
  const order = ['text', 'image', 'script', 'style', 'font', 'media', 'other'].filter((k) => groups.has(k));
  if (order.length) back.push(a('did', `${cap(list(order.map((k) => count(groups.get(k)!.length, ...KIND[k]))))}.`, ...order.flatMap((k) => groups.get(k)!.map((e) => line(e, `${KIND[k][0]}, ${e.resBody!.size.toLocaleString('en-US')} bytes`)))));
  const rest = ok.filter((e) => !kept.includes(e)); const plain = rest.filter((e) => !expected(e)); const missing = rest.filter(expected);
  if (plain.length) back.push(a('did', `${cap(count(plain.length, 'answer'))} that ${plain.length === 1 ? 'needs' : 'need'} no content, such as being sent on to another address.`, ...plain.map((e) => line(e))));
  if (missing.length) back.push(a('unknown', `${cap(count(missing.length, kept.length || plain.length ? 'more answer' : 'answer'))}. The recording does not show what ${missing.length === 1 ? 'it' : 'they'} said.`, ...missing.map((e) => line(e))));
  if (!back.length) back.push(a('none', 'No answers from a server are in this recording.', ...(lost.length ? lost.map((e) => line(e)) : own.length ? own.map((e) => line(e, 'from the browser’s saved copy')) : ['It holds no requests to a server.'])));

  const saved = hosts.flatMap((h) => [false, true].flatMap((remove) => {
    const c = h.es.filter((e) => !fromCache(e)).flatMap((e) => cookieOrders(e).filter((x) => x.remove === remove).map((x) => ({ n: e.n, name: x.name }))); if (!c.length) return [];
    return [a('did', `${h.host} asked the browser to ${remove ? 'delete' : 'keep'} ${count(new Set(c.map((x) => x.name)).size, 'cookie')}.`, ...c.map((x) => `Entry ${x.n}: ${x.name}`))];
  }));
  if (saved.length) saved.push(a('unknown', 'Whether the browser did that. A browser can refuse a cookie.', 'The recording holds what the server asked for, not what the browser did.'));
  const host = es.find((e) => e.host)?.host ?? f.name;
  return {
    format: 'filelens-answers', version: 1, madeBy: f.madeBy, kind: 'recording', title: host, label: 'Website recording', path: f.path, sha256: f.sha256,
    intro: `A recording of what a web page asked for and got: ${net.length || !es.length ? `${net.length.toLocaleString('en-US')} ${net.length === 1 ? 'request' : 'requests'} to ${asked.toLocaleString('en-US')} ${asked === 1 ? 'server' : 'servers'}` : 'no server was asked'}.${own.length ? ` ${cap(count(own.length, 'answer'))} came from the browser’s own saved copy.` : ''}${lost.length ? ` ${cap(count(lost.length, 'request'))} got no answer.` : ''}`,
    questions: [
      { title: 'What is it?', answers: [a('fact', `A recording of web traffic with ${es.length.toLocaleString('en-US')} ${own.length || inner.length ? (es.length === 1 ? 'entry' : 'entries') : es.length === 1 ? 'request' : 'requests'}.`, `Format: ${rec.format}${rec.version ? ` ${rec.version}` : ''}`, ...(rec.creator ? [`Recorded by: ${rec.creator}`] : []), `Size: ${f.size.toLocaleString('en-US')} bytes`, `SHA-256: ${f.sha256}`)] },
      { title: 'Who did it contact?', answers: contact },
      { title: 'What did it send?', answers: sent },
      { title: 'What did it get back?', answers: back },
      { title: 'What did it save on your computer?', answers: [...(saved.length ? saved : [a('none', 'File Lens found no request to keep a cookie.', looked, LEFT_OUT)]), a('unknown', 'Anything else it saved. This recording does not show it.', 'A page can also save cookies and data with its own scripts. That is not part of web traffic.')] },
      { title: 'What could not be checked?', answers: [a('unknown', 'What it can do on pages or at times that were not recorded.', 'Only what happened while recording is in the file.'), ...(net.length && !net.some((e) => [...e.reqHeaders, ...e.resHeaders].some(([k]) => AUTH.test(k) || /^(?:set-)?cookie$/i.test(k))) ? [a('unknown', 'Whether cookies or keys were used. The recording holds none.', LEFT_OUT)] : []), ...(own.length ? [a('unknown', `When ${count(own.length, 'saved copy', 'saved copies')} first came to this computer.`, ...own.map((e) => line(e, 'from the browser’s saved copy')))] : []), ...rec.notes.map((n) => a('unknown', n, 'File Lens noted this while reading the recording.'))] },
    ],
  };
}
