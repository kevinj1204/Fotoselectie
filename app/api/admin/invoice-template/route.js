import { handler, json, readJson } from '@/lib/api';
import { getTemplate, setTemplate, DEFAULT_TEMPLATE, TEMPLATE_PLACEHOLDERS } from '@/lib/invoice';
import { mailFrom, mailReplyTo, mailConfigured } from '@/lib/mail';

export const dynamic = 'force-dynamic';

export const GET = handler(async () => json({
  ...(await getTemplate()), defaults: DEFAULT_TEMPLATE, placeholders: TEMPLATE_PLACEHOLDERS,
  from: mailFrom(), reply_to: mailReplyTo(), mail_configured: mailConfigured(),
}), { admin: true });

export const PUT = handler(async (req) => json(await setTemplate(await readJson(req))), { admin: true });
