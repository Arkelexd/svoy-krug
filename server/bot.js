// Compare complete variants only. Preserve signs, decimals and meaningful symbols.
export function normalizeAnswer(value) {
  return String(value).normalize('NFKC').toLowerCase().replaceAll('ё', 'е')
    .replace(/[«»“”„"]/gu, '').replace(/[‐‑–—−]/gu, '-')
    .replace(/(\d),(?=\d)/gu, '$1.').replace(/\s+/gu, ' ').trim()
    .replace(/[.!?…]+$/gu, '').trim();
}

export function variants(item) {
  const answers = item.answers?.filter(a => normalizeAnswer(a)) || [];
  if (answers.length) return answers;
  const texts = item.answerContent?.filter(c => c.type === 'text') || [];
  return texts.length === 1 && normalizeAnswer(texts[0].value) ? [texts[0].value] : [];
}

export function matches(item, answer) {
  const input = normalizeAnswer(answer);
  return !!input && variants(item).some(a => normalizeAnswer(a) === input);
}
