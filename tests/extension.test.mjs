import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read = file => readFileSync(new URL('../extension/' + file,import.meta.url),'utf8');

test('capture needs a selected tab, with no persistent site access', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(manifest.manifest_version,3);
  assert.deepEqual(manifest.permissions.sort(),['activeTab','scripting','storage','tabCapture']);
  assert.equal(manifest.host_permissions,undefined);
  assert.equal(manifest.content_scripts,undefined);
});

test('audio worklet preserves samples across blocks and transfers 80 ms frames', () => {
  const frames = [];
  let processor;
  runInNewContext(read('pcm.js'),{
    AudioWorkletProcessor:class {
      port = {postMessage(data,transfer) { frames.push(structuredClone(data,{transfer})); }};
    },
    registerProcessor(name,Type) {
      assert.equal(name,'quickasr-frames');
      processor = new Type();
    }
  });
  assert.ok(processor.process([[]]));
  const samples = Float32Array.from({length:2560},(_,i)=>Math.sin(i));
  for (let i=0;i<samples.length;i+=128) {
    assert.ok(processor.process([[samples.subarray(i,i+128)]]));
  }
  assert.equal(frames.length,2);
  assert.deepEqual(frames[0],samples.subarray(0,1280));
  assert.deepEqual(frames[1],samples.subarray(1280));
});

test('bundled TinyASR provides the live streaming API', () => {
  const wasm = readFileSync(new URL('../web/vendor/tinyasr.wasm',import.meta.url));
  const functions = new Set(WebAssembly.Module.exports(new WebAssembly.Module(wasm)).map(item=>item.name));
  for (const key of ['clock','session_new','session_push','session_finish','session_free']) {
    assert.ok(functions.has('tinyasr_'+key),key);
  }
});
