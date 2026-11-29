/* Pruebas de una salida en grupo, caso a caso: quién recibe «¿Estás bien?», cuándo se quita sola y cuándo arranca la ruta a
   cada uno. Simula a varios moteros por una carretera, con el móvil de cada uno mirando cada 5 s como hace la app
   (RGLib.stopCheck y RGLib.startCheck). node tools/test-grupo.js */
var L = require('../www/rg-lib.js'), assert = require('assert'), n = 0, fails = [];
var LAT0 = 38.7, LON0 = 0.1, M = 111320;
// Un motero: tramos [hasta el segundo t, velocidad en m/s]. Devuelve los metros recorridos en el segundo t.
function metres(segs, t, start) { var m = start || 0, t0 = 0; for (var i = 0; i < segs.length && t0 < t; i++) { var t1 = Math.min(t, segs[i][0]); if (t1 > t0) m += (t1 - t0) * segs[i][1]; t0 = segs[i][0]; } return m; }
function speedAt(segs, t) { for (var i = 0; i < segs.length; i++) if (t < segs[i][0]) return segs[i][1]; return 0; }
/* sim({ route:true|false, riders:{ nombre:{ segs, start, recFrom, recTo, answer, alert, excuse, gpsLostFrom, gpsLostTo, staleFrom, side } }, secs })
   answer: segundos que tarda en tocar «Estoy bien» (si no, a los 30 s sale el aviso de parada solo). */
function sim(o) {
  var names = Object.keys(o.riders), st = {}, shared = {}, ev = [], alert = {}, askAt = {};
  names.forEach(function (k) { st[k] = {}; alert[k] = o.riders[k].alert || null; });
  var pace = o.pace || 10, seed = 7, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; }, jit = function () { return o.jitter ? rnd() * 2 * o.jitter : 0; };
  for (var t = 0; t <= o.secs; t += 5) {
    var now = 1e9 + t * 1000;
    names.forEach(function (k) {           // cada 10 s manda su posición (si tiene la ruta en marcha y cobertura)
      var r = o.riders[k], rec = t >= (r.recFrom || 0) && t < (r.recTo == null ? 1e9 : r.recTo);
      if (!rec) { shared[k] = null; return; }
      if ((t + (r.phase || 0)) % pace === 0 && !(r.staleFrom != null && t >= r.staleFrom)) {
        var m = metres(r.segs, t, r.start) + jit();
        shared[k] = { lat: LAT0 + m / M, lon: LON0 + (r.side || 0) / (M * Math.cos(LAT0 * Math.PI / 180)), along: o.route ? m : null, speed: Math.abs(speedAt(r.segs, t)), at: now };
      }
    });
    names.forEach(function (k) {
      var r = o.riders[k], rec = t >= (r.recFrom || 0) && t < (r.recTo == null ? 1e9 : r.recTo), m = metres(r.segs, t, r.start) + jit();
      var lost = r.gpsLostFrom != null && t >= r.gpsLostFrom && t < r.gpsLostTo;
      var fix = lost ? { lat: LAT0, lon: LON0, ts: now - 60000 } : { lat: LAT0 + m / M, lon: LON0 + (r.side || 0) / (M * Math.cos(LAT0 * Math.PI / 180)), ts: now };
      var act = L.stopCheck(st[k], { now: now, rec: rec, fix: fix, myAlert: alert[k], myAlong: o.route && rec ? m : null, excuse: !!(r.excuse && t >= r.excuse[0] && t < r.excuse[1]),
        others: names.filter(function (x) { return x !== k && shared[x]; }).map(function (x) { return shared[x]; }) });
      if (act === 'ask') { ev.push([t, k, 'ask']); askAt[k] = t; }
      else if (act === 'close') { ev.push([t, k, 'close']); delete askAt[k]; }
      else if (act === 'retract') { ev.push([t, k, 'retract']); delete askAt[k]; alert[k] = null; }
      if (askAt[k] != null && st[k].asking) {
        if (r.answer != null && t - askAt[k] >= r.answer) { st[k].asking = false; st[k].okStop = true; ev.push([t, k, 'ok']); delete askAt[k]; }
        else if (t - askAt[k] >= 30) { st[k].asking = false; alert[k] = 'parada'; ev.push([t, k, 'alert']); delete askAt[k]; }
      }
    });
  }
  return { ev: ev, alert: alert, of: function (k, a) { return ev.filter(function (e) { return e[1] === k && (!a || e[2] === a); }); } };
}
function t(name, f) { n++; try { f(); } catch (e) { fails.push(name + '\n    ' + String(e.message).split('\n')[0]); } }
var none = function (r, k) { assert.equal(r.of(k).length, 0, k + ' no debería recibir nada: ' + JSON.stringify(r.of(k))); };
var RIDE = 15;      // 54 km/h

/* ===== antes de salir ===== */
t('1 · Antes de salir, sin iniciar la ruta: 20 minutos parados y no pregunta', function () {
  var r = sim({ route: false, secs: 1200, riders: { A: { segs: [], recFrom: 9999 }, B: { segs: [], recFrom: 9999, start: 20 }, C: { segs: [], recFrom: 9999, start: 40 } } });
  assert.equal(r.ev.length, 0, JSON.stringify(r.ev));
});
t('2 · Vinieron rodando al punto de encuentro, sin la ruta iniciada: no pregunta', function () {
  var r = sim({ route: false, secs: 900, riders: { A: { segs: [[120, RIDE]], recFrom: 9999 }, B: { segs: [], start: 2000, recFrom: 9999 }, C: { segs: [], start: 3000, recFrom: 9999 } } });
  assert.equal(r.ev.length, 0, JSON.stringify(r.ev));
});
t('3 · Ruta iniciada pero todos esperando en la salida 10 minutos: no pregunta', function () {
  var r = sim({ route: true, secs: 600, riders: { A: { segs: [] }, B: { segs: [], start: 10 }, C: { segs: [], start: 25 } } });
  assert.equal(r.ev.length, 0, JSON.stringify(r.ev));
});
t('4 · Uno sale antes que los demás, que siguen en el punto de salida sin moverse: a los que no han salido no les pregunta', function () {
  var r = sim({ route: true, secs: 600, riders: { A: { segs: [[600, RIDE]] }, B: { segs: [], start: 0 }, C: { segs: [], start: 10 } } });
  none(r, 'B'); none(r, 'C'); none(r, 'A');
});

/* ===== paradas de todo el grupo ===== */
t('5 · Todo el grupo para a la vez (reagruparse, semáforo, fotos) 5 minutos: no pregunta a nadie', function () {
  var seg = [[300, RIDE], [600, 0], [900, RIDE]];
  var r = sim({ route: true, secs: 900, riders: { A: { segs: seg, start: 80 }, B: { segs: seg, start: 40 }, C: { segs: seg, start: 0 } } });
  assert.equal(r.ev.length, 0, JSON.stringify(r.ev));
});
t('6 · El primero para a esperar y los demás llegan a los 3 minutos: no pregunta al que espera', function () {
  var r = sim({ route: true, secs: 900, riders: { A: { segs: [[200, 20], [900, 0]] }, B: { segs: [[380, 10], [900, 0]], start: 0 }, C: { segs: [[390, 10], [900, 0]], start: -60 } } });
  assert.equal(r.ev.length, 0, JSON.stringify(r.ev));
});
t('7 · El grupo espera al último, que llega y para detrás de ellos (a 100 m): no pregunta a nadie', function () {
  var r = sim({ route: true, secs: 900, riders: { A: { segs: [[200, RIDE], [900, 0]] }, B: { segs: [[200, RIDE], [900, 0]], start: -30 }, C: { segs: [[400, 7.25], [900, 0]], start: 0 } } });
  assert.equal(r.ev.length, 0, JSON.stringify(r.ev));
});
t('8 · Parada larga de todo el grupo para comer con la ruta en marcha (1 hora): no pregunta', function () {
  var seg = [[300, RIDE], [3900, 0], [4200, RIDE]];
  var r = sim({ route: true, secs: 4200, riders: { A: { segs: seg, start: 30 }, B: { segs: seg, start: 15 }, C: { segs: seg, start: 0 } } });
  assert.equal(r.ev.length, 0, JSON.stringify(r.ev));
});

/* ===== el último se queda parado ===== */
t('9 · El último se para (avería o caída) y el grupo sigue: le pregunta a él, y solo a él, poco después de 70 s', function () {
  var r = sim({ route: true, secs: 600, riders: { A: { segs: [[600, RIDE]], start: 200 }, B: { segs: [[600, RIDE]], start: 100 }, C: { segs: [[200, RIDE], [600, 0]] } } });
  none(r, 'A'); none(r, 'B');
  var a = r.of('C', 'ask'); assert.equal(a.length, 1); assert.ok(a[0][0] >= 270 && a[0][0] <= 290, 'pregunta en el segundo ' + a[0][0]);
  assert.equal(r.of('C', 'alert').length, 1, 'sin respuesta, a los 30 s sale el aviso'); assert.equal(r.alert.C, 'parada');
});
t('10 · Igual, pero toca «Estoy bien»: no hay aviso y no vuelve a preguntar mientras siga parado', function () {
  var r = sim({ route: true, secs: 900, riders: { A: { segs: [[900, RIDE]], start: 200 }, B: { segs: [[900, RIDE]], start: 100 }, C: { segs: [[200, RIDE], [900, 0]], answer: 10 } } });
  assert.equal(r.of('C', 'ask').length, 1); assert.equal(r.of('C', 'alert').length, 0); assert.equal(r.alert.C, null);
});
t('11 · Le sale la pregunta y vuelve a rodar sin tocar nada: la pregunta se quita sola y no hay aviso', function () {
  var r = sim({ route: true, secs: 600, riders: { A: { segs: [[600, RIDE]], start: 200 }, B: { segs: [[600, RIDE]], start: 100 }, C: { segs: [[200, RIDE], [290, 0], [600, RIDE]] } } });
  assert.equal(r.of('C', 'ask').length, 1); assert.equal(r.of('C', 'close').length, 1); assert.equal(r.of('C', 'alert').length, 0);
  assert.ok(r.of('C', 'close')[0][0] - 290 <= 25, 'se quita a los ' + (r.of('C', 'close')[0][0] - 290) + ' s de arrancar');
});
t('12 · No contesta, sale el aviso de parada y luego vuelve a rodar: el aviso se retira solo', function () {
  var r = sim({ route: true, secs: 900, riders: { A: { segs: [[900, RIDE]], start: 200 }, B: { segs: [[900, RIDE]], start: 100 }, C: { segs: [[200, RIDE], [500, 0], [900, RIDE]] } } });
  assert.equal(r.of('C', 'alert').length, 1); assert.equal(r.of('C', 'retract').length, 1); assert.equal(r.alert.C, null);
});
t('13 · Tras «Estoy bien» sigue la ruta y más adelante se vuelve a quedar solo parado: le pregunta otra vez', function () {
  var r = sim({ route: true, secs: 1500, riders: { A: { segs: [[1500, RIDE]], start: 200 }, B: { segs: [[1500, RIDE]], start: 100 }, C: { segs: [[200, RIDE], [400, 0], [800, RIDE], [1500, 0]], answer: 5 } } });
  assert.equal(r.of('C', 'ask').length, 2, JSON.stringify(r.of('C')));
});
t('14 · El último se para a 150 m de los de delante, que siguen rodando y se alejan: le pregunta (los de delante no lo ven)', function () {
  var r = sim({ route: true, secs: 600, riders: { A: { segs: [[600, 10]], start: 150 }, B: { segs: [[600, 10]], start: 120 }, C: { segs: [[100, 10], [600, 0]] } } });
  assert.equal(r.of('C', 'ask').length, 1); none(r, 'A'); none(r, 'B');
});
t('15 · El último se para y uno de delante también está parado a 150 m (se ha quedado con él): no pregunta', function () {
  var r = sim({ route: true, secs: 600, riders: { A: { segs: [[600, RIDE]], start: 300 }, B: { segs: [[200, RIDE], [600, 0]], start: 150 }, C: { segs: [[200, RIDE], [600, 0]] } } });
  none(r, 'C'); none(r, 'B');
});
t('16 · Había salido el aviso de parada y un compañero vuelve y para a su lado: el aviso se retira solo', function () {
  // B sigue, se da la vuelta (velocidad negativa) y vuelve hasta C
  var r = sim({ route: true, secs: 900, riders: { A: { segs: [[900, RIDE]], start: 300 }, B: { segs: [[400, RIDE], [605, -RIDE], [900, 0]], start: 150 }, C: { segs: [[200, RIDE], [900, 0]] } } });
  assert.equal(r.of('C', 'alert').length, 1); assert.equal(r.of('C', 'retract').length, 1, JSON.stringify(r.ev)); assert.equal(r.alert.C, null);
});

/* ===== se para uno de en medio o de delante ===== */
t('17 · Se para uno de en medio y por detrás viene gente (a 2 km): no pregunta, van a pasar por donde está', function () {
  var r = sim({ route: true, secs: 330, riders: { A: { segs: [[600, RIDE]], start: 4000 }, B: { segs: [[130, RIDE], [600, 0]], start: 2000 }, C: { segs: [[600, 5]], start: 0 } } });
  none(r, 'B');
});
t('18 · Se para uno de en medio; los de detrás le adelantan sin parar y siguen: entonces sí le pregunta (ya es el último)', function () {
  var r = sim({ route: true, secs: 900, riders: { A: { segs: [[900, RIDE]], start: 4000 }, B: { segs: [[130, RIDE], [900, 0]], start: 2000 }, C: { segs: [[900, RIDE]], start: 0 } } });
  var a = r.of('B', 'ask'); assert.equal(a.length, 1, JSON.stringify(r.ev));
  var pass = (2000 + 130 * RIDE) / RIDE;      // segundo en que C llega a su altura
  assert.ok(a[0][0] > pass, 'pregunta en ' + a[0][0] + ', C le pasa en ' + Math.round(pass)); none(r, 'A'); none(r, 'C');
});
t('19 · Se para uno de en medio y el de detrás para con él: no pregunta a ninguno', function () {
  var r = sim({ route: true, secs: 900, riders: { A: { segs: [[900, RIDE]], start: 4000 }, B: { segs: [[130, RIDE], [900, 0]], start: 2000 }, C: { segs: [[262, RIDE], [900, 0]], start: 0 } } });
  none(r, 'B'); none(r, 'C');
});
t('20 · El guía se para solo delante y los demás vienen a 4 km: no pregunta al guía', function () {
  var r = sim({ route: true, secs: 400, riders: { A: { segs: [[100, RIDE], [900, 0]], start: 6000 }, B: { segs: [[900, 10]], start: 2500 }, C: { segs: [[900, 10]], start: 2400 } } });
  none(r, 'A');
});
t('21 · Penúltimo parado con el último a más de 5 km por detrás: le pregunta (el de detrás tardará en llegar)', function () {
  var r = sim({ route: true, secs: 400, riders: { A: { segs: [[900, RIDE]], start: 9000 }, B: { segs: [[100, RIDE], [900, 0]], start: 8000 }, C: { segs: [[900, 3]], start: 0 } } });
  assert.equal(r.of('B', 'ask').length, 1);
});

/* ===== grupos de dos ===== */
t('22 · Grupo de dos: uno se para y el otro sigue: le pregunta al parado', function () {
  var r = sim({ route: true, secs: 500, riders: { A: { segs: [[900, RIDE]], start: 100 }, B: { segs: [[150, RIDE], [900, 0]] } } });
  assert.equal(r.of('B', 'ask').length, 1); none(r, 'A');
});
t('23 · Grupo de dos: paran los dos juntos: no pregunta', function () {
  var seg = [[150, RIDE], [900, 0]];
  var r = sim({ route: true, secs: 600, riders: { A: { segs: seg, start: 40 }, B: { segs: seg } } });
  assert.equal(r.ev.length, 0, JSON.stringify(r.ev));
});
t('24 · Grupo de dos: se para el de delante y el otro viene detrás: no pregunta', function () {
  var r = sim({ route: true, secs: 300, riders: { A: { segs: [[100, RIDE], [900, 0]], start: 3000 }, B: { segs: [[900, 8]] } } });
  none(r, 'A');
});

/* ===== grupo sin ruta marcada ===== */
t('25 · Sin ruta: el último se para y los demás siguen: le pregunta', function () {
  var r = sim({ route: false, secs: 500, riders: { A: { segs: [[900, RIDE]], start: 200 }, B: { segs: [[900, RIDE]], start: 100 }, C: { segs: [[150, RIDE], [900, 0]] } } });
  assert.equal(r.of('C', 'ask').length, 1); none(r, 'A'); none(r, 'B');
});
t('26 · Sin ruta: se para el de delante y los demás vienen a 1 km por detrás: no pregunta', function () {
  var r = sim({ route: false, secs: 260, riders: { A: { segs: [[100, RIDE], [900, 0]], start: 2600 }, B: { segs: [[900, 6]], start: 100 }, C: { segs: [[900, 6]], start: 0 } } });
  none(r, 'A');
});
t('27 · Sin ruta: paran todos juntos: no pregunta', function () {
  var seg = [[150, RIDE], [900, 0]];
  var r = sim({ route: false, secs: 700, riders: { A: { segs: seg, start: 60 }, B: { segs: seg, start: 30 }, C: { segs: seg } } });
  assert.equal(r.ev.length, 0, JSON.stringify(r.ev));
});
t('28 · Sin ruta: el último para a 120 m de uno que sigue rodando y se aleja: le pregunta', function () {
  var r = sim({ route: false, secs: 600, riders: { A: { segs: [[900, 10]], start: 150 }, B: { segs: [[900, 10]], start: 120 }, C: { segs: [[100, 10], [900, 0]] } } });
  assert.equal(r.of('C', 'ask').length, 1);
});

/* ===== casos que no deben dar falsos avisos ===== */
t('29 · Caravana a paso de persona 5 minutos (8 km/h) con el grupo lejos por delante: no es una parada, no pregunta', function () {
  var r = sim({ route: true, secs: 600, riders: { A: { segs: [[900, RIDE]], start: 300 }, B: { segs: [[900, RIDE]], start: 200 }, C: { segs: [[200, RIDE], [600, 2.2]] } } });
  none(r, 'C');
});
t('30 · Semáforo de 60 segundos siendo el último: no pregunta', function () {
  var r = sim({ route: true, secs: 500, riders: { A: { segs: [[900, RIDE]], start: 300 }, B: { segs: [[900, RIDE]], start: 200 }, C: { segs: [[200, RIDE], [260, 0], [900, RIDE]] } } });
  none(r, 'C');
});
t('31 · Ha avisado él mismo de que para a repostar: no le pregunta además', function () {
  var r = sim({ route: true, secs: 700, riders: { A: { segs: [[900, RIDE]], start: 300 }, B: { segs: [[900, RIDE]], start: 200 }, C: { segs: [[200, RIDE], [900, 0]], alert: 'gasolina' } } });
  none(r, 'C'); assert.equal(r.alert.C, 'gasolina');
});
t('32 · Va con el desvío a la gasolinera puesto y para a repostar: no pregunta', function () {
  var r = sim({ route: true, secs: 700, riders: { A: { segs: [[900, RIDE]], start: 300 }, B: { segs: [[900, RIDE]], start: 200 }, C: { segs: [[200, RIDE], [900, 0]], excuse: [100, 900] } } });
  none(r, 'C');
});
t('33 · Los demás se quedan sin cobertura (posiciones de hace más de 3 minutos): no se sabe dónde van y no pregunta', function () {
  var r = sim({ route: true, secs: 700, riders: { A: { segs: [[900, RIDE]], start: 300, staleFrom: 150 }, B: { segs: [[900, RIDE]], start: 200, staleFrom: 150 }, C: { segs: [[250, RIDE], [900, 0]] } } });
  assert.equal(r.of('C', 'ask').filter(function (e) { return e[0] > 150 + 190; }).length, 0, JSON.stringify(r.of('C')));
});
t('34 · Él pierde el GPS (túnel) mientras rueda: no pregunta, y al recuperarlo tampoco de golpe', function () {
  var r = sim({ route: true, secs: 500, riders: { A: { segs: [[900, RIDE]], start: 300 }, B: { segs: [[900, RIDE]], start: 200 }, C: { segs: [[900, RIDE]], gpsLostFrom: 150, gpsLostTo: 300 } } });
  none(r, 'C');
});
t('35 · Para su ruta (termina por hoy) y se queda en el sitio: no pregunta; si tenía aviso de parada, se retira', function () {
  var r = sim({ route: true, secs: 900, riders: { A: { segs: [[900, RIDE]], start: 300 }, B: { segs: [[900, RIDE]], start: 200 }, C: { segs: [[200, RIDE], [900, 0]], recTo: 250 } } });
  none(r, 'C');
  var r2 = sim({ route: true, secs: 900, riders: { A: { segs: [[900, RIDE]], start: 300 }, B: { segs: [[900, RIDE]], start: 200 }, C: { segs: [[200, RIDE], [900, 0]], recTo: 400 } } });
  assert.equal(r2.of('C', 'alert').length, 1); assert.equal(r2.of('C', 'retract').length, 1); assert.equal(r2.alert.C, null);
});
t('36 · Uno se une tarde y arranca cuando el grupo ya va lejos: no le pregunta por estar quieto antes de arrancar', function () {
  var r = sim({ route: false, secs: 700, riders: { A: { segs: [[900, RIDE]], start: 5000 }, B: { segs: [[900, RIDE]], start: 4900 }, C: { segs: [[400, 0], [900, RIDE]], recFrom: 100 } } });
  none(r, 'C');
});
t('37 · Dos se quedan atrás juntos (uno ayuda al otro) y el grupo sigue: a ninguno de los dos le pregunta', function () {
  var r = sim({ route: true, secs: 900, riders: { A: { segs: [[900, RIDE]], start: 400 }, B: { segs: [[200, RIDE], [900, 0]], start: 40 }, C: { segs: [[200, RIDE], [900, 0]] }, D: { segs: [[900, RIDE]], start: 500 } } });
  none(r, 'B'); none(r, 'C');
});
t('38 · Grupo grande (8): se para el último; solo él recibe la pregunta', function () {
  var R = {}; 'ABCDEFG'.split('').forEach(function (k, i) { R[k] = { segs: [[900, RIDE]], start: 100 + i * 60 }; }); R.Z = { segs: [[200, RIDE], [900, 0]] };
  var r = sim({ route: true, secs: 600, riders: R });
  assert.equal(r.of('Z', 'ask').length, 1); assert.equal(r.ev.filter(function (e) { return e[1] !== 'Z'; }).length, 0);
});
t('39 · Carretera de ida y vuelta: el último parado tiene a otro a 100 m «en línea recta» pero 3 km por delante en la ruta y rodando: le pregunta', function () {
  // B va 3 km por delante según la ruta, pero su posición en el mapa cae a 100 m (horquilla). Se fuerza con una posición propia.
  var st = {}, base = 1e9, act = null;
  for (var t2 = 0; t2 <= 400; t2 += 5) {
    var m = t2 < 200 ? t2 * RIDE : 200 * RIDE, now = base + t2 * 1000;
    act = L.stopCheck(st, { now: now, rec: true, fix: { lat: LAT0 + m / M, lon: LON0, ts: now }, myAlert: null, myAlong: m,
      others: [{ lat: LAT0 + (m + 100) / M, lon: LON0, along: m + 3000 + t2, speed: RIDE, at: now }] });
    if (act === 'ask') break;
  }
  assert.equal(act, 'ask');
});
t('40 · El último se para dos veces seguidas en la misma parada larga sin moverse: una sola pregunta, un solo aviso', function () {
  var r = sim({ route: true, secs: 2400, riders: { A: { segs: [[2400, RIDE]], start: 200 }, B: { segs: [[2400, RIDE]], start: 100 }, C: { segs: [[200, RIDE], [2400, 0]] } } });
  assert.equal(r.of('C', 'ask').length, 1); assert.equal(r.of('C', 'alert').length, 1);
});

/* ===== con los datos como llegan de verdad: posiciones cada 15 s, desfasadas, y GPS que baila ===== */
t('41b · Posiciones cada 15 s y desfasadas: paran todos juntos 5 minutos y no pregunta a nadie', function () {
  var seg = [[300, RIDE], [600, 0], [900, RIDE]];
  var r = sim({ route: true, secs: 900, pace: 15, riders: { A: { segs: seg, start: 90 }, B: { segs: seg, start: 45, phase: 5 }, C: { segs: seg, start: 0, phase: 10 } } });
  assert.equal(r.ev.length, 0, JSON.stringify(r.ev));
});
t('41c · GPS que baila ±12 m estando parados todos: no lo toma por movimiento ni pregunta', function () {
  var seg = [[300, RIDE], [900, 0]];
  var r = sim({ route: true, secs: 900, pace: 15, jitter: 12, riders: { A: { segs: seg, start: 90 }, B: { segs: seg, start: 45, phase: 5 }, C: { segs: seg, start: 0, phase: 10 } } });
  assert.equal(r.ev.length, 0, JSON.stringify(r.ev));
});
t('41d · GPS que baila ±12 m y posiciones cada 15 s: el último parado solo sigue recibiendo la pregunta', function () {
  var r = sim({ route: true, secs: 600, pace: 15, jitter: 12, riders: { A: { segs: [[900, RIDE]], start: 300 }, B: { segs: [[900, RIDE]], start: 200, phase: 5 }, C: { segs: [[200, RIDE], [900, 0]], phase: 10 } } });
  assert.equal(r.of('C', 'ask').length, 1, JSON.stringify(r.ev)); none(r, 'A'); none(r, 'B');
});
t('41e · Sin ruta, GPS que baila y posiciones cada 15 s: paran todos juntos y no pregunta', function () {
  var seg = [[200, RIDE], [800, 0]];
  var r = sim({ route: false, secs: 800, pace: 15, jitter: 12, riders: { A: { segs: seg, start: 70 }, B: { segs: seg, start: 35, phase: 5 }, C: { segs: seg, phase: 10 } } });
  assert.equal(r.ev.length, 0, JSON.stringify(r.ev));
});

/* ===== inicio de la ruta para todos ===== */
t('41 · El administrador inicia: a quien tiene la app abierta le arranca una sola vez', function () {
  var s = {}, T = 1e9;
  assert.equal(L.startCheck(s, 0, T, false, false), false, 'sin salida todavía');
  assert.equal(L.startCheck(s, T + 1000, T + 3000, true, false), true, 'arranca');
  assert.equal(L.startCheck(s, T + 1000, T + 8000, true, true), false, 'ya en marcha: no repite');
});
t('42 · Paro mi ruta a mano con el organizador aún rodando: no me la vuelve a iniciar', function () {
  var s = {}, T = 1e9; L.startCheck(s, T, T + 2000, true, false);
  for (var i = 1; i < 60; i++) assert.equal(L.startCheck(s, T, T + 2000 + i * 5000, true, false), false);
});
t('43 · Abro la app 5 minutos después de la salida: me arranca. A los 20 minutos, solo si el organizador sigue rodando', function () {
  var T = 1e9;
  assert.equal(L.startCheck({}, T, T + 5 * 60000, false, false), true);
  assert.equal(L.startCheck({}, T, T + 20 * 60000, false, false), false);
  assert.equal(L.startCheck({}, T, T + 20 * 60000, true, false), true);
});
t('44 · Parada para almorzar: el organizador para, pasan 40 minutos y vuelve a iniciar: arranca otra vez a todos', function () {
  var s = {}, T = 1e9; assert.equal(L.startCheck(s, T, T + 2000, true, false), true);
  for (var i = 0; i < 480; i++) L.startCheck(s, T, T + 3600000 + i * 5000, false, false);                 // organizador parado, yo parado
  assert.equal(L.startCheck(s, T + 3600000 + 2400000, T + 3600000 + 2401000, true, false), true, 'salida nueva');
});
t('45 · El organizador se queda 1 minuto sin cobertura y vuelve su señal: no reinicia la ruta a quien la paró a mano', function () {
  var s = {}, T = 1e9; L.startCheck(s, T, T + 2000, true, false);
  for (var i = 0; i < 12; i++) L.startCheck(s, T, T + 600000 + i * 5000, false, false);                   // 60 s sin posición del organizador
  assert.equal(L.startCheck(s, T, T + 700000, true, false), false);
});
t('46 · El organizador vuelve a rodar tras una pausa larga aunque el servidor no dé hora nueva: arranca', function () {
  var s = {}, T = 1e9; L.startCheck(s, T, T + 2000, true, false);
  for (var i = 0; i < 80; i++) L.startCheck(s, T, T + 600000 + i * 5000, false, false);                   // casi 7 min parado
  assert.equal(L.startCheck(s, T, T + 1000000, true, false), true);
});

if (fails.length) { console.log('rg-grupo: ' + fails.length + ' de ' + n + ' casos FALLAN\n'); fails.forEach(function (f) { console.log('  ✗ ' + f); }); process.exit(1); }
console.log('rg-grupo: ' + n + ' casos correctos');
