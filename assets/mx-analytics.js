(function () {
  var ID = 'G-XK14EV5SLE';

  // Local and preview hosts stay out of the numbers; ?mxa=1 turns it on to test.
  var prod = /(^|\.)mexusseller\.com$/.test(location.hostname);
  if (!prod && !/[?&]mxa=1(&|$)/.test(location.search)) return;

  // Booking, study and confirmation links carry a private token in the address, and
  // the Google tag reports the address on its own. Those pages are not measured.
  if (/^\/(agenda\/(m|cita|invitacion|mover)|estudio|confirmar-hub-rd)\/[^/]+/.test(location.pathname)) return;
  var path = location.pathname.replace(/\/$/, '') || '/';

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = window.gtag || gtag;
  gtag('js', new Date());
  gtag('config', ID);

  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
  document.head.appendChild(s);

  function evento(nombre, datos) { window.gtag('event', nombre, datos || {}); }

  // Leads are counted when the server accepts them, not on the button click.
  var ENVIOS = [
    [/^\/api\/lead$/, 'generate_lead', 'chat_kai'],
    [/^\/hub\/api\/lead$/, 'generate_lead', 'hub'],
    [/^\/api\/cv$/, 'cv_enviado', 'trabaja'],
    [/^\/estudio\/api\/respuesta$/, 'estudio_enviado', 'estudio'],
    [/^\/agenda\/api\/agendar$/, path === '/agenda' ? 'generate_lead' : 'sesion_agendada', 'agenda'],
  ];
  var original = window.fetch;
  if (original) {
    window.fetch = function (recurso, opciones) {
      var promesa = original.apply(this, arguments);
      try {
        var metodo = String((opciones && opciones.method) || 'GET').toUpperCase();
        var ruta = new URL(typeof recurso === 'string' ? recurso : recurso.url, location.href).pathname;
        var regla = metodo === 'POST' && ENVIOS.filter(function (e) { return e[0].test(ruta); })[0];
        if (regla) {
          promesa.then(function (r) {
            if (!r.ok) return;
            r.clone().json().catch(function () { return {}; }).then(function (j) {
              if (j && j.ok === false) return;
              evento(regla[1], { origen: regla[2] });
            });
          }).catch(function () {});
        }
      } catch (e) { /* measuring must never break a form */ }
      return promesa;
    };
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href], [data-kai]');
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (/wa\.me\/|api\.whatsapp\.com/.test(href)) evento('whatsapp_click');
    else if (/^mailto:/.test(href)) evento('correo_click');
    else if (/^\/agenda(\/?$|\?)/.test(href)) evento('agenda_click');
    else if (a.hasAttribute('data-kai')) evento('chat_abierto');
  }, true);
})();
