import { handler, json, readJson, baseUrlFrom } from '@/lib/api';
import { HttpError } from '@/lib/service';
import { getInvoice, ensureInvoiceToken, invoiceUrl, markRequestedManually, adminSaveDetails, setInvoiced, adminSetEmail } from '@/lib/invoice';

export const dynamic = 'force-dynamic';

export const GET = handler(async (req, { params }) => {
  const { id } = await params;
  return json(await getInvoice(id));
}, { admin: true });

export const POST = handler(async (req, { params }) => {
  const { id } = await params;
  const body = await readJson(req);
  switch (body.action) {
    case 'link': {
      const token = await ensureInvoiceToken(id);
      if (body.mark_requested) await markRequestedManually(id);
      return json({ url: invoiceUrl(baseUrlFrom(req), token) });
    }
    case 'save_details':
      await adminSaveDetails(id, body.details || {});
      return json({ ok: true });
    case 'set_email':
      return json({ email: await adminSetEmail(id, body.email) });
    case 'mark_invoiced':
      await setInvoiced(id, true, body.invoice_number);
      return json({ ok: true });
    case 'unmark_invoiced':
      await setInvoiced(id, false);
      return json({ ok: true });
    default:
      throw new HttpError(422, 'Onbekende actie.');
  }
}, { admin: true });
