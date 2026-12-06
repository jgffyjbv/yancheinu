/**
 * Bookings made on the Book an Appointment page (book.html → /api/booking).
 *
 * The calendar on that page is Cal.com, shown inside the page. When someone finishes a booking there, Cal.com
 * tells the page (a "bookingSuccessfulV2" message), and the page passes the booking on to here. This file then:
 *   1. checks with Cal.com that the booking really exists (so nobody can flood her with made-up bookings),
 *   2. KEEPS it in the site's own database (table `bookings`) — shown in /admin → Bookings,
 *   3. EMAILS Mrs. Eisenbach with the details, a calendar invitation (.ics, which Gmail puts on her Google
 *      Calendar) and an "Add to Google Calendar" button.
 *
 * Why (Dec 2026): she wrote that people booked and she got no email and nothing on her Google Calendar. Cal.com's
 * own emails and calendar link depend on the settings inside her Cal.com account, which this website cannot see.
 * This makes the website itself tell her about every booking made on it, whatever Cal.com does.
 */
import { esc, clean, json } from './lib.js';
import { strikes, strike } from './stats.js';

const PER_IP_HOUR = 10;
const MAIL_PER_DAY = 60;
const UID_OK = /^[A-Za-z0-9_-]{6,80}$/;
const EMAIL_OK = /^[^\s@<>"'(),;:\\]+@[^\s@<>"'(),;:\\]+\.[^\s@<>"'(),;:\\]{2,}$/;
const ipOf = (request) => { const ip = request.headers.get('cf-connecting-ip') || 'unknown'; return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip; };
const isoOk = (s) => { const t = Date.parse(s); return isNaN(t) ? '' : new Date(t).toISOString(); };

export const nyTime = (iso, opts) => { try { return new Date(iso).toLocaleString('en-US', Object.assign({ timeZone: 'America/New_York' }, opts)); } catch (e) { return iso; } };
const longWhen = (iso) => nyTime(iso, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const shortWhen = (iso) => nyTime(iso, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const icsStamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Ask Cal.com whether this booking exists. 'yes' (with its data when Cal.com shares it), 'no', or 'unknown'. */
async function checkWithCal(uid) {
  try {
    const r = await fetch('https://api.cal.com/v2/bookings/' + encodeURIComponent(uid), { headers: { 'cal-api-version': '2024-08-13' } });
    if (r.status === 404) return { found: 'no' };
    if (r.ok) {
      const j = await r.json().catch(() => null);
      return { found: 'yes', data: j && j.data && !Array.isArray(j.data) ? j.data : null };
    }
  } catch (e) { /* try the public page below */ }
  try {
    const r = await fetch('https://cal.com/booking/' + encodeURIComponent(uid), { redirect: 'manual' });
    if (r.status === 404) return { found: 'no' };
    if (r.status >= 200 && r.status < 400) return { found: 'yes', data: null };
  } catch (e) { /* unknown */ }
  return { found: 'unknown', data: null };
}

/** The booking's details from what the page sent, filled from Cal.com's own answer where it gave one. */
function detailsOf(b, cal) {
  const d = cal || {};
  const att = (d.attendees && d.attendees[0]) || {};
  const resp = d.bookingFieldsResponses || {};
  const pick = (...v) => v.find((x) => x != null && String(x).trim() !== '');
  const loc = pick(d.location, b.location);
  return {
    uid: b.uid,
    choice: clean(b.choice, 120),
    title: clean(pick(d.title, b.title), 300),
    start: isoOk(pick(d.start, d.startTime, b.start)),
    end: isoOk(pick(d.end, d.endTime, b.end)),
    name: clean(pick(att.name, resp.name, b.name), 160),
    email: clean(pick(att.email, resp.email, b.email), 200),
    phone: clean(pick(att.phoneNumber, resp.attendeePhoneNumber, b.phone), 60),
    notes: clean(String(pick(resp.notes, d.description, b.notes) || '').replace(/\r\n?/g, '\n'), 3000),
    location: clean(typeof loc === 'string' ? loc : '', 300),
    status: clean(pick(d.status, b.status), 40).toLowerCase(),
  };
}

function invite(env, k) {
  const now = icsStamp(new Date().toISOString());
  const desc = [k.name && 'Booked by: ' + k.name, k.email && 'Email: ' + k.email, k.phone && 'Phone: ' + k.phone, k.choice && 'Chose: ' + k.choice, k.notes && 'Notes: ' + k.notes, 'Booking: https://cal.com/booking/' + k.uid].filter(Boolean).join('\n');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//yancheinu.com//bookings//EN', 'METHOD:REQUEST', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:' + k.uid + '@yancheinu.com',
    'DTSTAMP:' + now,
    'DTSTART:' + icsStamp(k.start),
    'DTEND:' + icsStamp(k.end || new Date(Date.parse(k.start) + 3600000).toISOString()),
    'SUMMARY:' + icsText((k.choice || 'Session') + (k.name ? ' — ' + k.name : '')),
    'DESCRIPTION:' + icsText(desc),
    k.location ? 'LOCATION:' + icsText(k.location) : '',
    'ORGANIZER;CN=Yancheinu website:mailto:' + env.MAIL_FROM,
    'ATTENDEE;CN=Simy Eisenbach;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:' + env.CONTACT_TO,
    'STATUS:CONFIRMED', 'SEQUENCE:0',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', 'TRIGGER:-PT30M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean);
  // lines longer than 75 characters are folded, as calendars expect
  return lines.map((l) => { let out = ''; while (l.length > 74) { out += l.slice(0, 74) + '\r\n '; l = l.slice(74); } return out + l; }).join('\r\n') + '\r\n';
}

function googleLink(k) {
  const end = k.end || new Date(Date.parse(k.start) + 3600000).toISOString();
  const details = [k.name && 'Booked by: ' + k.name, k.email && 'Email: ' + k.email, k.phone && 'Phone: ' + k.phone, k.notes && 'Notes: ' + k.notes, 'https://cal.com/booking/' + k.uid].filter(Boolean).join('\n');
  const q = new URLSearchParams({ action: 'TEMPLATE', text: (k.choice || 'Session') + (k.name ? ' — ' + k.name : ''), dates: icsStamp(k.start) + '/' + icsStamp(end), details, ctz: 'America/New_York' });
  if (k.location) q.set('location', k.location);
  return 'https://calendar.google.com/calendar/render?' + q.toString();
}

/** Email one booking (or, with test:true, a sample) to Mrs. Eisenbach. Never throws. */
export async function mailBooking(env, k, { test = false } = {}) {
  if (!env.EMAIL || !env.CONTACT_TO || !env.MAIL_FROM) return { ok: false, note: 'email is not set up on this copy of the website' };
  const when = longWhen(k.start);
  const subject = (test ? 'Test: ' : '') + `New booking: ${k.name || 'someone'} — ${shortWhen(k.start)}`;
  const rows = [['When', when + ' (New York time)'], ['Appointment', k.choice || k.title], ['Name', k.name], ['Email', k.email], ['Phone', k.phone], ['Where', k.location], ['Notes', k.notes]].filter((r) => r[1]);
  const gcal = googleLink(k);
  const lead = test ? 'This is a test of the email you get when someone books on your website. A real booking looks exactly like this.' : 'Someone just booked an appointment on yancheinu.com.';
  const html =
    '<div style="font-family:Georgia,serif;max-width:580px;margin:0 auto;padding:24px;color:#26382C">' +
    '<div style="font-size:20px;color:#142E21;margin-bottom:4px">Yancheinu · new booking</div>' +
    `<div style="font-size:16px;margin-bottom:18px;color:#5D6E60">${esc(lead)}</div>` +
    '<table style="border-collapse:collapse">' + rows.map(([a, v]) =>
      '<tr><td style="padding:8px 16px 8px 0;color:#5D6E60;font-size:12px;text-transform:uppercase;letter-spacing:.06em;vertical-align:top;white-space:nowrap">' + esc(a) +
      '</td><td style="padding:8px 0;font-size:16px;white-space:pre-wrap" dir="auto">' + esc(v) + '</td></tr>').join('') + '</table>' +
    `<p style="margin:24px 0 8px"><a href="${esc(gcal)}" style="display:inline-block;background:#C9702E;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-family:Arial,sans-serif;font-size:15px">Add to Google Calendar</a></p>` +
    `<p style="margin-top:18px;font-size:13px;color:#5D6E60">The calendar invitation is also attached. ${k.email ? `Press Reply to write to ${esc(k.name || 'them')}. ` : ''}See the booking on Cal.com: <a href="https://cal.com/booking/${esc(k.uid)}" style="color:#C9702E">cal.com/booking/${esc(k.uid)}</a>. Every booking is also kept at <a href="https://yancheinu.com/admin/bookings" style="color:#C9702E">yancheinu.com/admin</a> → Bookings.</p></div>`;
  const text = lead + '\n\n' + rows.map(([a, v]) => `${a}: ${v}`).join('\n') + '\n\nAdd to Google Calendar: ' + gcal + '\n\nBooking on Cal.com: https://cal.com/booking/' + k.uid + '\nEvery booking is also kept at https://yancheinu.com/admin/bookings';
  const mail = { to: env.CONTACT_TO, from: { email: env.MAIL_FROM, name: 'Yancheinu website' }, subject, html, text };
  if (!test && EMAIL_OK.test(k.email)) mail.replyTo = k.email;
  const withInvite = Object.assign({}, mail, { attachments: [{ content: invite(env, k), filename: 'booking.ics', type: 'text/calendar; method=REQUEST', disposition: 'attachment' }] });
  try {
    await env.EMAIL.send(withInvite);
    return { ok: true, note: '' };
  } catch (e) {
    console.error(JSON.stringify({ message: 'booking email with invite failed, trying without', error: String((e && e.message) || e) }));
    try { await env.EMAIL.send(mail); return { ok: true, note: 'sent without the calendar file' }; } catch (e2) { return { ok: false, note: String((e2 && e2.message) || e2).slice(0, 200) }; }
  }
}

async function mailAndRecord(env, k) {
  let status;
  if ((await strikes(env, 'booking-mail')) >= MAIL_PER_DAY) status = 'not emailed: the daily email limit was reached';
  else {
    await strike(env, 'booking-mail', 86400);
    const r = await mailBooking(env, k);
    status = r.ok ? 'sent' + (r.note ? ' (' + r.note + ')' : '') : 'failed: ' + r.note;
  }
  try { await env.DB.prepare('UPDATE bookings SET mail = ? WHERE uid = ?').bind(status, k.uid).run(); } catch (e) { /* the booking itself is saved */ }
}

export async function handleBooking(request, env, ctx) {
  if (request.method !== 'POST') return json({ ok: false }, 405);
  try {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return json({ ok: false }, 403);
    const raw = await request.text();
    if (raw.length > 20000) return json({ ok: false }, 413);
    let b;
    try { b = JSON.parse(raw); } catch (e) { return json({ ok: false }, 400); }
    if (!b || !UID_OK.test(String(b.uid || ''))) return json({ ok: false }, 400);
    b.uid = String(b.uid);

    const ip = ipOf(request);
    if ((await strikes(env, 'booking:' + ip)) >= PER_IP_HOUR) return json({ ok: false }, 429);
    await strike(env, 'booking:' + ip, 3600);

    // already have it (the page may tell us twice) — nothing more to do
    const have = await env.DB.prepare('SELECT uid FROM bookings WHERE uid = ?').bind(b.uid).first().catch(() => null);
    if (have) return json({ ok: true, already: true });

    const cal = await checkWithCal(b.uid);
    if (cal.found === 'no') return json({ ok: false }, 404);
    const k = detailsOf(b, cal.data);
    if (!k.start) return json({ ok: false }, 400);

    await env.DB.prepare('INSERT OR IGNORE INTO bookings (uid, at, choice, title, start, end_at, name, email, phone, notes, location, status, verified, mail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(k.uid, Date.now(), k.choice, k.title, k.start, k.end, k.name, k.email, k.phone, k.notes, k.location, k.status, cal.found === 'yes' ? 1 : 0, 'sending').run();
    ctx.waitUntil(mailAndRecord(env, k));
    return json({ ok: true });
  } catch (err) {
    console.error(JSON.stringify({ message: 'booking notice failed', error: String((err && err.stack) || err) }));
    return json({ ok: false }, 500);
  }
}
