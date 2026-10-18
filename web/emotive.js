/*
 * emotive.js: expression tags for the lipsync text. Pure: no DOM and no three.js, so it runs in node too.
 *
 * Syntax (case-insensitive):  [expr]  or  [expr:0.6]
 *   expr       one of the validKeys (neutro is always valid: it is the idle face)
 *   intensity  0 to 1, default 1, clamped. Written with a dot or a comma.
 * Text before the first tag is neutro. Unknown tags and mouth-shape names are dropped with a warning, and the text
 * they cover stays under the previous expression.
 * Every valid tag opens a segment, even when no text follows it (text: ''); the viewer skips a segment with nothing
 * audible, so such a tag only changes the expression for the text that comes after it. Whitespace-only text between
 * or after tags is dropped (text: ''). Text before the first tag is a neutro segment only when it has something to say.
 */
(function (root) {
  'use strict';

  const NEUTRO = 'neutro';

  /**
   * @param {string} text         the lipsync text, tags included
   * @param {string[]} validKeys  expression names the viewer can play
   * @param {string[]} [mouthKeys] mouth-shape names, only used to word the warning
   * @returns {{ segments: {expr: string, intensity: number, text: string}[], warnings: string[] }}
   */
  function parseEmotiveText(text, validKeys, mouthKeys) {
    const valid = new Set([...(validKeys || []).map((k) => String(k).toLowerCase()), NEUTRO]);
    const mouths = new Set((mouthKeys || []).map((k) => String(k).toLowerCase()));
    const src = text == null ? '' : String(text);
    const warnings = [];
    const segments = [];
    const TAG = /\[([^\[\]]*)\]/g;
    let cur = { expr: NEUTRO, intensity: 1, tagged: false };
    let buf = '';
    let pos = 0;

    // a tagged segment is always kept (its tag is an instruction); the untagged text before the first tag is kept only
    // when it has something to say, so whitespace-only text changes nothing. Whitespace-only text after a tag is dropped
    // (text: '') so the segment carries no stray spaces
    const flush = () => {
      if (cur.tagged || buf.trim()) segments.push({ expr: cur.expr, intensity: cur.intensity, text: buf.trim() ? buf : '' });
      buf = '';
    };

    let m;
    while ((m = TAG.exec(src)) !== null) {
      buf += src.slice(pos, m.index);
      pos = TAG.lastIndex;
      const body = m[1].trim();
      const parts = body.split(':');
      const name = parts[0].trim().toLowerCase();
      if (parts.length > 2 || !valid.has(name)) {
        if (mouths.has(name)) {
          warnings.push('[' + body + '] es una forma de boca, no una expresión: se ignora.');
        } else {
          warnings.push('Etiqueta no válida [' + body + ']: se ignora.');
        }
        continue;                       // the text around it keeps the current expression
      }
      let intensity = 1;
      if (parts.length === 2) {
        const raw = parts[1].trim().replace(',', '.');
        const value = raw === '' ? NaN : Number(raw);
        if (Number.isFinite(value)) intensity = Math.min(1, Math.max(0, value));
        else warnings.push('Intensidad no válida en [' + body + ']: se usa 1.');
      }
      flush();
      cur = { expr: name, intensity, tagged: true };
    }
    buf += src.slice(pos);
    flush();
    return { segments, warnings };
  }

  const api = { parseEmotiveText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;   // node tests
  root.Emotive = api;                                                           // browser: window.Emotive
})(typeof globalThis !== 'undefined' ? globalThis : this);
