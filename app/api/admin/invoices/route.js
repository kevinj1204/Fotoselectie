import { handler, json } from '@/lib/api';
import { listInvoices } from '@/lib/invoice';

export const dynamic = 'force-dynamic';

export const GET = handler(async (req) => {
  const params = Object.fromEntries(new URL(req.url).searchParams);
  return json(await listInvoices(params));
}, { admin: true });
