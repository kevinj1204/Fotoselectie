'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, copyText } from './api';
import { DetailFields, DETAIL_FIELDS } from '../InvoiceForm';
import { formatEuro } from '@/lib/validation';
import { formatShort } from '@/lib/time';
import { PROVINCES } from '@/lib/constants';

const STATUS_TABS = [
  ['open', 'Openstaand'],
  ['received', 'Te factureren'],
  ['requested', 'Wacht op gegevens'],
  ['none', 'Nog geen verzoek'],
  ['invoiced', 'Gefactureerd'],
  ['', 'Alles'],
];

function badgeClass(key) {
  return { none: '', requested: 'incomplete', received: 'warn', invoiced: 'complete' }[key] || '';
}

function addressBlock(d) {
  return [d.name, d.company, d.street, [d.postal_code, d.city].filter(Boolean).join(' '), d.country].filter(Boolean).join('\n');
}

function waText(row, url) {
  return `Hoi ${row.first_name}! Voor de factuur van je foto's (${row.shoot_name}) hebben we nog een paar gegevens nodig. Wil je ze hier invullen? ${url}`;
}

export default function Invoices({ data, reload, toast }) {
  const [status, setStatus] = useState('open');
  const [shootId, setShootId] = useState('');
  const [q, setQ] = useState('');
  const [qDebounced, setQDebounced] = useState('');
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [openId, setOpenId] = useState(null);
  const [sending, setSending] = useState(false);
  const [showTemplate, setShowTemplate] = useState(false);
  const [showRelExport, setShowRelExport] = useState(false);

  useEffect(() => { const t = setTimeout(() => setQDebounced(q), 250); return () => clearTimeout(t); }, [q]);

  const params = useMemo(() => {
    const p = new URLSearchParams();
    if (status) p.set('status', status);
    if (shootId) p.set('shoot_id', shootId);
    if (qDebounced) p.set('q', qDebounced);
    return p.toString();
  }, [status, shootId, qDebounced]);

  const load = useCallback(async () => {
    try { setRes(await api(`/api/admin/invoices?${params}`)); setError(''); } catch (e) { setError(e.message); }
  }, [params]);
  useEffect(() => { load(); setSelected(new Set()); }, [load]);

  const list = res?.invoices || [];
  const sendable = list.filter((r) => r.email && !r.invoiced_at);

  function toggle(id) {
    setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }

  async function sendRequests(ids) {
    if (!ids.length) return;
    const already = list.filter((r) => ids.includes(r.id) && r.invoice_requested_at).length;
    const msg = `Verzoekmail versturen naar ${ids.length} deelnemer${ids.length === 1 ? '' : 's'}?` + (already ? `\n\n${already} daarvan kreeg${already === 1 ? '' : 'en'} al eerder een verzoek; die krijgen een herinnering.` : '');
    if (!window.confirm(msg)) return;
    setSending(true);
    try {
      const r = await api('/api/admin/invoices/send', { method: 'POST', body: { ids } });
      const failed = r.results.filter((x) => !x.ok);
      toast(`${r.sent} mail${r.sent === 1 ? '' : 's'} verstuurd${failed.length ? `, ${failed.length} niet gelukt` : ''}`);
      if (failed.length) window.alert('Niet verstuurd:\n' + failed.map((f) => `• ${list.find((x) => x.id === f.id)?.first_name || ''} ${list.find((x) => x.id === f.id)?.last_name || ''}: ${f.error}`).join('\n'));
      setSelected(new Set());
      await Promise.all([load(), reload()]);
    } catch (e) { window.alert(e.message); } finally { setSending(false); }
  }

  const counts = res?.counts;
  const exportHref = (format) => `/api/admin/export?type=invoices&format=${format}&${params}`;

  return (
    <>
      <div className="section-title" style={{ marginTop: 0 }}>
        <h2>Facturen betaalde foto&apos;s</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-sm btn-primary" onClick={() => setShowRelExport(true)}>Export voor DigiBoox</button>
          <button className="btn btn-sm btn-outline" onClick={() => setShowTemplate((v) => !v)}>{showTemplate ? 'Mailtekst sluiten' : 'Mailtekst aanpassen'}</button>
          <a className="btn btn-sm btn-outline" href={exportHref('xlsx')}>Export Excel</a>
          <a className="btn btn-sm btn-outline" href={exportHref('csv')}>Export CSV</a>
        </div>
      </div>

      {res && !res.mail_configured && (
        <div className="alert alert-warn">
          <strong>Mailen is nog niet ingesteld.</strong> Zet <code>RESEND_API_KEY</code> in Vercel (zie handleiding). Tot die tijd kun je de link wel kopiëren of via WhatsApp delen.
        </div>
      )}

      {showTemplate && <TemplateEditor toast={toast} />}

      {counts && (
        <div className="stats" style={{ marginTop: 12 }}>
          <div className="stat"><div className="k">Te factureren</div><div className="v" style={{ color: counts.received ? 'var(--warn)' : undefined }}>{counts.received}</div></div>
          <div className="stat"><div className="k">Wacht op gegevens</div><div className="v">{counts.requested}</div></div>
          <div className="stat"><div className="k">Nog geen verzoek</div><div className="v">{counts.none}</div></div>
          <div className="stat"><div className="k">Gefactureerd</div><div className="v">{counts.invoiced}</div></div>
          <div className="stat"><div className="k">Nog te factureren bedrag</div><div className="v">{formatEuro(counts.open_amount)}</div></div>
        </div>
      )}

      <div className="toolbar" style={{ marginTop: 14 }}>
        <input className="input" type="search" placeholder="Zoek op naam, e-mail, plaats of fotonummer" value={q} onChange={(e) => setQ(e.target.value)} style={{ flexBasis: 280 }} aria-label="Zoeken" />
        <select className="select input" value={shootId} onChange={(e) => setShootId(e.target.value)} aria-label="Shoot">
          <option value="">Alle shoots</option>
          {data.shoots.map((s) => <option key={s.id} value={s.id}>{s.province} – {s.name}</option>)}
        </select>
        <select className="select input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          {STATUS_TABS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>

      <div className="section-title" style={{ marginTop: 12 }}>
        <div className="small muted">{res ? `${list.length} bestelling${list.length === 1 ? '' : 'en'}` : 'Laden…'}{selected.size > 0 && ` · ${selected.size} geselecteerd`}</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-sm btn-outline" disabled={!sendable.some((r) => !r.invoice_requested_at && !r.invoice_details_at)}
            onClick={() => setSelected(new Set(sendable.filter((r) => !r.invoice_requested_at && !r.invoice_details_at).map((r) => r.id)))}>
            Selecteer alle zonder verzoek
          </button>
          <button className="btn btn-sm btn-primary" disabled={!selected.size || sending || !res?.mail_configured} onClick={() => sendRequests([...selected])}>
            {sending ? 'Versturen…' : `Verzoek mailen (${selected.size})`}
          </button>
        </div>
      </div>
      {error && <div className="alert alert-error">{error}</div>}

      {res && list.length === 0 && <div className="card empty">Geen bestellingen met betaalde foto&apos;s in deze selectie.</div>}
      {list.length > 0 && (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th style={{ width: 34 }}>
                  <input type="checkbox" aria-label="Alles selecteren" checked={sendable.length > 0 && sendable.every((r) => selected.has(r.id))}
                    onChange={(e) => setSelected(e.target.checked ? new Set(sendable.map((r) => r.id)) : new Set())} />
                </th>
                <th>Naam</th><th>Shoot</th><th>Foto&apos;s</th><th>Bedrag</th><th>E-mail</th><th>Status</th><th></th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="clickable" onClick={() => setOpenId(r.id)}>
                  <td onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" aria-label={`Selecteer ${r.first_name}`} disabled={!r.email || !!r.invoiced_at} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                  </td>
                  <td>{r.first_name} {r.last_name}<div className="small muted">{r.category}</div></td>
                  <td className="small">{r.shoot_name}<div className="muted">{r.province}</div></td>
                  <td className="code small">{r.extra_photo_codes.join(', ')}</td>
                  <td>{formatEuro(r.extra_photo_total)}</td>
                  <td className="small">{r.invoice_details?.email || r.email || <span className="badge err">ontbreekt</span>}</td>
                  <td>
                    <span className={`badge ${badgeClass(r.invoice_status.key)}`}>{r.invoice_status.label}</span>
                    <div className="small muted" style={{ marginTop: 4 }}>
                      {r.invoiced_at ? `${r.invoice_number ? `nr. ${r.invoice_number} · ` : ''}${formatShort(r.invoiced_at)}`
                        : r.invoice_details_at ? formatShort(r.invoice_details_at)
                        : r.invoice_requested_at ? `${formatShort(r.invoice_requested_at)}${r.invoice_request_count > 1 ? ` (${r.invoice_request_count}×)` : ''}` : ''}
                    </div>
                  </td>
                  <td><button className="btn btn-sm btn-outline" onClick={(e) => { e.stopPropagation(); setOpenId(r.id); }}>Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showRelExport && <RelationExportModal onClose={() => setShowRelExport(false)} />}

      {openId && (
        <InvoiceModal id={openId} mailConfigured={!!res?.mail_configured} toast={toast}
          onClose={() => setOpenId(null)} onChanged={async () => { await Promise.all([load(), reload()]); }}
          onSend={async (id) => { await sendRequests([id]); }} />
      )}
    </>
  );
}

function CopyBtn({ text, label = 'Kopieer', toast }) {
  return (
    <button type="button" className="btn btn-sm btn-ghost" style={{ minHeight: 30, padding: '2px 8px' }}
      onClick={async () => { if (await copyText(text)) toast('Gekopieerd'); }}>{label}</button>
  );
}

function InvoiceModal({ id, mailConfigured, onClose, onChanged, onSend, toast }) {
  const [r, setR] = useState(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState({});
  const [fieldErr, setFieldErr] = useState({});
  const [invNr, setInvNr] = useState('');
  const [editEmail, setEditEmail] = useState(null); // null = niet aan het bewerken

  const fetchIt = useCallback(async () => {
    try {
      const d = await api(`/api/admin/invoices/${id}`);
      setR(d);
      setInvNr(d.invoice_number || '');
      setValues({ country: 'Nederland', name: `${d.first_name} ${d.last_name}`, email: d.email || '', ...(d.invoice_details || {}) });
    } catch (e) { setErr(e.message); }
  }, [id]);
  useEffect(() => { fetchIt(); }, [fetchIt]);

  async function act(body, msg) {
    try {
      const out = await api(`/api/admin/invoices/${id}`, { method: 'POST', body });
      setErr(''); setFieldErr({});
      if (msg) toast(msg);
      await fetchIt(); await onChanged();
      return out;
    } catch (e) {
      setFieldErr(e.data?.errors || {});
      setErr(e.message);
      return null;
    }
  }

  async function getLink(markRequested) {
    const out = await act({ action: 'link', mark_requested: markRequested });
    return out?.url;
  }

  const d = r?.invoice_details;

  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 680 }}>
        {!r && !err && <p>Laden…</p>}
        {err && !r && <div className="alert alert-error">{err}</div>}
        {r && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <h2 style={{ marginBottom: 4 }}>{r.first_name} {r.last_name}</h2>
              <span className={`badge ${badgeClass(r.invoice_status.key)}`}>{r.invoice_status.label}</span>
            </div>
            <div className="small muted">{r.shoot_name} · {r.province} · {r.category}</div>

            <div className="card" style={{ marginTop: 14, background: '#fbfaf7' }}>
              <div className="label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                Factuurregel <CopyBtn text={r.invoice_line} toast={toast} />
              </div>
              <div style={{ fontSize: 15 }}>{r.invoice_line}</div>
              <div style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Totaal: <strong>{formatEuro(r.extra_photo_total)}</strong> <span className="muted small">({r.extra_photo_count} × {formatEuro(r.extra_photo_price_each)})</span></span>
                <CopyBtn text={String(r.extra_photo_total.toFixed(2)).replace('.', ',')} label="Kopieer bedrag" toast={toast} />
              </div>
            </div>

            {!editing && (
              <>
                <div className="section-title" style={{ margin: '18px 0 6px' }}>
                  <h3 style={{ fontSize: 19 }}>Factuurgegevens</h3>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {d && <CopyBtn text={addressBlock(d)} label="Kopieer adresblok" toast={toast} />}
                    {d && <CopyBtn text={DETAIL_FIELDS.filter((f) => d[f.key]).map((f) => `${f.label}: ${d[f.key]}`).join('\n')} label="Kopieer alles" toast={toast} />}
                    {!r.invoiced_at && <button className="btn btn-sm btn-outline" onClick={() => { setEditing(true); setErr(''); }}>{d ? 'Aanpassen' : 'Zelf invullen'}</button>}
                  </div>
                </div>
                {d ? (
                  <div className="tbl-wrap">
                    <table className="tbl">
                      <tbody>
                        {DETAIL_FIELDS.filter((f) => d[f.key]).map((f) => (
                          <tr key={f.key}>
                            <td className="small muted" style={{ width: 170 }}>{f.label}</td>
                            <td style={{ fontWeight: 600, whiteSpace: 'pre-wrap' }}>{d[f.key]}</td>
                            <td style={{ width: 80, textAlign: 'right' }}><CopyBtn text={d[f.key]} toast={toast} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <div className="empty">Nog geen gegevens ontvangen.</div>}
                {r.invoice_details_at && <div className="small muted" style={{ marginTop: 6 }}>Ontvangen op {formatShort(r.invoice_details_at)}</div>}
              </>
            )}

            {editing && (
              <form onSubmit={async (e) => { e.preventDefault(); const ok = await act({ action: 'save_details', details: values }, 'Gegevens opgeslagen'); if (ok) setEditing(false); }}>
                <h3 style={{ fontSize: 19, marginTop: 18 }}>Factuurgegevens {d ? 'aanpassen' : 'invullen'}</h3>
                <DetailFields values={values} setValue={(k, v) => setValues((x) => ({ ...x, [k]: v }))} errors={fieldErr} idPrefix="adm" />
                <div className="modal-actions">
                  <button type="button" className="btn btn-outline" onClick={() => { setEditing(false); setFieldErr({}); setErr(''); }}>Annuleren</button>
                  <button className="btn btn-primary">Opslaan</button>
                </div>
              </form>
            )}

            {!editing && !r.invoiced_at && (
              <>
                <h3 style={{ fontSize: 19, marginTop: 20 }}>Verzoek om gegevens</h3>
                {editEmail === null ? (
                  <div className="small muted" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {r.email ? <>E-mailadres: <strong style={{ color: 'var(--ink)' }}>{r.email}</strong></> : 'Geen e-mailadres bekend.'}
                    <button className="btn btn-sm btn-ghost" style={{ minHeight: 30, padding: '2px 8px' }} onClick={() => { setEditEmail(r.email || ''); setFieldErr({}); setErr(''); }}>
                      {r.email ? 'Wijzigen' : 'Toevoegen'}
                    </button>
                    {r.invoice_requested_at && <span>· laatste verzoek {formatShort(r.invoice_requested_at)}{r.invoice_request_count > 1 ? ` (${r.invoice_request_count}×)` : ''}</span>}
                  </div>
                ) : (
                  <form style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, alignItems: 'flex-start' }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const ok = await act({ action: 'set_email', email: editEmail }, 'E-mailadres aangepast');
                      if (ok) setEditEmail(null);
                    }}>
                    <div style={{ flex: '1 1 240px' }}>
                      <input className={`input${fieldErr.email ? ' has-error' : ''}`} style={{ minHeight: 42 }} type="email" autoFocus
                        aria-label="E-mailadres" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} placeholder="naam@voorbeeld.nl" />
                      {fieldErr.email && <div className="error-text">{fieldErr.email}</div>}
                    </div>
                    <button className="btn btn-sm btn-primary" style={{ minHeight: 42 }}>Opslaan</button>
                    <button type="button" className="btn btn-sm btn-outline" style={{ minHeight: 42 }} onClick={() => { setEditEmail(null); setFieldErr({}); setErr(''); }}>Annuleren</button>
                  </form>
                )}
                <div className="row-actions">
                  {r.email && (
                    <button className="btn btn-sm btn-primary" disabled={!mailConfigured} onClick={async () => { await onSend(r.id); await fetchIt(); }}>
                      {r.invoice_requested_at || r.invoice_details_at ? 'Opnieuw mailen' : 'Verzoek mailen'}
                    </button>
                  )}
                  <button className="btn btn-sm btn-outline" onClick={async () => { const url = await getLink(false); if (url && await copyText(url)) toast('Link gekopieerd'); }}>Link kopiëren</button>
                  <button className="btn btn-sm btn-outline" onClick={async () => {
                    const w = window.open('', '_blank');
                    const url = await getLink(true);
                    if (url && w) w.location.href = `https://wa.me/?text=${encodeURIComponent(waText(r, url))}`; else if (w) w.close();
                  }}>Via WhatsApp delen</button>
                </div>
              </>
            )}

            {!editing && (
              <>
                <h3 style={{ fontSize: 19, marginTop: 20 }}>Gefactureerd</h3>
                {r.invoiced_at ? (
                  <div className="row-actions" style={{ alignItems: 'center' }}>
                    <span className="badge complete">Gefactureerd op {formatShort(r.invoiced_at)}{r.invoice_number ? ` · nr. ${r.invoice_number}` : ''}</span>
                    <button className="btn btn-sm btn-ghost" onClick={() => window.confirm('Markering "gefactureerd" weghalen?') && act({ action: 'unmark_invoiced' }, 'Teruggezet')}>Terugzetten</button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                    <input className="input" style={{ maxWidth: 220, minHeight: 42 }} placeholder="Factuurnummer (optioneel)" value={invNr} onChange={(e) => setInvNr(e.target.value)} aria-label="Factuurnummer" />
                    <button className="btn btn-sm btn-primary" onClick={() => act({ action: 'mark_invoiced', invoice_number: invNr }, 'Gemarkeerd als gefactureerd')}>Markeer als gefactureerd</button>
                  </div>
                )}
              </>
            )}

            {!editing && r.mail_log?.length > 0 && (
              <details style={{ marginTop: 18 }}>
                <summary className="small muted" style={{ cursor: 'pointer' }}>Verstuurde mails ({r.mail_log.length})</summary>
                <ul className="small" style={{ paddingLeft: 18 }}>
                  {r.mail_log.map((m, i) => (
                    <li key={i}>{formatShort(m.created_at)} – {m.kind === 'admin_notify' ? 'melding aan jou' : 'verzoek'} naar {m.to_email}: {m.status === 'sent' ? 'verstuurd' : <span style={{ color: 'var(--err)' }}>mislukt ({m.error})</span>}</li>
                  ))}
                </ul>
              </details>
            )}

            {err && r && <div className="alert alert-error">{err}</div>}
            <div className="modal-actions"><button className="btn btn-outline" onClick={onClose}>Sluiten</button></div>
          </>
        )}
      </div>
    </div>
  );
}

function TemplateEditor({ toast }) {
  const [t, setT] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { api('/api/admin/invoice-template').then(setT).catch((e) => setErr(e.message)); }, []);
  if (err) return <div className="alert alert-error">{err}</div>;
  if (!t) return <p className="muted">Laden…</p>;
  return (
    <form className="card" onSubmit={async (e) => {
      e.preventDefault();
      try { await api('/api/admin/invoice-template', { method: 'PUT', body: { subject: t.subject, body: t.body } }); toast('Mailtekst opgeslagen'); }
      catch (e2) { setErr(e2.message); }
    }}>
      <h3 style={{ fontSize: 19 }}>Mailtekst verzoek om factuurgegevens</h3>
      <div className="small muted">Afzender: {t.from} · antwoorden gaan naar {t.reply_to}</div>
      <div className="field">
        <label className="label" htmlFor="tpl-subject">Onderwerp</label>
        <input id="tpl-subject" className="input" value={t.subject} onChange={(e) => setT({ ...t, subject: e.target.value })} />
      </div>
      <div className="field">
        <label className="label" htmlFor="tpl-body">Tekst</label>
        <textarea id="tpl-body" className="input" rows={10} value={t.body} onChange={(e) => setT({ ...t, body: e.target.value })} />
        <div className="hint">Onder de tekst komt automatisch een knop <b>Factuurgegevens invullen</b> met de persoonlijke link. Je kunt deze woorden gebruiken; ze worden per deelnemer ingevuld: {t.placeholders.join(' ')}</div>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={() => setT({ ...t, ...t.defaults })}>Standaardtekst terugzetten</button>
        <button className="btn btn-primary">Opslaan</button>
      </div>
    </form>
  );
}

const REL_SCOPES = [
  ['received', 'Gegevens ontvangen, nog niet gefactureerd'],
  ['with_details', 'Iedereen met ingevulde gegevens (ook al gefactureerd)'],
  ['', "Alle bestellingen met betaalde foto's (ook zonder adres)"],
];

function RelationExportModal({ onClose }) {
  const [province, setProvince] = useState('');
  const [scope, setScope] = useState('received');
  const [info, setInfo] = useState(null);

  const qs = useMemo(() => {
    const p = new URLSearchParams({ type: 'relations', format: 'xlsx' });
    if (province) p.set('province', province);
    if (scope) p.set('status', scope);
    return p.toString();
  }, [province, scope]);

  useEffect(() => {
    let live = true;
    setInfo(null);
    const p = new URLSearchParams(qs);
    p.delete('type'); p.delete('format');
    api(`/api/admin/invoices?${p.toString()}`).then((r) => {
      if (!live) return;
      const list = r.invoices;
      setInfo({ n: list.length, noAddress: list.filter((x) => !x.invoice_details).length });
    }).catch(() => {});
    return () => { live = false; };
  }, [qs]);

  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 520 }}>
        <h2>Export voor DigiBoox</h2>
        <p className="small muted" style={{ marginTop: 0 }}>Excel-bestand in het formaat van het relatie-importbestand van DigiBoox (Naam, Contactpersoon, E-mailadres, Telefoonnummer, Adres, Postcode, Stad, Land, Kvk-nummer, Btw-nummer, Iban, Notities).</p>
        <div className="field">
          <label className="label" htmlFor="rel-prov">Provincie / regio</label>
          <select id="rel-prov" className="select input" value={province} onChange={(e) => setProvince(e.target.value)}>
            <option value="">Alle provincies/regio&apos;s</option>
            {PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
        <div className="field">
          <span className="label">Wie?</span>
          {REL_SCOPES.map(([k, l]) => (
            <label key={k} className="check-row" style={{ marginTop: 8 }}>
              <input type="radio" name="rel-scope" checked={scope === k} onChange={() => setScope(k)} /> {l}
            </label>
          ))}
        </div>
        <div className="hint" style={{ marginTop: 12 }}>
          {info ? <>{info.n} bestelling{info.n === 1 ? '' : 'en'} in deze selectie{info.noAddress ? `, waarvan ${info.noAddress} nog zonder adresgegevens` : ''}. Wie bij meerdere shoots bestelde, staat er één keer in; alle bestellingen staan dan in de notities.</> : 'Tellen…'}
        </div>
        <div className="modal-actions">
          <button className="btn btn-outline" onClick={onClose}>Sluiten</button>
          <a className={`btn btn-primary${info && info.n === 0 ? ' disabled' : ''}`} aria-disabled={info?.n === 0}
            href={info?.n === 0 ? undefined : `/api/admin/export?${qs}`} onClick={(e) => { if (info?.n === 0) e.preventDefault(); }}>
            Download Excel
          </a>
        </div>
      </div>
    </div>
  );
}
