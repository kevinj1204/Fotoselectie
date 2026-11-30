import { handler, json, readJson, baseUrlFrom } from '@/lib/api';
import { sendInvoiceRequests } from '@/lib/invoice';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const POST = handler(async (req) => {
  const { ids } = await readJson(req);
  return json(await sendInvoiceRequests(ids, baseUrlFrom(req)));
}, { admin: true });
