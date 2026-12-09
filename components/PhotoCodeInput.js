'use client';
import { digitsOnly } from '@/lib/validation';
import { PHOTO_PREFIX, PHOTO_MAX_DIGITS, PHOTO_DIGITS, PHOTO_EXAMPLE } from '@/lib/constants';

/**
 * Invoerveld met vaste TLP-prefix. value/onChange werken met alleen de cijfers.
 * strict (deelnemers): precies 5 cijfers, met teller. Niet strikt (beheer): 1–6 cijfers voor oude gegevens.
 */
export default function PhotoCodeInput({ id, value, onChange, error, label, showPreview = true, autoFocus, strict = true }) {
  const digits = value || '';
  const max = strict ? PHOTO_DIGITS : PHOTO_MAX_DIGITS;
  const complete = digits.length === PHOTO_DIGITS;
  return (
    <div>
      <div className={`code-input${error ? ' has-error' : ''}`}>
        <span className="code-prefix" aria-hidden="true">{PHOTO_PREFIX}</span>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={max}
          placeholder={PHOTO_EXAMPLE}
          aria-label={label || `Fotonummer: ${PHOTO_DIGITS} cijfers na ${PHOTO_PREFIX}`}
          aria-invalid={!!error}
          autoFocus={autoFocus}
          value={digits}
          onChange={(e) => onChange(digitsOnly(e.target.value).slice(0, max))}
          onPaste={(e) => {
            e.preventDefault();
            onChange(digitsOnly(e.clipboardData.getData('text')).slice(0, max));
          }}
        />
        {strict && (
          <span className="code-count" aria-hidden="true" style={{ color: complete ? 'var(--ok)' : 'var(--muted)' }}>
            {complete ? '✓' : `${digits.length}/${PHOTO_DIGITS}`}
          </span>
        )}
      </div>
      {showPreview && (
        <div className="code-preview" aria-live="polite">
          {!digits && <>Typ de {PHOTO_DIGITS} cijfers na {PHOTO_PREFIX}, ook de nullen vooraan. Voorbeeld: <b>{PHOTO_PREFIX}{PHOTO_EXAMPLE}</b></>}
          {digits && strict && !complete && <>Nog {PHOTO_DIGITS - digits.length} cijfer{PHOTO_DIGITS - digits.length === 1 ? '' : 's'} · <b>{PHOTO_PREFIX}{digits}</b></>}
          {digits && (complete || !strict) && <>Wordt opgeslagen als <b>{PHOTO_PREFIX}{digits}</b></>}
        </div>
      )}
      {error && <div className="error-text" role="alert">{error}</div>}
    </div>
  );
}
