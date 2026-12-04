// usage: node encrypt.mjs questions.json KEY out.js
import { readFileSync, writeFileSync } from 'fs';
import { webcrypto as wc } from 'crypto';
const [,, inFile, key, outFile] = process.argv;
// input: a list of questions, or { "sets": [ { "name": "...", "q": [ ...questions ] } ] }
const Q = JSON.parse(readFileSync(inFile, 'utf8'));
const lists = Array.isArray(Q) ? [Q] : Q.sets.map(s => { if (!s.name) throw new Error('set without name'); return s.q; });
for (const list of lists) for (const [i, q] of list.entries()) {
  if (typeof q.q !== 'string' || !Array.isArray(q.c) || q.c.length < 2 || q.c.length > 4 || !(q.a >= 0 && q.a < q.c.length)) throw new Error('bad question ' + (i + 1));
}
const enc = new TextEncoder(), salt = wc.getRandomValues(new Uint8Array(16)), iv = wc.getRandomValues(new Uint8Array(12));
const base = await wc.subtle.importKey('raw', enc.encode(key), 'PBKDF2', false, ['deriveKey']);
const k = await wc.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const ct = new Uint8Array(await wc.subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(JSON.stringify(Q))));
const b64 = u => Buffer.from(u).toString('base64');
writeFileSync(outFile, `// คำถามถูกเข้ารหัสไว้ เปิดได้เฉพาะลิงก์พิธีกรและลิงก์จอใหญ่\nwindow.QUIZ_Q = ${JSON.stringify({ salt: b64(salt), iv: b64(iv), data: b64(ct) })};\n`);
console.log('encrypted', lists.map(l => l.length).join('+'), 'questions');
