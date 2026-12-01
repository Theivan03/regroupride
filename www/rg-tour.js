/* ReGroupRide · recorrido de bienvenida: viñetas que van señalando cada parte de la app. Once pasos sobre la navegación de cuatro pestañas. Se puede saltar y repetir desde Yo › Ayuda. */
(function () {
  'use strict';
  var A = window.RGApp, Cl = window.RGCloud; if (!A) return;
  var $ = function (s) { return document.querySelector(s); };
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} return null; }
  var STEPS = [
    { s: '', v: 'map', t: "Bienvenido a ReGroupRide", x: "Es una app para rodar en moto: graba tus rutas, te guía, y si vais varios os veis en el mapa y os avisáis sin tocar el teléfono. Te enseño lo principal en dos minutos. Puedes repetir este recorrido cuando quieras en Yo › Ayuda › «Cómo funciona»." },
    { s: '#btnRide', v: 'map', t: "Iniciar ruta", x: "Empieza a grabar: recorrido, kilómetros, velocidad e inclinación en cada curva. Sigue grabando con la pantalla apagada o el móvil en el bolsillo. Con «Parada» marcas un desayuno, una comida o un mirador: el reloj se detiene y sigue solo al volver a rodar. Al pulsar «Parar», la ruta se guarda en Rutas › Hechas. Debajo tienes «Solo medir», para un recado que no quieres guardar." },
    { s: '#asWho', v: 'map', t: "¿Con quién vas?", x: "<b>Solo:</b> si frenas de golpe y no vuelves a moverte, la app te pregunta si estás bien y, si no contestas, avisa a tus contactos de emergencia con tu posición.<br><b>En grupo:</b> creas un grupo y pasas el código o el QR, o te unes al de otro. Cuando el administrador inicia la ruta, les arranca a todos." },
    { s: '', v: 'map', t: "Rodando en grupo", x: "Ves a cada compañero en el mapa con su foto; tocándolo sabes a qué distancia va y puedes llamarle. Con «Avisar» mandas un SOS, una avería o que necesitas gasolina: le salta al administrador más cercano. Si te quedas parado siendo el último, la app te pregunta si estás bien. Y con el móvil bloqueado tienes tres botones grandes para avisar sin desbloquear." },
    { s: '#btnNear', v: 'map', t: "Cerca", x: "Lo que tienes alrededor: gasolineras con su precio, peligros y radares que han avisado otros moteros, sitios moteros y fotógrafos. Con una ruta cargada te dice qué gasolinera te pilla mejor de camino; si pulsas «Ir» en marcha, te lleva hasta ella y después te devuelve a la ruta." },
    { s: '#btnBell', v: 'map', t: "Avisos", x: "La campana reúne lo que te llega: una salida nueva en tu comunidad, que te han aceptado en un grupo, una respuesta a una sugerencia tuya… El número indica cuántos tienes sin leer." },
    { s: '.tab[data-view=rides]', v: 'map', t: "Rutas", x: "Todo lo que tiene que ver con rutas: las que has hecho, las que planeas y las de otros moteros." },
    { s: '#ruTabs', v: 'rides', t: "Hechas, planeadas y de otros", x: "<b>Hechas:</b> cada ruta grabada con su mapa, cifras e inclinación; puedes compartirla como imagen para una historia.<br><b>Planeadas:</b> dibuja una en el mapa, deja que la app te genere una vuelta o importa un GPX. Con una planeada cargada, la app te guía con indicaciones y voz.<br><b>De otros:</b> rutas publicadas para copiar. Deslizando una ruta hacia la izquierda se borra." },
    { s: '.tab[data-view=club]', v: 'rides', t: "Comunidad", x: "Tu club o tu grupo de amigos: sus salidas, sus chats y su información. Tocando el nombre de arriba cambias de comunidad, buscas otra o creas la tuya." },
    { s: '#rgTourDemo .as-ev', v: 'club', demo: 'events', t: "Una salida", x: "Tócala para verla entera: el plan, el chat, las fotos y quién va. Con «Apuntarme» dices que vas y con qué moto. El día de la salida, el organizador marca quién ha llegado y, cuando la inicia, la ruta os arranca a todos a la vez." },
    { s: '#rgTourDemo [data-t=chats]', v: 'club', demo: 'chats', t: "Chats", x: "Los avisos de los administradores, los chats de tus salidas y los grupos de la comunidad, en un solo sitio. Puedes silenciar el que no te interese." },
    { s: '.tab[data-view=profile]', v: 'club', t: "Yo", x: "Tu perfil y cinco accesos: tu moto, tus estadísticas, la seguridad, los ajustes y la ayuda." },
    { s: '#yoNav [data-go=garage]', v: 'profile', t: "Mi moto", x: "El odómetro, el taller, los papeles con sus vencimientos y los gastos por meses. La app te avisa cuando toca una revisión o caduca la ITV o el seguro. La moto que guardes aquí se usa sola al apuntarte a una salida." },
    { s: '#yoNav [data-go=stats]', v: 'profile', t: "Estadísticas y logros", x: "Tus kilómetros, horas, inclinación máxima y medias, con metas que te pones tú y logros que se van desbloqueando al rodar." },
    { s: '#yoNav [data-go=security]', v: 'profile', t: "Seguridad", x: "Tus contactos de emergencia, el enlace para que tu familia vea por dónde vas en directo y la zona de privacidad, que esconde tu casa en las rutas que publicas." },
    { s: '#yoNav [data-go=settings]', v: 'profile', t: "Ajustes", x: "Idioma, kilómetros o millas, tema claro u oscuro, la voz de las indicaciones y los permisos. En «Cuenta» está tu teléfono para las rutas, las personas que has ocultado y la opción de eliminar la cuenta." },
    { s: '#yoNav [data-go=help]', v: 'profile', t: "Ayuda", x: "Aquí puedes volver a ver este recorrido en «Cómo funciona», proponer una mejora (los demás pueden votarla) o avisar de un fallo, y saber quién hace la app: no es una multinacional, es un motero como tú.", end: true }
  ];
  function demo(kind) {
    var host = $('#view-club'), d = $('#rgTourDemo');
    if (!kind) { if (d) d.remove(); return; }
    if (!host) return;
    if (!d) { d = document.createElement('div'); d.id = 'rgTourDemo'; d.className = 'rg-tour-demo'; d.setAttribute('aria-hidden', 'true'); host.appendChild(d); }
    var body = $('#clubBody'), top = body ? body.offsetTop : 0; d.style.top = top + 'px';
    var day = new Date(Date.now() + 3 * 864e5), mon = day.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '');
    var tabs = '<div class="as-tabs">' + [['events', 'Salidas'], ['chats', 'Chats'], ['info', 'Info']].map(function (t) { return '<button type="button" tabindex="-1" data-t="' + t[0] + '" aria-pressed="' + (t[0] === kind) + '">' + t[1] + '</button>'; }).join('') + '</div>';
    var ic = function (n) { return '<svg><use href="#i-' + n + '"/></svg>'; };
    var row = function (icon, t, sub, ink) { return '<div class="as-row"><span class="as-ico' + (ink ? ' ink' : '') + '">' + ic(icon) + '</span><span><b>' + t + '</b><small>' + sub + '</small></span>' + ic('chev') + '</div>'; };
    d.innerHTML = tabs + '<div class="as-col"><span class="rg-tour-tag">Ejemplo</span>' + (kind === 'chats'
      ? '<div class="as-rows">' + row('bell', 'Avisos', 'Lo que publican los administradores', true) + '</div><span class="label">De tus salidas</span><div class="as-rows">' + row('chat', 'Vuelta por la sierra', 'El chat de esa salida') + '</div><span class="label">Grupos</span><div class="as-rows">' + row('people', 'Quedadas entre semana', 'Marta: ¿alguien sale el jueves?') + '</div>'
      : '<span class="label">Próximas</span><div class="as-ev"><div class="as-ev-main"><span class="as-date"><b>' + day.getDate() + '</b><small>' + mon + '</small></span><span class="as-ev-t"><b>Vuelta por la sierra</b><small>09:00 · Gasolinera de la entrada</small><small>8 de 20 plazas · 140 km</small></span></div><div class="btn">Apuntarme</div></div>') + '</div>';
  }
  var el = null, i = 0, running = false;
  function stop(done) { running = false; demo(null); document.body.classList.remove('rg-touring'); if (el) { el.classList.add('out'); var e = el; el = null; setTimeout(function () { e.remove(); }, 260); } window.removeEventListener('resize', place); if (done !== false) mark(); if (A.showView) A.showView('map'); }
  function place() {
    if (!el) return;
    var st = STEPS[i], hole = el.querySelector('.rg-tour-hole'), bub = el.querySelector('.rg-tour-bub'), t = st.s ? st.s.split(', ').map($).filter(function (n) { return n && n.getBoundingClientRect().width; })[0] : null, r = t ? t.getBoundingClientRect() : null;
    var W = window.innerWidth, H = window.innerHeight;
    if (r && r.width && r.height) {
      var p = 6, rad = parseFloat(getComputedStyle(t).borderTopLeftRadius) || 0; hole.style.cssText = 'left:' + Math.round(r.left - p) + 'px;top:' + Math.round(r.top - p) + 'px;width:' + Math.round(r.width + 2 * p) + 'px;height:' + Math.round(r.height + 2 * p) + 'px;opacity:1;border-radius:' + Math.min(rad + p, (r.height + 2 * p) / 2) + 'px';
      var bw = Math.min(330, W - 24), bx = Math.min(W - bw - 12, Math.max(12, r.left + r.width / 2 - bw / 2));
      bub.style.width = bw + 'px'; bub.style.left = bx + 'px';
      var below = r.top + r.height / 2 < H / 2, bh = bub.offsetHeight;
      bub.style.top = (below ? Math.min(H - bh - 12, r.bottom + 22) : Math.max(12, r.top - bh - 22)) + 'px';
      bub.dataset.arrow = below ? 'up' : 'down';
      bub.style.setProperty('--ax', Math.min(bw - 28, Math.max(28, r.left + r.width / 2 - bx)) + 'px');
    } else {
      hole.style.cssText = 'left:' + W / 2 + 'px;top:' + H / 2 + 'px;width:0;height:0;opacity:1';
      var w2 = Math.min(340, W - 24); bub.style.width = w2 + 'px'; bub.style.left = (W - w2) / 2 + 'px'; bub.style.top = Math.max(12, (H - bub.offsetHeight) / 2) + 'px'; bub.dataset.arrow = 'none';
    }
  }
  function show() {
    var st = STEPS[i]; if (st.v && A.showView) A.showView(st.v);
    demo(st.demo || null);
    var bub = el.querySelector('.rg-tour-bub');
    bub.classList.remove('in');
    bub.innerHTML = '<span class="rg-tour-n">' + (i + 1) + ' de ' + STEPS.length + '</span><b>' + st.t + '</b><p>' + st.x + '</p>' +
      '<div class="rg-tour-act">' + (st.end ? '' : '<button class="link" data-a="skip" type="button">Saltar</button>') + '<button class="btn small primary" data-a="next" type="button">' + (st.end ? 'Terminar' : (i === 0 ? 'Empezar' : 'Siguiente')) + '</button></div>';
    var at = i;
    setTimeout(function () { place(); void bub.offsetWidth; bub.classList.add('in'); }, 80);
    [420, 700, 1100].forEach(function (ms) { setTimeout(function () { if (running && i === at) place(); }, ms); });      // la pantalla entra con movimiento: se remide al acabar
  }
  function start() {
    if (running) return; running = true; i = 0; hold(false); document.body.classList.add('rg-touring');
    el = document.createElement('div'); el.className = 'rg-tour'; el.innerHTML = '<div class="rg-tour-hole"></div><div class="rg-tour-bub"></div>';
    document.body.appendChild(el);
    el.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-a]'); if (!b) return;
      if (b.dataset.a === 'skip') { stop(); return; }
      if (b.dataset.a === 'prev') i = Math.max(0, i - 1); else if (i >= STEPS.length - 1) { stop(); return; } else i++;
      show();
    });
    window.addEventListener('resize', place);
    show();
  }
  // Una sola vez por CUENTA, la primera vez que entra: queda apuntado en la cuenta (vale en cualquier móvil y tras cerrar sesión).
  // Para volver a verlo está Ayuda › «Cómo funciona». Las cuentas anteriores a este cambio se dan por vistas.
  var CUT = Date.parse('2026-11-26T00:00:00Z');
  function seen(u) {
    if (!u) return true;
    var md = u.user_metadata || {};
    return md.tour === true || store('rg.tour.' + u.id) === '1' || (Date.parse(u.created_at || '') || 0) < CUT;
  }
  function mark() {
    var u = Cl && Cl.user && Cl.user(); if (!u) return;
    store('rg.tour.' + u.id, '1');
    if (!(u.user_metadata && u.user_metadata.tour === true) && Cl.sb) { try { Cl.sb.auth.updateUser({ data: { tour: true } }).then(function () {}, function () {}); } catch (e) {} }
  }
  var calm = 0, auto = !navigator.webdriver || store('rg.test.tour') === '1', timer = null;
  // Entre que entra por primera vez y aparece el recorrido no se deja tocar la app (los permisos y las hojas, sí): así no se
  // empieza a hacer nada a medias. Por si algo fallara, el bloqueo se quita solo a los 20 s.
  var holdT = 0;
  function hold(on) { clearTimeout(holdT); document.body.classList.toggle('rg-tourwait', !!on); if (on) holdT = setTimeout(function () { hold(false); }, 20000); }
  function watch() {
    clearInterval(timer); calm = 0;
    if (!auto) return;
    var u0 = Cl && Cl.user && Cl.user(); hold(!!(u0 && !seen(u0)));
    timer = setInterval(function () {
      var u = Cl && Cl.user && Cl.user();
      if (!u) { calm = 0; hold(false); return; }
      if (seen(u)) { clearInterval(timer); hold(false); return; }
      var sh = $('#rgSheet'), ok = sh && sh.hidden && !(Cl.pageOpen && Cl.pageOpen()) && !(A.isRec && A.isRec()) && document.visibilityState !== 'hidden' && !$('.rg-crop');
      calm = ok ? calm + 1 : 0;
      if (calm >= 2) { clearInterval(timer); mark(); start(); }       // se apunta al empezar: si lo cierran a medias, no vuelve a salir
    }, 400);
  }
  if (Cl && Cl.onChange) Cl.onChange(function () { watch(); }); else watch();
  window.RGTour = { start: function () { if (Cl && Cl.closeSheet) Cl.closeSheet(); start(); }, watch: function () { auto = true; watch(); } };
})();
