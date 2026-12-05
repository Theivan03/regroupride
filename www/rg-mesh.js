/* ReGroupRide — grupo sin cobertura. Une la malla Bluetooth (rg-mesh-core.js + RideMeshPlugin.java) con la ruta en grupo.

   · Es opcional y viene apagada: se activa desde la pantalla principal («Ver al grupo sin cobertura»).
   · Solo funciona en la app de Android, con una ruta en grupo en marcha. El resto del tiempo no emite ni escucha nada.
   · Con internet todo sigue yendo por el servidor, como siempre. La malla solo rellena lo que el servidor no trae:
     la posición y los avisos de quien no tiene cobertura (o de todos, si el que no la tiene soy yo).
   · Avisos en pantalla (pequeños, fijos y sin sonido): a mí, si me quedo sin enlace con el grupo; a los administradores,
     si alguien deja de verse. Al resto no les sale nada. */
(function () {
  'use strict';
  var A = window.RGApp, Cl = window.RGCloud, MC = window.RGMeshCore;
  if (!A || !Cl || !MC) return;
  var C = window.Capacitor, native = !!(C && C.isNativePlatform && C.isNativePlatform()), P = native ? (C.Plugins || {}) : {};
  var RM = native && P.RideMesh ? P.RideMesh : (window.RGMeshFake || null);   // RGMeshFake: solo para las pruebas en el navegador
  var esc = Cl.esc, $ = function (s, r) { return (r || document).querySelector(s); }, noop = function () {};
  var LOST_ME = 30000, LOST_OTHER = 60000;   // sin enlace 30 s → me aviso a mí; alguien sin posición nueva 60 s → se avisa al administrador
  var M = { on: false, run: false, starting: false, k: null, id: null, ride: null, T: null, roster: {}, rosterKey: '', lastRx: 0, netAt: 0, since: 0, lastOwn: 0, lastPush: 0, ack: null, st: null, far: false, pillKey: '' };
  try { M.on = localStorage.getItem('rg.mesh') === '1'; } catch (e) {}

  function GR() { return window.RGGroup ? RGGroup.state : null; }
  function me() { var u = Cl.user(); return u ? u.id : null; }
  function nowMs() { var G = GR(); return Date.now() + (G ? G.skew || 0 : 0); }
  function riding() { var G = GR(); return !!(G && G.s && A.isRec() && !A.isDemo() && me()); }
  // La clave de la malla: la salida de la comunidad si la hay, o el código del grupo. Así coinciden quien entró con internet y quien no.
  function secret(s) { return s.eventId ? 'e:' + s.eventId : s.code ? 'c:' + String(s.code).toUpperCase() : 'r:' + s.id; }
  function slot0(x) { return x.btSlot != null ? x.btSlot : MC.slot(M.k, x.user_id)[0]; }
  function ago(ms) { var s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? 'hace ' + s + ' s' : 'hace ' + Math.floor(s / 60) + ' min'; }

  /* ---------- arrancar y parar ---------- */
  function sync() {
    paintEntry();
    var want = !!(RM && M.on && riding());
    if (want && !M.run && !M.starting) start();
    else if (!want && (M.run || M.starting)) stop();
    pill();
  }
  function start() {
    var G = GR(); if (!G || !G.s) return;
    M.starting = true; M.ride = secret(G.s); M.k = MC.keys(M.ride); M.id = MC.hex(MC.slot(M.k, me())); M.T = new MC.Table();
    var nm = MC.unpack(M.k, MC.packName(M.k, MC.slot(M.k, me()), (Cl.profileName && Cl.profileName()) || 'Motero'), 0); if (nm) M.T.name(nm); M.roster = {}; M.rosterKey = ''; M.since = Date.now(); M.lastRx = 0; M.ack = null;
    RM.status().then(function (st) {
      M.st = st;
      if (!riding() || !M.on) { M.starting = false; return; }
      if (!st.granted || !st.enabled) { M.starting = false; pill(); return; }   // falta el permiso o está apagado: lo dice la pastilla
      return RM.start({ tag: MC.b64(M.k.tag) }).then(function (r) { M.starting = false; M.st = r; M.run = !!(r && r.started); M.since = Date.now(); own(true); pill(); });
    }).catch(function () { M.starting = false; });
  }
  function stop() {
    M.run = false; M.starting = false; M.T = null; M.k = null; M.ride = null; M.ack = null;
    if (RM) RM.stop().catch(noop);
  }
  if (RM) {
    RM.addListener('packets', function (e) { heard(e && e.list || []); });
    RM.addListener('state', function (st) { M.st = st; if (st && !st.enabled) M.run = false; if (st && st.enabled && M.on && riding() && !M.starting) start(); pill(); });   // apagado: deja de emitir; encendido: se vuelve a arrancar
  }

  /* ---------- mi ficha y lo que emito ---------- */
  function own(force) {
    if (!M.run || !M.T) return;
    var G = GR(), fix = A.lastFix && A.lastFix(), t = Date.now();
    if (!G || !G.s || !fix || (!force && t - M.lastOwn < 2000) || t - M.lastOwn < 1000) return;
    M.lastOwn = t;
    var ts = Math.floor(nowMs() / 1000), kind = G.s.myAlert || null;
    var rec = { slot: MC.slot(M.k, me()), ts: ts, lat: fix.lat, lon: fix.lon, v: fix.v == null ? null : fix.v * 3.6, kind: kind, alertAt: kind ? Math.floor((G.s.myAlertAt || nowMs()) / 1000) : null,
      rec: true, net: t - M.netAt < 40000, admin: !!(window.RGGroup && RGGroup.isAdmin()), ack: M.ack };
    var mine = MC.unpack(M.k, MC.pack(M.k, rec), ts); if (mine) M.T.merge(mine);
    push(true);
  }
  function push(force) {
    if (!M.run || !M.T) return; var t = Date.now(); if (!force && t - M.lastPush < 1000) return; M.lastPush = t;
    var out = M.T.out(M.id, Math.floor(nowMs() / 1000)).slice(0, 40).map(function (r) { return MC.b64(r.raw); });
    RM.set({ records: out }).catch(noop);
  }

  /* ---------- lo que oigo ---------- */
  function heard(list) {
    if (!M.run || !M.T) return;
    var now = Math.floor(nowMs() / 1000), fresh = false;
    list.forEach(function (x) {
      var r = MC.unpack(M.k, MC.unb64(x.d), now); if (!r || r.id === M.id) return;
      M.lastRx = Date.now(); if (x.far) M.far = true;
      if (r.isName ? M.T.name(r) : M.T.merge(r)) fresh = true;
    });
    if (!fresh) { pill(); return; }
    push(false);                         // lo nuevo se reenvía: así salta de moto en moto
    if (overlay() && window.RGGroup && RGGroup.refresh) RGGroup.refresh();
    pill();
  }
  function roster(G) {
    var key = M.ride + ':' + G.rows.length; if (key === M.rosterKey) return;
    M.rosterKey = key; M.roster = {};
    G.rows.forEach(function (x) { if (x.btSlot == null) M.roster[MC.hex(MC.slot(M.k, x.user_id))] = x.user_id; });
  }
  /* Vuelca la malla sobre la lista del grupo. Solo pisa lo que es más nuevo que lo que trajo el servidor.
     Devuelve true si ha cambiado algo. La llama rg-group.js tras cada lectura y esta misma hoja al oír fichas. */
  function overlay() {
    var G = GR(); if (!M.run || !M.T || !G || !G.s || secret(G.s) !== M.ride) return false;
    roster(G);
    var by = {}, changed = false, uid = me(), t = M.T.rows;
    G.rows.forEach(function (x) { by[x.user_id] = x; });
    Object.keys(t).forEach(function (id) {
      var r = t[id], who = M.roster[id], x = who && by[who]; if (id === M.id || who === uid) return;
      if (!x) {
        // No está en la lista que dio el servidor (o no hay lista: grupo montado sin internet). Se le pinta con el nombre que emite su móvil.
        var nmr = M.T.names[id], bid = 'bt:' + id; x = by[bid];
        if (!x) { x = { user_id: bid, name: (nmr && nmr.name) || 'Motero', lat: null, lon: null, at: 0, admin: r.admin, alert: null, alert_at: null, alert_to: null, seen: false, seen_by: null, btSlot: parseInt(id.slice(0, 2), 16), bt: true }; G.rows.push(x); by[bid] = x; changed = true; }
        else if (nmr && nmr.name && x.name !== nmr.name) { x.name = nmr.name; changed = true; }
      }
      var ms = r.ts * 1000;
      if (ms <= (x.at || 0) && !x.bt) return;                // el servidor sabe algo más nuevo de esta persona
      if (ms > (x.at || 0)) { x.lat = r.lat; x.lon = r.lon; x.at = ms; if (r.v != null) x.speed = r.v / 3.6; x.bt = true; changed = true; }
      if (r.kind && !(x.alert && !x.btAlert)) {              // aviso que solo ha llegado por Bluetooth
        var at = r.alertAt * 1000;
        if (x.alert !== r.kind || x.alert_at !== at) { x.alert = r.kind; x.alert_at = at; x.alert_lat = r.lat; x.alert_lon = r.lon; x.alert_to = null; x.seen = false; x.seen_by = null; x.btAlert = true; changed = true; }
      } else if (!r.kind && x.btAlert) { x.alert = null; x.alert_at = null; x.btAlert = false; x.seen = false; changed = true; }
    });
    // «me encargo»: un administrador lleva en su ficha el primer byte del hueco de la persona a la que atiende
    Object.keys(t).forEach(function (id) {
      var r = t[id]; if (r.ack == null || !r.admin) return; var adminId = M.roster[id]; if (!adminId) return;
      G.rows.forEach(function (x) {
        if (!x.alert || x.seen) return;
        if (slot0(x) !== r.ack) return;
        if (x.user_id === uid ? !!G.s.myAlert : !!x.btAlert) { x.seen = true; x.seen_by = adminId; changed = true; }
      });
      var mine = by[uid];                                   // mi propio aviso, si el servidor aún no lo conoce
      if (mine && G.s.myAlert && !mine.alert && MC.slot(M.k, uid)[0] === r.ack) { mine.alert = G.s.myAlert; mine.seen = true; mine.seen_by = adminId; changed = true; }
    });
    // si la persona a la que atendía ya no tiene aviso, dejo de decir «me encargo»
    if (M.ack != null && !G.rows.some(function (x) { return x.alert && slot0(x) === M.ack; })) M.ack = null;
    return changed;
  }

  /* ---------- pastilla: pequeña, fija y sin sonido ---------- */
  function lostList() {
    var G = GR(); if (!G || !G.s) return []; var uid = me(), now = nowMs();
    return G.rows.filter(function (x) { return x.user_id !== uid && x.lat != null && x.at && now - x.at > LOST_OTHER; }).sort(function (a, b) { return a.at - b.at; });
  }
  function pillState() {
    var G = GR(); if (!RM || !M.on || !G || !G.s) return null;
    var rec = riding(), uid = me(), others = G.rows.filter(function (x) { return x.user_id !== uid && x.lat != null; }).length;
    if (rec && M.st && !M.run && !M.starting) {
      if (!M.st.granted) return { k: 'perm', t: 'Falta un permiso', s: 'Para ver al grupo sin cobertura · toca para darlo', act: 'perm' };
      if (!M.st.enabled) return { k: 'off', t: 'Bluetooth apagado', s: 'Sin él no verás al grupo sin cobertura · toca para encenderlo', act: 'bt' };
    }
    if (rec && M.run && others) {
      var last = Math.max(M.netAt, M.lastRx, M.since), gap = Date.now() - last;
      if (gap > LOST_ME) return { k: 'me:' + Math.floor(gap / 60000), t: 'Sin conexión con el grupo', s: ago(gap) + ' · te verán al acercarte o al volver la cobertura' };
    }
    if (window.RGGroup && RGGroup.isAdmin()) {
      var lost = lostList();
      if (lost.length === 1) return { k: 'l1:' + lost[0].user_id + ':' + Math.floor((nowMs() - lost[0].at) / 60000), t: (lost[0].name || 'Alguien') + ' ha dejado de verse', s: ago(nowMs() - lost[0].at) + ' · toca para ver dónde', act: 'lost' };
      if (lost.length > 1) return { k: 'ln:' + lost.length + ':' + Math.floor((nowMs() - lost[0].at) / 60000), t: lost.length + ' personas han dejado de verse', s: 'La primera, ' + ago(nowMs() - lost[0].at) + ' · toca para ver quiénes', act: 'lost' };
    }
    return null;
  }
  function pill() {
    var st = pillState(), el = $('#asMeshPill'), key = st ? st.k + '|' + st.s : '';
    if (!st) { if (el) el.remove(); M.pillKey = ''; return; }
    if (!el) {
      var host = $('#asRideBtns'); if (!host) return;
      el = document.createElement('button'); el.type = 'button'; el.id = 'asMeshPill'; el.className = 'as-mesh-pill'; el.addEventListener('click', tapPill);
      host.parentNode.insertBefore(el, $('#asStopPill') || host);
    }
    if (key === M.pillKey) return; M.pillKey = key;
    el.dataset.act = st.act || '';
    el.innerHTML = '<svg><use href="#i-warn"/></svg><span><b' + (st.act === 'lost' ? ' data-raw' : '') + '>' + esc(st.t) + '</b><small' + (st.act === 'bt' || st.act === 'perm' ? '' : ' data-raw') + '>' + esc(st.s) + '</small></span>';
  }
  function tapPill() {
    var act = this.dataset.act;
    if (act === 'bt' && RM) RM.enable().then(function (st) { M.st = st; sync(); }, noop);
    else if (act === 'perm' && RM) RM.request().then(function (st) { M.st = st; sync(); }, noop);
    else if (act === 'lost') openLost();
  }
  function openLost() {
    var lost = lostList(), now = nowMs();
    var s = Cl.sheet('<div class="head"><h1>Han dejado de verse</h1><button class="btn small icon" id="mlX" type="button" title="Cerrar"><svg><use href="#i-close"/></svg></button></div>' +
      '<p class="muted rg-small" style="text-align:left;margin:0 0 6px">No llega su posición ni por internet ni por Bluetooth. En el mapa se quedan donde se les vio por última vez.</p>' +
      '<div class="as-rows">' + (lost.length ? lost.map(function (x) {
        return '<button class="as-row" type="button" data-u="' + esc(x.user_id) + '"><span><b data-raw>' + esc(x.name || 'Motero') + '</b><small>Última posición ' + ago(now - x.at) + '</small></span><svg><use href="#i-eye"/></svg></button>';
      }).join('') : '<p class="muted">Ya se ve a todo el mundo.</p>') + '</div>');
    if (!s) return;
    $('#mlX', s).addEventListener('click', Cl.closeSheet);
    Array.prototype.forEach.call(s.querySelectorAll('[data-u]'), function (b) {
      b.addEventListener('click', function () { var x = lost.filter(function (q) { return q.user_id === b.dataset.u; })[0]; Cl.closeSheet(); if (!x) return; A.showView('map'); var m = A.map(); if (m) m.flyTo({ center: [x.lon, x.lat], zoom: 14 }); });
    });
  }
  setInterval(function () { if (M.on) { if (M.run) { own(false); if (overlay() && window.RGGroup && RGGroup.refresh) RGGroup.refresh(); } pill(); } }, 5000);

  /* ---------- pantalla principal: activarlo o quitarlo ---------- */
  function paintEntry() {
    var b = $('#btnMesh'); if (!b) return;
    b.hidden = !RM; if (!RM) return;
    b.textContent = M.on ? 'Sin cobertura: activado' : 'Grupo sin cobertura';
  }
  function setOn(v) { M.on = !!v; try { localStorage.setItem('rg.mesh', M.on ? '1' : '0'); } catch (e) {} sync(); }
  function open() {
    if (!RM) return;
    var s = Cl.sheet('<div class="head"><h1>Grupo sin cobertura</h1><button class="btn small icon" id="msX" type="button" title="Cerrar"><svg><use href="#i-close"/></svg></button></div>' +
      '<p style="text-align:left;margin:0 0 10px">Cuando no hay internet, los móviles del grupo se pasan la posición y los avisos por Bluetooth, de moto en moto. Así sigues viendo a los demás en los tramos sin cobertura.</p>' +
      '<label class="as-row as-switch-row"><span><b>Activar en mis rutas en grupo</b><small>Solo funciona con la ruta en marcha; el resto del tiempo no usa el Bluetooth</small></span><span class="switch"><input type="checkbox" id="msOn"' + (M.on ? ' checked' : '') + '><span></span></span></label>' +
      '<p class="muted rg-small" style="text-align:left;margin:8px 0 0">Al activarlo, Android te pedirá permiso para «Dispositivos cercanos» y, si lo tienes apagado, encender el Bluetooth. Se usa solo para esto. Si no vas a usarlo, déjalo apagado: la app funciona igual sin él.</p>' +
      '<div class="as-rows" style="margin-top:12px">' +
        '<div class="as-row"><span><b>Alcance</b><small>De una moto a la siguiente. Cada móvil reenvía a los demás, así que el grupo se ve entero mientras vayáis más o menos juntos. Llega más lejos con el móvil en el soporte que en el bolsillo.</small></span></div>' +
        '<div class="as-row"><span><b>Quién aparece</b><small>Solo quien también lo tenga activado. Función en pruebas: gasta algo más de batería.</small></span></div>' +
        '<div class="as-row"><span><b>Si te quedas fuera de alcance</b><small>Te sale un aviso pequeño en el mapa. Al organizador le sale quién ha dejado de verse.</small></span></div>' +
        '<div class="as-row" id="msInfo" hidden><span><b>Este móvil</b><small id="msInfoT"></small></span></div>' +
      '</div>');
    if (!s) return;
    $('#msX', s).addEventListener('click', Cl.closeSheet);
    var info = function (st) { M.st = st; var el = $('#msInfo', s); if (!el || !st) return; el.hidden = false; $('#msInfoT', s).textContent = !st.supported ? 'No tiene el Bluetooth que hace falta.' : (st.coded ? 'Tiene Bluetooth de largo alcance.' : 'Tiene Bluetooth normal (sin largo alcance).') + (st.enabled ? '' : ' Ahora mismo está apagado.'); };
    RM.status().then(info, noop);
    var box = $('#msOn', s);
    box.addEventListener('change', function () {
      if (!box.checked) { setOn(false); return; }
      box.disabled = true;
      RM.request().then(function (st) {
        info(st);
        if (!st.supported) { box.checked = false; A.toast('Este móvil no tiene el Bluetooth que hace falta.', 'warn'); return st; }
        if (!st.granted) { box.checked = false; A.toast('Sin el permiso de «Dispositivos cercanos» no puede funcionar.', 'warn'); return st; }
        setOn(true);
        return st.enabled ? st : RM.enable().then(function (s2) { info(s2); if (!s2.enabled) A.toast('Queda activado. Acuérdate de encender el Bluetooth al salir en grupo.', 'warn'); sync(); return s2; });
      }).catch(function () { box.checked = false; }).then(function () { box.disabled = false; });
    });
  }
  var eb = $('#btnMesh'); if (eb) eb.addEventListener('click', open);

  window.RGMesh = {
    available: !!RM, sync: sync, open: open, overlay: overlay,
    net: function () { M.netAt = Date.now(); },
    fix: function () { own(false); },
    kick: function () { own(true); },
    ack: function (userId) { var G = GR(), x = userId && G ? G.rows.filter(function (q) { return q.user_id === userId; })[0] : null; M.ack = userId && M.k ? (x ? slot0(x) : MC.slot(M.k, userId)[0]) : null; own(true); },
    // Para los grupos sin internet: deja el Bluetooth listo (permiso y encendido) y la opción activada. Devuelve si se puede usar.
    ensure: function () {
      if (!RM) return Promise.resolve(false);
      return RM.request().then(function (st) {
        M.st = st; if (!st.supported || !st.granted) return false;
        return (st.enabled ? Promise.resolve(st) : RM.enable()).then(function (s2) { M.st = s2; if (!s2.enabled) return false; if (!M.on) setOn(true); return true; });
      }, function () { return false; });
    },
    linked: function () { return M.run && Date.now() - M.lastRx < 20000; },
    state: M
  };
  sync();
})();
