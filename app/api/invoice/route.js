import { handler, json, readJson, baseUrlFrom } from '@/lib/api';
import { saveDetailsByToken } from '@/lib/invoice';

export const dynamic = 'force-dynamic';

export const POST = handler(async (req) => {
  const body = await readJson(req);
  const invoice = await saveDetailsByToken(String(body.token || ''), body.details || {}, baseUrlFrom(req));
  return json({ ok: true, invoice });
});
