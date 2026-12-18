'use strict';
/* Notifications Web Push, sans dépendance (RFC 8291 + VAPID RFC 8292) : elles arrivent même téléphone verrouillé.
   Clés et abonnements dans data/push.json. Le serveur a besoin d'un accès Internet sortant (https). */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

const HOSTS = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/; // seuls services d'envoi acceptés
const b64 = (b) => Buffer.from(b).toString('base64url');
const raw = (s) => Buffer.from(String(s || ''), 'base64url');

function encrypt(sub, text, salt = crypto.randomBytes(16), ecdh = null) {
  const ua = raw(sub.keys.p256dh), auth = raw(sub.keys.auth);
  if (!ecdh) { ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys(); }
  const as = ecdh.getPublicKey();
  const hkdf = (ikm, s, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, n));
  const ikm = hkdf(ecdh.computeSecret(ua), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
  const c = crypto.createCipheriv('aes-128-gcm', hkdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hkdf(ikm, salt, 'Content-Encoding: nonce\0', 12));
  const head = Buffer.alloc(5); head.writeUInt32BE(4096, 0); head[4] = as.length;
  return Buffer.concat([salt, head, as, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}

function createPush(dir, testHost) {
  const file = path.join(dir, 'push.json');
  let db = { pub: null, jwk: null, subs: [] };
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (d && d.pub && d.jwk && Array.isArray(d.subs)) db = d; } catch { /* première fois */ }
  const save = () => { try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(db), { mode: 0o600 }); fs.renameSync(file + '.tmp', file); } catch (e) { console.error('[showsync] push.json :', e.message); } };
  if (!db.pub) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const j = publicKey.export({ format: 'jwk' });
    db.pub = b64(Buffer.concat([Buffer.from([4]), raw(j.x), raw(j.y)])); db.jwk = privateKey.export({ format: 'jwk' });
    save();
  }
  const key = crypto.createPrivateKey({ key: db.jwk, format: 'jwk' });
  const okUrl = (s) => { try { const u = new URL(s); return testHost && u.host === testHost ? u : u.protocol === 'https:' && !u.port && HOSTS.test(u.hostname) ? u : null; } catch { return null; } };
  function post(sub, msg) {
    const u = okUrl(sub.endpoint);
    if (!u) return Promise.resolve(0);
    const part = `${b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64(JSON.stringify({ aud: u.origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://showsync.regiedom.fr' }))}`;
    const jwt = `${part}.${b64(crypto.sign('sha256', Buffer.from(part), { key, dsaEncoding: 'ieee-p1363' }))}`;
    return new Promise((resolve) => {
      let body; try { body = encrypt(sub, JSON.stringify(msg)); } catch { return resolve(410); } // abonnement illisible
      const r = (u.protocol === 'http:' ? http : https).request(u, { method: 'POST', timeout: 8000, headers: { 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', 'Content-Length': body.length, TTL: '60', Urgency: 'high', Authorization: `vapid t=${jwt}, k=${db.pub}` } }, (res) => { res.resume(); resolve(res.statusCode); });
      r.on('timeout', () => r.destroy()); r.on('error', (e) => { console.error('[showsync] notification non envoyée :', e.message); resolve(0); });
      r.end(body);
    });
  }
  async function deliver(subs, msg) {
    const codes = await Promise.all(subs.map((s) => post(s.sub, msg)));
    const dead = subs.filter((_, i) => codes[i] === 404 || codes[i] === 410); // téléphone désabonné
    if (dead.length) { db.subs = db.subs.filter((s) => !dead.includes(s)); save(); }
    return codes;
  }
  return {
    publicKey: db.pub,
    send: (poste, msg) => deliver(db.subs.filter((s) => s.poste === poste), msg),
    remove(endpoint) { db.subs = db.subs.filter((s) => s.sub.endpoint !== endpoint); save(); },
    async add(poste, sub) {
      if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 1000 || !okUrl(sub.endpoint) || !sub.keys || raw(sub.keys.p256dh).length !== 65 || raw(sub.keys.auth).length !== 16) return 0;
      const s = { poste, sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } } };
      db.subs = [...db.subs.filter((x) => x.sub.endpoint !== sub.endpoint), s].slice(-100);
      save();
      return s;
    },
    try: async (s, msg) => (await deliver([s], msg))[0],
  };
}
module.exports = { createPush, encrypt };
