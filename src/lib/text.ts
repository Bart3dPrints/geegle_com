// Text sanitising shared by the appearance, library and note models.
//
// Control characters are removed by code point instead of a regular expression
// with a control-character class, so the intent is explicit and lint-clean.

export function stripControlChars(value: string, keep: 'none' | 'newlines' = 'none'): string {
  let out = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 127) continue;
    if (code < 32) {
      const allowed =
        keep === 'newlines' && (code === 9 || code === 10 || code === 13);
      if (!allowed) continue;
    }
    out += char;
  }
  return out;
}
