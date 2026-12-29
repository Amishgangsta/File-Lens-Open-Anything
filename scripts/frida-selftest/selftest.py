# ============================================================
# ORIGINAL SOFTWARE
#
# Creator: Randy Vickers
# Software Architect: Randy Vickers
# Copyright (c) 2026 Randy Vickers
#
# License: MIT
# File Lens is distributed under the MIT License, permitting use,
# modification, redistribution, and commercial application, subject to
# preservation of the original copyright and license notices; attribution
# to File Lens by Randy Vickers is encouraged.
# See the LICENSE file.
# ============================================================
"""On-phone check of the File Lens trace script.

With a traceable copy of any app installed and started (it waits for Frida), and the gadget
port forwarded (adb forward tcp:27042 tcp:27042), run:  node scripts/frida-selftest/run.mjs
It loads the trace script, then a probe that makes known calls inside the app, and checks that
each one is reported with the right details. Exits 1 if any is missing.
"""
import json, sys, time
import frida

trace, probe_code = open(sys.argv[1]).read(), open(sys.argv[2]).read()
dev = frida.get_device_manager().add_remote_device('127.0.0.1:27042')
pid = dev.enumerate_processes()[0].pid
s = dev.attach(pid)
t = s.create_script(trace); t.on('message', lambda m, d: None); t.load(); dev.resume(pid); time.sleep(4)
p = s.create_script(probe_code); p.on('message', lambda m, d: print('probe:', m.get('payload', m))); p.load(); time.sleep(6)
got = {(e['kind'], e['api'], e['detail']) for e in t.exports_sync.summary()}
s.detach()
expected = [
    ('command', 'Runtime.exec', 'id -u'),
    ('command', 'ProcessBuilder.start', '[ls, /selftest]'),
    ('command', 'execve', '/system/bin/ls /selftest'),
    ('crypto', 'SecretKeySpec', 'AES 128-bit key 0102030405060708090a0b0c0d0e0f10'),
    ('crypto', 'IvParameterSpec', 'IV 00000000000000000000000000000007'),
    ('crypto', 'Cipher.init (encrypt)', 'AES/CBC/PKCS5Padding · 128-bit key 0102030405060708090a0b0c0d0e0f10'),
    ('data', 'device id', 'Settings.Secure android_id'),
    ('data', 'content query', 'content://com.android.contacts/contacts'),
    ('code', 'DexClassLoader', '/data/local/tmp/selftest.dex'),
    ('network', 'URL.openConnection', 'https://example.com/selftest'),
    ('ipc', 'sendBroadcast', 'org.filelens.SELFTEST'),
    ('data', 'clipboard', 'read'),
]
missing = [e for e in expected if e not in got]
execve_ls = [g for g in got if g[1] == 'execve' and 'ls /selftest' in g[2]]
print(json.dumps({'checked': len(expected), 'missing': missing, 'execve ls entries': len(execve_ls)}, ensure_ascii=False))
sys.exit(1 if missing or len(execve_ls) != 1 else 0)
