'use client';
import { useState } from 'react';
import { formatEuro } from '@/lib/validation';
import { formatDateTime } from '@/lib/time';

const COUNTRIES = ['Nederland', 'België', 'Curaçao', 'Aruba', 'Sint Maarten', 'Bonaire', 'Sint Eustatius', 'Saba', 'Duitsland'];

export const DETAIL_FIELDS = [
  { key: 'name', label: 'Factuur op naam van', required: true, autoComplete: 'name',
    hint: 'Jonger dan 18? Vul dan gerust de naam van je ouder of verzorger in.' },
  { key: 'company', label: 'Bedrijfsnaam', autoComplete: 'organization', hint: 'Alleen als de factuur op een bedrijf moet.' },
  { key: 'street', label: 'Straat en huisnummer', required: true, autoComplete: 'street-address' },
  { key: 'postal_code', label: 'Postcode', required: true, autoComplete: 'postal-code', half: true },
  { key: 'city', label: 'Plaats', required: true, autoComplete: 'address-level2', half: true },
  { key: 'country', label: 'Land', required: true, type: 'country' },
  { key: 'email', label: 'E-mailadres', required: true, autoComplete: 'email', inputType: 'email', hint: 'Hierheen sturen we de factuur.' },
  { key: 'phone', label: 'Telefoonnummer', autoComplete: 'tel', inputType: 'tel' },
  { key: 'note', label: 'Opmerking', type: 'textarea' },
];

/** Herbruikbare velden (ook gebruikt in het beheer). */
export function DetailFields({ values, setValue, errors, idPrefix = 'inv' }) {
  const rows = [];
  for (let i = 0; i < DETAIL_FIELDS.length; i++) {
    const f = DETAIL_FIELDS[i];
    const render = (ff) => (
      <div className="field" key={ff.key} style={ff.half ? { marginTop: 0 } : undefined}>
        <label className="label" htmlFor={`${idPrefix}-${ff.key}`}>
          {ff.label}{ff.required ? <span className="req">*</span> : <span className="muted small" style={{ fontWeight: 400 }}> (optioneel)</span>}
        </label>
        {ff.type === 'textarea' ? (
          <textarea id={`${idPrefix}-${ff.key}`} className="input" rows={2} value={values[ff.key] || ''} onChange={(e) => setValue(ff.key, e.target.value)} />
        ) : ff.type === 'country' ? (
          <>
            <input id={`${idPrefix}-${ff.key}`} className={`input${errors[ff.key] ? ' has-error' : ''}`} list={`${idPrefix}-countries`} autoComplete="country-name"
              value={values[ff.key] || ''} onChange={(e) => setValue(ff.key, e.target.value)} aria-invalid={!!errors[ff.key]} />
            <datalist id={`${idPrefix}-countries`}>{COUNTRIES.map((c) => <option key={c} value={c} />)}</datalist>
          </>
        ) : (
          <input id={`${idPrefix}-${ff.key}`} type={ff.inputType || 'text'} className={`input${errors[ff.key] ? ' has-error' : ''}`}
            autoComplete={ff.autoComplete} value={values[ff.key] || ''} aria-invalid={!!errors[ff.key]}
            onChange={(e) => setValue(ff.key, e.target.value)} />
        )}
        {ff.hint && <div className="hint">{ff.hint}</div>}
        {errors[ff.key] && <div className="error-text">{errors[ff.key]}</div>}
      </div>
    );
    if (f.half && DETAIL_FIELDS[i + 1]?.half) {
      rows.push(<div className="grid2 field" key={f.key + '-row'}>{render(f)}{render(DETAIL_FIELDS[i + 1])}</div>);
      i++;
    } else rows.push(render(f));
  }
  return <>{rows}</>;
}

export default function InvoiceForm({ token, invoice }) {
  const [values, setValues] = useState(() => ({
    country: 'Nederland',
    name: `${invoice.first_name} ${invoice.last_name}`,
    email: invoice.default_email,
    ...(invoice.details || {}),
  }));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const setValue = (k, v) => {
    setValues((x) => ({ ...x, [k]: v }));
    if (errors[k]) setErrors((e) => { const n = { ...e }; delete n[k]; return n; });
  };

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/invoice', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, details: values }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) { setDone(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }
      else { setErrors(data.errors || {}); setError(data.error || 'Opslaan is niet gelukt. Probeer het opnieuw.'); }
    } catch {
      setError('Geen verbinding. Controleer je internet en probeer het opnieuw; je gegevens blijven staan.');
    } finally { setBusy(false); }
  }

  const header = (
    <header className="pub-header">
      <div className="eyebrow">The Light Portraits</div>
      <h1>Factuurgegevens</h1>
      <div className="shoot">{invoice.shoot_name} · {invoice.province}</div>
    </header>
  );

  const order = (
    <div className="card summary">
      <h2>Jouw bestelling</h2>
      <dl>
        <dt>Naam</dt><dd>{invoice.first_name} {invoice.last_name}</dd>
        <dt>{invoice.has_main ? "Extra foto's" : "Foto's"}</dt><dd className="code">{invoice.codes.join(', ')}</dd>
        <dt>Aantal</dt><dd>{invoice.count} × {formatEuro(invoice.price_each)}</dd>
        <dt>Totaal</dt><dd>{formatEuro(invoice.total)}</dd>
      </dl>
    </div>
  );

  if (invoice.invoiced) {
    return (
      <>{header}<main className="pub-wrap">
        <div className="card" style={{ textAlign: 'center' }}>
          <h2>Je factuur is al gemaakt</h2>
          <p className="muted">Wil je iets laten aanpassen? Neem dan contact op met The Light Portraits via info@thelightportraits.nl.</p>
        </div>
        {order}
      </main></>
    );
  }

  if (done) {
    return (
      <>{header}<main className="pub-wrap">
        <div className="card success">
          <div className="check" aria-hidden="true">✓</div>
          <h2>Bedankt! Je gegevens zijn ontvangen.</h2>
          <p className="muted">We maken je factuur en sturen die naar {values.email}. Je kunt deze pagina sluiten.</p>
          <button className="btn btn-outline" onClick={() => setDone(false)}>Gegevens nog aanpassen</button>
        </div>
        {order}
      </main></>
    );
  }

  return (
    <>{header}<main className="pub-wrap">
      {order}
      <form className="card" onSubmit={submit} noValidate>
        <h2>Gegevens voor je factuur</h2>
        {invoice.details_at
          ? <p className="alert alert-ok small">Je hebt je gegevens al doorgegeven op {formatDateTime(invoice.details_at)}. Je kunt ze hieronder nog aanpassen.</p>
          : <p className="small muted" style={{ marginTop: 0 }}>Velden met <span className="req">*</span> zijn verplicht.</p>}
        <DetailFields values={values} setValue={setValue} errors={errors} />
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <button className="btn btn-primary btn-block" style={{ marginTop: 20 }} disabled={busy}>{busy ? 'Bezig met opslaan…' : 'Gegevens versturen'}</button>
      </form>
      <p className="privacy">Je gegevens worden alleen gebruikt om je factuur te maken en zijn niet openbaar zichtbaar.</p>
    </main></>
  );
}
