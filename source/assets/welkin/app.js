// Homepage behaviour. Hexo renders complete article pages separately.
(() => {
'use strict';
if (!document.getElementById('home-view')) return;

// Hexo supplies the complete publication order and prepared static covers.
const posts = [...(window.WELKIN_POSTS || [])];
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const entries = document.getElementById('entries');
const category = document.getElementById('category');
const search = document.getElementById('search');
const more = document.getElementById('more');
const archive = document.getElementById('archive');
const returning = performance.getEntriesByType?.('navigation')[0]?.type === 'back_forward' ? history.state?.welkin : null;
const firstIndex = returning ? posts.findIndex(post => post.url === returning.selected) : 0;
let expanded = Boolean(returning?.expanded);
document.getElementById('article-total').textContent = posts.length + ' 篇记录';
function displayCover(post) {
  return post.glassCover || post.cover;
}
window.WELKIN_FEATURED = posts.map(post => ({ ...post, displayCover: displayCover(post) }));
const selector = document.getElementById('post-selector');
window.WELKIN_FEATURED.forEach((post, index) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'post-choice';
  button.dataset.postIndex = index;
  button.setAttribute('aria-label', post.title);
  selector.append(button);
});
if (typeof window.initWelkinMotion === 'function') window.initWelkinMotion(window.WELKIN_FEATURED, Math.max(0, firstIndex));
window.dispatchEvent(new Event('welkin-ready'));

function postCategories(post) {
  const values = Array.isArray(post.categories) ? post.categories : [post.category];
  return values.filter(value => typeof value === 'string' && value.trim());
}
for (const value of new Set(posts.flatMap(postCategories))) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = value;
  category.append(option);
}
const normalize = text => text.normalize('NFKC').toLocaleLowerCase().trim();
const revealed = new WeakSet();
const revealObserver = 'IntersectionObserver' in window ? new IntersectionObserver(items => {
  for (const item of items) if (item.isIntersecting) {
    if (!motionPreference.matches && !revealed.has(item.target)) item.target.classList.add('is-revealing');
    revealed.add(item.target);
    revealObserver.unobserve(item.target);
  }
}, { threshold: .1 }) : null;
const byUrl = new Map(posts.map(post => [post.url, post]));
const records = Array.from(entries.querySelectorAll('.entry'), link => {
  // Keep server-rendered entries usable while a new search index propagates.
  const post = byUrl.get(link.getAttribute('href')) || {
    title: link.querySelector('.entry-title').textContent,
    category: link.querySelector('.entry-category').textContent,
    date: link.querySelector('time').dateTime,
  };
  const categories = postCategories(post);
  const date = post.date || '';
  const text = normalize([post.title, post.excerpt, date, date.replaceAll('-', '.'), ...categories, ...(post.tags || [])].join(' '));
  return { link, text, categories };
});
function renderEntries() {
  revealObserver?.disconnect();
  const terms = normalize(search.value).split(/\s+/).filter(Boolean);
  const matches = records.filter(record => (category.value === 'all' || record.categories.includes(category.value))
    && terms.every(term => record.text.includes(term)));
  const visible = expanded || terms.length || category.value !== 'all' ? matches : matches.slice(0, 8);
  // Keep existing rows in place. Filtering should not animate rows the
  // reader has already seen, or remove focus from a still visible result.
  const keep = new Set(visible);
  for (const record of records) if (!keep.has(record)) record.link.remove();
  visible.forEach(({ link }, index) => {
    if (entries.children[index] !== link) entries.insertBefore(link, entries.children[index] || null);
    if (terms.length || category.value !== 'all') {
      revealed.add(link);
      link.classList.remove('is-revealing');
    }
    if (revealed.has(link)) return;
    link.style.setProperty('--reveal-delay', (index % 4 * 48) + 'ms');
    revealObserver?.observe(link);
  });
  document.getElementById('empty').hidden = matches.length > 0;
  document.getElementById('archive-count').textContent = matches.length;
  document.getElementById('search-status').textContent = '找到 ' + matches.length + ' 篇文章，显示 ' + visible.length + ' 篇。';
  more.hidden = visible.length >= matches.length;
}
entries.addEventListener('animationend', event => {
  if (event.animationName === 'reveal') event.target.classList.remove('is-revealing');
});
category.addEventListener('change', () => { expanded = false; renderEntries(); });
search.addEventListener('input', event => { if (!event.isComposing) renderEntries(); });
search.addEventListener('compositionend', renderEntries);
document.getElementById('reset-search').addEventListener('click', () => {
  category.value = 'all';
  search.value = '';
  expanded = false;
  renderEntries();
  search.focus({ preventScroll: true });
});
more.addEventListener('click', event => {
  const start = entries.childElementCount;
  expanded = true;
  renderEntries();
  if (!event.detail) entries.children[start]?.focus({ preventScroll: true });
});

// Scope the return position to this particular home history entry. A direct
// visit or a different tab starts clean. No search text goes into a URL.
document.getElementById('home-view').addEventListener('click', event => {
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = event.target.closest('a[data-paper-link], #feature-link');
  if (!target || target.target || target.origin !== location.origin) return;
  const welkin = {
    selected: document.getElementById('feature-link').getAttribute('href'), expanded,
    listing: !archive.hidden, category: category.value, query: search.value, top: scrollY,
    focus: event.detail === 0 && target.classList.contains('entry') ? target.getAttribute('href') : null,
  };
  try { history.replaceState({ ...history.state, welkin }, ''); } catch (_) { /* Native history still works. */ }
});
if (returning?.listing) {
  if (Array.from(category.options).some(option => option.value === returning.category)) category.value = returning.category;
  search.value = returning.query || '';
  archive.hidden = false;
  document.getElementById('site-footer').hidden = false;
  document.body.classList.add('articles-visible');
  for (const { link } of records) revealed.add(link);
  window.addEventListener('pageshow', () => {
    window.scrollTo({ top: returning.top, behavior: 'instant' });
    if (returning.focus) records.find(({ link }) => link.getAttribute('href') === returning.focus)?.link.focus({ preventScroll: true });
  }, { once: true });
}
renderEntries();

// The SVG is needed only if a photo cannot be used in the glass scene.
const stage = document.getElementById('feature-stage');
function useFlatCover(event) {
  if (event.type === 'load' && ['ready', 'pending'].includes(document.getElementById('glass-scene').dataset.webgl)) return;
  stage.dataset.flatCover = '';
  document.querySelector('.read-arrow').firstChild.textContent = '阅读全文 ';
}
window.addEventListener('load', useFlatCover, { once: true });
stage.addEventListener('webglcontextlost', useFlatCover, true);
stage.addEventListener('welkin-flat-cover', useFlatCover);
const fallbackContours = document.getElementById('fallback-contours');
const fallbackObserver = new MutationObserver(() => {
  if (stage.dataset.glassCover !== 'fallback' && !stage.hasAttribute('data-flat-cover')) return;
  fallbackObserver.disconnect();
  for (let line = 0; line < 12; line++) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const offset = line * 24;
    path.setAttribute('d', 'M' + offset + ' 480 Q180 ' + offset + ' 600 ' + (180 + offset));
    fallbackContours.append(path);
  }
});
fallbackObserver.observe(stage, { attributes: true, attributeFilter: ['data-glass-cover', 'data-flat-cover'] });
})();
