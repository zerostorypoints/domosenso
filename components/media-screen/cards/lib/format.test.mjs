import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codecWord, bitDepth, isLossy, kbps } from './format.js';

test('the codec as a word a person knows', () => {
  assert.equal(codecWord('Free Lossless Audio Codec (FLAC 24bit)'), 'FLAC');
  assert.equal(codecWord('AAC'), 'AAC');
  assert.equal(codecWord('MPEG-1 Layer 3'), 'MP3');
  assert.equal(codecWord('unknown'), '');
  assert.equal(codecWord(''), '');
});

test('the bit depth and lossy codecs', () => {
  assert.equal(bitDepth('FLAC 24bit'), '24');
  assert.equal(bitDepth('FLAC 16-bit'), '16');
  assert.equal(bitDepth('FLAC'), null);
  assert.equal(isLossy('Ogg Vorbis'), true);
  assert.equal(isLossy('FLAC'), false);
});

test('the bitrate in kbps, with a space for thousands; nothing when unknown', () => {
  assert.equal(kbps('1364'), '1 364 kbps');
  assert.equal(kbps('706'), '706 kbps');
  assert.equal(kbps('0'), '');
  assert.equal(kbps('unknown'), '');
});
