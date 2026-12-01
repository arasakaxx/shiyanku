export function languageFor(override, saved, browserLanguage) {
  for (const candidate of [override, saved]) {
    if (candidate === 'zh' || candidate === 'en') return candidate;
  }
  return /^zh/i.test(browserLanguage) ? 'zh' : 'en';
}
