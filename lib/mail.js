import 'server-only';

// Versturen via Resend (https://resend.com). Instellen met RESEND_API_KEY in Vercel.
const API = () => (process.env.RESEND_API_URL || 'https://api.resend.com').replace(/\/$/, '');

export function mailConfigured() {
  return !!process.env.RESEND_API_KEY;
}

export function mailFrom() {
  return process.env.MAIL_FROM || 'The Light Portraits <info@thelightportraits.nl>';
}

export function mailReplyTo() {
  return process.env.MAIL_REPLY_TO || process.env.ADMIN_EMAIL || 'info@thelightportraits.nl';
}

async function call(path, body, idempotencyKey) {
  const res = await fetch(API() + path, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.message || data?.error || `Resend gaf fout ${res.status}`;
    throw new Error(String(msg).slice(0, 300));
  }
  return data;
}

/** Eén mail. Geeft { id } terug of gooit een fout. */
export async function sendMail({ to, subject, html, text, idempotencyKey }) {
  if (!mailConfigured()) throw new Error('Mail is nog niet ingesteld (RESEND_API_KEY ontbreekt in Vercel).');
  const data = await call('/emails', { from: mailFrom(), to: [to], reply_to: mailReplyTo(), subject, html, text }, idempotencyKey);
  return { id: data.id || null };
}

/** Meerdere mails in één keer (max 100 per verzoek). Geeft per mail { id } terug, in dezelfde volgorde. */
export async function sendBatch(messages, idempotencyKey) {
  if (!mailConfigured()) throw new Error('Mail is nog niet ingesteld (RESEND_API_KEY ontbreekt in Vercel).');
  const payload = messages.map((m) => ({ from: mailFrom(), to: [m.to], reply_to: mailReplyTo(), subject: m.subject, html: m.html, text: m.text }));
  const data = await call('/emails/batch', payload, idempotencyKey);
  const list = Array.isArray(data?.data) ? data.data : [];
  return messages.map((_, i) => ({ id: list[i]?.id || null }));
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Nette, eenvoudige HTML-mail in de huisstijl. */
export function layoutHtml({ bodyText, buttonText, buttonUrl, footer }) {
  const paragraphs = escapeHtml(bodyText).split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`).join('');
  const button = buttonUrl
    ? `<p style="margin:22px 0"><a href="${escapeHtml(buttonUrl)}" style="display:inline-block;background:#1d1b22;color:#ffffff;text-decoration:none;padding:13px 22px;border-radius:10px;font-weight:600">${escapeHtml(buttonText)}</a></p>
       <p style="margin:0 0 14px;font-size:13px;color:#6d6873">Werkt de knop niet? Kopieer dan deze link in je browser:<br><a href="${escapeHtml(buttonUrl)}" style="color:#9c7b4f;word-break:break-all">${escapeHtml(buttonUrl)}</a></p>`
    : '';
  return `<!doctype html><html lang="nl"><body style="margin:0;background:#f8f6f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#1d1b22">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8f6f2;padding:24px 12px"><tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e6e0d7;border-radius:14px">
      <tr><td style="background:#1d1b22;border-radius:14px 14px 0 0;padding:20px 24px;text-align:center">
        <div style="font-size:11px;letter-spacing:.28em;text-transform:uppercase;color:#d9c4a1">The Light Portraits</div>
        <div style="font-family:Georgia,serif;font-size:22px;color:#ffffff;margin-top:4px">Fotoselectie</div>
      </td></tr>
      <tr><td style="padding:24px;font-size:16px;line-height:1.55">${paragraphs}${button}</td></tr>
      ${footer ? `<tr><td style="padding:0 24px 20px;font-size:12px;color:#6d6873">${escapeHtml(footer)}</td></tr>` : ''}
    </table>
  </td></tr></table></body></html>`;
}
