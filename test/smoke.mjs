// Standalone theme smoke test. All fixtures are synthetic and created under work/.
import { mkdir, mkdtemp, writeFile, readFile, cp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { checkTheme, readPostIndex } from './check-theme.mjs';

const require = createRequire(import.meta.url);
const themeRoot = fileURLToPath(new URL('../', import.meta.url));
const temporary = path.join(themeRoot, 'work', 'tmp');
await mkdir(temporary, { recursive: true });
const run = await mkdtemp(path.join(temporary, 'smoke-'));
const cli = path.join(path.dirname(require.resolve('hexo/package.json')), 'bin', 'hexo');
const plugins = ['hexo-generator-archive', 'hexo-generator-category', 'hexo-generator-index', 'hexo-generator-tag', 'hexo-renderer-ejs', 'hexo-renderer-marked'];
const pluginDependencies = Object.fromEntries(plugins.map(name => [name, '*']));
const reports = [];

// Use opposite tag orders and both sides of local midnight. A global tag
// order or a UTC date substituted into a permalink cannot satisfy all three.
const examples = [
  { date: '2025-12-31 23:30:00', tags: ['Zulu', 'Alpha'] },
  { date: '2026-01-01 00:30:00', tags: ['Alpha', 'Zulu'] },
  { date: '2026-01-02 12:00:00', tags: ['Alpha'] },
];
const fixtures = [
  { label: 'empty', siteRoot: '/', timezone: 'UTC', empty: true },
  { label: 'root', siteRoot: '/', timezone: 'UTC', offset: 'Z' },
  { label: 'subdirectory', siteRoot: '/demo/', timezone: 'Asia/Hong_Kong', offset: '+08:00' },
  { label: 'west', siteRoot: '/', timezone: 'America/Los_Angeles', offset: '-08:00' },
  // Hexo 8.1.2 interprets the instant in the site timezone but formats
  // date-based permalinks in the build process's timezone.
  { label: 'utc-build', siteRoot: '/demo/', timezone: 'Asia/Hong_Kong', host: 'UTC', offset: '+08:00' },
];
for (const { label, siteRoot, timezone, host = timezone, offset, empty } of fixtures) {
  const count = empty ? 0 : examples.length;
  const site = path.join(run, label);
  await mkdir(path.join(site, 'source', '_posts'), { recursive: true });
  await mkdir(path.join(site, 'source', '_drafts'), { recursive: true });
  await mkdir(path.join(site, 'themes', 'welkin'), { recursive: true });
  for (const item of ['layout', 'lib', 'scripts', 'source', '_config.yml']) {
    await cp(path.join(themeRoot, item), path.join(site, 'themes', 'welkin', item), { recursive: true });
  }
  await writeFile(path.join(site, 'package.json'), JSON.stringify({ name: 'welkin-smoke-fixture', version: '1.0.0', private: true, hexo: { version: '8.1.2' }, dependencies: pluginDependencies }));
  const config = {
    title: 'Example Site', author: 'Example Author', description: 'Synthetic theme verification.', language: 'zh-CN', timezone,
    url: 'https://example.com' + siteRoot, root: siteRoot,
    theme: 'welkin', source_dir: 'source', public_dir: 'public',
    permalink: ':year/:month/:day/:title/', future: true,
    archive_dir: 'archives', category_dir: 'categories', tag_dir: 'tags', pagination_dir: 'page',
    per_page: 1, index_generator: { path: '', per_page: 1, order_by: '-date' },
    archive_generator: { enabled: true, per_page: 1, yearly: true, monthly: true },
    category_generator: { per_page: 1 }, tag_generator: { per_page: 1 },
  };
  await writeFile(path.join(site, '_config.yml'), require('js-yaml').dump(config));
  for (const [directory, type] of [['categories', 'categories'], ['tags', 'tags']]) {
    await mkdir(path.join(site, 'source', directory), { recursive: true });
    await writeFile(path.join(site, 'source', directory, 'index.md'), `---\ntitle: ${type}\ntype: ${type}\nlayout: page\n---\n`);
  }
  if (count) {
    await mkdir(path.join(site, 'source', 'images'), { recursive: true });
    await writeFile(path.join(site, 'source', 'images', 'cover.png'), await sharp({ create: { width: 64, height: 48, channels: 3, background: '#bda98b' } }).png().toBuffer());
  }
  for (let number = 1; number <= count; number++) {
    const { date, tags } = examples[number - 1];
    await writeFile(path.join(site, 'source', '_posts', 'example-' + number + '.md'), `---\ntitle: Example ${number}\ndate: ${date}\ncategories: [Notes]\ntags: [${tags.join(', ')}]\n${number === 1 ? 'cover: /images/cover.png\n' : ''}---\n## Example heading\n\nSynthetic content for theme verification.\n\n\`\`\`js\nconsole.log('example');\n\`\`\`\n`);
  }
  await writeFile(path.join(site, 'source', '_drafts', 'draft.md'), '---\ntitle: Private Draft Fixture\n---\nThis draft must not be published.\n');
  // Avoid Windows directory-creation races in brand-new synthetic fixture trees.
  const result = spawnSync(process.execPath, [cli, 'generate', '--concurrency', '1', '--config', path.join(site, '_config.yml')], {
    cwd: site, env: { ...process.env, TZ: host }, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(result.status, 0, result.error?.message || result.stdout + result.stderr);
  assert(!/Plugin load failed|Script load failed/.test(result.stdout + result.stderr), result.stdout + result.stderr);
  const output = path.join(site, 'public');
  const posts = await readPostIndex(output);
  assert.equal(posts.length, count);
  for (const [position, post] of posts.entries()) {
    const number = count - position;
    const { date, tags } = examples[number - 1];
    const instant = new Date(date.replace(' ', 'T') + offset);
    const day = host === 'UTC' ? instant.toISOString().slice(0, 10) : date.slice(0, 10);
    const route = day.replaceAll('-', '/') + '/example-' + number + '/';
    const context = label + ': ' + post.title;
    assert.equal(post.title, 'Example ' + number, 'Unexpected article or order in ' + context);
    assert.deepEqual(post.tags, tags, 'Author tag order changed in ' + context);
    assert.equal(post.date, day, 'Local calendar date changed in ' + context);
    assert.equal(post.publishedAt, instant.toISOString(), 'Publication instant changed in ' + context);
    assert.equal(post.timestamp, instant.getTime(), 'Timestamp changed in ' + context);
    assert.equal(post.url, siteRoot + route, 'Permalink changed in ' + context);
    const html = await readFile(path.join(output, route, 'index.html'), 'utf8');
    assert(html.includes(`<time datetime="${instant.toISOString()}">${day.replaceAll('-', '.')}</time>`), 'Article date changed in ' + context);
    assert(html.includes('Synthetic content for theme verification.'), 'Missing static article content.');
  }
  const checked = await checkTheme({ output, config, requireGlassCovers: true });
  if (count) {
    assert.equal(posts[0].excerpt, "Example heading Synthetic content for theme verification. console.log('example');",
      'The preview must separate blocks, omit code gutters and decode punctuation.');
  }
  reports.push({ fixture: label, timezone, host, ...checked.summary });
}
console.log(JSON.stringify({ smokeTests: reports }, null, 2));
