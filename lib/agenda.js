'use strict';
// Own booking page (/agenda): free slots, lead bookings, weekly-session reschedules.
// Every event lives on one owner calendar, so nobody's personal account owns a client call.
// Accounts are never written here: owner and hosts come from AGENDA_DUENO / AGENDA_HOSTS.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const OFFSET = '-06:00'; // Mexico City dropped DST in 2022, so a fixed offset is exact
const ZONA = 'America/Mexico_City';
const MIN = 60000;
const MIN_TEXTO = 20; // shortest answer accepted for "about you" and "what do you want to solve"
const DEF = {
  abre: 9 * 60, cierra: 18 * 60, cierraViernes: 14 * 60 + 30, // Fridays end with the team's Prime Time at 14:30
  comida: [15 * 60, 16 * 60], dias: 22, // business days offered: about one month, to fill the month calendar
  avisoH: { lead: 12, extra: 12, libre: 12, reag: 2, cita: 2, inv: 12 },
  festivosAbiertos: [], // dates (YYYY-MM-DD) the team decides to work despite the holiday
};
const OPC = {
  amazon: ['Amazon México', 'Amazon Estados Unidos', 'Amazon Canadá', 'Todavía no vendo en Amazon'],
  canales: ['Mercado Libre', 'Tienda en línea propia', 'Walmart, Liverpool o Coppel en línea', 'TikTok Shop', 'Tiendas físicas o distribuidores', 'Ninguno por ahora'],
  ventas: ['Aún no vendo', 'Menos de MXN 100,000', 'MXN 100,000 a 500,000', 'MXN 500,000 a 2,000,000', 'Más de MXN 2,000,000'],
  mercado: ['Amazon México', 'Amazon Estados Unidos', 'Amazon Canadá', 'Varios mercados'],
};

const f2 = n => String(n).padStart(2, '0');
const hhmm = m => `${f2(m / 60 | 0)}:${f2(m % 60)}`;
const aMs = (fecha, m) => Date.parse(`${fecha}T00:00:00${OFFSET}`) + m * MIN;
const iso = ms => new Date(ms - 6 * 3600000).toISOString().slice(0, 19) + OFFSET;
const fechaMX = ms => new Date(ms - 6 * 3600000).toISOString().slice(0, 10);
const minMX = ms => { const d = new Date(ms - 6 * 3600000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const masDias = (fecha, n) => new Date(Date.parse(fecha + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const diaSem = fecha => new Date(fecha + 'T12:00:00Z').getUTCDay();
const choca = (lista, s, e) => (lista || []).some(([a, b]) => s < b && e > a);

// Easter Sunday (Gregorian, anonymous algorithm) as YYYY-MM-DD.
function pascua(y) {
  const a = y % 19, b = y / 100 | 0, c = y % 100, d = b / 4 | 0, e = b % 4, f = (b + 8) / 25 | 0, g = (b - f + 1) / 3 | 0;
  const h = (19 * a + b - d - g + 15) % 30, i = c / 4 | 0, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const mm = (a + 11 * h + 22 * l) / 451 | 0, mes = (h + l - 7 * mm + 114) / 31 | 0, dia = (h + l - 7 * mm + 114) % 31 + 1;
  return `${y}-${f2(mes)}-${f2(dia)}`;
}

// Mandatory rest days in Mexico (Ley Federal del Trabajo, art. 74), plus the days MEXUS also closes:
// Holy Thursday and Good Friday, Nov 2, Dec 12, Dec 24 and Dec 31.
function festivo(fecha) {
  const [y, m, n] = fecha.split('-').map(Number);
  const lunes = diaSem(fecha) === 1 ? Math.ceil(n / 7) : 0;
  const ley = (m === 1 && n === 1) || (m === 2 && lunes === 1) || (m === 3 && lunes === 3) || (m === 5 && n === 1) ||
    (m === 9 && n === 16) || (m === 11 && lunes === 3) || (m === 12 && n === 25) || (m === 10 && n === 1 && y % 6 === 2);
  const santa = [masDias(pascua(y), -3), masDias(pascua(y), -2)].includes(fecha);
  return ley || santa || (m === 11 && n === 2) || (m === 12 && (n === 12 || n === 24 || n === 31));
}

function habiles(desde, cuantos) {
  const out = [];
  for (let f = desde; out.length < cuantos; f = masDias(f, 1)) if (diaSem(f) % 6) out.push(f);
  return out;
}
function semanaDe(fecha, hoy) {
  const lunes = masDias(fecha, -((diaSem(fecha) + 6) % 7));
  return [0, 1, 2, 3, 4].map(i => masDias(lunes, i)).filter(f => f >= hoy);
}
// A recurring session moves within its own week, plus the following week when the series skips it
// (biweekly), so it never lands on or past the next session.
function ventanaMover(actual, hoy) {
  const fecha = fechaMX(actual.inicio), dias = semanaDe(fecha, hoy);
  const lunesSig = masDias(fecha, 7 - ((diaSem(fecha) + 6) % 7));
  const sig = actual.despues ? fechaMX(actual.despues) : '';
  return sig && sig >= masDias(lunesSig, 7) ? { dias: dias.concat(semanaDe(lunesSig, hoy)), dos: true } : { dias, dos: false };
}

// --- Google Calendar, acting as the owner account through an OAuth refresh token ---
function google(env, quien) {
  let tok = { v: '', exp: 0 };
  async function acceso() {
    if (Date.now() < tok.exp) return tok.v;
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({ client_id: env.AGENDA_GOOGLE_CLIENT_ID, client_secret: env.AGENDA_GOOGLE_CLIENT_SECRET, refresh_token: env.AGENDA_GOOGLE_REFRESH_TOKEN, grant_type: 'refresh_token' }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('google token ' + r.status + ' ' + (j.error || ''));
    tok = { v: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
    return tok.v;
  }
  async function api(method, ruta, cuerpo) {
    const r = await fetch('https://www.googleapis.com/calendar/v3' + ruta, {
      method, signal: AbortSignal.timeout(15000),
      headers: { authorization: 'Bearer ' + await acceso(), 'content-type': 'application/json' },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    if (r.status === 204) return {};
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error('google ' + r.status + ' ' + ((j.error && j.error.message) || '')); e.status = r.status; throw e; }
    return j;
  }
  const lado = x => x.dateTime ? Date.parse(x.dateTime) : aMs(x.date, 0);
  const forma = ev => !ev || ev.status === 'cancelled' ? null : {
    id: ev.id, uid: ev.iCalUID || ev.id, titulo: ev.summary || '', inicio: lado(ev.start), fin: lado(ev.end), meet: ev.hangoutLink || '',
    invitados: (ev.attendees || []).filter(a => !a.resource).map(a => String(a.email || '').toLowerCase()).filter(e => e && e !== quien.dueno),
    internos: (ev.attendees || []).map(a => String(a.email || '').toLowerCase())
      .filter(e => e.endsWith('@' + quien.dominio) && e !== quien.dueno),
  };
  const ev = id => '/calendars/primary/events/' + encodeURIComponent(id);
  // Google only emails guests when our own branded notices cannot be sent.
  const avisa = () => (quien.silencio() ? 'none' : 'all');
  const horas = (inicio, fin) => ({ start: { dateTime: iso(inicio), timeZone: ZONA }, end: { dateTime: iso(fin), timeZone: ZONA } });
  return {
    async ocupado(ids, desde, hasta) {
      const out = {};
      if (!ids.length) return out;
      const j = await api('POST', '/freeBusy', { timeMin: iso(desde), timeMax: iso(hasta), timeZone: ZONA, items: ids.map(id => ({ id })) });
      for (const id of ids) {
        const c = (j.calendars || {})[id] || { errors: [1] };
        // A calendar we cannot read counts as busy: never book over someone we cannot see.
        out[id] = c.errors ? [[desde, hasta]] : (c.busy || []).map(b => [Date.parse(b.start), Date.parse(b.end)]);
      }
      return out;
    },
    // The team closes hours by creating an event on the owner calendar whose title starts with "Bloqueo".
    async bloqueos(desde, hasta) {
      const q = new URLSearchParams({ q: 'Bloqueo', singleEvents: 'true', timeMin: iso(desde), timeMax: iso(hasta), maxResults: '250' });
      const j = await api('GET', '/calendars/primary/events?' + q);
      // Third field: a block that only closes the agenda to new meetings, so a weekly can still move into it.
      return (j.items || []).filter(e => e.status !== 'cancelled' && /^\s*bloqueo/i.test(e.summary || '')).map(e => [lado(e.start), lado(e.end), /juntas nuevas/i.test(e.summary || '')]);
    },
    async crear({ inicio, fin, titulo, descripcion, invitados }) {
      const j = await api('POST', '/calendars/primary/events?conferenceDataVersion=1&sendUpdates=' + avisa(), {
        summary: titulo, description: descripcion, ...horas(inicio, fin), attendees: invitados.map(email => ({ email })),
        conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
      });
      return forma(j);
    },
    // From the start of today, not now: a weekly that was missed this morning can still be moved to
    // later in the same week.
    // desde: look from the week of that date instead, so a link can point at a session weeks ahead
    // (a holiday) and still find it after it has been moved earlier in its own week.
    async proxima(serieId, desde) {
      const lunes = desde ? aMs(masDias(desde, -((diaSem(desde) + 6) % 7)), 0) : 0;
      const hoy = Math.max(aMs(fechaMX(Date.now()), 0), lunes);
      // Google lists moved instances after all the regular ones, so a small maxResults drops this
      // week's session once it has been moved. Ask for a whole date window and sort here instead.
      const q = new URLSearchParams({ timeMin: iso(hoy), timeMax: iso(hoy + 60 * 864e5), maxResults: '2500' });
      const j = await api('GET', ev(serieId) + '/instances?' + q);
      const [prox, sig] = (j.items || []).map(forma).filter(Boolean).sort((a, b) => a.inicio - b.inicio);
      // The next session bounds how far this one may move (a biweekly can use the empty week between).
      if (prox) return { ...prox, despues: sig ? sig.inicio : 0 };
      // Editing "this and following events" ends the series and continues it under a new id that
      // keeps the same base (<base>_R<date>), so a stored link would otherwise die on that edit.
      const base = String(serieId).split('_R')[0];
      const q2 = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', timeMin: iso(hoy), timeMax: iso(hoy + 15 * 864e5), maxResults: '2500' });
      const k = await api('GET', '/calendars/primary/events?' + q2);
      return (k.items || []).filter(e => String(e.recurringEventId || '').split('_R')[0] === base).map(forma).filter(Boolean)[0] || null;
    },
    async leer(id) { try { return forma(await api('GET', ev(id))); } catch (e) { if (e.status === 404 || e.status === 410) return null; throw e; } },
    async mover(id, inicio, fin) { return forma(await api('PATCH', ev(id) + '?sendUpdates=' + avisa(), horas(inicio, fin))); },
    async cancelar(id) { await api('DELETE', ev(id) + '?sendUpdates=' + avisa()); },
    // Client weekly series. Google sends its own invitation for these: there is no branded
    // notice for a whole series, and the client needs it in their calendar.
    async crearSerie({ inicio, fin, titulo, descripcion, invitados, regla }) {
      const j = await api('POST', '/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all', {
        summary: titulo, description: descripcion, ...horas(inicio, fin), recurrence: [regla], attendees: invitados.map(email => ({ email })),
        conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
      });
      return { ...forma(j), regla };
    },
    async serie(id) {
      try {
        const j = await api('GET', ev(id));
        if (!j || j.status === 'cancelled') return null;
        return { ...forma(j), regla: (j.recurrence || []).find(r => /^RRULE:/.test(r)) || '', organizador: String((j.organizer || {}).email || '').toLowerCase() };
      } catch (e) { if (e.status === 404 || e.status === 410) return null; throw e; }
    },
    async cambiarSerie(id, { inicio, fin, titulo, invitados, regla }) {
      const body = {};
      if (inicio) Object.assign(body, horas(inicio, fin));
      if (titulo) body.summary = titulo;
      if (invitados) body.attendees = invitados.map(email => ({ email }));
      if (regla) body.recurrence = [regla];
      return forma(await api('PATCH', ev(id) + '?sendUpdates=all', body));
    },
    async instanciaDe(id, fecha) {
      const q = new URLSearchParams({ timeMin: iso(aMs(fecha, 0)), timeMax: iso(aMs(fecha, 24 * 60)), maxResults: '5' });
      const j = await api('GET', ev(id) + '/instances?' + q);
      return (j.items || []).map(forma).filter(Boolean)[0] || null;
    },
    async moverInstancia(id, inicio, fin) { return forma(await api('PATCH', ev(id) + '?sendUpdates=all', horas(inicio, fin))); },
    async cancelarInstancia(id) { await api('DELETE', ev(id) + '?sendUpdates=all'); },
    async borrarSerie(id) { await api('DELETE', ev(id) + '?sendUpdates=all'); },
  };
}

// In-memory calendar for local previews (AGENDA_FAKE=1). Never used in production.
function falso(quien) {
  const hoy = fechaMX(Date.now()), eventos = new Map();
  const semanal = habiles(masDias(hoy, 2), 1)[0];
  eventos.set('serie-demo', { id: 'serie-demo', titulo: 'Weekly demo', inicio: aMs(semanal, 11 * 60), fin: aMs(semanal, 12 * 60), meet: '', invitados: quien.hosts.slice(-1), internos: quien.hosts.slice(-1) });
  return {
    async ocupado(ids, desde, hasta) {
      const out = {};
      ids.forEach((id, i) => {
        out[id] = [];
        for (let f = fechaMX(desde); aMs(f, 0) < hasta; f = masDias(f, 1)) out[id].push([aMs(f, (10 + i * 2) * 60), aMs(f, (11 + i * 2) * 60 + 30)]);
        for (const e of eventos.values()) if (e.internos.includes(id)) out[id].push([e.inicio, e.fin]);
      });
      return out;
    },
    async bloqueos() { const f = habiles(hoy, 3)[2]; return [[aMs(f, 0), aMs(f, 24 * 60)]]; },
    async crear({ inicio, fin, titulo, invitados }) {
      const e = { id: 'ev-' + crypto.randomBytes(4).toString('hex'), titulo, inicio, fin, meet: 'https://meet.google.com/demo', invitados, internos: invitados.filter(x => quien.hosts.includes(x)) };
      eventos.set(e.id, e); return e;
    },
    async proxima(id) { return eventos.get(id) || null; },
    async leer(id) { return eventos.get(id) || null; },
    async mover(id, inicio, fin) { const e = eventos.get(id); Object.assign(e, { inicio, fin }); return e; },
    async cancelar(id) { eventos.delete(id); },
    async crearSerie({ inicio, fin, titulo, invitados, regla }) {
      const e = { id: 'serie-' + crypto.randomBytes(4).toString('hex'), titulo, inicio, fin, meet: 'https://meet.google.com/demo', invitados, internos: invitados.filter(x => quien.hosts.includes(x) || x.endsWith('@' + (quien.dominio || 'x'))), regla, organizador: quien.dueno };
      eventos.set(e.id, e); return e;
    },
    async serie(id) { return eventos.get(id) || null; },
    async cambiarSerie(id, c) { const e = eventos.get(id); for (const k of ['inicio', 'fin', 'titulo', 'invitados', 'regla']) if (c[k]) e[k] = c[k]; return e; },
    async instanciaDe(id, fecha) { const e = eventos.get(id); return e ? { ...e, id: id + '_' + fecha.replace(/-/g, ''), inicio: aMs(fecha, minMX(e.inicio)), fin: aMs(fecha, minMX(e.fin)) } : null; },
    async moverInstancia(id, inicio, fin) { return { id, inicio, fin }; },
    async cancelarInstancia() {},
    async borrarSerie(id) { eventos.delete(id); },
  };
}

function montar(app, { express, dir, limitado, ipReal, conToken, raiz }) {
  const env = process.env;
  const F_CFG = path.join(dir, 'agenda-config.json'), F_LIGAS = path.join(dir, 'agenda-ligas.json'), F_INV = path.join(dir, 'agenda-invitaciones.json');
  const F_CITAS = path.join(dir, 'agenda-citas.jsonl'), F_LEADS = path.join(dir, 'leads-agenda.jsonl');
  const BASE = (env.AGENDA_BASE || 'https://www.mexusseller.com').replace(/\/+$/, '');
  const lista = v => String(v || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
  const dueno = lista(env.AGENDA_DUENO)[0] || '';
  const quien = { dueno, dominio: dueno.split('@')[1] || '', hosts: lista(env.AGENDA_HOSTS) };
  const json = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const cfg = () => ({ ...DEF, hosts: quien.hosts, ...json(F_CFG, {}) });
  const anexar = (f, o) => { try { fs.mkdirSync(dir, { recursive: true }); fs.appendFileSync(f, JSON.stringify(o) + '\n'); return true; } catch (e) { console.error('[AGENDA-WRITE-FAIL] ' + String(e)); return false; } };
  const citas = () => { try { return fs.readFileSync(F_CITAS, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
  const TOKEN = /^[A-Za-z0-9_-]{8,40}$/;
  const correoOk = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

  const correo = require('./agenda-correo').crear({ base: BASE, anfitriones: env.AGENDA_HOSTS_NOMBRE || 'Patricio y Rodrigo Cobar, fundadores' });
  quien.silencio = () => correo.configurado();
  const { dia: diaTxt, hora: horaTxt } = require('./agenda-correo');
  // KAI tells the Ops WhatsApp group when a client moves its weekly session. Best effort: a
  // failed notice never blocks the reschedule itself.
  async function avisarOps(texto) {
    if (!env.AGENDA_PLATAFORMA_URL || !env.AGENDA_WA_KEY) return;
    try {
      const r = await fetch(env.AGENDA_PLATAFORMA_URL.replace(/\/+$/, '') + '/api/whatsapp/aviso-ops', {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { 'content-type': 'application/json', 'x-mexus-wa-admin': env.AGENDA_WA_KEY }, body: JSON.stringify({ text: texto }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) console.error('[AGENDA-OPS-FALLO] ' + r.status + ' ' + String(j.error || ''));
    } catch (e) { console.error('[AGENDA-OPS-FALLO] ' + String(e && e.message || e)); }
  }
  let cal = null;
  if (env.AGENDA_GOOGLE_REFRESH_TOKEN && dueno && quien.hosts.length) cal = google(env, quien);
  else if (env.AGENDA_FAKE === '1') { if (!quien.hosts.length) quien.hosts = ['persona-1', 'persona-2']; cal = falso(quien); }
  else console.log('[AGENDA] sin calendario conectado: falta AGENDA_GOOGLE_REFRESH_TOKEN, AGENDA_DUENO o AGENDA_HOSTS');

  // The platform names who answers for each brand (its org chart) by first name; the mailbox comes
  // from the calendar itself: the hosts plus every internal guest of the client weeklies. A name
  // that matches no mailbox, or more than one, is left out instead of guessed.
  let equipoCal = { at: 0, lista: [] };
  async function buzones() {
    if (Date.now() - equipoCal.at < 3600e3) return equipoCal.lista;
    const ligas = Object.values(json(F_LIGAS, {})), todos = new Set([...cfg().hosts, ...ligas.map(l => l.lider).filter(Boolean)]);
    await Promise.all(ligas.map(async l => { try { const i = await cal.proxima(l.eventId); if (i) i.internos.forEach(e => todos.add(e)); } catch { /* one unreadable series does not hide the rest */ } }));
    equipoCal = { at: Date.now(), lista: [...todos] };
    return equipoCal.lista;
  }
  async function resolver(nombres) {
    if (!nombres || !nombres.length) return [];
    const dir = await buzones();
    return [...new Set(nombres.map(n => { if (n.includes('@')) return n; const h = dir.filter(e => e.split('@')[0].startsWith(n)); return h.length === 1 ? h[0] : ''; }).filter(Boolean))];
  }
  const anfitrion = nombre => cfg().hosts.find(h => h.split('@')[0] === String(nombre || '').toLowerCase()) || '';
  // Where someone who cancels should book again: the same kind of link they came from.
  const nuevaDe = cita => cita.caso === 'libre' ? '/agenda/sesion' + (cita.con ? '/' + cita.con : '') : '/agenda';
  // Resolves who must be free, which days are offered and what is being moved for each kind of visit.
  async function contexto(caso, t, d, f) {
    const c = cfg(), hoy = fechaMX(Date.now());
    const base = { caso, c, dur: 30, paso: 30, modo: 'cualquiera', personas: c.hosts, fechas: habiles(hoy, c.dias), avisoH: c.avisoH[caso] ?? 12 };
    // Personal invitation for a known prospect or client: no form, everything is preset when the link is made.
    if (caso === 'inv') {
      const inv = TOKEN.test(t || '') ? json(F_INV, {})[t] : null;
      if (!inv) return null;
      return { ...base, inv, dur: inv.dur, modo: 'todos', personas: inv.personas && inv.personas.length ? inv.personas : c.hosts, marca: inv.marca };
    }
    // Intro calls last 15 minutes but still start on the half hour, which leaves the host a buffer.
    if (caso === 'lead') return { ...base, dur: 15, modo: 'todos' }; // both founders attend every intro call
    // Open session for anyone we send the link to: no questionnaire, just a name and a subject.
    // /agenda/sesion/<name> books that host; without a name, whichever host is free first.
    if (caso === 'libre') {
      if (!t) return base;
      const p = anfitrion(t);
      return p ? { ...base, modo: 'todos', personas: [p] } : null;
    }
    if (caso === 'extra') {
      base.dur = 15; // extra sessions are always 15 minutes; the client does not pick the length
      const liga = TOKEN.test(t || '') ? json(F_LIGAS, {})[t] : null;
      if (!liga) return base;
      const inst = await cal.proxima(liga.eventId);
      const deben = liga.lider ? [liga.lider] : inst ? inst.internos : [];
      // Only the lead's calendar decides the hours; everyone responsible for the brand is invited anyway.
      const invita = (await resolver(liga.responsables)).filter(e => !deben.includes(e));
      return deben.length ? { ...base, modo: 'todos', personas: deben, invita, marca: liga.marca } : { ...base, invita, marca: liga.marca };
    }
    if (!TOKEN.test(t || '')) return null;
    let actual, marca, lider, nueva = '/agenda', reg = null;
    if (caso === 'reag') {
      const liga = json(F_LIGAS, {})[t];
      if (!liga) return null;
      actual = await cal.proxima(liga.eventId, /^\d{4}-\d{2}-\d{2}$/.test(f || '') ? f : ''); marca = liga.marca; lider = liga.lider;
    } else if (caso === 'cita') {
      const cita = citas().filter(x => x.token === t).pop();
      if (!cita) return null;
      actual = await cal.leer(cita.eventId); marca = cita.marca; nueva = nuevaDe(cita); reg = cita;
      if (actual && actual.fin < Date.now()) actual = null;
    } else return null;
    if (!actual) return { ...base, sinSesion: true, marca, nueva };
    const dur = Math.round((actual.fin - actual.inicio) / MIN);
    const v = caso === 'reag' ? ventanaMover(actual, hoy) : { dias: base.fechas, dos: false };
    // Every weekly invites the whole team; only the brand lead's calendar decides when it can move.
    return { ...base, actual, marca, nueva, reg, dur, paso: dur >= 60 ? 60 : 30, modo: 'todos', personas: lider ? [lider] : actual.internos,
      invita: actual.internos.filter(e => e !== lider),
      fechas: v.dias, dosSemanas: v.dos };
  }

  async function libres(x) {
    if (!x.fechas.length) return [];
    const { c } = x, desde = aMs(x.fechas[0], 0), hasta = aMs(x.fechas[x.fechas.length - 1], 24 * 60);
    const [ocu, bloqs] = await Promise.all([cal.ocupado(x.personas, desde, hasta), cal.bloqueos(desde, hasta)]);
    const bloq = bloqs.filter(b => !(x.caso === 'reag' && b[2]));
    const a = x.actual;
    // The session being moved must not block its own neighbours.
    if (a) for (const p of x.personas) ocu[p] = (ocu[p] || []).filter(([s, e]) => !(s === a.inicio && e === a.fin));
    const minimo = Date.now() + x.avisoH * 3600000;
    return x.fechas.map(fecha => {
      if (festivo(fecha) && !c.festivosAbiertos.includes(fecha)) return { fecha, horas: [], motivo: 'festivo' };
      const horas = []; let cupo = 0; // cupo: slots the day could offer if nobody were busy
      const cierra = diaSem(fecha) === 5 ? Math.min(c.cierra, c.cierraViernes ?? c.cierra) : c.cierra;
      for (let m = c.abre; m + x.dur <= cierra; m += x.paso) {
        const s = aMs(fecha, m), e = s + x.dur * MIN;
        if (m < c.comida[1] && m + x.dur > c.comida[0]) continue;
        cupo++;
        if (s < minimo || choca(bloq, s, e) || (a && s === a.inicio)) continue;
        const libre = x.personas.filter(p => !choca(ocu[p], s, e));
        if (x.personas.length && (x.modo === 'todos' ? libre.length < x.personas.length : !libre.length)) continue;
        horas.push({ hora: hhmm(m), libre });
      }
      return { fecha, horas, cupo };
    });
  }

  const FOTOS = (() => { try { return fs.readdirSync(path.join(raiz, 'assets', 'team')); } catch { return []; } })();
  const MARCAS = (() => { try { return fs.readdirSync(path.join(raiz, 'assets', 'brands')); } catch { return []; } })();
  const slug = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const APELLIDO = { rodrigo: 'Rodrigo Cobar', patricio: 'Patricio Cobar' };
  const persona = (email, lider) => {
    const u = String(email).split('@')[0].split('.')[0], foto = FOTOS.find(f => f.split('.')[0] === u);
    return { nombre: APELLIDO[u] || (u ? u[0].toUpperCase() + u.slice(1) : ''), foto: foto ? '/assets/team/' + foto : '', ...(lider ? { lider: true } : {}) };
  };
  const equipoDe = x => {
    const lider = x.marca && x.modo === 'todos' && x.personas.length === 1 && (x.invita || []).some(e => e !== x.personas[0]) ? x.personas[0] : '';
    return [...new Set([...x.personas, ...(x.invita || [])])].filter(e => e.includes('@')).map(e => persona(e, e === lider));
  };
  const logoDe = marca => { const f = marca && MARCAS.find(n => n.split('.')[0] === slug(marca)); return f ? '/assets/brands/' + f : ''; };
  const vista = a => a ? { fecha: fechaMX(a.inicio), hora: hhmm(minMX(a.inicio)), fin: hhmm(minMX(a.fin)) } : null;
  const falla = (res, e) => { console.error('[AGENDA-ERR] ' + String(e && e.message || e)); res.status(502).json({ ok: false, error: 'calendario' }); };
  const cuerpo = express.json({ limit: '8kb' });

  app.get('/agenda/api/horarios', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!cal) return res.status(503).json({ ok: false, error: 'sin-calendario' });
    try {
      const x = await contexto(String(req.query.caso || 'lead'), String(req.query.t || ''), +req.query.d || 0, String(req.query.f || ''));
      if (!x) return res.status(404).json({ ok: false, error: 'liga' });
      if (x.sinSesion) return res.json({ ok: true, sinSesion: true, marca: x.marca || '', logo: logoDe(x.marca), nueva: x.nueva || '' });
      // An invitation is single-use: once booked, the same link opens the booked session to move or cancel it.
      if (x.inv && x.inv.cita) return res.json({ ok: true, cita: x.inv.cita });
      const dias = (await libres(x)).map(d => ({ fecha: d.fecha, motivo: d.motivo || '', cupo: d.cupo || 0, horas: d.horas.map(h => h.hora) }));
      res.json({ ok: true, dur: x.dur, dias, actual: vista(x.actual), dosSemanas: !!x.dosSemanas, marca: x.marca || '', logo: logoDe(x.marca), tema: x.inv ? x.inv.tema : '', nueva: x.nueva || '',
        equipo: equipoDe(x), todos: x.modo === 'todos' });
    } catch (e) { falla(res, e); }
  });

  app.post('/agenda/api/agendar', cuerpo, async (req, res) => {
    if (!cal) return res.status(503).json({ ok: false, error: 'sin-calendario' });
    const b = req.body || {}, d = b.datos || {}, ip = ipReal(req);
    if (limitado('agenda:' + ip)) return res.status(429).json({ ok: false, error: 'demasiados' });
    const txt = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
    const caso = txt(b.caso, 10), fecha = txt(b.fecha, 10), hora = txt(b.hora, 5);
    const correo_ = txt(d.correo, 160).toLowerCase();
    const varios = (v, opc) => (Array.isArray(v) ? v : []).filter(o => opc.includes(o));
    let lead = null;
    if (caso === 'lead') {
      lead = { nombre: txt(d.nombre, 120), marca: txt(d.marca, 120), correo: correo_, whatsapp: txt(d.whatsapp, 30), web: txt(d.web, 200),
        amazon: varios(d.amazon, OPC.amazon), canales: varios(d.canales, OPC.canales),
        ventas: OPC.ventas.includes(d.ventas) ? d.ventas : '', mercado: OPC.mercado.includes(d.mercado) ? d.mercado : '', sobre: txt(d.sobre, 800), motivo: txt(d.motivo, 800) };
      const falta = Object.keys(lead).filter(k => k !== 'web' && k !== 'whatsapp' && !(Array.isArray(lead[k]) ? lead[k].length : lead[k]));
      // A first call is only useful if we arrive knowing the brand and what they want out of it.
      for (const k of ['sobre', 'motivo']) if (lead[k].length < MIN_TEXTO && !falta.includes(k)) falta.push(k);
      if (falta.length) return res.status(400).json({ ok: false, error: 'datos', falta });
    }
    const libre = caso === 'libre', nombre = libre ? txt(d.nombre, 120) : '';
    if ((caso === 'lead' || caso === 'extra' || libre) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo_)) return res.status(400).json({ ok: false, error: 'datos', falta: ['correo'] });
    if ((caso === 'extra' || libre) && !txt(d.tema, 200)) return res.status(400).json({ ok: false, error: 'datos', falta: ['tema'] });
    if (libre && !nombre) return res.status(400).json({ ok: false, error: 'datos', falta: ['nombre'] });
    // Anyone else the visitor wants on the call: they get the same invitation and Meet link.
    const mas = [...new Set((Array.isArray(d.mas) ? d.mas : []).map(v => txt(v, 160).toLowerCase()).filter(correoOk))].filter(e => e !== correo_).slice(0, 8);
    try {
      const x = await contexto(caso, txt(b.t, 40), +b.d || 0, txt(b.f, 10));
      if (!x || x.sinSesion) return res.status(404).json({ ok: false, error: 'liga' });
      if (x.inv && x.inv.cita) return res.status(409).json({ ok: false, error: 'yaAgendada', cita: x.inv.cita });
      // Availability is recomputed at booking time: the slot list the visitor saw may be minutes old.
      const dia = x.fechas.includes(fecha) ? (await libres({ ...x, fechas: [fecha] }))[0] : null;
      const slot = dia && dia.horas.find(h => h.hora === hora);
      if (!slot) return res.status(409).json({ ok: false, error: 'ocupado' });
      const [h, m] = hora.split(':').map(Number), inicio = aMs(fecha, h * 60 + m), fin = inicio + x.dur * MIN;
      let ev, token = '';
      if (x.actual) {
        const antes = x.actual.inicio, de = iso(antes), semanal = caso === 'reag';
        ev = await cal.mover(x.actual.id, inicio, fin);
        const tk = txt(b.t, 40);
        correo.movida({ ev, antes, marca: x.marca || 'tu marca', semanal, para: ev.invitados,
          calUrl: `${BASE}/agenda/api/ics?caso=${caso}&t=${tk}`, moverUrl: semanal ? `${BASE}/agenda/m/${tk}?mover` : `${BASE}/agenda/cita/${tk}` });
        if (semanal) avisarOps(`*Agenda · ${x.marca}*\nEl cliente movió la sesión semanal de esta semana.\nAntes: ${diaTxt(antes)}, ${horaTxt(antes)}\nAhora: ${diaTxt(inicio)}, ${horaTxt(inicio)}\nMisma liga de Meet.`);
        // The platform reads this registry: the newest line of a token carries the current time.
        if (x.reg) anexar(F_CITAS, { ...x.reg, inicio: iso(inicio), fin: iso(fin) });
        console.log('[AGENDA-MOVIDA] ' + JSON.stringify({ caso, marca: x.marca || '', de, a: iso(inicio) }));
      } else {
        token = crypto.randomBytes(12).toString('base64url');
        const inv = x.inv, marca = lead ? lead.marca : libre ? nombre : (x.marca || correo_), tema = inv ? inv.tema : txt(d.tema, 200);
        const externos = [...new Set([...(inv ? inv.correos : [correo_]), ...mas])];
        const invitados = [...new Set([...externos, ...(x.modo === 'todos' ? x.personas : slot.libre.slice(0, 1)), ...(x.invita || [])])];
        ev = await cal.crear({ inicio, fin, invitados,
          titulo: lead ? `Diagnóstico Amazon · ${marca} <> MEXUS Seller` : libre ? `${tema} · ${marca} <> MEXUS Seller` : inv ? `${tema} · ${marca} <> MEXUS Seller` : `Sesión extra · ${marca} <> MEXUS Seller`,
          descripcion: (lead ? 'Llamada de 15 minutos con el equipo de MEXUS Seller.' : 'Tema: ' + tema) +
            `\n\n¿Necesitas mover o cancelar la sesión? ${BASE}/agenda/cita/${token}` });
        correo.agendada({ ev, lead, correo: externos[0], para: externos, marca, tema, invitacion: !!inv, libre,
          calUrl: `${BASE}/agenda/api/ics?caso=cita&t=${token}`, moverUrl: `${BASE}/agenda/cita/${token}` });
        const ts = new Date().toISOString(), folio = lead ? 'AGE-' + crypto.randomBytes(3).toString('hex').toUpperCase() : '';
        anexar(F_CITAS, { token, eventId: ev.id, caso, marca, correo: externos.join(','), ...(libre && txt(b.t, 40) ? { con: txt(b.t, 40).toLowerCase() } : {}),
          ...(tema ? { tema } : {}), ...(folio ? { folio } : {}), meet: ev.meet || '', inicio: iso(inicio), fin: iso(fin), ts });
        if (inv) {
          const todas = json(F_INV, {}), t = txt(b.t, 40);
          if (todas[t]) { todas[t] = { ...todas[t], cita: token, agendada: ts }; fs.writeFileSync(F_INV, JSON.stringify(todas, null, 1)); }
        }
        if (lead) {
          const reg = { folio, ts, origen: 'agenda', ...lead, cita: iso(inicio), con: invitados.filter(e => !externos.includes(e)), ip, ua: txt(req.headers['user-agent'], 300) };
          // Contact details stay out of the logs; the full record only goes to stdout if the disk write
          // failed, because losing a booked lead is worse than one log line.
          const guardado = anexar(F_LEADS, reg);
          console.log('[LEAD-AGENDA] ' + JSON.stringify(guardado ? { folio: reg.folio, ts, cita: reg.cita } : reg));
        }
      }
      res.json({ ok: true, token, ...vista({ inicio, fin }), meet: (ev && ev.meet) || '', equipo: ev ? ev.internos.map(e => persona(e)) : [] });
    } catch (e) { falla(res, e); }
  });

  app.post('/agenda/api/cancelar', cuerpo, async (req, res) => {
    if (!cal) return res.status(503).json({ ok: false, error: 'sin-calendario' });
    if (limitado('agenda:' + ipReal(req))) return res.status(429).json({ ok: false, error: 'demasiados' });
    try {
      const x = await contexto('cita', String((req.body || {}).t || ''));
      if (!x) return res.status(404).json({ ok: false, error: 'liga' });
      if (x.actual) { await cal.cancelar(x.actual.id); correo.cancelada({ ev: x.actual, marca: x.marca || 'tu marca', para: x.actual.invitados, nuevaUrl: BASE + x.nueva }); console.log('[AGENDA-CANCELADA] ' + JSON.stringify({ marca: x.marca || '', era: iso(x.actual.inicio) })); }
      res.json({ ok: true });
    } catch (e) { falla(res, e); }
  });

  // Calendar file for the "Agregar a mi calendario" button in the notices.
  app.get('/agenda/api/ics', async (req, res) => {
    if (!cal) return res.status(503).end();
    try {
      const caso = String(req.query.caso || ''), x = caso === 'reag' || caso === 'cita' ? await contexto(caso, String(req.query.t || ''), 0, String(req.query.f || '')) : null;
      if (!x || !x.actual) return res.status(404).end();
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="sesion-mexus-seller.ics"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(correo.ics(x.actual));
    } catch (e) { falla(res, e); }
  });

  // Internal: what was booked through this page, for the platform (CRM pipeline, meeting notes).
  // The calendar is the truth for time and cancellation; sessions that ended over a day ago are
  // served from the registry so a poll does not re-read old events.
  app.get('/agenda/api/citas', conToken, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!cal) return res.status(503).json({ ok: false, error: 'sin-calendario' });
    const corte = Date.now() - Math.min(120, Math.max(1, +req.query.dias || 45)) * 864e5, ayer = Date.now() - 864e5;
    const ultimas = new Map();
    for (const c of citas()) if (c.token && Date.parse(c.ts) >= corte) ultimas.set(c.token, c);
    let leads = [];
    try { leads = fs.readFileSync(F_LEADS, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { /* no leads yet */ }
    const leadDe = c => leads.find(l => c.folio && l.folio === c.folio) || leads.find(l => l.correo === c.correo && Math.abs(Date.parse(l.ts) - Date.parse(c.ts)) < 5000);
    try {
      const out = await Promise.all([...ultimas.values()].map(async c => {
        let estado = 'activa', inicio = c.inicio || '', fin = c.fin || '', meet = c.meet || '', titulo = '';
        if (!(fin && Date.parse(fin) < ayer)) {
          const ev = await cal.leer(c.eventId);
          if (!ev) estado = 'cancelada';
          else { inicio = iso(ev.inicio); fin = iso(ev.fin); meet = ev.meet || meet; titulo = ev.titulo; }
        }
        const l = c.caso === 'lead' ? leadDe(c) : null;
        return { token: c.token, caso: c.caso, marca: c.marca || '', correos: String(c.correo || '').split(',').filter(Boolean), tema: c.tema || '', con: c.con || '',
          creada: c.ts, estado, inicio, fin, meet, titulo,
          lead: l ? { folio: l.folio, nombre: l.nombre, marca: l.marca, correo: l.correo, telefono: l.whatsapp || '', web: l.web || '', amazon: l.amazon || [], canales: l.canales || [], ventas: l.ventas || '', mercado: l.mercado || '', sobre: l.sobre || '', motivo: l.motivo || '' } : null };
      }));
      res.json({ ok: true, citas: out.sort((a, b) => String(a.inicio).localeCompare(String(b.inicio))) });
    } catch (e) { falla(res, e); }
  });

  // Internal: one personal reschedule link per client weekly series.
  app.get('/agenda/api/ligas', conToken, (_req, res) => {
    const l = json(F_LIGAS, {});
    res.json(Object.keys(l).map(t => ({ ...l[t], url: `${BASE}/agenda/m/${t}` })));
  });
  app.post('/agenda/api/ligas', conToken, cuerpo, (req, res) => {
    const marca = String((req.body || {}).marca || '').trim().slice(0, 120), eventId = String((req.body || {}).eventId || '').trim().slice(0, 200);
    if (!marca || !eventId) return res.status(400).json({ ok: false, error: 'falta marca o eventId' });
    const l = json(F_LIGAS, {});
    const t = Object.keys(l).find(k => l[k].eventId === eventId) || crypto.randomBytes(9).toString('base64url');
    const dado = (req.body || {}).lider;
    const lider = dado === undefined ? (l[t] && l[t].lider) || '' : String(dado).trim().toLowerCase().slice(0, 120);
    // Who answers for the brand (first names from the platform's org chart, or team mailboxes).
    // Omitted keeps the stored list, [] clears it.
    const dados = (req.body || {}).responsables;
    const responsables = dados === undefined ? (l[t] && l[t].responsables) || []
      : [...new Set((Array.isArray(dados) ? dados : []).map(e => String(e).trim().toLowerCase()).filter(e => /^[a-z]{2,20}$/.test(e) || (correoOk(e) && e.endsWith('@' + quien.dominio))))].slice(0, 10);
    l[t] = { marca, eventId, ...(lider ? { lider } : {}), ...(responsables.length ? { responsables } : {}), creado: (l[t] && l[t].creado) || new Date().toISOString() };
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(F_LIGAS, JSON.stringify(l, null, 1));
    res.json({ ok: true, url: `${BASE}/agenda/m/${t}`, responsables });
  });

  // Internal: personal invitation links (kick-off or any preset session) for a known prospect or client.
  app.get('/agenda/api/invitaciones', conToken, (_req, res) => {
    const l = json(F_INV, {});
    res.json(Object.keys(l).map(t => ({ ...l[t], url: `${BASE}/agenda/invitacion/${t}` })));
  });
  app.post('/agenda/api/invitaciones', conToken, cuerpo, (req, res) => {
    const b = req.body || {}, lista_ = v => (Array.isArray(v) ? v : String(v || '').split(/[,;\s]+/)).map(s => String(s).trim().toLowerCase()).filter(Boolean);
    const marca = String(b.marca || '').trim().slice(0, 120), tema = String(b.tema || 'Kick-off').trim().slice(0, 80) || 'Kick-off';
    const correos = lista_(b.correos).slice(0, 15), personas = lista_(b.personas).slice(0, 6);
    const dur = [30, 45, 60, 90].includes(+b.dur) ? +b.dur : 60;
    if (!marca || !correos.length || !correos.every(correoOk) || !personas.every(correoOk)) return res.status(400).json({ ok: false, error: 'falta marca o algún correo es inválido' });
    const l = json(F_INV, {}), t = crypto.randomBytes(9).toString('base64url');
    l[t] = { marca, tema, correos, dur, ...(personas.length ? { personas } : {}), creado: new Date().toISOString() };
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(F_INV, JSON.stringify(l, null, 1));
    res.json({ ok: true, url: `${BASE}/agenda/invitacion/${t}`, ...l[t] });
  });

  // ── Client weekly series (internal, from the platform's Claude connector) ──
  // Every client weekly lives on the owner calendar as one recurring event, and its standing
  // link (/agenda/m/<t>) is registered here the moment the series is created, so no brand is
  // left without one. The platform checks who may touch which brand and asks for a yes first.
  const DIAS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const DIA_NOMBRE = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const reglaDe = (dia, cada, hasta) => `RRULE:FREQ=WEEKLY${cada === 2 ? ';INTERVAL=2' : ''};BYDAY=${DIAS[dia]}${hasta ? ';UNTIL=' + hasta.replace(/-/g, '') + 'T235959Z' : ''}`;
  const leerRegla = r => {
    const m = k => (String(r || '').match(new RegExp(k + '=([^;]+)')) || [])[1] || '';
    const u = m('UNTIL');
    return { dia: DIAS.indexOf(m('BYDAY').slice(-2)), cada: +m('INTERVAL') || 1, hasta: u ? `${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}` : '' };
  };
  const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/, FECHA = /^\d{4}-\d{2}-\d{2}$/;
  const ligaPor = (b) => {
    const l = json(F_LIGAS, {}), t = String(b.t || '');
    if (TOKEN.test(t) && l[t]) return { t, liga: l[t], l };
    const q = slug(String(b.marca || ''));
    const hits = q ? Object.keys(l).filter(k => slug(l[k].marca) === q) : [];
    return hits.length === 1 ? { t: hits[0], liga: l[hits[0]], l } : { l, varias: hits.length > 1 };
  };
  const resumenSerie = (s, t, liga) => {
    const r = leerRegla(s.regla);
    return { t, url: `${BASE}/agenda/m/${t}`, marca: liga ? liga.marca : '', eventId: s.id, titulo: s.titulo, dia: DIA_NOMBRE[r.dia] || '', cada_semanas: r.cada, hasta: r.hasta,
      hora: hhmm(minMX(s.inicio)), dur: Math.round((s.fin - s.inicio) / MIN), meet: s.meet, invitados: s.invitados, lider: liga && liga.lider || '' };
  };
  const guardarLigas = l => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(F_LIGAS, JSON.stringify(l, null, 1)); };

  app.get('/agenda/api/weeklies', conToken, async (req, res) => {
    if (!cal) return res.status(503).json({ ok: false, error: 'sin-calendario' });
    try {
      const { t, liga, varias } = ligaPor(req.query);
      if (!liga) return res.status(404).json({ ok: false, error: varias ? 'varias marcas con ese nombre' : 'esa marca no tiene weekly registrada' });
      const s = await cal.serie(liga.eventId);
      if (!s) return res.status(404).json({ ok: false, error: 'la serie ya no existe en el calendario', marca: liga.marca });
      res.json({ ok: true, serie: resumenSerie(s, t, liga), proxima: vista(await cal.proxima(liga.eventId)) });
    } catch (e) { falla(res, e); }
  });

  app.post('/agenda/api/weeklies', conToken, cuerpo, async (req, res) => {
    if (!cal) return res.status(503).json({ ok: false, error: 'sin-calendario' });
    const b = req.body || {}, accion = String(b.accion || '');
    const correos = v => [...new Set((Array.isArray(v) ? v : []).map(e => String(e).trim().toLowerCase()).filter(Boolean))];
    try {
      if (accion === 'crear') {
        const marca = String(b.marca || '').trim().slice(0, 120), dia = +b.dia, cada = +b.cada === 2 ? 2 : 1, dur = [15, 30, 45, 60, 90].includes(+b.dur) ? +b.dur : 30;
        const externos = correos(b.correos), internos = correos(await resolver(Array.isArray(b.responsables) ? b.responsables : [])).concat(correos(b.internos), b.con_fundadores ? quien.hosts : []);
        if (!marca || !(dia >= 1 && dia <= 5) || !HORA.test(b.hora || '') || !FECHA.test(b.desde || '')) return res.status(400).json({ ok: false, error: 'falta marca, día (1-5), hora HH:MM o fecha de inicio' });
        if (![...externos, ...internos].every(correoOk)) return res.status(400).json({ ok: false, error: 'algún correo es inválido' });
        if (ligaPor({ marca }).liga) return res.status(409).json({ ok: false, error: 'esa marca ya tiene weekly registrada: cámbiala en vez de crear otra' });
        let f = b.desde; while (diaSem(f) !== dia) f = masDias(f, 1);
        const [h, m] = b.hora.split(':').map(Number), inicio = aMs(f, h * 60 + m);
        const lider = (await resolver(b.lider ? [String(b.lider)] : []))[0] || '';
        const invitados = [...new Set([...internos, ...externos])];
        const titulo = String(b.titulo || '').trim().slice(0, 120) || `${marca} <> MEXUS Seller`;
        const s = await cal.crearSerie({ inicio, fin: inicio + dur * MIN, titulo, descripcion: String(b.descripcion || '').slice(0, 2000), invitados, regla: reglaDe(dia, cada) });
        const l = json(F_LIGAS, {}), t = crypto.randomBytes(9).toString('base64url');
        const responsables = (Array.isArray(b.responsables) ? b.responsables : []).map(x => String(x).trim().toLowerCase()).filter(x => /^[a-z]{2,20}$/.test(x)).slice(0, 10);
        l[t] = { marca, eventId: s.id, ...(lider ? { lider } : {}), ...(responsables.length ? { responsables } : {}), creado: new Date().toISOString() };
        guardarLigas(l);
        equipoCal.at = 0;
        return res.json({ ok: true, serie: resumenSerie(s, t, l[t]), primera: vista(s) });
      }

      const { t, liga, l, varias } = ligaPor(b);
      if (!liga) return res.status(404).json({ ok: false, error: varias ? 'varias marcas con ese nombre' : 'esa marca no tiene weekly registrada' });
      const s = await cal.serie(liga.eventId);
      if (!s) return res.status(404).json({ ok: false, error: 'la serie ya no existe en el calendario' });
      if (s.organizador && s.organizador !== quien.dueno) return res.status(409).json({ ok: false, error: `la serie la organiza ${s.organizador}, no ${quien.dueno}: sólo quien la organiza puede cambiarla` });
      const r = leerRegla(s.regla);

      if (accion === 'cambiar') {
        const c = {};
        const dia = b.dia != null ? +b.dia : r.dia, cada = b.cada != null ? (+b.cada === 2 ? 2 : 1) : r.cada;
        if (!(dia >= 1 && dia <= 5)) return res.status(400).json({ ok: false, error: 'día inválido (1-5)' });
        const hora = b.hora || hhmm(minMX(s.inicio));
        if (!HORA.test(hora)) return res.status(400).json({ ok: false, error: 'hora inválida (HH:MM)' });
        const dur = b.dur != null ? +b.dur : Math.round((s.fin - s.inicio) / MIN);
        if (![15, 30, 45, 60, 90].includes(dur)) return res.status(400).json({ ok: false, error: 'duración inválida' });
        if (b.dia != null || b.hora || b.dur != null) {
          // Same week as the series start, on the new day: Google moves every occurrence with it.
          const base = fechaMX(s.inicio), f = masDias(base, dia - diaSem(base)), [h, m] = hora.split(':').map(Number);
          c.inicio = aMs(f, h * 60 + m); c.fin = c.inicio + dur * MIN;
        }
        if (b.dia != null || b.cada != null) c.regla = reglaDe(dia, cada, r.hasta);
        if (b.titulo) c.titulo = String(b.titulo).trim().slice(0, 120);
        const quitar = new Set(correos(b.quitar)), agregar = correos(b.agregar).concat(correos(await resolver(Array.isArray(b.agregar_responsables) ? b.agregar_responsables : [])));
        if (!agregar.every(correoOk)) return res.status(400).json({ ok: false, error: 'algún correo es inválido' });
        if (quitar.size || agregar.length) c.invitados = [...new Set([...s.invitados.filter(e => !quitar.has(e)), ...agregar])];
        if (!Object.keys(c).length) return res.status(400).json({ ok: false, error: 'no hay nada que cambiar' });
        const antes = resumenSerie(s, t, liga);
        const n = await cal.cambiarSerie(s.id, c);
        equipoCal.at = 0;
        return res.json({ ok: true, antes, despues: resumenSerie({ ...s, ...n, regla: c.regla || s.regla }, t, liga) });
      }

      if (accion === 'cancelar_semana' || accion === 'mover_semana') {
        if (!FECHA.test(b.fecha || '')) return res.status(400).json({ ok: false, error: 'falta la fecha de esa semana (YYYY-MM-DD)' });
        const i = await cal.instanciaDe(s.id, b.fecha);
        if (!i) return res.status(404).json({ ok: false, error: `no hay weekly el ${b.fecha}` });
        if (accion === 'cancelar_semana') {
          await cal.cancelarInstancia(i.id);
          avisarOps(`Se canceló la sesión semanal de ${liga.marca} del ${diaTxt(i.inicio)} (desde Claude).`);
          return res.json({ ok: true, cancelada: vista(i) });
        }
        if (!FECHA.test(b.nueva_fecha || '') || !HORA.test(b.nueva_hora || '')) return res.status(400).json({ ok: false, error: 'falta nueva_fecha (YYYY-MM-DD) o nueva_hora (HH:MM)' });
        const [h, m] = b.nueva_hora.split(':').map(Number), inicio = aMs(b.nueva_fecha, h * 60 + m);
        const n = await cal.moverInstancia(i.id, inicio, inicio + (i.fin - i.inicio));
        avisarOps(`La sesión semanal de ${liga.marca} se movió del ${diaTxt(i.inicio)} ${horaTxt(i.inicio)} al ${diaTxt(n.inicio)} ${horaTxt(n.inicio)} (desde Claude).`);
        return res.json({ ok: true, antes: vista(i), despues: vista(n) });
      }

      if (accion === 'terminar') {
        if (!FECHA.test(b.ultima || '')) return res.status(400).json({ ok: false, error: 'falta la fecha de la última sesión (YYYY-MM-DD)' });
        const borrar = b.ultima < fechaMX(s.inicio);
        if (borrar) await cal.borrarSerie(s.id);
        else await cal.cambiarSerie(s.id, { regla: reglaDe(r.dia, r.cada, b.ultima) });
        // The standing link dies with the series: a client must not book against a finished weekly.
        delete l[t]; guardarLigas(l); equipoCal.at = 0;
        return res.json({ ok: true, marca: liga.marca, borrada: borrar, ultima: borrar ? '' : b.ultima });
      }
      res.status(400).json({ ok: false, error: 'acción desconocida' });
    } catch (e) { falla(res, e); }
  });

  // One HTML serves every kind of link; each gets its own title and preview image so the link
  // looks right when it is shared on WhatsApp.
  const OG = {
    lead: ['Agenda tu diagnóstico · MEXUS Seller', '15 minutos con los fundadores. Gratis.'],
    reagenda: ['Reagenda tu sesión · MEXUS Seller', 'Elige otro horario de esta semana.'],
    extra: ['Agenda con tu equipo · MEXUS Seller', 'Mueve tu sesión semanal o pide una sesión extra.'],
    cita: ['Mueve tu llamada · MEXUS Seller', 'Tu llamada con MEXUS Seller.'],
    inv: ['Agenda tu sesión · MEXUS Seller', 'Elige el horario que mejor les acomode.'],
    sesion: ['Agenda una sesión · MEXUS Seller', '30 minutos por Google Meet. Elige el horario que te acomode.'],
  };
  const att = v => String(v).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const pagina = tipo => (req, res) => {
    let src;
    try { src = fs.readFileSync(path.join(raiz, 'agenda', 'index.html'), 'utf8'); } catch { return res.status(500).end(); }
    const [t, d] = OG[tipo], img = `${BASE}/assets/og/agenda-${tipo === 'inv' ? 'extra' : tipo}.jpg`;
    const tags = `<title>${att(t)}</title>
<meta name="description" content="${att(d)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="MEXUS Seller">
<meta property="og:title" content="${att(t)}">
<meta property="og:description" content="${att(d)}">
<meta property="og:url" content="${att(BASE + req.path)}">
<meta property="og:image" content="${att(img)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(src.replace(/<title>[^<]*<\/title>/, () => tags));
  };
  app.get('/agenda', pagina('lead'));
  // One standing link per brand: move this week's weekly or book an extra session from the same page.
  app.get('/agenda/m/:t', pagina('extra'));
  // Links sent before the single brand link existed keep working.
  app.get('/agenda/mover/:t', (req, res) => res.redirect('/agenda/m/' + encodeURIComponent(req.params.t) + '?mover'));
  app.get('/agenda/clientes', (req, res) => {
    const c = String(req.query.c || '');
    res.redirect(TOKEN.test(c) ? '/agenda/m/' + c : '/agenda/sesion');
  });
  app.get('/agenda/cita/:t', pagina('cita'));
  app.get('/agenda/invitacion/:t', pagina('inv'));
  app.get('/agenda/sesion', pagina('sesion'));
  app.get('/agenda/sesion/:quien', (req, res, next) => (anfitrion(req.params.quien) ? next() : res.redirect('/agenda/sesion')), pagina('sesion'));
}

module.exports = { montar, festivo };
