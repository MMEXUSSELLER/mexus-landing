'use strict';
// Branded notices for the booking page. Google Calendar stays silent; these emails are the only
// thing guests receive, so each one carries the Meet link, a calendar file and the reschedule link.
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mx = ms => new Date(ms - 6 * 3600000); // Mexico City is a fixed UTC-6
const f2 = n => String(n).padStart(2, '0');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const dia = ms => { const d = mx(ms); return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`; };
const hora = ms => { const d = mx(ms), h = d.getUTCHours(); return `${h % 12 || 12}:${f2(d.getUTCMinutes())} ${h < 12 ? 'a.m.' : 'p.m.'}`; };

const NAVY = '#152232', NARANJA = '#F47920', TINTA = '#152232', GRIS = '#5E6673', LINEA = '#E4DFD8', SUAVE = '#FAF8F5';
const SANS = "Montserrat,'Segoe UI',Helvetica,Arial,sans-serif", TIT = "'Barlow Condensed','Arial Narrow',Arial,sans-serif";

const boton = (t, url, lleno) => `<a href="${esc(url)}" style="display:inline-block;margin:4px 8px 8px 0;padding:${lleno ? '13px 22px' : '12px 18px'};border-radius:10px;font-family:${SANS};font-size:${lleno ? 15 : 14}px;font-weight:700;text-decoration:none;${lleno ? `background:${NARANJA};color:#ffffff` : `border:1px solid ${LINEA};color:${TINTA}`}">${esc(t)}</a>`;
const ficha = filas => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;border:1px solid ${LINEA};border-radius:10px;background:${SUAVE};border-collapse:separate">${
  filas.filter(Boolean).map(([k, v, tachado], i) => `<tr><td style="padding:11px 14px;font-family:${SANS};font-size:14px;color:${GRIS};${i ? `border-top:1px solid ${LINEA};` : ''}white-space:nowrap;vertical-align:top">${esc(k)}</td><td align="right" style="padding:11px 14px;font-family:${SANS};font-size:14px;font-weight:700;color:${tachado ? GRIS : TINTA};${tachado ? 'text-decoration:line-through;font-weight:500;' : ''}${i ? `border-top:1px solid ${LINEA};` : ''}">${esc(v)}</td></tr>`).join('')}</table>`;

function marco(base, { kai, titulo, cuerpo, pie, firma = true }) {
  return `<!doctype html><html lang="es"><body style="margin:0;padding:0;background:#E9E6E1">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#E9E6E1"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:${NAVY};padding:0 30px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="middle" style="height:150px"><img src="${base}/assets/mail-logo.png" width="176" height="44" alt="MEXUS Seller" style="display:block;border:0"></td>
<td align="right" valign="bottom" style="height:150px"><img src="${base}/assets/kai/mail-kai-${kai}.png" height="142" alt="KAI" style="display:block;border:0;height:142px;width:auto"></td>
</tr></table></td></tr>
<tr><td style="padding:26px 28px 8px;font-family:${SANS};font-size:15px;line-height:1.55;color:${TINTA}">
<h1 style="margin:0 0 10px;font-family:${TIT};font-size:28px;line-height:1.1;text-transform:uppercase;color:${TINTA}">${esc(titulo)}</h1>
${cuerpo}</td></tr>
${firma ? `<tr><td style="padding:6px 28px 22px;font-family:${SANS};font-size:13.5px;color:${GRIS}"><b style="color:${TINTA}">KAI</b> · asistente de MEXUS Seller</td></tr>` : ''}
<tr><td style="background:${SUAVE};border-top:1px solid ${LINEA};padding:14px 28px;font-family:${SANS};font-size:12px;color:${GRIS}">${esc(pie || 'MEXUS Seller · Operamos Amazon de punta a punta en México, Estados Unidos y Canadá.')}</td></tr>
</table></td></tr></table></body></html>`;
}
const p = t => `<p style="margin:0 0 14px">${t}</p>`;

// Calendar file: same UID as the Google event, so importing it twice updates instead of duplicating.
function ics({ uid, inicio, fin, titulo, meet, descripcion, cancelada }) {
  const z = ms => new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const t = s => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MEXUS Seller//Agenda//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    'UID:' + uid, 'DTSTAMP:' + z(Date.now()), 'SEQUENCE:' + Math.floor(Date.now() / 1000), 'DTSTART:' + z(inicio), 'DTEND:' + z(fin),
    'SUMMARY:' + t(titulo), meet ? 'LOCATION:' + t(meet) : '', 'DESCRIPTION:' + t(descripcion), 'STATUS:' + (cancelada ? 'CANCELLED' : 'CONFIRMED'),
    'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n') + '\r\n';
}

function crear({ base, anfitriones }) {
  const env = process.env;
  const configurado = () => !!(env.RESEND_API_KEY && env.MAIL_FROM);
  async function enviar({ para, asunto, html, adjunto }) {
    const to = [...new Set((para || []).filter(Boolean))];
    if (!to.length) return false;
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ from: env.MAIL_FROM, to, subject: asunto, html, reply_to: env.MAIL_REPLY_TO || undefined,
          attachments: adjunto ? [{ filename: 'sesion-mexus-seller.ics', content: Buffer.from(adjunto).toString('base64') }] : undefined }),
      });
      if (!r.ok) console.error('[AGENDA-CORREO-FALLO] ' + r.status + ' ' + (await r.text()).slice(0, 200));
      return r.ok;
    } catch (e) { console.error('[AGENDA-CORREO-FALLO] ' + String(e && e.message || e)); return false; }
  }
  const cuando = ev => `${cap(dia(ev.inicio))} · ${hora(ev.inicio)} a ${hora(ev.fin)}`;
  const archivo = (ev, extra) => ics({ uid: ev.uid || ev.id, inicio: ev.inicio, fin: ev.fin, titulo: ev.titulo, meet: ev.meet, descripcion: 'Sesión con MEXUS Seller por Google Meet.' + (ev.meet ? '\n' + ev.meet : ''), ...extra });
  const botones = (ev, calUrl, moverUrl, txtMover) => (ev.meet ? boton('Entrar a la llamada', ev.meet, true) : '') + boton('Agregar a mi calendario', calUrl) + (moverUrl ? boton(txtMover, moverUrl) : '');

  return {
    configurado, ics: archivo,
    // Lead or client booked a new session.
    async agendada({ ev, lead, correo, para, marca, tema, calUrl, moverUrl, invitacion, libre }) {
      const html = marco(base, { kai: 'celebrating', titulo: lead ? 'Tu llamada quedó agendada' : 'Tu sesión quedó agendada',
        cuerpo: p(lead ? `Hola, ${esc(lead.nombre.split(' ')[0])}. Ya apartamos 15 minutos para revisar el caso de <b>${esc(marca)}</b> en Amazon y decirte por dónde empezar.` : libre ? `Hola, ${esc(marca.split(' ')[0])}. Ya apartamos el espacio con MEXUS Seller para ver: <b>${esc(tema)}</b>.` : invitacion ? `Ya apartamos el espacio para <b>${esc(tema)}</b> de <b>${esc(marca)}</b> con el equipo de MEXUS Seller.` : `Ya apartamos el espacio con tu equipo de cuenta para ver: <b>${esc(tema)}</b>.`) +
          ficha([['Día', cap(dia(ev.inicio))], ['Hora', `${hora(ev.inicio)} a ${hora(ev.fin)} (centro de México)`], lead && anfitriones ? ['Con', anfitriones] : null, ['Dónde', 'Google Meet']]) +
          (ev.meet ? boton('Entrar a la llamada', ev.meet, true) : '') + boton('Agregar a mi calendario', calUrl) +
          p('<span style="display:block;margin-top:10px">Si necesitas otro horario, muévela o cancélala tú mismo, sin escribirnos:</span>') + boton('Mover o cancelar mi sesión', moverUrl) });
      const ok = await enviar({ para: para || [correo], asunto: `Tu ${lead ? 'llamada' : 'sesión'} con MEXUS Seller: ${dia(ev.inicio)}, ${hora(ev.inicio)}`, html, adjunto: archivo(ev) });
      const interno = marco(base, { kai: 'alert', firma: false, pie: 'Aviso interno de la agenda. No se le manda al cliente.', titulo: lead ? `Lead nuevo: ${marca}` : libre ? `Sesión agendada: ${marca}` : invitacion ? `${tema}: ${marca}` : `Sesión extra: ${marca}`,
        cuerpo: p(`Agendó ${lead ? 'llamada de 15 minutos' : `sesión de ${Math.round((ev.fin - ev.inicio) / 60000)} minutos`} el <b>${esc(dia(ev.inicio))} a las ${esc(hora(ev.inicio))}</b>`) +
          ficha(lead ? [['Contacto', lead.nombre], ['Correo', lead.correo], lead.whatsapp ? ['Teléfono', lead.whatsapp] : null, lead.web ? ['Sitio', lead.web] : null, ['Vende hoy en Amazon', lead.amazon.join(', ')], ['Otros canales', lead.canales.join(', ')],
            ['Ventas mensuales', lead.ventas], ['Quiere crecer en', lead.mercado], lead.sobre ? ['Sobre la marca', lead.sobre] : null, ['Qué quiere resolver', lead.motivo]] : [libre ? ['Nombre', marca] : null, ['Correo', (para || [correo]).join(', ')], ['Tema', tema]]) +
          (ev.meet ? boton('Entrar a la llamada', ev.meet, true) : '') });
      await enviar({ para: ev.internos, asunto: `${lead ? 'Lead nuevo en la agenda' : libre ? 'Sesión agendada' : invitacion ? tema : 'Sesión extra'}: ${marca}, ${dia(ev.inicio)}, ${hora(ev.inicio)}`, html: interno });
      return ok;
    },
    // A session changed time. `semanal` means a client moved one instance of its weekly series.
    async movida({ ev, antes, marca, semanal, para, calUrl, moverUrl }) {
      const html = marco(base, { kai: 'default', titulo: semanal ? 'La sesión de esta semana cambió de horario' : 'Tu sesión cambió de horario',
        cuerpo: p(semanal ? `Se movió la sesión semanal de <b>${esc(marca)}</b>. Sólo cambia esta sesión; el horario habitual de cada semana sigue igual.` : `La sesión de <b>${esc(marca)}</b> con MEXUS Seller tiene nuevo horario.`) +
          ficha([['Antes', `${cap(dia(antes))} · ${hora(antes)}`, true], ['Ahora', cuando(ev)], ['Dónde', 'La misma liga de Google Meet']]) + botones(ev, calUrl, moverUrl, 'Mover otra vez') });
      return enviar({ para, asunto: `${semanal ? 'Sesión semanal de ' + marca : 'Tu sesión con MEXUS Seller'}: se movió al ${dia(ev.inicio)}, ${hora(ev.inicio)}`, html, adjunto: archivo(ev) });
    },
    async cancelada({ ev, marca, para, nuevaUrl }) {
      const html = marco(base, { kai: 'default', titulo: 'Sesión cancelada',
        cuerpo: p(`Se canceló la sesión de <b>${esc(marca)}</b> con MEXUS Seller.`) + ficha([['Era', cuando(ev), true]]) + p('Cuando te acomode, agenda otra:') + boton('Agendar una sesión', nuevaUrl, true) });
      return enviar({ para, asunto: `Sesión cancelada: ${marca}, ${dia(ev.inicio)}`, html, adjunto: archivo(ev, { cancelada: true }) });
    },
  };
}

module.exports = { crear, dia, hora };
