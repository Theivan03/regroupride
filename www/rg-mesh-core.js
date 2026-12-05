/* ReGroupRide — grupo sin cobertura (malla Bluetooth). Parte pura: formato del paquete, cifrado y tabla.
   Sin DOM ni red, para poder probarla con Node (tools/test-malla.js).

   Cada móvil emite por Bluetooth, sin conectarse a nadie, «fichas» de 24 bytes: la suya y las más recientes que ha oído
   de los demás. Así una ficha salta de moto en moto y el grupo se ve entero mientras no haya un hueco mayor que el alcance.

   Ficha (24 bytes):
     0-1   marca de la ruta        (en claro: deja filtrar lo que no es de este grupo)
     2-4   hueco de la persona     (en claro: seudónimo que solo vale dentro de esta ruta)
     5-7   hora, en segundos       (en claro: 24 bits; gana siempre la ficha más nueva de cada persona)
     8-20  cifrado: latitud (4), longitud (4), velocidad (1), banderas (1), antigüedad del aviso (2), «me encargo de» (1)
     21-23 comprobación            (quien no tiene la clave de la ruta no puede fabricar ni cambiar fichas)
   La clave sale del código del grupo (o de la salida de la comunidad), que solo tienen los del grupo.

   Ficha de nombre (mismos 24 bytes): en el sitio de la hora lleva FF FF FF y, cifrado, el nombre (13 bytes).
   Sirve para los grupos montados sin internet, donde nadie ha podido bajarse la lista de quién va. */
(function (root) {
  'use strict';
  var LEN = 24, KINDS = [null, 'sos', 'averia', 'gasolina', 'parada', 'pausa'];
  var MAX_AGE = 15 * 60, MAX_AHEAD = 120;   // segundos: fichas más viejas no se reenvían; «del futuro» se descartan

  /* SHA-256 síncrono (bytes → 32 bytes). */
  var K256 = [];
  (function () { var n = 2, i = 0; while (i < 64) { var p = true; for (var d = 2; d * d <= n; d++) if (n % d === 0) { p = false; break; } if (p) { K256[i++] = (Math.pow(n, 1 / 3) % 1) * 4294967296 | 0; } n++; } })();
  function sha(bytes) {
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var l = bytes.length, n = ((l + 9 + 63) >> 6) << 6, m = new Uint8Array(n), w = new Int32Array(64), i, j;
    m.set(bytes); m[l] = 0x80;
    var bits = l * 8; m[n - 4] = bits >>> 24; m[n - 3] = (bits >>> 16) & 255; m[n - 2] = (bits >>> 8) & 255; m[n - 1] = bits & 255;
    for (i = 0; i < n; i += 64) {
      for (j = 0; j < 16; j++) w[j] = (m[i + j * 4] << 24) | (m[i + j * 4 + 1] << 16) | (m[i + j * 4 + 2] << 8) | m[i + j * 4 + 3];
      for (j = 16; j < 64; j++) { var x = w[j - 15], y = w[j - 2]; w[j] = (w[j - 16] + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + w[j - 7] + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) | 0; }
      var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
      for (j = 0; j < 64; j++) {
        var t1 = (k + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K256[j] + w[j]) | 0;
        var t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0; h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + k) | 0;
    }
    var out = new Uint8Array(32);
    for (i = 0; i < 8; i++) { out[i * 4] = h[i] >>> 24; out[i * 4 + 1] = (h[i] >>> 16) & 255; out[i * 4 + 2] = (h[i] >>> 8) & 255; out[i * 4 + 3] = h[i] & 255; }
    return out;
  }
  function utf8(s) { s = unescape(encodeURIComponent(String(s))); var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
  function cat() { var n = 0, i; for (i = 0; i < arguments.length; i++) n += arguments[i].length; var o = new Uint8Array(n), p = 0; for (i = 0; i < arguments.length; i++) { o.set(arguments[i], p); p += arguments[i].length; } return o; }
  function hex(b) { var s = ''; for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16); return s; }
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function b64(b) { var s = '', i; for (i = 0; i < b.length; i += 3) { var x = (b[i] << 16) | ((b[i + 1] || 0) << 8) | (b[i + 2] || 0); s += B64[x >> 18] + B64[(x >> 12) & 63] + (i + 1 < b.length ? B64[(x >> 6) & 63] : '=') + (i + 2 < b.length ? B64[x & 63] : '='); } return s; }
  function unb64(s) { s = String(s || '').replace(/[^A-Za-z0-9+/]/g, ''); var n = Math.floor(s.length * 3 / 4), o = new Uint8Array(n), p = 0; for (var i = 0; i < s.length; i += 4) { var x = (B64.indexOf(s[i]) << 18) | (B64.indexOf(s[i + 1]) << 12) | ((B64.indexOf(s[i + 2]) & 63) << 6) | (B64.indexOf(s[i + 3]) & 63); if (p < n) o[p++] = (x >> 16) & 255; if (p < n) o[p++] = (x >> 8) & 255; if (p < n) o[p++] = x & 255; } return o; }

  /* Clave y marca de una ruta. */
  // La clave se estira con muchas vueltas: un código corto no se saca probando al vuelo.
  function keys(secret) { var K = sha(utf8('rg-malla-2|' + secret)); for (var i = 0; i < 4000; i++) K = sha(K); return { K: K, tag: sha(cat(K, utf8('tag'))).subarray(0, 2) }; }
  function slot(k, userId) { return sha(cat(k.K, utf8('u|' + userId))).subarray(0, 3); }
  function stream(k, head) { return sha(cat(k.K, utf8('ks'), head)); }
  function mac(k, body) { return sha(cat(k.K, utf8('mac'), body)).subarray(0, 3); }

  /* rec: { slot: Uint8Array(3), ts (s), lat, lon, v (km/h o null), kind, alertAt (s), rec, net, admin, ack (byte o null) } */
  function pack(k, r) {
    var o = new Uint8Array(LEN), t = Math.floor(r.ts) & 0xFFFFFF; if (t === 0xFFFFFF) t = 0xFFFFFE;   // FF FF FF es la marca de «ficha de nombre»
    o[0] = k.tag[0]; o[1] = k.tag[1]; o.set(r.slot, 2); o[5] = t >>> 16; o[6] = (t >>> 8) & 255; o[7] = t & 255;
    var la = Math.round(r.lat * 1e6), lo = Math.round(r.lon * 1e6), ki = Math.max(0, KINDS.indexOf(r.kind || null));
    var age = ki ? Math.max(0, Math.min(65535, Math.floor(r.ts - (r.alertAt || r.ts)))) : 0;
    var fl = ki | (r.rec ? 8 : 0) | (r.net ? 16 : 0) | (r.admin ? 32 : 0) | (r.ack != null ? 64 : 0);
    var p = [la >>> 24, (la >>> 16) & 255, (la >>> 8) & 255, la & 255, lo >>> 24, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255,
      r.v == null ? 255 : Math.max(0, Math.min(254, Math.round(r.v))), fl, age >>> 8, age & 255, r.ack != null ? r.ack & 255 : 0];
    var ks = stream(k, o.subarray(2, 8));
    for (var i = 0; i < 13; i++) o[8 + i] = (p[i] & 255) ^ ks[i];
    o.set(mac(k, o.subarray(0, 21)), 21);
    return o;
  }
  function packName(k, slot3, name) {
    var o = new Uint8Array(LEN), nb = utf8(String(name || '').trim()), i;
    if (nb.length > 13) { var cut = 13; while (cut > 0 && (nb[cut] & 0xC0) === 0x80) cut--; nb = nb.subarray(0, cut); }   // sin cortar una letra por la mitad
    o[0] = k.tag[0]; o[1] = k.tag[1]; o.set(slot3, 2); o[5] = o[6] = o[7] = 0xFF;
    var ks = stream(k, o.subarray(2, 8)); for (i = 0; i < 13; i++) o[8 + i] = (i < nb.length ? nb[i] : 0) ^ ks[i];
    o.set(mac(k, o.subarray(0, 21)), 21);
    return o;
  }
  function unpackName(k, b) {
    var ks = stream(k, b.subarray(2, 8)), s = '', i, c;
    for (i = 0; i < 13; i++) { c = b[8 + i] ^ ks[i]; if (!c) break; s += String.fromCharCode(c); }
    try { s = decodeURIComponent(escape(s)); } catch (e) { s = ''; }
    return { id: hex(b.subarray(2, 5)), name: s.replace(/[\u0000-\u001f<>]/g, '').trim(), isName: true, raw: b.slice(0) };
  }
  // now en segundos (hora del grupo). Devuelve null si no es de esta ruta, está manipulada o es demasiado vieja/futura.
  function unpack(k, b, now) {
    if (!b || b.length !== LEN || b[0] !== k.tag[0] || b[1] !== k.tag[1]) return null;
    var m = mac(k, b.subarray(0, 21)); if (m[0] !== b[21] || m[1] !== b[22] || m[2] !== b[23]) return null;
    if (b[5] === 255 && b[6] === 255 && b[7] === 255) return unpackName(k, b);
    var t24 = (b[5] << 16) | (b[6] << 8) | b[7], n0 = Math.floor(now), d = (t24 - n0) & 0xFFFFFF; if (d >= 0x800000) d -= 0x1000000;
    var ts = n0 + d;
    if (now - ts > MAX_AGE || ts - now > MAX_AHEAD) return null;
    var ks = stream(k, b.subarray(2, 8)), p = []; for (var i = 0; i < 13; i++) p[i] = b[8 + i] ^ ks[i];
    var la = ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) / 1e6, lo = ((p[4] << 24) | (p[5] << 16) | (p[6] << 8) | p[7]) / 1e6;
    if (!(Math.abs(la) <= 90) || !(Math.abs(lo) <= 180)) return null;
    var fl = p[9], ki = fl & 7, age = (p[10] << 8) | p[11];
    return { slot: b.slice(2, 5), id: hex(b.subarray(2, 5)), ts: ts, lat: la, lon: lo, v: p[8] === 255 ? null : p[8], kind: KINDS[ki] || null, alertAt: KINDS[ki] ? ts - age : null,
      rec: !!(fl & 8), net: !!(fl & 16), admin: !!(fl & 32), ack: (fl & 64) ? p[12] : null, raw: b.slice(0) };
  }

  /* Tabla: la ficha más nueva de cada persona. merge() dice si la ficha es nueva (hay que repintar y reenviar). */
  function Table() { this.rows = {}; this.names = {}; }
  Table.prototype.name = function (r) { var o = this.names[r.id]; if (o && o.name === r.name) return false; this.names[r.id] = r; return true; };
  Table.prototype.merge = function (r) { var o = this.rows[r.id]; if (o && o.ts >= r.ts) return false; this.rows[r.id] = r; return true; };
  Table.prototype.prune = function (now) { var t = this.rows; Object.keys(t).forEach(function (id) { if (now - t[id].ts > MAX_AGE) delete t[id]; }); };
  // Qué se emite: primero la mía y luego las demás, de más nueva a más vieja.
  Table.prototype.out = function (myId, now) {
    this.prune(now); var t = this.rows, mine = t[myId] ? [t[myId]] : [];
    var rest = Object.keys(t).filter(function (id) { return id !== myId; }).map(function (id) { return t[id]; }).sort(function (a, b) { return b.ts - a.ts; });
    // detrás, los nombres de quienes siguen a la vista (el mío primero)
    var nm = this.names, ns = Object.keys(nm).filter(function (id) { return id === myId || t[id]; }).sort(function (a, b) { return (a === myId ? -1 : 0) - (b === myId ? -1 : 0); }).map(function (id) { return nm[id]; });
    return mine.concat(rest, ns);
  };

  var api = { LEN: LEN, KINDS: KINDS, MAX_AGE: MAX_AGE, sha: sha, utf8: utf8, hex: hex, b64: b64, unb64: unb64, keys: keys, slot: slot, pack: pack, packName: packName, unpack: unpack, Table: Table };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RGMeshCore = api;
})(typeof window !== 'undefined' ? window : this);
