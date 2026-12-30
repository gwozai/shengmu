import {test} from 'node:test';
import assert from 'node:assert/strict';
import {segment, serialize, parseStamp, stamp} from '../web/subtitles.mjs';

test('timestamps and formats', () => {
  assert.equal(parseStamp('01:02:03.004'),3723004);
  assert.equal(stamp(3723004,true),'01:02:03,004');
  assert.equal(parseStamp('01:05,5'),65500);
  assert.ok(Number.isNaN(parseStamp('00:61.0')));
  const cues = [{text:'一',start:100,end:1200},{text:'two',start:1600,end:2750}];
  assert.equal(serialize(cues,'srt'),'1\n00:00:00,100 --> 00:00:01,200\n一\n\n2\n00:00:01,600 --> 00:00:02,750\ntwo\n');
  assert.ok(serialize(cues,'vtt').startsWith('WEBVTT\n\n00:00:00.100 --> 00:00:01.200'));
  assert.equal(serialize(cues,'txt'),'一\ntwo\n');
});
test('silence, punctuation and English spacing', () => {
  const input = ['Good','morning.','今','天','好。','Next'].map((text,i) =>
    ({text,join:i===3 || i===4,start:i*.2,end:i*.2+.08}));
  const cues = segment(input,1300);
  assert.deepEqual(cues.map(c=>c.text),['Good morning.','今天好。','Next']);
  assert.equal(cues[0].end,400);
  assert.equal(cues.at(-1).end,1300);
  assert.deepEqual(segment([],3000),[]);
});
test('long joined Chinese text stays intact with non-overlapping cues', () => {
  const text = '今天我们讨论语音识别模型如何自动生成字幕并且按照时间顺序排列在屏幕上。'.repeat(5);
  const input = [...text].map((c,i) => ({text:c,start:i*.2,end:i*.2+.1,join:i>0}));
  const cues = segment(input,input.length*200);
  assert.equal(cues.map(c=>c.text).join(''),text);
  assert.ok(cues.length>5);
  assert.ok(cues.every((c,i)=>c.start<c.end && (!i || c.start>=cues[i-1].end)));
});
