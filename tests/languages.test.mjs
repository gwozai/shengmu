import test from 'node:test';
import assert from 'node:assert/strict';
import {languages, detectedOption} from '../web/languages.mjs';
import {models} from '../web/models.mjs';

test('all language choices have a pinned language pack', () => {
  assert.equal(languages.size, 95);
  const packs = new Set([...languages.values()].map(option => option.file));
  assert.equal(packs.size, 37);
  assert.deepEqual(packs, new Set(Object.keys(models).filter(name => name.endsWith('.tzf.gz'))));
  for (const file of [...packs, 'tinylid.bin.gz', 'silero_vad.onnx.gz']) {
    const [size, sha] = models[file];
    assert.ok(Number.isInteger(size) && size > 0);
    assert.match(sha, /^[0-9a-f]{64}$/);
  }
});

test('writing systems and dialects share packs, Bengali offers two packs', () => {
  for (const [file, count] of [['ar.tzf.gz',12], ['ja.tzf.gz',3], ['zh.tzf.gz',2]]) {
    assert.equal([...languages.values()].filter(o => o.file === file).length, count);
  }
  assert.equal(languages.get('bn-multi').code, 'bn');
  assert.notEqual(languages.get('bn-multi').file, languages.get('bn').file);
});

test('auto detection resolves native codes without guessing unsupported languages', () => {
  assert.equal(detectedOption('zh'), 'zh-Hans');
  assert.equal(detectedOption('en'), 'en');
  assert.equal(detectedOption('uz'), 'uz-Latn');
  assert.equal(detectedOption('no'), 'no-Bokmål');
  assert.equal(detectedOption('ku-Sorani'), 'ku-Sorani');
  assert.equal(detectedOption('bn'), 'bn');
  assert.equal(detectedOption('other'), null);
  assert.equal(detectedOption('nospeech'), null);
});
