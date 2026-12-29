// Verify the build-only bundle, original module fallback, and license retention.
import assert from 'node:assert/strict';
import { readFile, mkdir, mkdtemp, copyFile, cp, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import path from 'node:path';

const require = createRequire(import.meta.url);
const themeDir = fileURLToPath(new URL('../', import.meta.url));
const { bundleGlassScene, GLASS_SCENE_ROUTE, versionedAssets } = require('../lib/assets.js');
const entryFile = path.join(themeDir, 'source', GLASS_SCENE_ROUTE);
const digest = value => createHash('sha256').update(value).digest('hex');
const before = digest(await readFile(entryFile));
const result = await bundleGlassScene(themeDir);
assert.equal(result.route, GLASS_SCENE_ROUTE);
assert.equal(digest(await readFile(entryFile)), before, 'Bundling changed the source module.');
assert(result.inputs.some(name => name.endsWith('vendor/three.module.js')));
assert(result.inputs.some(name => name.endsWith('vendor/three.core.js')));
assert(result.inputs.some(name => name.endsWith('touch-gestures.mjs')));
assert(result.inputs.some(name => name.endsWith('archive-input.mjs')));
assert(result.inputs.some(name => name.endsWith('archive-print.mjs')));
assert(result.inputs.some(name => name.endsWith('archive-motion.mjs')));
assert(result.inputs.some(name => name.endsWith('sleeve-glass.mjs')));
assert(result.bytes < result.originalBytes, 'Bundle did not reduce raw size.');
assert(result.gzipBytes < result.originalGzipBytes * 0.8, 'Bundle did not materially reduce gzip transfer.');
assert(result.data.includes('Copyright 2010-2026 Three.js Authors'));
assert(result.data.includes('Copyright (c) 2026 LBEILC'));
assert(result.data.includes('SPDX-License-Identifier: MIT'));

// The generated artifact must still execute and register the same scene startup.
// Keep the document loading here so this check does not substitute a fake WebGL renderer.
const startupEvents = [];
const startup = {
  window: { addEventListener: name => startupEvents.push('window:' + name) },
  document: { readyState: 'loading', addEventListener: name => startupEvents.push('document:' + name) },
  console,
};
vm.runInNewContext(result.data.toString('utf8'), startup, { filename: result.route });
assert(startupEvents.includes('window:welkin-ready'));
assert(startupEvents.includes('document:DOMContentLoaded'));

const script = path.join(themeDir, 'scripts', 'assets.js');
const scriptSource = await readFile(script, 'utf8');
async function integration(optimizeAssets, withoutBundler = false) {
  const filters = new Map();
  const routes = new Map([[GLASS_SCENE_ROUTE, await readFile(entryFile)]]);
  const hexo = {
    theme_dir: themeDir,
    theme: { config: { optimize_assets: optimizeAssets } },
    extend: { helper: { register: (name, fn) => filters.set(name, fn) }, filter: { register: (name, fn) => filters.set(name, fn) } },
    route: { set: (name, data) => routes.set(name, data) },
    log: { info() {} },
  };
  const scriptRequire = createRequire(script);
  const withoutEsbuild = name => name === '../lib/assets' ? {
    ...scriptRequire(name),
    bundleGlassScene() { throw new Error('The bundler must not be loaded in fallback mode.'); },
  } : scriptRequire(name);
  vm.runInNewContext(scriptSource, { hexo, require: withoutBundler ? withoutEsbuild : scriptRequire }, { filename: script });
  await filters.get('before_generate').call(hexo);
  await filters.get('after_generate').call(hexo);
  const registered = routes.get(GLASS_SCENE_ROUTE);
  assert.equal(registered.modified, true, 'Both modes must refresh previously generated files.');
  const asset = filters.get('welkin_asset');
  assert.equal(asset('glass-scene.js'), optimizeAssets === false ? '/' + GLASS_SCENE_ROUTE :
    '/assets/welkin/v/glass-scene.' + digest(registered.data) + '.js');
  assert.equal([...routes.keys()].filter(route => route.startsWith('assets/welkin/v/')).length, optimizeAssets === false ? 7 : 8);
  return registered.data;
}
assert.equal(digest(await integration(undefined)), digest(result.data), 'Hexo hooks omitted the optimized module.');
assert.equal(digest(await integration(false)), before, 'Fallback did not retain the original module.');
assert.equal(digest(await integration(false, true)), before, 'Fallback unnecessarily requires the bundler.');
await assert.rejects(bundleGlassScene(path.join(themeDir, 'work', 'missing-theme')), /Could not resolve|resolve/);

// Exercise Hexo's real incremental writer. No clean and no source changes occur
// between modes, so an unmodified source route cannot accidentally hide the bug.
const Hexo = require('hexo');
const temporary = fileURLToPath(new URL('../work/tmp/', import.meta.url));
await mkdir(temporary, { recursive: true });
const site = await mkdtemp(path.join(temporary, 'assets-incremental-'));
const fixtureTheme = path.join(site, 'themes', 'welkin');
await mkdir(path.join(site, 'source'), { recursive: true });
await mkdir(path.join(fixtureTheme, 'scripts'), { recursive: true });
await mkdir(path.join(fixtureTheme, 'lib'), { recursive: true });
await cp(path.join(themeDir, 'source'), path.join(fixtureTheme, 'source'), { recursive: true });
await copyFile(script, path.join(fixtureTheme, 'scripts', 'assets.js'));
await copyFile(path.join(themeDir, 'lib', 'assets.js'), path.join(fixtureTheme, 'lib', 'assets.js'));
await writeFile(path.join(fixtureTheme, '_config.yml'), 'optimize_assets: true\n');
await writeFile(path.join(site, 'package.json'), JSON.stringify({ name: 'welkin-assets-incremental-fixture', private: true, version: '1.0.0', hexo: { version: '8.1.2' }, dependencies: {} }));
await writeFile(path.join(site, '_config.yml'), 'theme: welkin\nurl: https://example.com\nsource_dir: source\npublic_dir: public\n');
const hexo = new Hexo(site, { silent: true });
const generated = path.join(site, 'public', GLASS_SCENE_ROUTE);
try {
  await hexo.init();
  for (const enabled of [true, false, true]) {
    hexo.config.theme_config = { ...hexo.config.theme_config, optimize_assets: enabled };
    await hexo.call('generate', { concurrency: 1 });
    assert.equal(digest(await readFile(generated)), enabled ? digest(result.data) : before,
      'Incremental Hexo output did not switch to ' + (enabled ? 'the optimized bundle.' : 'the original module.'));
    assert.equal(hexo.route.isModified(GLASS_SCENE_ROUTE), true, 'The switched asset was not marked modified.');
  }
} finally {
  await hexo.exit();
}
// Mutate only the disposable fixture. Assert stable builds, independent change
// propagation, and CSS rehashing when its relative texture URL changes.
const names = files => Object.fromEntries([...files].map(([key, value]) => [key, value.route]));
const baseline = await versionedAssets(fixtureTheme, result);
assert.deepEqual(names(await versionedAssets(fixtureTheme, result)), names(baseline));
for (const { route, data } of baseline.values()) {
  assert(route.includes('.' + digest(data) + '.'));
  assert.equal(digest(await readFile(path.join(site, 'public', route))), digest(data));
}
const mutations = [
  ['app.js', ['app.js']],
  ['style.css', ['style.css']],
  ['paper-grain.svg', ['paper-grain.svg', 'paper.css']],
];
for (const [name, changed] of mutations) {
  const filename = path.join(fixtureTheme, 'source/assets/welkin', name);
  const original = await readFile(filename);
  await writeFile(filename, Buffer.concat([original, Buffer.from('\n')]));
  const updated = await versionedAssets(fixtureTheme, result);
  assert.deepEqual([...updated.keys()].filter(key => updated.get(key).route !== baseline.get(key).route), changed);
  assert(updated.get('paper.css').data.includes(path.basename(updated.get('paper-grain.svg').route)));
  await writeFile(filename, original);
}
const modifiedBundle = { ...result, data: Buffer.concat([result.data, Buffer.from('\n')]) };
const changedScene = await versionedAssets(fixtureTheme, modifiedBundle);
assert.notEqual(changedScene.get('glass-scene.js').route, baseline.get('glass-scene.js').route);
assert.deepEqual(names(await versionedAssets(fixtureTheme, result)), names(baseline));
console.log(JSON.stringify({ stableFingerprints: true, isolatedMutations: 4, originalBytes: result.originalBytes, bytes: result.bytes,
  originalGzipBytes: result.originalGzipBytes, gzipBytes: result.gzipBytes,
  originalModuleRequests: result.inputs.length, bundleModuleRequests: 1,
  sourceUnchanged: true, licensesRetained: true, fallbackVerified: true,
  fallbackWithoutBundler: true, incrementalModeSwitch: 'optimized → original → optimized' }, null, 2));
