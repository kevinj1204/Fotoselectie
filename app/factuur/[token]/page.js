import { getPublicInvoice } from '@/lib/invoice';
import InvoiceForm from '@/components/InvoiceForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Factuurgegevens – Fotoselectie' };

export default async function InvoicePage({ params }) {
  const { token } = await params;
  const invoice = await getPublicInvoice(token);
  if (!invoice) {
    return (
      <>
        <header className="pub-header"><div className="eyebrow">The Light Portraits</div><h1>Factuurgegevens</h1></header>
        <main className="pub-wrap">
          <div className="card" style={{ textAlign: 'center' }}>
            <h2>Deze link werkt niet (meer)</h2>
            <p className="muted">Controleer of je de volledige link uit de mail hebt geopend, of neem contact op met The Light Portraits.</p>
          </div>
        </main>
      </>
    );
  }
  return <InvoiceForm token={token} invoice={invoice} />;
}
