'use strict';

const frontMatter = require('hexo-front-matter');
const { stripHTML, url_for } = require('hexo-util');
const { localGlassCover, prepareGlassCovers } = require('../lib/covers');
let preparedMetadata = new Map();

function list(collection) {
  if (!collection) return [];
  if (Array.isArray(collection)) return collection;
  return typeof collection.toArray === 'function' ? collection.toArray() : collection.data || [];
}

function publishedPosts(collection) {
  return list(collection)
    .filter(post => post.published !== false)
    .sort((a, b) => Number(b.date) - Number(a.date) || String(a.path).localeCompare(String(b.path)));
}

const namedEntities = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decodeEntity(match, name) {
  if (!name.startsWith('#')) return namedEntities[name.toLowerCase()];
  const n = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : match;
}

function plainText(value, length = 180) {
  // Keep adjacent block text separate and discard Hexo's code line numbers.
  // Decode once, after stripping tags. Previews always render as text nodes.
  const markup = String(value || '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<td\s+class=["']gutter["'][^>]*>[\s\S]*?<\/td>/gi, ' ')
    .replace(/<(?:br\b[^>]*|\/(?:p|div|h[1-6]|li|dt|dd|th|td|tr|pre|blockquote|figcaption|figure|section))>/gi, ' ');
  const text = stripHTML(markup)
    .replace(/&(nbsp|amp|lt|gt|quot|apos|#(?:x[\da-f]{1,6}|\d{1,7}));/gi, decodeEntity)
    .replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, length).join('');
}

// Preserve row boundaries when an article opens with a table. The full
// searchable excerpt remains available even when the preview shows a sample.
function tablePreview(post) {
  if (post.description || post.excerpt || !/^\s*<table\b/i.test(post.content)) return;
  const table = post.content.split(/<\/table>/i, 1)[0];
  const rows = [];
  for (const match of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = Array.from(match[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi), cell => plainText(cell[1], 64));
    if (cells.length < 2 || cells.length > 4 || (rows.length && cells.length !== rows[0].length)) return;
    rows.push(cells);
    if (rows.length === 5) break;
  }
  return rows.length > 1 ? rows : undefined;
}

// Hexo resolves post.tags from a global relation whose insertion order can
// vary with concurrent reads. Keep its actual models and links, using the
// author's front matter only to order them. Put generated tags last.
function orderedTags(post) {
  const tags = list(post.tags);
  if (tags.length < 2) return tags;
  const fields = post.raw ? frontMatter.parse(post.raw.replace(/\r\n?/g, '\n')) : {};
  const names = [fields.tags || fields.tag || []].flat().map(value => String(value).trim());
  const rank = new Map(names.map((name, i) => [name, i]));
  return tags.slice().sort((a, b) =>
    (rank.get(a.name) ?? names.length) - (rank.get(b.name) ?? names.length)
    || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function metadata(post, config) {
  const categories = list(post.categories).map(category => category.name);
  return {
    slug: post.slug,
    title: post.title || '未命名文章',
    date: post.date.format('YYYY-MM-DD'),
    publishedAt: post.date.toISOString(),
    timestamp: Number(post.date),
    cover: typeof post.cover === 'string' ? post.cover : '',
    glassCover: localGlassCover(post.cover, config),
    category: categories[0] || '',
    categories,
    tags: orderedTags(post).map(tag => tag.name),
    previewRows: tablePreview(post),
    excerpt: plainText(post.description || post.excerpt || post.content, 480),
    url: url_for.call({ config }, post.path, { relative: false }),
  };
}

hexo.extend.helper.register('welkin_all_posts', function () {
  return publishedPosts(this.site.posts);
});

hexo.extend.helper.register('welkin_metadata', function (post) {
  const value = metadata(post, this.config);
  return preparedMetadata.get(value.url) || value;
});

hexo.extend.filter.register('before_generate', function () {
  preparedMetadata = new Map();
});

hexo.extend.helper.register('welkin_description', plainText);

hexo.extend.helper.register('welkin_collection', list);
hexo.extend.helper.register('welkin_tags', orderedTags);

hexo.extend.generator.register('welkin-posts', async function (locals) {
  const posts = publishedPosts(locals.posts).map(post => metadata(post, this.config));
  const prepared = await prepareGlassCovers(posts, {
    config: this.config,
    baseDir: this.base_dir,
    warn: message => this.log.warn(message),
  });
  // Generators finish before templates render. Reuse the exact prepared URL in
  // the initial HTML so the browser and the interactive selector request one image.
  preparedMetadata = new Map(prepared.posts.map(post => [post.url, post]));
  // Hexo emits static article data; the hosting server needs no runtime API.
  const json = JSON.stringify(prepared.posts).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return [...prepared.routes, { path: 'assets/welkin/posts.js', data: 'window.WELKIN_POSTS = ' + json + ';\n' }];
});

// Hexo's index generator omits the homepage when a new site has no posts.
hexo.extend.generator.register('welkin-empty-pages', function (locals) {
  if (publishedPosts(locals.posts).length) return [];
  const prefix = String(this.config.index_generator?.path || '').replace(/\/?$/, '/').replace(/^\//, '');
  const archives = String(this.config.archive_dir || 'archives').replace(/^\/+|\/+$/g, '');
  return [
    { path: prefix + 'index.html', layout: ['index'], data: { __index: true, current: 1, total: 1, posts: locals.posts } },
    { path: archives + '/index.html', layout: ['archive'], data: { __archive: true, current: 1, total: 1, posts: locals.posts } },
  ];
});
