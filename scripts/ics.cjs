/**
 * Builds an iCalendar file (RFC 5545) from calendar_feed()'s events, for the
 * "Add to calendar" link the web server answers at /cal/<token>.ics.
 *
 * Times are "floating" (no time zone): a stop at 10:00 shows at 10:00 wherever
 * the phone is, which is what a trip plan in local time means. Events without
 * a time are all-day. Lines are folded at 75 octets, as calendar apps expect.
 */

const pad = (n) => String(n).padStart(2, '0');
const day = (d) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.replace(/-/g, '') : null);
const time = (t) => (typeof t === 'string' && /^\d{2}:\d{2}$/.test(t) ? `${t.replace(':', '')}00` : null);

function nextDay(yyyymmdd) {
  const d = new Date(Date.UTC(+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6) - 1, +yyyymmdd.slice(6, 8) + 1));
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

function plusHour(yyyymmdd, hhmmss) {
  const d = new Date(Date.UTC(+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6) - 1, +yyyymmdd.slice(6, 8), +hhmmss.slice(0, 2) + 1, +hhmmss.slice(2, 4)));
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00`;
}

/** Text values: backslash, semicolon, comma and newlines escaped. */
function escapeText(v) {
  return String(v ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** One content line, folded so no line is longer than 75 octets (UTF-8), never inside a character. */
function fold(line) {
  const out = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, 'utf8');
    const limit = out.length ? 74 : 75; // continuation lines start with a space
    if (bytes + size > limit) {
      out.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join('\r\n ');
}

const PREFIX = { trip: '🧳 ', booking: '🎫 ', stop: '' };

/**
 * events: [{kind, id, trip_id, trip_name, title, start_day, start_time, end_day, end_time, location, notes, reference}]
 * opts: {name (the calendar's name), domain (for UIDs), origin (the web app, for links), now (Date)}
 */
function buildCalendar(events, opts) {
  const now = opts.now ?? new Date();
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${escapeText(opts.domain)}//Trip calendar//EN`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(opts.name)}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
  ];
  for (const e of events) {
    const startDay = day(e.start_day);
    if (!startDay || !e.id) continue;
    const endDay = day(e.end_day) ?? startDay;
    const start = time(e.start_time);
    const end = time(e.end_time);
    const link =
      e.kind === 'stop' ? `${opts.origin}/trip/${e.trip_id}/plan/${e.id}` : e.kind === 'booking' ? `${opts.origin}/trip/${e.trip_id}/bookings` : `${opts.origin}/trip/${e.trip_id}`;
    const description = [e.kind === 'trip' ? null : e.trip_name, e.reference ? `Booking code: ${e.reference}` : null, e.notes, link].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${e.kind}-${e.id}@${opts.domain}`, `DTSTAMP:${stamp}`);
    if (start) {
      lines.push(`DTSTART:${startDay}T${start}`);
      // An end before the start (a mistake, or past midnight without an end day) becomes an hour long.
      const endAt = end ? `${endDay}T${end}` : null;
      lines.push(`DTEND:${endAt && endAt > `${startDay}T${start}` ? endAt : plusHour(startDay, start)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${startDay}`, `DTEND;VALUE=DATE:${nextDay(endDay >= startDay ? endDay : startDay)}`);
    }
    lines.push(`SUMMARY:${escapeText(`${PREFIX[e.kind] ?? ''}${e.title}`)}`);
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    lines.push(`DESCRIPTION:${escapeText(description)}`, `URL:${link}`);
    // A reminder in the calendar app too: an hour before a plan stop, three before a booking (a journey or check-in).
    if (start && (e.kind === 'stop' || e.kind === 'booking')) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(e.title)}`, `TRIGGER:${e.kind === 'stop' ? '-PT1H' : '-PT3H'}`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

module.exports = { buildCalendar, escapeText, fold };
