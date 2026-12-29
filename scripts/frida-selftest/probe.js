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
import Java from 'frida-java-bridge';
Java.perform(() => {
  const run = (name, fn) => { try { fn(); send(name + ' ok'); } catch (e) { send(name + ' threw ' + e.message.slice(0, 80)); } };
  const ctx = Java.use('android.app.ActivityThread').currentApplication().getApplicationContext();
  run('exec', () => Java.use('java.lang.Runtime').getRuntime().exec('id -u'));
  run('pb', () => { const pb = Java.use('java.lang.ProcessBuilder').$new(Java.array('java.lang.String', ['ls', '/selftest'])); pb.start(); });
  run('key', () => { const key = Java.array('byte', [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]); const k = Java.use('javax.crypto.spec.SecretKeySpec').$new(key, 'AES'); const iv = Java.use('javax.crypto.spec.IvParameterSpec').$new(Java.array('byte', [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,7])); const c = Java.use('javax.crypto.Cipher').getInstance('AES/CBC/PKCS5Padding'); c.init(1, k, iv); });
  run('androidid', () => Java.use('android.provider.Settings$Secure').getString(ctx.getContentResolver(), 'android_id'));
  run('contacts', () => ctx.getContentResolver().query(Java.use('android.net.Uri').parse('content://com.android.contacts/contacts'), null, null, null, null));
  run('dex', () => Java.use('dalvik.system.DexClassLoader').$new('/data/local/tmp/selftest.dex', ctx.getCodeCacheDir().getAbsolutePath(), null, ctx.getClassLoader()));
  run('url', () => Java.use('java.net.URL').$new('https://example.com/selftest').openConnection());
  run('broadcast', () => ctx.sendBroadcast(Java.use('android.content.Intent').$new('org.filelens.SELFTEST')));
  run('clip', () => Java.cast(ctx.getSystemService('clipboard'), Java.use('android.content.ClipboardManager')).getPrimaryClip());
});
