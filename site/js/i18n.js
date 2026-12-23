// Translations. Text on screen comes only from site/locales/*.json, never from the code.
export const LANGS = ['en', 'pt'];

export function makeT(dict, fallback = {}) {
  const get = (d, key) => key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), d);
  return function t(key, vars = {}) {
    let s = get(dict, key);
    if (typeof s !== 'string') s = get(fallback, key);
    if (typeof s !== 'string') return key; // visible, so a missing text is noticed
    return s.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m));
  };
}

/** Fills elements marked with data-i18n (text) and data-i18n-<attr> (attributes). */
export function applyTranslations(root, t) {
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const attr of ['title', 'placeholder', 'aria-label']) {
    const key = 'i18n' + attr.replace(/(^|-)(\w)/g, (m, _d, c) => c.toUpperCase());
    for (const el of root.querySelectorAll(`[data-i18n-${attr}]`)) el.setAttribute(attr, t(el.dataset[key]));
  }
}

/** The locale for numbers and dates: plain "pt" would give the Brazilian forms, plain "en" the American dates (month first). */
export const formatLocale = (lang) => ({ pt: 'pt-PT', en: 'en-GB' }[lang] ?? lang);

/** 16-point compass name for a direction in degrees. names = 16 space-separated labels. */
export function compass(deg, names) {
  const list = names.split(' ');
  return list[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}
