// Downloads the TorrServe MatriX.145 Android client (English UI) into artifacts\android\playDebug
// so the bridge's adb_install (variant=playDebug apk=TorrServe_MatriX.145.apk) can sideload it.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const URL = 'https://github.com/YouROK/TorrServe/releases/download/MatriX.145.Client/TorrServe_MatriX.145.Client.apk';
const SHA = '776d8da843b062251604cb8d5a49f33c869f443f91884e42af8bcc04e7cc29a5';
const r = await fetch(URL, { redirect: 'follow' });
if (!r.ok) throw new Error(`download failed: HTTP ${r.status}`);
const buf = Buffer.from(await r.arrayBuffer());
const got = createHash('sha256').update(buf).digest('hex');
if (got !== SHA) throw new Error(`SHA-256 mismatch: ${got}`);
const dir = path.resolve(process.cwd(), '..', '..', '..', 'artifacts', 'android', 'playDebug');
mkdirSync(dir, { recursive: true });
const out = path.join(dir, 'TorrServe_MatriX.145.apk');
writeFileSync(out, buf);
console.log(`saved ${buf.length} bytes, SHA-256 OK -> ${out}`);
