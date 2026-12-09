// Validatie die zowel in de browser als op de server wordt gebruikt.
import { PROVINCES, CATEGORIES, PHOTO_PREFIX, PHOTO_MAX_DIGITS, PHOTO_DIGITS, PHOTO_EXAMPLE, MAX_EXTRA_PHOTOS } from './constants';

/** Houdt alleen cijfers over (spaties, letters, TLP-prefix etc. verdwijnen). Voorloopnullen blijven staan. */
export function digitsOnly(value) {
  let s = String(value ?? '').toUpperCase().replace(/\s+/g, '');
  if (s.startsWith(PHOTO_PREFIX)) s = s.slice(PHOTO_PREFIX.length);
  return s.replace(/[^0-9]/g, '').slice(0, PHOTO_MAX_DIGITS);
}

/** Volledige code, bv. "024" -> "TLP024". Lege invoer -> "". */
export function toPhotoCode(digits) {
  const d = digitsOnly(digits);
  return d ? PHOTO_PREFIX + d : '';
}

/** strict: precies PHOTO_DIGITS cijfers (nieuwe invoer). Niet strikt: 1–6 cijfers (oude gegevens in beheer). */
export function isValidPhotoCode(code, strict = true) {
  const n = strict ? `{${PHOTO_DIGITS}}` : `{1,${PHOTO_MAX_DIGITS}}`;
  return new RegExp(`^${PHOTO_PREFIX}[0-9]${n}$`).test(String(code || ''));
}

export function photoCodeError(code) {
  const digits = String(code || '').slice(PHOTO_PREFIX.length);
  if (digits.length < PHOTO_DIGITS) {
    return `Een fotonummer heeft ${PHOTO_DIGITS} cijfers na ${PHOTO_PREFIX}, ook de nullen vooraan (bijv. ${PHOTO_PREFIX}${PHOTO_EXAMPLE}). Je hebt er ${digits.length} ingevuld.`;
  }
  return `Een fotonummer heeft precies ${PHOTO_DIGITS} cijfers na ${PHOTO_PREFIX}, bijv. ${PHOTO_PREFIX}${PHOTO_EXAMPLE}.`;
}

export function cleanEmail(v) {
  return String(v ?? '').trim().toLowerCase().slice(0, 160);
}

export function isValidEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || ''));
}

export function cleanText(v, max = 100) {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function cleanParticipantNumber(v) {
  // Optioneel (alleen door beheer in te vullen). Tekst; voorloopnullen blijven behouden.
  return String(v ?? '').replace(/\s+/g, '').replace(/[^0-9A-Za-z\-\/]/g, '').slice(0, 20);
}

/**
 * Valideert een inzending. Geeft { values, errors } terug.
 * errors is een object veld -> foutmelding (Nederlands). extra-fouten: errors.extra[index].
 */
export function validateSubmission(input, { paidOnly = false, requireEmail = true, strictCode = true } = {}) {
  const errors = {};
  const values = {
    participant_number: cleanParticipantNumber(input.participant_number),
    first_name: cleanText(input.first_name, 80),
    last_name: cleanText(input.last_name, 80),
    category: CATEGORIES.includes(input.category) ? input.category : '',
    province: PROVINCES.includes(input.province) ? input.province : '',
    photo_code: paidOnly ? '' : toPhotoCode(input.photo_code),
    email: cleanEmail(input.email),
    extra_photo_codes: Array.isArray(input.extra_photo_codes)
      ? input.extra_photo_codes.map(toPhotoCode)
      : [],
  };

  if (!values.first_name) errors.first_name = 'Vul je voornaam in.';
  if (!values.last_name) errors.last_name = 'Vul je achternaam in.';
  if (!values.category) errors.category = 'Kies Teen of Miss.';
  if (!values.province) errors.province = 'Kies je provincie of regio.';
  if (paidOnly) {
    if (!values.extra_photo_codes.length) errors.extra_general = 'Kies minimaal één foto.';
  } else if (!values.photo_code) errors.photo_code = `Vul het fotonummer van je gekozen foto in (bijv. ${PHOTO_PREFIX}${PHOTO_EXAMPLE}).`;
  else if (!isValidPhotoCode(values.photo_code, strictCode)) errors.photo_code = strictCode ? photoCodeError(values.photo_code) : 'Dit fotonummer is ongeldig.';

  if (values.extra_photo_codes.length > MAX_EXTRA_PHOTOS) {
    errors.extra_general = `Je kunt maximaal ${MAX_EXTRA_PHOTOS} extra foto's toevoegen.`;
  }
  const extraErrors = [];
  const seen = new Set(values.photo_code ? [values.photo_code] : []);
  values.extra_photo_codes.forEach((code, i) => {
    if (!code) extraErrors[i] = "Vul een fotonummer in of verwijder dit extra veld.";
    else if (!isValidPhotoCode(code, strictCode)) extraErrors[i] = strictCode ? photoCodeError(code) : 'Dit fotonummer is ongeldig.';
    else if (code === values.photo_code) extraErrors[i] = `${code} is al je hoofdkeuze. Kies een andere foto.`;
    else if (seen.has(code)) extraErrors[i] = `${code} heb je al toegevoegd.`;
    if (code) seen.add(code);
  });
  if (extraErrors.some(Boolean)) errors.extra = extraErrors;

  // E-mailadres is alleen nodig (en verplicht) als er betaalde foto's zijn gekozen, voor de factuur.
  if (values.extra_photo_codes.length > 0 && requireEmail) {
    if (!values.email) errors.email = "Vul je e-mailadres in; dit hebben we nodig voor de factuur van je foto's.";
    else if (!isValidEmail(values.email)) errors.email = 'Dit e-mailadres lijkt niet te kloppen.';
  } else if (values.email && !isValidEmail(values.email)) {
    errors.email = 'Dit e-mailadres lijkt niet te kloppen.';
  }

  return { values, errors };
}

export function hasErrors(errors) {
  return Object.keys(errors).length > 0;
}

export function isValidHttpsUrl(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' && !!u.hostname && u.hostname.includes('.');
  } catch {
    return false;
  }
}

export function formatEuro(amount) {
  return new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' }).format(Number(amount) || 0);
}

/** Kort bedrag: € 15 of € 12,50 */
export function formatEuroShort(amount) {
  const n = Number(amount) || 0;
  return Number.isInteger(n) ? `€ ${n}` : formatEuro(n);
}
