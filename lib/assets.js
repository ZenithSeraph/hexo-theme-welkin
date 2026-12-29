'use strict';

const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { gzipSync } = require('node:zlib');

const GLASS_SCENE_ROUTE = 'assets/welkin/glass-scene.js';

async function bundleGlassScene(themeDir) {
  let esbuild;
  try {
    esbuild = require('esbuild');
  } catch (error) {
    throw new Error('Welkin asset optimization requires esbuild. Install the site/theme dependencies, or set theme_config.optimize_assets: false to use the original modules.', { cause: error });
  }

  const assetDir = path.join(themeDir, 'source', 'assets', 'welkin');
  const result = await esbuild.build({
    absWorkingDir: themeDir,
    entryPoints: [path.join(assetDir, 'glass-scene.js')],
    alias: { three: path.join(assetDir, 'vendor', 'three.module.js') },
    bundle: true,
    minify: true,
    treeShaking: true,
    keepNames: true,
    platform: 'browser',
    format: 'esm',
    target: 'es2020',
    legalComments: 'eof',
    banner: { js: '/*! Welkin glass archives. Adapted motion formulas: Copyright (c) 2026 LBEILC (MIT).\n * Three.js: Copyright 2010-2026 Three.js Authors (MIT).\n * License texts: ./vendor/RhineLabUI-LICENSE.txt and ./vendor/THREE-LICENSE.txt. */' },
    // esbuild returns the result in memory; this path never replaces source files.
    outfile: path.join(themeDir, 'work', 'welkin-assets', 'glass-scene.js'),
    write: false,
    metafile: true,
    logLevel: 'silent',
  });

  if (result.outputFiles.length !== 1 || Object.values(result.metafile.outputs).some(output => output.imports.length)) {
    throw new Error('Welkin glass bundle must contain exactly one self-contained JavaScript module.');
  }
  const data = Buffer.from(result.outputFiles[0].contents);
  if (!data.length) throw new Error('Welkin glass bundle is empty.');
  const inputs = Object.keys(result.metafile.inputs);
  const originals = await Promise.all(inputs.map(name => fs.readFile(path.resolve(themeDir, name))));
  return {
    route: GLASS_SCENE_ROUTE,
    data,
    inputs,
    bytes: data.length,
    gzipBytes: gzipSync(data).length,
    originalBytes: originals.reduce((sum, file) => sum + file.length, 0),
    originalGzipBytes: originals.reduce((sum, file) => sum + gzipSync(file).length, 0),
  };
}

// Hash the final uncompressed bytes. Resolve the CSS dependency first so
// changing the texture changes both URLs, even when the CSS source is untouched.
async function versionedAssets(themeDir, glassBundle) {
  const base = 'assets/welkin/';
  const files = new Map();
  const read = name => fs.readFile(path.join(themeDir, 'source', base, name));
  function add(name, data) {
    const hash = createHash('sha256').update(data).digest('hex');
    const ext = path.extname(name);
    const filename = path.basename(name, ext) + '.' + hash + ext;
    files.set(name, { route: base + 'v/' + filename, data });
    return filename;
  }
  const texture = add('paper-grain.svg', await read('paper-grain.svg'));
  const css = (await read('paper.css')).toString('utf8');
  if (!css.includes('url("paper-grain.svg")')) throw new Error('Review paper.css texture references before versioning.');
  add('paper.css', Buffer.from(css.replaceAll('url("paper-grain.svg")', 'url("' + texture + '")')));
  for (const name of ['style.css', 'app.js', 'motion.js', 'detail-view.js', 'reading.js']) {
    add(name, await read(name));
  }
  // The unbundled module has relative imports and must retain its original base.
  if (glassBundle.inputs) add('glass-scene.js', glassBundle.data);
  return files;
}

module.exports = { GLASS_SCENE_ROUTE, bundleGlassScene, versionedAssets };
