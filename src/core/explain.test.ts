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
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inspectElf, type ElfReport } from './elf';
import { explainLinux, explainRecording, explainWindows, fileNames, ownNames, type Answers } from './explain';
import { readWebRecording } from './netrec';
import { inspectPe } from './pe';
import { makeTestExe } from './testWinExe';

const file = (name: string, size = 1234) => ({ name, path: `/tmp/${name}`, size, sha256: 'ab'.repeat(32), madeBy: 'File Lens' });
const at = (x: Answers, title: string) => x.questions.find((q) => q.title === title)!.answers;
const texts = (x: Answers, title: string) => at(x, title).map((r) => `${r.tag}: ${r.text}`);
/** Every answer has a proof, and "did" is said only of recordings, "can" only of programs. */
const sound = (x: Answers) => {
  expect(x.questions).toHaveLength(6);
  for (const q of x.questions) { expect(q.answers.length).toBeGreaterThan(0); for (const r of q.answers) { expect(r.proof.join('').trim(), r.text).not.toBe(''); expect(r.text).toMatch(/[.”]$/); expect(r.tag).not.toBe(x.kind === 'program' ? 'did' : 'can'); } }
};
const TOOLKIT = 'Use an encryption library. Such a library also makes fingerprints of files and checks certificates.';
const strings = { urls: [], ips: [], domains: [], paths: [], registry: [], emails: [], total: 0 };
const linux = (more: Partial<ElfReport>): ElfReport => ({
  bits: 64, littleEndian: true, machine: 'x86-64', type: 'program', osAbi: 'System V', entryPoint: '0x1000', staticallyLinked: false, needed: ['libc.so.6'], segments: [], sections: [], imports: ['printf'], exports: [], exportTable: [],
  stripped: false, compiler: [], builtWith: [], hardening: { pie: true, nx: true, relro: 'full', canary: true, fortify: true, bindNow: true }, strings, secrets: [], warnings: [], ...more,
});
const bytes = (...t: string[]) => new TextEncoder().encode(t.join('\0'));

describe('Explain this: programs', () => {
  it('says what a Linux program can do, from the functions and libraries it names', () => {
    const x = explainLinux(file('tool'), linux({ imports: ['connect', 'getaddrinfo', 'execve', 'setuid', 'dlopen'], needed: ['libcrypto.so.3'], stripped: true }), bytes('Tool_2.1 test', '~/.tool', '/etc/tool.conf', '/usr/lib/x.so'));
    sound(x);
    expect(x.intro).toBe('A program for Linux computers. It can use the network, start other programs and use an encryption library. Nothing was run to make this page.');
    expect(texts(x, 'What can it do?')).toEqual(['can: Use the network.', 'can: Start other programs.', 'can: Switch to a different user or group on this computer.', 'can: Load extra code while it runs.', `can: ${TOOLKIT}`]);
    expect(at(x, 'What can it do?')[0].proof).toEqual(['The file names these Linux functions: connect, getaddrinfo']);
    expect(at(x, 'What can it do?')[4].proof).toEqual(['The file names these libraries: libcrypto.so.3']);
    expect(texts(x, 'What does it say about itself?')).toEqual(['says: The file contains the text “Tool_2.1 test”.', 'none: A signature that proves who made it.']);
    expect(texts(x, 'Who can it contact?')).toEqual(['none: File Lens found no web address (http or https) inside it.', 'unknown: Which addresses it can contact. File Lens found none in this file.']);
    expect(texts(x, 'What can it read, save or send?')).toEqual(['fact: The file contains the text ~/.tool and /etc/tool.conf.', 'unknown: What it does with files of those names.']);
    expect(texts(x, 'What could not be checked?')).toEqual(['unknown: What any extra code can do.', 'fact: The full list of its own function names is not in the file, so the code is harder to follow.']);
  });
  it('says that sockets may stay on this computer unless a name is looked up', () => {
    const x = explainLinux(file('tool'), linux({ imports: ['connect', 'socket', 'mprotect'] }), bytes('x')); sound(x);
    expect(x.intro).toContain('It can use the network or talk to other programs on this computer.');
    expect(texts(x, 'What can it do?')).toEqual(['can: Use the network, or talk to other programs on this computer.', 'can: Change the rules for parts of its own memory, such as whether code there may run.']);
    expect(texts(x, 'Who can it contact?')).toHaveLength(2);
    expect(texts(explainLinux(file('tool'), linux({ imports: ['socket'], needed: ['libcurl.so.4'] }), bytes('x')), 'What can it do?')).toEqual(['can: Use the network.']);
  });
  it('gives each function only the sentence it proves', () => {
    const can = (...imports: string[]) => { const x = explainLinux(file('tool'), linux({ imports }), bytes('x')); sound(x); return at(x, 'What can it do?').map((r) => `${r.text} ${r.proof[0].split(': ')[1]}`); };
    expect(can('mprotect')).toEqual(['Change the rules for parts of its own memory, such as whether code there may run. mprotect']);
    expect(can('memfd_create')).toEqual(['Keep a file only in memory. memfd_create']);
    expect(can('fexecve')).toEqual(['Start a program from a file it already has open. fexecve']);
    expect(can('fexecve', 'memfd_create')).toEqual(['Run a file kept only in memory. memfd_create, fexecve']);
    expect(can('init_module')).toEqual(['Load code into the heart of Linux (the kernel). init_module']);
    expect(can('delete_module')).toEqual(['Remove code from the heart of Linux (the kernel). delete_module']);
  });
  it('says encryption only for functions that encrypt', () => {
    const can = (...imports: string[]) => texts(explainLinux(file('tool'), linux({ imports }), bytes('x')), 'What can it do?');
    expect(can('EVP_DigestInit_ex', 'EVP_sha256')).toEqual([`can: ${TOOLKIT}`]);
    for (const f of ['SSL_CTX_new', 'SSL_connect_time', 'EVP_CIPHER_CTX_new']) expect(can(f), f).toEqual([`can: ${TOOLKIT}`]);
    for (const f of ['EVP_EncryptInit_ex', 'EVP_CipherInit', 'AES_encrypt', 'SSL_connect', 'RSA_public_encrypt']) expect(can('EVP_sha256', f), f).toEqual(['can: Use encryption.']);
  });
  it('does not call a file unsigned when it has a part for a signature', () => {
    const section = { name: '.sha256_sig' } as ElfReport['sections'][number];
    expect(texts(explainLinux(file('tool'), linux({ sections: [section] }), bytes('x')), 'What does it say about itself?').at(-1)).toBe('unknown: Whether it is signed. It has a part for a signature, which File Lens did not check.');
  });
  it('says how much of a large file was searched', () => {
    const x = explainLinux(file('tool', 65 * 1024 * 1024), linux({ strings: { ...strings, urls: ['https://a.test/'] } }), bytes('x')); sound(x);
    expect(texts(x, 'Who can it contact?')[0]).toBe('fact: The file contains at least one web address: https://a.test/.');
    const none = explainLinux(file('tool', 65 * 1024 * 1024), linux({ imports: ['getaddrinfo'] }), bytes('x')); sound(none);
    expect(texts(none, 'Who can it contact?')).toEqual(['none: File Lens found no web address (http or https) in its first 64 MB.', 'unknown: Which addresses it can contact. File Lens found none in the part it searched.']);
    expect(texts(none, 'What can it read, save or send?')).toEqual(['none: File Lens found no names of files or folders in its first 64 MB that it recognises.', 'unknown: Which files it reads or saves.']);
  });
  it('gives each Windows keyboard function only what it proves', () => {
    const r = inspectPe(makeTestExe()); const can = (...names: string[]) => texts(explainWindows(file('test.exe'), { ...r, imports: [{ ...r.imports[0], dll: 'user32.dll', functions: names }] }), 'What can it do?');
    expect(can('GetAsyncKeyState')).toEqual(['can: Check whether a key is pressed, also while another window is in use.']);
    expect(can('SetWindowsHookExW')).toEqual(['can: Follow keyboard, mouse or window events, possibly outside its own window.']);
    const none = explainWindows(file('test.exe'), { ...r, imports: [] }); sound(none); expect(texts(none, 'What can it do?')).toEqual(['unknown: What it can do. The file does not show enough to tell.']);
  });
  it('leaves the end of a sentence out of an address', () => {
    const x = explainLinux(file('tool'), linux({ strings: { ...strings, urls: ['https://a.test/x)', 'https://a.test/x', 'https://b.test/y_(z)'] } }), bytes('x'));
    expect(texts(x, 'Who can it contact?')[0]).toBe('fact: The file contains two web addresses: https://a.test/x and https://b.test/y_(z).');
  });
  it('does not take the encryption library for network use', () => {
    const x = explainLinux(file('sum'), linux({ needed: ['libcrypto.so.3', 'libc.so.6'] }), bytes('x')); sound(x);
    expect(texts(x, 'What can it do?')).toEqual([`can: ${TOOLKIT}`]);
    expect(texts(x, 'Who can it contact?')).toHaveLength(1);
  });
  it('does not call a program harmless when it cannot see what the program uses', () => {
    const plain = explainLinux(file('tool'), linux({}), bytes('x')); sound(plain);
    expect(texts(plain, 'What can it do?')).toEqual(['none: None of the abilities File Lens looks for.']);
    expect(texts(plain, 'What could not be checked?')).toEqual(['unknown: What it does when it runs. Nothing was run to make this page.']);
    const own = explainLinux(file('tool'), linux({ staticallyLinked: true, imports: [], needed: [] }), bytes('x')); sound(own);
    expect(texts(own, 'What can it do?')).toEqual(['unknown: What it can do. The file does not show enough to tell.']);
    expect(texts(own, 'Who can it contact?')[1]).toMatch(/^unknown: Which addresses/);
  });
  it('does not call a plug-in without a name of its own a program', () => {
    expect(explainLinux(file('plug.so'), linux({ type: 'shared' }), bytes('x')).label).toBe('Linux library');
    expect(explainLinux(file('static'), linux({ type: 'position-independent program', interpreter: undefined, staticallyLinked: true }), bytes('x')).label).toBe('Linux program');
    expect(explainLinux(file('old'), linux({ type: 'shared', interpreter: '/lib64/ld-linux-x86-64.so.2' }), bytes('x')).label).toBe('Linux program');
  });
  it('never gives a cut list as the whole', () => {
    const urls = Array.from({ length: 300 }, (_, i) => `https://a${i}.test/`);
    expect(texts(explainLinux(file('tool'), linux({ strings: { ...strings, urls } }), bytes('x')), 'Who can it contact?')[0]).toBe('fact: The file contains at least 300 web addresses: https://a0.test/, https://a1.test/ and at least 298 more.');
    expect(texts(explainLinux(file('tool'), linux({ strings: { ...strings, urls: urls.slice(0, 5) } }), bytes('x')), 'Who can it contact?')[0]).toBe('fact: The file contains five web addresses: https://a0.test/, https://a1.test/ and three more.');
  });
  it('explains a Windows program and its signature', () => {
    const b = makeTestExe(); const r = inspectPe(b);
    const x = explainWindows(file('test.exe', b.length), r, { present: false, fileHashMatches: null, signatureValid: null }); sound(x);
    expect(x.label).toBe('Windows program');
    expect(texts(x, 'What does it say about itself?')).toContain('none: A signature that proves who made it.');
    expect(texts(x, 'What can it do?')).toContain('can: Save settings in the Windows registry.');
    const said = (s: object) => texts(explainWindows(file('test.exe'), r, s as never), 'What does it say about itself?').at(-1);
    expect(said({ present: true, signatureValid: true, fileHashMatches: true, signer: { subject: 'Test Ltd' } })).toBe('fact: It carries a signature that matches the file, made with a certificate in the name “Test Ltd”.');
    expect(said({ present: true, signatureValid: true, fileHashMatches: false })).toBe('fact: The file does not match the signature inside it, so the signature proves nothing about this file.');
    expect(said({ present: true, signatureValid: false, fileHashMatches: true })).toBe('unknown: Whether its signature is genuine.');
    expect(texts(explainWindows(file('test.exe'), r), 'What does it say about itself?').at(-1)).toBe('unknown: Whether it is signed.');
  });
  it('picks only names that are the file’s own and real paths', () => {
    expect(ownNames(['OpenSSH_9.6p1 Ubuntu-3', 'ssh %s 1.0', 'Other 2.0', 'ssh'], 'ssh')).toEqual(['OpenSSH_9.6p1 Ubuntu-3']);
    expect(fileNames(['/etc/x', '.ssh/config', '/usr/lib/a.so', '//etc/x', '~/.a', 'a/b'])).toEqual(['.ssh/config', '~/.a', '/etc/x']);
  });
  it.runIf(existsSync('/usr/bin/ssh'))('explains a real program', () => {
    const b = new Uint8Array(readFileSync('/usr/bin/ssh')); const x = explainLinux(file('ssh', b.length), inspectElf(b), b); sound(x);
    expect(x.intro).toBe('A program for Linux computers. It can use the network, start other programs and use encryption. Nothing was run to make this page.');
  });
});

describe('Explain this: web recordings', () => {
  const entry = (method: string, url: string, res: object, req: object = {}) => ({ startedDateTime: '2026-01-01T00:00:00Z', time: 1, request: { method, url, headers: [], queryString: [...new URL(url).searchParams].map(([name, value]) => ({ name, value })), ...req }, response: { status: 200, headers: [], content: {}, ...res } });
  const explain = async (entries: object[]) => explainRecording(file('x.har'), await readWebRecording(new TextEncoder().encode(JSON.stringify({ log: { version: '1.2', creator: { name: 't', version: '1' }, entries } })), 'x.har'));
  it('says who was contacted, what was sent, what came back and what was saved', async () => {
    const x = await explain([
      entry('GET', 'https://a.test/list?page=2', { headers: [{ name: 'Set-Cookie', value: 'sid=1; HttpOnly' }], content: { mimeType: 'application/json', text: '{"ok":true}', size: 11 } }),
      entry('POST', 'https://a.test/save', { status: 200, content: { mimeType: 'application/json', size: 20 } }, { headers: [{ name: 'Authorization', value: 'Bearer secret-token-1' }], postData: { mimeType: 'application/json', text: '{"name":"x"}' } }),
      entry('GET', 'https://b.test/t.js', { status: 0 }),
    ]);
    sound(x);
    expect(x.intro).toBe('A recording of what a web page asked for and got: 3 requests to 2 servers. One request got no answer.');
    expect(texts(x, 'Who did it contact?')).toEqual(['did: a.test, twice.', 'did: Tried to reach b.test, once. It got no answer.']);
    expect(texts(x, 'What did it send?')).toEqual(['did: A value named “name” to a.test.', 'did: A value named “page” inside one web address.', 'did: A sign-in or access key to a.test.', 'unknown: What “name” and “page” mean. The recording does not say.']);
    expect(texts(x, 'What did it get back?')).toEqual(['did: One text answer.', 'unknown: One more answer. The recording does not show what it said.']);
    expect(texts(x, 'What did it save on your computer?').slice(0, 2)).toEqual(['did: a.test asked the browser to keep one cookie.', 'unknown: Whether the browser did that. A browser can refuse a cookie.']);
    expect(JSON.stringify(x)).not.toContain('secret-token-1');
  });
  it('names only the fields that were sent, not files or codes', async () => {
    const sent = async (mimeType: string, text: string) => { const x = await explain([entry('POST', 'https://a.test/up', {}, { postData: { mimeType, text } })]); sound(x); return texts(x, 'What did it send?')[0]; };
    const upload = '--b\r\nContent-Disposition: form-data; name="document"; filename="tax-return.pdf"\r\nContent-Type: text/html\r\n\r\n<input name="inside">\r\n--b\r\nContent-Disposition: form-data; filename="b.txt"; name=note\r\n\r\nhi\r\n--b--';
    expect(await sent('multipart/form-data; boundary=b', upload)).toBe('did: Values named “document” and “note” to a.test.');
    const mail = '--b\r\nContent-Disposition: form-data; name="document"; filename="m.eml"\r\n\r\nSubject: x\r\nContent-Disposition: attachment; name="invoice.pdf"\r\n\r\n--other\r\nContent-Disposition: form-data; name="deep"\r\n\r\nz\r\n--b--';
    for (const m of ['multipart/form-data; boundary=b', 'multipart/form-data; boundary="b"', 'multipart/form-data', 'multipart/form-data; boundary=b; charset=utf-8']) expect(await sent(m, mail), m).toBe('did: A value named “document” to a.test.');
    expect(await sent('application/x-www-form-urlencoded', 'a=1&b=')).toBe('did: Values named “a” and “b” to a.test.');
    expect(await sent('application/x-www-form-urlencoded', 'email=a&opaqueToken&=x')).toBe('did: A value named “email” to a.test.');
    expect(await sent('application/json', '[{"email":"a"},{"password":"b"},[{"no":1}],3]')).toBe('did: Values named “email” and “password” to a.test.');
    expect(await sent('text/plain', 'event=open')).toBe('did: A value named “event” to a.test.');
    for (const t of ['aGVsbG8=', 'aGVsbG8xMg==', 'hello']) expect(await sent('text/plain', t), t).toBe('did: Data to a.test. File Lens found no names for the values in it.');
    const x = await explain([entry('POST', 'https://a.test/up', {}, { postData: { mimeType: 'multipart/form-data', params: [{ name: 'photo', fileName: 'me.jpg' }] } })]);
    expect(texts(x, 'What did it send?')[0]).toBe('did: A value named “photo” to a.test.');
  });
  it('says "tried" when no answer came back', async () => {
    const x = await explain([entry('POST', 'https://a.test/in?k=1', { status: 0 }, { headers: [{ name: 'Authorization', value: 'Bearer x' }, { name: 'Cookie', value: 'a=1' }], postData: { mimeType: 'application/json', text: '{"name":"x"}' } })]); sound(x);
    expect(texts(x, 'Who did it contact?')).toEqual(['did: Tried to reach a.test, once. It got no answer.']);
    expect(texts(x, 'What did it send?').slice(0, 4)).toEqual(['did: Tried to send a value named “name” to a.test. No answer came back.', 'did: Tried to send a value named “k” inside one web address. No answer came back.', 'did: Tried to send a sign-in or access key to a.test. No answer came back.', 'did: Tried to send cookies to a.test. No answer came back.']);
  });
  it('says that a browser may have left cookies and keys out', async () => {
    const x = await explain([entry('GET', 'https://a.test/', { content: { mimeType: 'text/html', text: '<p>', size: 3 } })]); sound(x);
    expect(at(x, 'What did it send?')[0]).toEqual({ tag: 'none', text: 'File Lens found no named values, keys or cookies sent to a server.', proof: ['File Lens looked at the only request to a server, and the answers.', 'A browser can leave cookies and keys out when it saves a recording.'] });
    expect(texts(x, 'What did it save on your computer?')[0]).toBe('none: File Lens found no request to keep a cookie.');
    expect(texts(x, 'What could not be checked?')).toContain('unknown: Whether cookies or keys were used. The recording holds none.');
  });
  it('does not call a PDF a text', async () => {
    const x = await explain([entry('GET', 'https://a.test/x.pdf', { content: { mimeType: 'application/pdf', text: 'JVBERg==', encoding: 'base64', size: 4 } }), entry('POST', 'https://a.test/api', { content: { mimeType: 'application/zip', text: 'UEsDBA==', encoding: 'base64', size: 4 } }), entry('GET', 'https://a.test/', { content: { mimeType: 'text/html', text: '<p>', size: 3 } })]); sound(x);
    expect(texts(x, 'What did it get back?')).toEqual(['did: One text answer and two other files.']);
  });
  it('tells keeping a cookie from deleting one, and says neither was seen', async () => {
    const c = (...v: string[]) => ({ headers: v.map((value) => ({ name: 'Set-Cookie', value })) });
    const x = await explain([entry('GET', 'https://a.test/', c('a=1', 'b=; Max-Age=0', 'c=; Expires=Thu, 01 Jan 1970 00:00:00 GMT', 'd=1; Max-Age=60; Expires=Thu, 01 Jan 1970 00:00:00 GMT'))]); sound(x);
    expect(texts(x, 'What did it save on your computer?').slice(0, 3)).toEqual(['did: a.test asked the browser to keep two cookies.', 'did: a.test asked the browser to delete two cookies.', 'unknown: Whether the browser did that. A browser can refuse a cookie.']);
  });
  it('does not call an answer from the browser’s own store a contact', async () => {
    const x = await explain([{ ...entry('GET', 'https://a.test/x.js?v=1', { content: { mimeType: 'text/javascript', text: 'x', size: 1 } }), _fromCache: 'disk' }, entry('GET', 'data:image/png;base64,AA', {})]); sound(x);
    expect(texts(x, 'Who did it contact?')).toEqual(['did: Used the browser’s own saved copy of one answer from a.test. It did not ask the server.', 'fact: One more item had no server, such as a picture stored inside the page itself.']);
    expect(texts(x, 'What did it send?')[0]).toBe('none: File Lens found no named values, keys or cookies sent to a server.');
    for (const q of ['What did it send?', 'What did it save on your computer?']) expect(at(x, q)[0].proof[0]).toBe('File Lens found no request to a server in it.');
    expect(x.intro).toBe('A recording of what a web page asked for and got: no server was asked. One answer came from the browser’s own saved copy.');
    expect(texts(x, 'What is it?')).toEqual(['fact: A recording of web traffic with 2 entries.']);
    expect(texts(x, 'What did it get back?')).toEqual(['none: No answers from a server are in this recording.']);
    const both = await explain([{ ...entry('GET', 'https://a.test/x.js', {}), _fromCache: 'memory' }, entry('GET', 'https://b.test/', {})]); sound(both);
    expect(both.intro).toBe('A recording of what a web page asked for and got: 1 request to 1 server. One answer came from the browser’s own saved copy.');
  });
  it('explains an empty recording without inventing anything', async () => {
    const x = await explain([]); sound(x);
    expect(texts(x, 'Who did it contact?')).toEqual(['none: No requests are in this recording.']);
  });
});
