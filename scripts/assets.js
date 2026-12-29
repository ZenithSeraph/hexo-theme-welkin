'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { GLASS_SCENE_ROUTE, bundleGlassScene, versionedAssets } = require('../lib/assets');

let glassBundle;

let assets;

hexo.extend.helper.register('welkin_asset', function (name) {
  const file = assets.get(name);
  if (file) return '/' + file.route;
  if (name === 'glass-scene.js' && !glassBundle.inputs) return '/' + GLASS_SCENE_ROUTE;
  throw new Error('Unknown Welkin asset: ' + name);
});

hexo.extend.filter.register('before_generate', async function () {
  if (this.theme.config.optimize_assets === false) {
    glassBundle = {
      route: GLASS_SCENE_ROUTE,
      data: await fs.readFile(path.join(this.theme_dir, 'source', GLASS_SCENE_ROUTE)),
    };
  } else {
    glassBundle = await bundleGlassScene(this.theme_dir);
  }
  assets = await versionedAssets(this.theme_dir, glassBundle);
});

hexo.extend.filter.register('after_generate', function () {
  if (!glassBundle) return;
  // The asset generator has registered the readable source module by now.
  // Set modified explicitly in both modes: toggling optimization must replace an
  // existing public file even when Hexo considers the source asset unchanged.
  // Keep original modules/vendor files for fallback.
  this.route.set(glassBundle.route, { data: glassBundle.data, modified: true });
  for (const { route, data } of assets.values()) this.route.set(route, { data, modified: true });
  if (!glassBundle.inputs) return;
  this.log.info('Welkin glass JavaScript: %d → %d bytes gzip; %d module requests → 1.',
    glassBundle.originalGzipBytes, glassBundle.gzipBytes, glassBundle.inputs.length);
});
