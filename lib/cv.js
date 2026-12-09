// "Trabaja con nosotros": receives a CV from /trabaja-con-nosotros and mails it to the team.
// The file travels as an email attachment, so nothing has to live on the server; it is only
// written to the data volume when the email could not go out, so a CV is never lost.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const MAX_BYTES = 5 * 1024 * 1024;
const TOPE_DIA = 60;
const AREAS = ['Cuentas y operación', 'PPC', 'Contenido y diseño', 'Datos y tecnología', 'Otra'];

// The extension comes from the file's own signature, never from the name the browser sent.
function tipoDe(buf) {
  if (buf.length > 4 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return 'docx';
  if (buf.length > 8 && buf.readUInt32BE(0) === 0xd0cf11e0 && buf.readUInt32BE(4) === 0xa1b11ae1) return 'doc';
  return '';
}

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function montar(app, { express, dir, limitado, ipReal }) {
  const env = process.env;
  const ARCHIVO = path.join(dir, 'cv-recibidos.jsonl');
  const CARPETA = path.join(dir, 'cv');
  // Who receives the CVs: CV_PARA (comma separated), else the reply-to inbox the agenda already uses.
  const para = () => String(env.CV_PARA || env.MAIL_REPLY_TO || '').split(',').map(x => x.trim()).filter(Boolean);
  let hoy = { dia: '', n: 0 };

  async function correo(c, buf, nombreArchivo) {
    const destino = para();
    if (!env.RESEND_API_KEY || !env.MAIL_FROM || !destino.length) return false;
    const fila = (k, v) => v ? `<tr><td style="padding:6px 14px 6px 0;color:#667085;vertical-align:top">${k}</td><td style="padding:6px 0">${v}</td></tr>` : '';
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#101828">
<p style="margin:0 0 12px"><b>CV recibido en la web</b> · folio ${esc(c.folio)}</p>
<table style="border-collapse:collapse;font-size:15px">
${fila('Nombre', esc(c.nombre))}${fila('Correo', esc(c.correo))}${fila('Área', esc(c.area))}
${fila('Liga', c.liga ? `<a href="${esc(c.liga)}">${esc(c.liga)}</a>` : '')}${fila('Mensaje', esc(c.mensaje).replace(/\n/g, '<br>'))}
${fila('Idioma', c.idioma === 'en' ? 'Inglés' : 'Español')}
</table>
<p style="margin:14px 0 0;color:#667085;font-size:13px">El CV va adjunto. Al responder este correo le contestas a la persona.</p></div>`;
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(30000),
        headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({
          from: env.MAIL_FROM, to: destino, reply_to: c.correo,
          subject: `CV recibido: ${c.nombre} · ${c.area}`, html,
          attachments: [{ filename: nombreArchivo, content: buf.toString('base64') }],
        }),
      });
      if (!r.ok) console.error('[CV-CORREO-FALLO] ' + c.folio + ' ' + r.status + ' ' + (await r.text()).slice(0, 200));
      return r.ok;
    } catch (e) { console.error('[CV-CORREO-FALLO] ' + c.folio + ' ' + String(e && e.message || e)); return false; }
  }

  // 5 MB of file is ~6.7 MB once base64-encoded inside the JSON body.
  app.post('/api/cv', express.json({ limit: '8mb' }), async (req, res) => {
    const b = req.body || {};
    if (b.empresa_web) return res.json({ ok: true, folio: 'CV-000000' }); // bot
    const ip = ipReal(req);
    if (limitado('cv:' + ip)) return res.status(429).json({ ok: false, error: 'demasiados envíos' });
    const dia = new Date().toISOString().slice(0, 10);
    if (hoy.dia !== dia) hoy = { dia, n: 0 };
    if (hoy.n >= TOPE_DIA) return res.status(429).json({ ok: false, error: 'tope diario' });

    const txt = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
    const nombre = txt(b.nombre, 120), correoDe = txt(b.correo, 160), area = txt(b.area, 40);
    const mensaje = txt(b.mensaje, 1500);
    let liga = txt(b.liga, 300);
    if (!nombre) return res.status(400).json({ ok: false, error: 'falta nombre' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correoDe)) return res.status(400).json({ ok: false, error: 'correo inválido' });
    if (!AREAS.includes(area)) return res.status(400).json({ ok: false, error: 'falta área' });
    if (liga) {
      try { const u = new URL(liga); if (!/^https?:$/.test(u.protocol)) throw 0; liga = u.href; }
      catch { return res.status(400).json({ ok: false, error: 'liga inválida' }); }
    }
    const b64 = String(b.archivo || '').replace(/^data:[^,]*,/, '');
    if (!b64 || !/^[A-Za-z0-9+/=\s]+$/.test(b64)) return res.status(400).json({ ok: false, error: 'falta archivo' });
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length) return res.status(400).json({ ok: false, error: 'falta archivo' });
    if (buf.length > MAX_BYTES) return res.status(413).json({ ok: false, error: 'archivo mayor a 5 MB' });
    const ext = tipoDe(buf);
    if (!ext) return res.status(415).json({ ok: false, error: 'sólo PDF o Word' });

    const folio = 'CV-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const c = {
      folio, id: crypto.randomUUID(), ts: new Date().toISOString(),
      nombre, correo: correoDe, area, liga, mensaje,
      idioma: b.idioma === 'en' ? 'en' : 'es',
      archivo: { tipo: ext, bytes: buf.length },
      ip, ua: txt(req.headers['user-agent'], 300),
    };
    hoy.n++;
    const limpio = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'candidato';
    c.enviado = await correo(c, buf, `CV-${limpio}.${ext}`);
    if (!c.enviado) {
      try {
        fs.mkdirSync(CARPETA, { recursive: true });
        fs.writeFileSync(path.join(CARPETA, `${folio}.${ext}`), buf);
        c.guardado = `cv/${folio}.${ext}`;
      } catch (e) { console.error('[CV-WRITE-FAIL] ' + folio + ' ' + String(e)); }
    }
    console.log('[CV] ' + JSON.stringify(c));
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(ARCHIVO, JSON.stringify(c) + '\n');
    } catch (e) { console.error('[CV-LOG-FAIL] ' + folio + ' ' + String(e)); }
    // Neither mailed nor on disk: tell the person instead of pretending it arrived.
    if (!c.enviado && !c.guardado) return res.status(500).json({ ok: false, error: 'no se pudo recibir' });
    res.json({ ok: true, folio });
  });
}

module.exports = { montar, tipoDe };
