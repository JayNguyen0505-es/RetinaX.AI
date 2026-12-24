import assert from 'node:assert/strict';
import test from 'node:test';
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import vi from './vi.js';
import {setLang, t, tm, tn} from './index.js';
import {REVIEW_TYPES} from '../lesionReview.js';
import {FEEDBACK_REASONS} from '../contestReview.js';

const src = join(import.meta.dirname, '..');
const files = readdirSync(src, {recursive:true})
  .filter(f => /\.jsx?$/.test(f) && !/\.test\.|^i18n/.test(f) && !['LesionBar.jsx','RegionOverlay.jsx'].includes(f));

// Every string literal inside a t(...) or tn(...) call, found by matching brackets.
function keysIn(code) {
  const keys = [];
  for (const call of code.matchAll(/(?<![\w.$])(tn?)\(/g)) {
    let depth = 1, i = call.index + call[0].length, literals = 0;
    while (depth && i < code.length) {
      const c = code[i];
      if (c === '"' || c === "'") {
        let j = i + 1;
        while (code[j] !== c) j += code[j] === '\\' ? 2 : 1;
        const literal = Function(`return ${code.slice(i, j + 1)}`)();
        // Skip the object values and comparisons that are not text.
        const before = code.slice(0, i).trimEnd(), after = code.slice(j + 1).trimStart();
        if (depth === 1 && !/===$|\?\?$|\|\|$/.test(before) && !/^===/.test(after)) {keys.push(literal);literals++;}
        i = j + 1; continue;
      }
      if ('([{'.includes(c)) depth++;
      if (')]}'.includes(c)) depth--;
      i++;
    }
  }
  return keys;
}
const names = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

test('every text shown through t() has a Vietnamese translation', () => {
  const missing = files.flatMap(f => keysIn(readFileSync(join(src, f), 'utf8')).filter(k => !(k in vi)).map(k => `${f}: ${k}`));
  assert.deepEqual(missing, []);
});
test('lists that are translated by value are covered', () => {
  const values = [...REVIEW_TYPES.map(x => x.name), ...FEEDBACK_REASONS.map(x => x[1])];
  assert.deepEqual(values.filter(k => !(k in vi)), []);
});
test('translations keep their placeholders and use composed accents', () => {
  for (const [en, text] of Object.entries(vi)) {
    assert.deepEqual(names(text), names(en), en);
    assert.equal(text, text.normalize('NFC'), en);
    assert.equal(text, text.trim(), en);
    assert.doesNotMatch(text, / {2}|\u00a0/, en);
  }
});
test('server sentences with names and numbers are translated', () => {
  setLang('vi');
  assert.equal(tm('VN-04 already has a right eye image'), 'VN-04 đã có ảnh mắt phải');
  assert.equal(tm('VN-04 is already on file as born 1960, not 1961, sex F, not M. Fix the details, or file this eye under a different code.'),
    'VN-04 đã có hồ sơ với năm sinh 1960, không phải 1961, giới tính F, không phải M. Hãy sửa thông tin, hoặc dùng mã khác cho mắt này.');
  assert.equal(tm('MA #1 confirmed.'), 'MA #1 đã xác nhận.');
  assert.equal(tm('Something new'), 'Something new');
  assert.equal(tn(2, '{n} patient', '{n} patients'), '2 bệnh nhân');
  setLang('en');
  assert.equal(tn(2, '{n} patient', '{n} patients'), '2 patients');
  assert.equal(t('Agree'), 'Agree');
});
