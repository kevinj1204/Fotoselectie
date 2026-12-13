import 'server-only';
import crypto from 'node:crypto';
import { query, tx, audit } from './db';
import { HttpError } from './service';
import { cleanText, cleanEmail, isValidEmail, formatEuro } from './validation';
import { sendMail, sendBatch, mailConfigured, layoutHtml } from './mail';
import { formatShort } from './time';

/* ------------------------------------------------------------------ */
/* Velden van de factuurgegevens                                       */
/* ------------------------------------------------------------------ */

export const INVOICE_FIELDS = [
  { key: 'name', label: 'Factuur op naam van', required: true, max: 120 },
  { key: 'company', label: 'Bedrijfsnaam', required: false, max: 120 },
  { key: 'street', label: 'Straat en huisnummer', required: true, max: 160 },
  { key: 'postal_code', label: 'Postcode', required: true, max: 20 },
  { key: 'city', label: 'Plaats', required: true, max: 80 },
  { key: 'country', label: 'Land', required: true, max: 60 },
  { key: 'email', label: 'E-mailadres', required: true, max: 160 },
  { key: 'phone', label: 'Telefoonnummer', required: false, max: 30 },
  { key: 'note', label: 'Opmerking', required: false, max: 500 },
];

export function validateInvoiceDetails(input = {}) {
  const values = {};
  const errors = {};
  for (const f of INVOICE_FIELDS) {
    let v = f.key === 'email' ? cleanEmail(input[f.key]) : f.key === 'note'
      ? String(input[f.key] ?? '').trim().slice(0, f.max)
      : cleanText(input[f.key], f.max);
    if (f.key === 'postal_code') v = v.toUpperCase();
    values[f.key] = v;
    if (f.required && !v) errors[f.key] = `Vul ${f.label.toLowerCase()} in.`;
  }
  if (values.email && !isValidEmail(values.email)) errors.email = 'Dit e-mailadres lijkt niet te kloppen.';
  if (values.country === 'Nederland' && values.postal_code && !/^[1-9][0-9]{3}\s?[A-Z]{2}$/.test(values.postal_code)) {
    errors.postal_code = 'Een Nederlandse postcode ziet eruit als 1234 AB.';
  }
  if (values.country === 'Nederland' && /^[1-9][0-9]{3}[A-Z]{2}$/.test(values.postal_code)) {
    values.postal_code = values.postal_code.slice(0, 4) + ' ' + values.postal_code.slice(4);
  }
  return { values, errors };
}

/* ------------------------------------------------------------------ */
/* Status                                                              */
/* ------------------------------------------------------------------ */

export function invoiceStatus(row) {
  if (row.invoiced_at) return { key: 'invoiced', label: 'Gefactureerd' };
  if (row.invoice_details_at) return { key: 'received', label: 'Gegevens ontvangen' };
  if (row.invoice_requested_at) return { key: 'requested', label: 'Wacht op gegevens' };
  return { key: 'none', label: 'Nog geen verzoek' };
}

function allPaidCodes(row) {
  return row.extra_photo_codes || [];
}

function fotoWoord(n) {
  return n === 1 ? '1 foto' : `${n} foto's`;
}

/** Tekst die je zo in je factuurprogramma kunt plakken als factuurregel. */
export function invoiceLine(row) {
  const n = row.extra_photo_count;
  const kind = row.photo_code ? 'extra ' : '';
  return `${n} ${kind}${n === 1 ? 'foto' : "foto's"} – ${row.shoot_name} ${row.province} (${allPaidCodes(row).join(', ')}) à ${formatEuro(row.extra_photo_price_each)}`;
}

/* ------------------------------------------------------------------ */
/* Mailtekst (instelbaar door beheerder)                               */
/* ------------------------------------------------------------------ */

export const DEFAULT_TEMPLATE = {
  subject: "Je factuurgegevens voor je foto's – {shoot}",
  body: `Hoi {voornaam},

Bedankt voor je bestelling van {aantal_fotos} bij {shoot} ({provincie}): {fotos}.
Het totaalbedrag is {bedrag}.

Om je factuur te kunnen maken hebben we nog een paar gegevens van je nodig. Wil je die via de knop hieronder invullen? Dat duurt maar een minuutje.

Met vriendelijke groet,
The Light Portraits`,
};

export const TEMPLATE_PLACEHOLDERS = ['{voornaam}', '{achternaam}', '{shoot}', '{provincie}', '{fotos}', '{aantal_fotos}', '{bedrag}'];

export async function getTemplate() {
  const { rows } = await query(`SELECT key, value FROM settings WHERE key IN ('invoice_mail_subject','invoice_mail_body')`);
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return { subject: m.invoice_mail_subject || DEFAULT_TEMPLATE.subject, body: m.invoice_mail_body || DEFAULT_TEMPLATE.body };
}

export async function setTemplate({ subject, body }) {
  const s = String(subject || '').trim().slice(0, 200);
  const b = String(body || '').replace(/\r\n/g, '\n').trim().slice(0, 5000);
  if (!s || !b) throw new HttpError(422, 'Onderwerp en tekst mogen niet leeg zijn.');
  for (const [k, v] of [['invoice_mail_subject', s], ['invoice_mail_body', b]]) {
    await query(`INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, now())
                 ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [k, v]);
  }
  await audit('update', 'settings', 'invoice_mail_template');
  return { subject: s, body: b };
}

function fill(text, row) {
  const map = {
    '{voornaam}': row.first_name,
    '{achternaam}': row.last_name,
    '{shoot}': row.shoot_name,
    '{provincie}': row.province,
    '{fotos}': allPaidCodes(row).join(', '),
    '{aantal_fotos}': fotoWoord(row.extra_photo_count),
    '{bedrag}': formatEuro(row.extra_photo_total),
  };
  return String(text).replace(/\{[a-z_]+\}/g, (m) => (m in map ? map[m] : m));
}

export function renderRequestMail(template, row, url) {
  const subject = fill(template.subject, row);
  const body = fill(template.body, row);
  const html = layoutHtml({
    bodyText: body,
    buttonText: 'Factuurgegevens invullen',
    buttonUrl: url,
    footer: 'Je ontvangt deze mail omdat je via de Fotoselectie betaalde foto’s hebt gekozen. Je gegevens worden alleen gebruikt voor je factuur.',
  });
  const text = `${body}\n\nVul je gegevens in via: ${url}\n`;
  return { subject, html, text };
}

/* ------------------------------------------------------------------ */
/* Ophalen                                                             */
/* ------------------------------------------------------------------ */

const BASE_SELECT = `SELECT s.*, sh.name AS shoot_name FROM submissions s JOIN shoots sh ON sh.id = s.shoot_id`;

function shape(row) {
  return {
    ...row,
    extra_photo_price_each: Number(row.extra_photo_price_each),
    extra_photo_total: Number(row.extra_photo_total),
    invoice_status: invoiceStatus(row),
    invoice_line: invoiceLine({ ...row, extra_photo_price_each: Number(row.extra_photo_price_each) }),
  };
}

export async function listInvoices(params = {}) {
  const where = ['s.deleted_at IS NULL', 's.extra_photo_count > 0'];
  const args = [];
  if (params.shoot_id) { args.push(params.shoot_id); where.push(`s.shoot_id = $${args.length}::uuid`); }
  if (params.province) { args.push(params.province); where.push(`s.province = $${args.length}`); }
  if (params.status === 'with_details') where.push('s.invoice_details_at IS NOT NULL');
  const st = params.status;
  if (st === 'none') where.push('s.invoice_requested_at IS NULL AND s.invoice_details_at IS NULL AND s.invoiced_at IS NULL');
  if (st === 'requested') where.push('s.invoice_requested_at IS NOT NULL AND s.invoice_details_at IS NULL AND s.invoiced_at IS NULL');
  if (st === 'received') where.push('s.invoice_details_at IS NOT NULL AND s.invoiced_at IS NULL');
  if (st === 'invoiced') where.push('s.invoiced_at IS NOT NULL');
  if (st === 'open') where.push('s.invoiced_at IS NULL');
  if (params.q) {
    const q = String(params.q).trim().slice(0, 80);
    if (q) {
      args.push(`%${q.replace(/[\\%_]/g, (m) => '\\' + m)}%`);
      const i = `$${args.length}`;
      where.push(`(s.first_name ILIKE ${i} OR s.last_name ILIKE ${i} OR (s.first_name || ' ' || s.last_name) ILIKE ${i}
                  OR s.email ILIKE ${i} OR array_to_string(s.extra_photo_codes, ' ') ILIKE ${i}
                  OR s.invoice_details::text ILIKE ${i} OR s.invoice_number ILIKE ${i})`);
    }
  }
  const { rows } = await query(
    `${BASE_SELECT} WHERE ${where.join(' AND ')}
      ORDER BY (s.invoice_details_at IS NOT NULL AND s.invoiced_at IS NULL) DESC, s.invoiced_at NULLS FIRST,
               lower(s.last_name), lower(s.first_name) LIMIT 5000`,
    args
  );
  const counts = await query(
    `SELECT count(*) FILTER (WHERE invoice_requested_at IS NULL AND invoice_details_at IS NULL AND invoiced_at IS NULL)::int AS none,
            count(*) FILTER (WHERE invoice_requested_at IS NOT NULL AND invoice_details_at IS NULL AND invoiced_at IS NULL)::int AS requested,
            count(*) FILTER (WHERE invoice_details_at IS NOT NULL AND invoiced_at IS NULL)::int AS received,
            count(*) FILTER (WHERE invoiced_at IS NOT NULL)::int AS invoiced,
            COALESCE(sum(extra_photo_total) FILTER (WHERE invoiced_at IS NULL), 0)::numeric AS open_amount
       FROM submissions WHERE deleted_at IS NULL AND extra_photo_count > 0`
  );
  return {
    invoices: rows.map(shape),
    counts: { ...counts.rows[0], open_amount: Number(counts.rows[0].open_amount) },
    mail_configured: mailConfigured(),
  };
}

export async function getInvoice(id) {
  const { rows } = await query(`${BASE_SELECT} WHERE s.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'Inzending niet gevonden.');
  const log = await query(`SELECT kind, to_email, subject, status, error, created_at FROM mail_log WHERE submission_id = $1 ORDER BY created_at DESC LIMIT 20`, [id]);
  return { ...shape(rows[0]), mail_log: log.rows };
}

/* ------------------------------------------------------------------ */
/* Link + mail                                                         */
/* ------------------------------------------------------------------ */

function newInvoiceToken() {
  return crypto.randomBytes(18).toString('base64url');
}

export async function ensureInvoiceToken(id) {
  const { rows } = await query(
    `UPDATE submissions SET invoice_token = COALESCE(invoice_token, $2) WHERE id = $1 AND extra_photo_count > 0 RETURNING invoice_token`,
    [id, newInvoiceToken()]
  );
  if (!rows[0]) throw new HttpError(404, "Inzending niet gevonden of zonder betaalde foto's.");
  return rows[0].invoice_token;
}

export function invoiceUrl(baseUrl, token) {
  return `${baseUrl.replace(/\/$/, '')}/factuur/${token}`;
}

export async function markRequestedManually(id) {
  await query(`UPDATE submissions SET invoice_requested_at = COALESCE(invoice_requested_at, now()) WHERE id = $1`, [id]);
}

/** Verstuur verzoekmails. Geeft per id het resultaat terug. */
export async function sendInvoiceRequests(ids, baseUrl) {
  if (!Array.isArray(ids) || !ids.length) throw new HttpError(422, 'Geen inzendingen gekozen.');
  if (ids.length > 300) throw new HttpError(422, 'Maximaal 300 tegelijk.');
  if (!mailConfigured()) throw new HttpError(422, 'Mail is nog niet ingesteld: zet RESEND_API_KEY in Vercel (zie handleiding).');
  const template = await getTemplate();
  const results = [];
  const toSend = [];

  for (const id of ids) {
    const { rows } = await query(`${BASE_SELECT} WHERE s.id = $1 AND s.deleted_at IS NULL`, [id]);
    const row = rows[0];
    if (!row) { results.push({ id, ok: false, error: 'Niet gevonden' }); continue; }
    if (!(row.extra_photo_count > 0)) { results.push({ id, ok: false, error: "Geen betaalde foto's" }); continue; }
    if (row.invoiced_at) { results.push({ id, ok: false, error: 'Al gefactureerd' }); continue; }
    if (!row.email) { results.push({ id, ok: false, error: 'Geen e-mailadres bekend' }); continue; }
    const token = await ensureInvoiceToken(id);
    const mail = renderRequestMail(template, row, invoiceUrl(baseUrl, token));
    toSend.push({ id, to: row.email, ...mail });
  }

  for (let i = 0; i < toSend.length; i += 100) {
    const chunk = toSend.slice(i, i + 100);
    try {
      const sent = chunk.length === 1
        ? [await sendMail({ to: chunk[0].to, subject: chunk[0].subject, html: chunk[0].html, text: chunk[0].text, idempotencyKey: `inv-${chunk[0].id}-${Date.now()}` })]
        : await sendBatch(chunk, `inv-batch-${Date.now()}-${i}`);
      for (let j = 0; j < chunk.length; j++) {
        const m = chunk[j];
        await query(`UPDATE submissions SET invoice_requested_at = now(), invoice_request_count = invoice_request_count + 1 WHERE id = $1`, [m.id]);
        await query(`INSERT INTO mail_log (submission_id, kind, to_email, subject, status, provider_id) VALUES ($1,'invoice_request',$2,$3,'sent',$4)`,
          [m.id, m.to, m.subject, sent[j]?.id || null]);
        results.push({ id: m.id, ok: true });
      }
    } catch (e) {
      for (const m of chunk) {
        await query(`INSERT INTO mail_log (submission_id, kind, to_email, subject, status, error) VALUES ($1,'invoice_request',$2,$3,'failed',$4)`,
          [m.id, m.to, m.subject, e.message]);
        results.push({ id: m.id, ok: false, error: e.message });
      }
    }
  }
  await audit('send_invoice_requests', 'submission', null, { count: results.filter((r) => r.ok).length });
  return { results, sent: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
}

/* ------------------------------------------------------------------ */
/* Publiek: gegevens invullen                                          */
/* ------------------------------------------------------------------ */

function publicInvoice(row) {
  return {
    first_name: row.first_name,
    last_name: row.last_name,
    shoot_name: row.shoot_name,
    province: row.province,
    codes: allPaidCodes(row),
    count: row.extra_photo_count,
    price_each: Number(row.extra_photo_price_each),
    total: Number(row.extra_photo_total),
    has_main: !!row.photo_code,
    details: row.invoice_details || null,
    details_at: row.invoice_details_at,
    invoiced: !!row.invoiced_at,
    default_email: row.email || '',
  };
}

export async function getPublicInvoice(token) {
  if (!token || typeof token !== 'string' || token.length > 64) return null;
  const { rows } = await query(`${BASE_SELECT} WHERE s.invoice_token = $1 AND s.deleted_at IS NULL`, [token]);
  return rows[0] ? publicInvoice(rows[0]) : null;
}

export async function saveDetailsByToken(token, input, baseUrl = '') {
  const { values, errors } = validateInvoiceDetails(input);
  if (Object.keys(errors).length) throw new HttpError(422, 'Controleer de gemarkeerde velden.', { errors });
  const row = await tx(async (client) => {
    const { rows } = await client.query(`${BASE_SELECT} WHERE s.invoice_token = $1 AND s.deleted_at IS NULL FOR UPDATE OF s`, [token]);
    const r = rows[0];
    if (!r) throw new HttpError(404, 'Deze link werkt niet (meer). Neem contact op met The Light Portraits.');
    if (r.invoiced_at) throw new HttpError(409, 'Je factuur is al gemaakt. Wil je iets laten aanpassen? Neem dan contact op met The Light Portraits.');
    const updated = await client.query(
      `UPDATE submissions SET invoice_details = $2, invoice_details_at = now() WHERE id = $1 RETURNING *`,
      [r.id, JSON.stringify(values)]
    );
    return { ...updated.rows[0], shoot_name: r.shoot_name, wasUpdate: !!r.invoice_details_at };
  });
  await notifyAdmin(row, values, baseUrl).catch(() => {});
  return publicInvoice(row);
}

async function notifyAdmin(row, d, baseUrl) {
  const to = process.env.INVOICE_NOTIFY_EMAIL || process.env.ADMIN_EMAIL;
  if (!to || !mailConfigured()) return;
  const subject = `${row.wasUpdate ? 'Factuurgegevens aangepast' : 'Factuurgegevens ontvangen'}: ${row.first_name} ${row.last_name}`;
  const lines = INVOICE_FIELDS.filter((f) => d[f.key]).map((f) => `${f.label}: ${d[f.key]}`).join('\n');
  const body = `${row.first_name} ${row.last_name} heeft factuurgegevens ${row.wasUpdate ? 'aangepast' : 'ingevuld'} (${row.shoot_name}, ${row.province}).\n\n${lines}\n\nFactuurregel: ${invoiceLine({ ...row, extra_photo_price_each: Number(row.extra_photo_price_each) })}\nTotaal: ${formatEuro(row.extra_photo_total)}`;
  const base = baseUrl || process.env.PUBLIC_BASE_URL || '';
  const sent = await sendMail({
    to, subject,
    html: layoutHtml({ bodyText: body, buttonText: 'Open Facturen in beheer', buttonUrl: base ? `${base.replace(/\/$/, '')}/admin` : null }),
    text: body,
  });
  await query(`INSERT INTO mail_log (submission_id, kind, to_email, subject, status, provider_id) VALUES ($1,'admin_notify',$2,$3,'sent',$4)`,
    [row.id, to, subject, sent.id]);
}

/* ------------------------------------------------------------------ */
/* Beheer: gegevens zelf invullen, gefactureerd markeren               */
/* ------------------------------------------------------------------ */

export async function adminSaveDetails(id, input) {
  const { values, errors } = validateInvoiceDetails(input);
  if (Object.keys(errors).length) throw new HttpError(422, 'Controleer de gemarkeerde velden.', { errors });
  const { rowCount } = await query(
    `UPDATE submissions SET invoice_details = $2, invoice_details_at = COALESCE(invoice_details_at, now()) WHERE id = $1 AND extra_photo_count > 0`,
    [id, JSON.stringify(values)]
  );
  if (!rowCount) throw new HttpError(404, 'Inzending niet gevonden.');
  await audit('admin_invoice_details', 'submission', id);
}

/** E-mailadres corrigeren (bv. typfout). Staat hetzelfde foute adres ook in de factuurgegevens, dan wordt dat mee aangepast. */
export async function adminSetEmail(id, email) {
  const e = cleanEmail(email);
  if (!isValidEmail(e)) throw new HttpError(422, 'Dit e-mailadres lijkt niet te kloppen.', { errors: { email: 'Dit e-mailadres lijkt niet te kloppen.' } });
  const { rows } = await query(
    `UPDATE submissions s SET email = $2,
            invoice_details = CASE WHEN s.invoice_details IS NOT NULL AND lower(s.invoice_details->>'email') = lower(COALESCE(old.email, ''))
                                   THEN jsonb_set(s.invoice_details, '{email}', to_jsonb($2::text)) ELSE s.invoice_details END,
            updated_at = now()
       FROM submissions old WHERE old.id = s.id AND s.id = $1
     RETURNING s.email`,
    [id, e]
  );
  if (!rows[0]) throw new HttpError(404, 'Inzending niet gevonden.');
  await audit('set_email', 'submission', id);
  return rows[0].email;
}

export async function setInvoiced(id, invoiced, invoiceNumber) {
  const nr = String(invoiceNumber || '').trim().slice(0, 40) || null;
  const { rowCount } = invoiced
    ? await query(`UPDATE submissions SET invoiced_at = COALESCE(invoiced_at, now()), invoice_number = $2 WHERE id = $1 AND extra_photo_count > 0`, [id, nr])
    : await query(`UPDATE submissions SET invoiced_at = NULL, invoice_number = NULL WHERE id = $1`, [id]);
  if (!rowCount) throw new HttpError(404, 'Inzending niet gevonden.');
  await audit(invoiced ? 'mark_invoiced' : 'unmark_invoiced', 'submission', id);
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

export function invoiceExportRows(list) {
  return list.map((s) => {
    const d = s.invoice_details || {};
    return {
      status: s.invoice_status.label,
      invoice_number: s.invoice_number || '',
      participant: `${s.first_name} ${s.last_name}`,
      shoot: s.shoot_name,
      province: s.province,
      name: d.name || '',
      company: d.company || '',
      street: d.street || '',
      postal_code: d.postal_code || '',
      city: d.city || '',
      country: d.country || '',
      email: d.email || s.email || '',
      phone: d.phone || '',
      line: s.invoice_line,
      count: s.extra_photo_count,
      price_each: s.extra_photo_price_each,
      total: s.extra_photo_total,
      codes: (s.extra_photo_codes || []).join(', '),
      note: d.note || '',
      requested_at: s.invoice_requested_at ? formatShort(s.invoice_requested_at) : '',
      details_at: s.invoice_details_at ? formatShort(s.invoice_details_at) : '',
      invoiced_at: s.invoiced_at ? formatShort(s.invoiced_at) : '',
    };
  });
}

export const INVOICE_COLUMNS = [
  { header: 'Status', key: 'status', width: 18 },
  { header: 'Factuurnummer', key: 'invoice_number', width: 14 },
  { header: 'Deelnemer', key: 'participant', width: 22 },
  { header: 'Shoot', key: 'shoot', width: 22 },
  { header: 'Provincie/regio', key: 'province', width: 16 },
  { header: 'Factuur op naam van', key: 'name', width: 24 },
  { header: 'Bedrijfsnaam', key: 'company', width: 20 },
  { header: 'Straat en huisnummer', key: 'street', width: 26 },
  { header: 'Postcode', key: 'postal_code', width: 10 },
  { header: 'Plaats', key: 'city', width: 16 },
  { header: 'Land', key: 'country', width: 14 },
  { header: 'E-mailadres', key: 'email', width: 26 },
  { header: 'Telefoon', key: 'phone', width: 14 },
  { header: 'Factuurregel', key: 'line', width: 60 },
  { header: 'Aantal', key: 'count', width: 8 },
  { header: 'Prijs per foto (EUR)', key: 'price_each', width: 16 },
  { header: 'Totaal (EUR)', key: 'total', width: 12 },
  { header: 'Fotonummers', key: 'codes', width: 30 },
  { header: 'Opmerking', key: 'note', width: 30 },
  { header: 'Verzoek verstuurd', key: 'requested_at', width: 18 },
  { header: 'Gegevens ontvangen', key: 'details_at', width: 18 },
  { header: 'Gefactureerd op', key: 'invoiced_at', width: 18 },
];

/* ------------------------------------------------------------------ */
/* Export relaties voor het boekhoudprogramma (template relaties-import) */
/* ------------------------------------------------------------------ */

export const RELATION_COLUMNS = [
  { header: 'Naam', key: 'naam', width: 28 },
  { header: 'Contactpersoon', key: 'contactpersoon', width: 24 },
  { header: 'E-mailadres', key: 'email', width: 30 },
  { header: 'Telefoonnummer', key: 'telefoon', width: 16 },
  { header: 'Adres', key: 'adres', width: 28 },
  { header: 'Postcode', key: 'postcode', width: 10 },
  { header: 'Stad', key: 'stad', width: 18 },
  { header: 'Land', key: 'land', width: 14 },
  { header: 'Kvk-nummer', key: 'kvk', width: 12 },
  { header: 'Btw-nummer', key: 'btw', width: 14 },
  { header: 'Iban', key: 'iban', width: 20 },
  { header: 'Notities', key: 'notities', width: 70 },
];

/**
 * Eén regel per relatie. Iemand die bij meerdere shoots bestelde (zelfde naam + e-mail)
 * komt één keer in het bestand, met alle bestellingen in de notities.
 */
export function relationRows(list) {
  const map = new Map();
  for (const s of list) {
    const d = s.invoice_details || {};
    const participant = `${s.first_name} ${s.last_name}`;
    const invoiceName = d.name || participant;
    const naam = d.company || invoiceName;
    let contact = '';
    if (d.company) contact = invoiceName;
    else if (invoiceName.toLowerCase() !== participant.toLowerCase()) contact = participant;
    const email = d.email || s.email || '';
    const order = `${s.invoice_line} = ${formatEuro(s.extra_photo_total)}${s.invoice_number ? ` (factuur ${s.invoice_number})` : ''}`;
    const key = `${naam.toLowerCase()}|${email.toLowerCase()}`;
    if (!map.has(key)) {
      map.set(key, {
        naam, contactpersoon: contact, email, telefoon: d.phone || '',
        adres: d.street || '', postcode: d.postal_code || '', stad: d.city || '', land: d.country || '',
        kvk: '', btw: '', iban: '',
        _orders: [], _notes: [], _participant: participant,
      });
    }
    const r = map.get(key);
    r._orders.push(order);
    if (d.note) r._notes.push(d.note);
  }
  return [...map.values()].map((r) => {
    const parts = [`Fotoselectie – deelnemer: ${r._participant}`, ...r._orders];
    if (r._notes.length) parts.push(`Opmerking: ${r._notes.join(' / ')}`);
    const { _orders, _notes, _participant, ...rest } = r;
    const out = { ...rest, notities: parts.join(' | ') };
    // Lege velden als echt lege cel; gewone spaties (geen harde spaties uit de euro-opmaak)
    for (const k of Object.keys(out)) out[k] = out[k] ? String(out[k]).replace(/\u00a0/g, ' ') : null;
    return out;
  });
}
