/* Pruebas de la malla Bluetooth (www/rg-mesh-core.js): formato, cifrado y reenvío entre móviles. */
var M = require('../www/rg-mesh-core.js'), crypto = require('crypto'), n = 0;
function ok(c, t) { if (!c) { console.error('FALLO: ' + t); process.exit(1); } n++; }
// SHA-256 propio contra el de Node
['', 'abc', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'ñandú '.repeat(40)].forEach(function (s) {
  ok(M.hex(M.sha(M.utf8(s))) === crypto.createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex'), 'sha256 de ' + s.length + ' letras');
});
var k = M.keys('ride-1'), k2 = M.keys('ride-2'), now = 1796300000;
function rec(user, o) { return Object.assign({ slot: M.slot(k, user), ts: now, lat: 38.734512, lon: -0.104021, v: 87, kind: null, rec: true, net: false, admin: false, ack: null }, o || {}); }
var p = M.pack(k, rec('ana')), u = M.unpack(k, p, now + 3);
ok(p.length === 24, 'la ficha mide 24 bytes');
ok(u && Math.abs(u.lat - 38.734512) < 1e-6 && Math.abs(u.lon + 0.104021) < 1e-6 && u.v === 87 && u.ts === now && u.rec && !u.net && u.kind === null && u.ack === null, 'ida y vuelta');
ok(M.b64(p) && M.hex(M.unb64(M.b64(p))) === M.hex(p), 'base64 ida y vuelta');
ok(M.unpack(k2, p, now) === null, 'otra ruta no la lee');
var bad = p.slice(0); bad[12] ^= 1; ok(M.unpack(k, bad, now) === null, 'una ficha cambiada se descarta');
ok(M.unpack(k, p, now + 16 * 60) === null, 'una ficha de hace 16 min se descarta');
ok(M.unpack(k, M.pack(k, rec('ana', { ts: now + 600 })), now) === null, 'una ficha del futuro se descarta');
ok(M.unpack(k, p.subarray(0, 20), now) === null, 'una ficha corta se descarta');
// la posición no viaja en claro
var p2 = M.pack(k, rec('ana', { lat: 38.734513 })); ok(M.hex(p.subarray(8, 21)) !== M.hex(p2.subarray(8, 21)) && M.hex(p.subarray(0, 8)) === M.hex(p2.subarray(0, 8)), 'la posición va cifrada');
// avisos y «me encargo»
var a = M.unpack(k, M.pack(k, rec('ana', { kind: 'sos', alertAt: now - 95, v: null, admin: true, net: true, ack: 0x7f })), now);
ok(a.kind === 'sos' && a.alertAt === now - 95 && a.v === null && a.admin && a.net && a.ack === 0x7f, 'aviso, administrador y «me encargo»');
['sos', 'averia', 'gasolina', 'parada', 'pausa'].forEach(function (kd) { ok(M.unpack(k, M.pack(k, rec('ana', { kind: kd, alertAt: now })), now).kind === kd, 'aviso ' + kd); });
// sur y oeste, y vuelta del contador de 24 bits
var s = M.unpack(k, M.pack(k, rec('ana', { lat: -33.9249, lon: -70.6693 })), now); ok(Math.abs(s.lat + 33.9249) < 1e-6 && Math.abs(s.lon + 70.6693) < 1e-6, 'coordenadas negativas');
var edge = 0x1000000 * 107 + 5; ok(M.unpack(k, M.pack(k, rec('ana', { ts: edge - 20 })), edge).ts === edge - 20, 'la hora se reconstruye al dar la vuelta el contador');
// tabla: gana la más nueva y se emite primero la mía
var T = new M.Table(), me = M.hex(M.slot(k, 'yo'));
ok(T.merge(M.unpack(k, M.pack(k, rec('yo', { ts: now })), now)) === true, 'ficha nueva');
ok(T.merge(M.unpack(k, M.pack(k, rec('ana', { ts: now - 10 })), now)) === true, 'otra persona');
ok(T.merge(M.unpack(k, M.pack(k, rec('ana', { ts: now - 30 })), now)) === false, 'una ficha más vieja no pisa a la nueva');
ok(T.merge(M.unpack(k, M.pack(k, rec('luis', { ts: now - 2 })), now)) === true, 'tercera persona');
var out = T.out(me, now); ok(out.length === 3 && out[0].id === me && out[1].id === M.hex(M.slot(k, 'luis')), 'orden de emisión: yo y luego la más nueva');
ok(T.out(me, now + 16 * 60).length === 0, 'las fichas viejas dejan de emitirse');

/* Simulación: una fila de motos, cada una oye solo a las que tiene a menos de «alcance». Las fichas tienen que llegar
   de la última a la primera saltando de móvil en móvil, y dejar de llegar si hay un hueco. */
function sim(pos, range, secs) {
  var ph = pos.map(function (x, i) { return { x: x, id: 'm' + i, T: new M.Table() }; });
  for (var t = 0; t <= secs; t++) {
    ph.forEach(function (a) { a.T.merge(M.unpack(k, M.pack(k, rec(a.id, { ts: now + t, lat: 38 + a.x / 111000 })), now + t)); });
    ph.forEach(function (a) { var sl = M.hex(M.slot(k, a.id)); a.T.out(sl, now + t).slice(0, 8).forEach(function (r) {
      ph.forEach(function (b) { if (b !== a && Math.abs(b.x - a.x) <= range) { var g = M.unpack(k, r.raw, now + t); if (g) b.T.merge(g); } }); }); });
  }
  return ph;
}
var row = sim([0, 60, 120, 180, 240, 300], 70, 12), last = M.hex(M.slot(k, 'm5'));
ok(row[0].T.rows[last] && now + 12 - row[0].T.rows[last].ts <= 6, 'seis motos en fila: la primera ve a la última con pocos segundos de retraso');
ok(Object.keys(row[3].T.rows).length === 6, 'todas ven a todas');
var gap = sim([0, 60, 120, 400, 460], 70, 12);
ok(!gap[0].T.rows[M.hex(M.slot(k, 'm4'))] && gap[3].T.rows[M.hex(M.slot(k, 'm4'))] && Object.keys(gap[0].T.rows).length === 3, 'con un hueco, cada tramo solo ve a los suyos');
// fichas de nombre (grupos montados sin internet)
var nm = M.unpack(k, M.packName(k, M.slot(k, 'ana'), 'Ana María'), now); ok(nm && nm.isName && nm.name === 'Ana María' && nm.id === M.hex(M.slot(k, 'ana')), 'nombre ida y vuelta');
ok(M.unpack(k, M.packName(k, M.slot(k, 'ana'), 'Maximiliano Fernández'), now).name === 'Maximiliano F', 'un nombre largo se corta a 13 bytes');
ok(M.unpack(k, M.packName(k, M.slot(k, 'ana'), 'José Peñañoñé'), now).name === 'José Peñañ', 'no corta una letra con tilde por la mitad');
ok(M.unpack(k2, M.packName(k, M.slot(k, 'ana'), 'Ana'), now) === null, 'otra ruta no lee el nombre');
ok(!M.unpack(k, M.pack(k, rec('ana', { ts: 0xFFFFFF })), 0xFFFFFF).isName, 'una posición nunca se confunde con un nombre');
var T2 = new M.Table(); T2.merge(M.unpack(k, M.pack(k, rec('yo')), now)); T2.merge(M.unpack(k, M.pack(k, rec('ana')), now));
ok(T2.name(M.unpack(k, M.packName(k, M.slot(k, 'ana'), 'Ana'), now)) === true && T2.name(M.unpack(k, M.packName(k, M.slot(k, 'ana'), 'Ana'), now)) === false, 'el nombre repetido no cuenta como nuevo');
T2.name(M.unpack(k, M.packName(k, M.slot(k, 'yo'), 'Yo'), now)); T2.name(M.unpack(k, M.packName(k, M.slot(k, 'luis'), 'Luis'), now));
var o2 = T2.out(me, now); ok(o2.length === 4 && o2[2].name === 'Yo' && o2[3].name === 'Ana', 'se emiten las posiciones y luego los nombres de quien sigue a la vista');
console.log('rg-malla: ' + n + ' pruebas correctas');
