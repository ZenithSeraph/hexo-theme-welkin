// Test the artwork and typography used by the WebGL sleeve without a GPU.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { sheetWidth, sheetHeight, drawPrint, printLayout } from '../source/assets/welkin/archive-print.mjs';

// A delayed portrait must reserve the same aperture as the decoded photo,
// even on a cache hit shared by two articles. No network request is needed.
const { prepareGlassCovers } = createRequire(import.meta.url)('../lib/covers.js');
const data = await sharp({ create: { width: 64, height: 96, channels: 3, background: '#dedad2' } }).webp().toBuffer();
const cover = 'https://images.example.test/portrait.webp';
let reads = 0;
const result = await prepareGlassCovers([{ cover }, { cover }, {}], {
  baseDir: '.', config: { url: 'https://example.test', root: '/journal/' },
  cache: { async get() { reads++; return { mime: 'image/webp', data }; } },
  fetchImpl: async () => { throw new Error('Unexpected fetch in a cached build.'); },
});
assert.equal(reads, 1);
assert.equal(result.routes.length, 1);
assert.deepEqual(result.posts.map(post => post.glassSize), [[64, 96], [64, 96], undefined]);
assert.match(result.posts[0].glassCover, /^\/journal\/assets\/welkin\/covers\//);
assert(printLayout(64 / 96).portrait);

for (const ratio of [0, -1, NaN, Infinity, undefined]) assert.deepEqual(printLayout(ratio), printLayout(16 / 9));
for (const ratio of [.2, .54, 1, 1.17, 1.18, 4 / 3, 1.76, 2.3, 2.31, 3, 7]) {
  const layout = printLayout(ratio);
  const { x, y, w, h } = layout;
  assert(x > 0 && y > 0 && x + w < sheetWidth && y + h < sheetHeight);
  assert(Math.abs(w / h - ratio) < 1e-6, 'The cover must fit without cropping or stretching.');
  const samples = ['短篇', '【测试】中英混排 Chapter 12（持续更新）', '一篇很长的标题和标点，'.repeat(9) + '结尾。'];
  for (const title of samples) {
    const labels = [];
    const noop = () => {};
    const ctx = {
      save:noop, restore:noop, translate:noop, transform:noop, fillRect:noop, strokeRect:noop,
      createLinearGradient() { return { addColorStop:noop }; },
      measureText(text) { return { width:Array.from(text).length * Number(this.font.match(/(\d+)px/)[1]) }; },
      fillText(text, left, top, max) {
        const width = Math.min(this.measureText(text).width, max);
        const half = Number(this.font.match(/(\d+)px/)[1]) / 2;
        assert(left >= 0 && left + width <= sheetWidth && top - half >= 0 && top + half <= sheetHeight);
        assert(left + width <= x || left >= x + w || top - half >= y + h || top + half <= y, 'Text touched the photograph.');
        labels.push(text);
      },
    };
    drawPrint(ctx, { title, category:'日记', date:'2026-01-12' }, 3, layout);
    for (const value of ['04','日记','2026.01.12']) assert(labels.includes(value));
    assert(labels.join('').includes(title), 'Long or narrow artwork must not truncate a title.');
  }
}
console.log('PASS glass inserts: original aspect, fallback, title and metadata in portrait, landscape and panoramic prints.');
