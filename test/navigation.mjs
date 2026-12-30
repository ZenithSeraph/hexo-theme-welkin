// Exercise the shipped home template, controller and list without a network.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import ejs from 'ejs';

const theme = new URL('../', import.meta.url);
const source = file => readFile(new URL(file, theme), 'utf8');
const scripts = await Promise.all(['motion', 'app', 'detail-view'].map(name => source('source/assets/welkin/' + name + '.js')));
const posts = Array.from({ length: 12 }, (_, i) => ({
  title: '【笔记】第 ' + i + ' 篇', date: '2025-11-03', url: '/blog/' + i + '/',
  category: i % 2 ? '随笔' : '记录', tags: ['秋季'], excerpt: '章节' + (i + 1),
}));
const html = ejs.render(await source('layout/index.ejs'), {
  config: { title: 'Welkin' }, page: { current: 1 },
  welkin_all_posts: () => posts.map(post => ({
    ...post, path:post.url, date:{ format:() => post.date }, categories:[{ name:post.category }],
  })),
  welkin_metadata: () => posts[0], welkin_collection: value => value, url_for: value => value,
});

const browserErrors = [];
async function closeWindow(w) {
  // Let pending mutation observers see the live document before jsdom removes it.
  await nextTurn();
  w.close();
  await nextTurn();
  if (browserErrors.length) throw new AggregateError(browserErrors, 'Unexpected jsdom errors');
}

function create(state = null) {
  const dom = new JSDOM(html + '<footer id="site-footer" hidden><span id="article-total"></span></footer>',
    { url:'https://example.com/blog/', runScripts:'outside-only', pretendToBeVisual:true });
  dom.virtualConsole.on('jsdomError', error => browserErrors.push(error));
  const w = dom.window;
  const d = w.document;
  const get = id => d.getElementById(id);
  w.WELKIN_POSTS = posts;
  w.matchMedia = () => ({ matches:true, addEventListener() {}, removeEventListener() {} });
  w.performance.getEntriesByType = () => [{ type:state ? 'back_forward' : 'navigate' }];
  w.history.replaceState(state, '');
  w.scrollTo = ({ top }) => { w.scrollY = top; w.dispatchEvent(new w.Event('scroll')); };
  get('feature-stage').getBoundingClientRect = () => ({ top:-w.scrollY, bottom:800 - w.scrollY });
  get('archive').scrollIntoView = () => w.scrollTo({ top:800 });
  for (const script of scripts) w.eval(script);
  d.dispatchEvent(new w.Event('DOMContentLoaded'));
  w.dispatchEvent(new w.Event('pageshow'));
  const key = (name, target = d.body) => target.dispatchEvent(new w.KeyboardEvent('keydown', { key:name, bubbles:true, cancelable:true }));
  const input = (id, value) => {
    get(id).value = value;
    get(id).dispatchEvent(new w.Event(id === 'search' ? 'input' : 'change', { bubbles:true }));
  };
  return { w, d, get, key, input, rows:() => Array.from(get('entries').children) };
}

let saved;
{
  const { w, d, get, key, input, rows } = create();
  try {
    assert.equal(rows().length, 8);
    key('ArrowRight', get('feature-link'));
    assert.equal(get('feature-stage').dataset.selectedIndex, '1');
    key('/');
    assert.equal(d.activeElement, get('search'));
    assert.equal(get('show-articles').getAttribute('aria-expanded'), 'true');
    input('search', '０９９Ｘ');
    assert.equal(rows().length, 0);
    get('reset-search').click();
    assert.equal(rows().length, 8);
    input('category', '随笔');
    input('search', '２０２５.１１  秋季   随笔');
    assert.equal(rows().length, 6);
    key('ArrowRight', get('search'));
    assert.equal(get('feature-stage').dataset.selectedIndex, '1');
    w.scrollY = 1130;
    w.addEventListener('click', event => event.preventDefault(), { once:true });
    rows()[3].click();
    saved = w.history.state;
    assert.equal(w.location.search, '');
    assert.equal(saved.welkin.top, 1130);
  } finally { await closeWindow(w); }
}
{
  const { w, get, key, rows } = create(saved);
  try {
    assert.equal(get('feature-stage').dataset.selectedIndex, '1');
    assert.equal(rows().length, 6);
    assert.equal(get('category').value, '随笔');
    assert.equal(w.scrollY, 1130);
    get('return-archive').click();
    assert(get('archive').hidden && get('site-footer').hidden);
    assert.equal(get('show-articles').getAttribute('aria-expanded'), 'false');
    get('show-articles').click();
    w.scrollTo({ top:0 });
    assert(get('archive').hidden);
    key('ArrowLeft');
    assert.equal(get('feature-stage').dataset.selectedIndex, '0');
  } finally { await closeWindow(w); }
}
console.log('PASS archive navigation: keys, filters, input normalization, history and return to the shelf.');

// Run the same synchronous bootstrap that precedes each page's markup.
const appearance = await source('layout/_partial/appearance.ejs');
const themeKey = 'welkin-reading-theme';
for (const remembered of [null, 'dark', 'light', 'unknown', 'blocked']) {
  const dom = new JSDOM('<meta name="theme-color"><body>' + appearance + '<select id="appearance-select">' +
    '<option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select>' +
    '<button id="reading-theme" hidden></button></body>', { url: 'https://example.test/', runScripts: 'outside-only' });
  dom.virtualConsole.on('jsdomError', error => browserErrors.push(error));
  const w = dom.window;
  const doc = w.document;
  const select = doc.getElementById('appearance-select');
  const button = doc.getElementById('reading-theme');
  const media = new w.EventTarget();
  media.matches = true;
  w.matchMedia = query => query.includes('color-scheme') ? media : { matches: true };
  if (remembered === 'blocked') {
    Object.defineProperty(w, 'localStorage', { get() { throw new w.DOMException('Denied', 'SecurityError'); } });
  } else if (remembered) w.localStorage.setItem(themeKey, remembered);
  function scheme(dark) {
    media.matches = dark;
    media.dispatchEvent(new w.Event('change'));
  }
  function check(mode, dark) {
    assert.equal(doc.documentElement.dataset.appearance, mode);
    assert.equal(doc.documentElement.dataset.palette, dark ? 'dark' : 'light');
    assert.equal(doc.body.classList.contains('reading-dark'), dark);
    assert.equal(select.value, mode);
    assert.equal(button.getAttribute('aria-pressed'), String(dark));
    assert.equal(doc.querySelector('meta[name="theme-color"]').content, dark ? '#22241f' : '#efede7');
  }
  try {
    w.eval(doc.querySelector('script').textContent);
    assert.equal(doc.body.classList.contains('reading-dark'), remembered !== 'light', 'First paint must use the resolved theme');
    doc.dispatchEvent(new w.Event('DOMContentLoaded'));
    const initial = ['dark', 'light'].includes(remembered) ? remembered : 'system';
    check(initial, initial !== 'light');
    scheme(false);
    check(initial, initial === 'dark');
    select.value = 'system';
    select.dispatchEvent(new w.Event('change'));
    check('system', false);
    scheme(true);
    check('system', true);
    button.click();
    check('light', false);
    scheme(false);
    scheme(true);
    check('light', false);
    if (remembered !== 'blocked') {
      assert.equal(w.localStorage.getItem(themeKey), 'light');
      w.localStorage.setItem(themeKey, 'dark');
      w.dispatchEvent(new w.StorageEvent('storage', { key: themeKey }));
      check('dark', true);
      w.localStorage.removeItem(themeKey);
      w.dispatchEvent(new w.Event('pageshow'));
      check('system', true);
    }
    select.value = 'system';
    select.dispatchEvent(new w.Event('change'));
    scheme(false);
    check('system', false);
    if (remembered !== 'blocked') assert.equal(w.localStorage.getItem(themeKey), null);
  } finally { await closeWindow(w); }
}
console.log('PASS appearance: initial OS scheme, live updates, manual overrides, storage, history and restricted storage.');
