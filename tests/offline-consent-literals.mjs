import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readGitBlobBuffer } from './git-binary-reader.mjs';

export const offlineConsentMarkup = JSON.parse(fs.readFileSync(
  new URL('./offline-consent-literals.json', import.meta.url), 'utf8'
));
const lf = (input) => String(input).replaceAll('\r\n', '\n');

// Project only complete, unique approved hunks for the earlier source oracles.
// The runtime and current-markup tests always read the shipped source.
export function beforeOfflineConsentMarkup(file, input) {
  const text = lf(input);
  if (!Object.hasOwn(offlineConsentMarkup.edits, file)) return text;
  const edits = offlineConsentMarkup.edits[file];
  if (!edits.every(({ after }) => text.split(after).length === 2)) return text;
  return [...edits].reverse().reduce((result, { before, after }) => result.replace(after, before), text);
}

export function assertOfflineConsentMarkup(root) {
  const { baseline, edits, partial } = offlineConsentMarkup;
  assert.equal(baseline, '9fcd05cdda97aba22f60e75bc71dabcf14a391b1');
  assert.deepEqual(Object.keys(edits), [
    'src/_includes/partials/service-demo-form.njk',
    'src/configuratori-3d-2d.njk',
    'src/contattaci.njk',
    'src/privacy-policy.njk'
  ]);
  assert.equal(partial.file, 'src/_includes/partials/offline-ads-consent.njk');
  const partialText = lf(fs.readFileSync(path.join(root, partial.file), 'utf8'));
  assert.equal(createHash('sha256').update(partialText).digest('hex'), partial.sha256);
  for (const [file, hunks] of Object.entries(edits)) {
    const old = lf(readGitBlobBuffer(baseline, file, root).buffer);
    const current = lf(fs.readFileSync(path.join(root, file), 'utf8'));
    for (const { before, after } of hunks) {
      assert.ok(before.length < old.length && after.length < current.length, file + ': bounded hunk');
      assert.equal(old.split(before).length, 2, file + ': unique old context');
      assert.equal(current.split(after).length, 2, file + ': unique approved offline consent context');
    }
    assert.equal(beforeOfflineConsentMarkup(file, current), old, file + ': only the reviewed offline consent delta');
  }
}
