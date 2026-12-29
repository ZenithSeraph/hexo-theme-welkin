/*
 * Procedural glass archives for the Welkin theme.
 * Art direction: layered glass and quiet studio lighting, informed by RhineLabUI.
 * Models, textures and marks are original. The signed travelling-wave profile
 * follows RhineLabUI's MIT-licensed baselineSelectionWave:
 * https://github.com/LBEILC/RhineLabUI/blob/main/src/motion.ts
 * Adapted motion formulas: Copyright (c) 2026 LBEILC (MIT).
 */
import * as THREE from 'three';
import { spring as advanceSpring, advanceTravel, liftAt, turnAt, updateMarker } from './archive-motion.mjs';
import { glassVertex, glassFragment } from './sleeve-glass.mjs';
import { drawPrint, printLayout, sheetWidth, sheetHeight } from './archive-print.mjs';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';
import { createArchiveTouchGestures } from './touch-gestures.mjs';
import { articleIndexAt, classifyArchiveTarget, createWheelAccumulator, fingerDirection, nearestArticleCell } from './archive-input.mjs';

let disposeScene = null;

function initializeGlassScene() {
  const mount = document.getElementById('glass-scene');
  const stage = document.getElementById('feature-stage');
  const masthead = document.querySelector('.site-header');
  const selector = document.getElementById('post-selector');
  const homeView = document.getElementById('home-view');
  const articleList = document.getElementById('archive');
  const featureTitleLink = document.getElementById('feature-link');
  if (document.getElementById('home-view')?.hidden) return;
  const buttons = selector ? [...selector.querySelectorAll('button[data-post-index]')] : [];
  if (!mount || !stage || !buttons.length || mount.dataset.webgl === 'ready') return;
  if (disposeScene) disposeScene();

  const posts = (window.WELKIN_FEATURED || window.WELKIN_POSTS || []).slice(0, buttons.length);
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const pointerQuery = matchMedia('(hover: hover) and (pointer: fine)');
  let reduced = reducedQuery.matches;
  let disposed = false;
  let inView = true;
  let frame = 0;
  let previousTime = 0;
  let renderAverage = 0;
  let measuredFrames = 0;
  const rafIntervals = new Float64Array(240);
  let rafWindowSize = 0;
  let rafCursor = 0;
  let rafCycleSamples = 0;
  let rafCycleTotalMs = 0;
  let rafLatestMs = 0;
  let rafCycle = 0;
  let rafCycleActive = false;
  let rafLastPublishedAt = 0;
  let qualityLocked = false;
  let slowFrames = 0;
  let lowThroughput = false;
  let qualityRestoreTimer = 0;
  let qualityChangeCount = 0;
  let appliedQuality = null;
  let renderWidth = 1;
  let renderHeight = 1;
  let prewarmHandle = null;
  let prewarmPromise = null;
  let prewarmComplete = false;
  const labelCache = new Set();
  const coverCache = new Map();
  const coverCacheLimit = 4;
  let coverWarmTimer = 0;
  let coverGeneration = 0;
  let activeCoverIndex = -1;
  const readiness = { value: 0, velocity: 0 };
  let pointerStart = null;
  let touchGestures = null;
  let wheelInput = null;
  let lastPointerClick = null;
  let suppressNextClick = false;
  let hoverCellKey = '';
  let titleHoverTimer = 0;
  let titleHoverGeneration = 0;
  let titlePendingKey = '';
  let titleVisibleKey = '';
  let externallyPaused = false;
  // The same CSS breakpoint drives the caption, camera and hit regions.
  const stackedLayout = () => getComputedStyle(stage).getPropertyValue('--stacked').trim() === '1';
  let mobileView = stackedLayout();
  let selected = Math.max(0, Math.min(buttons.length - 1, Number(stage.dataset.selectedIndex) || 0));
  // Logical articles and the overscanned drawing pool are independent. Every
  // physical cell repeats one of the real article identities, never a fake post.
  let columns = mobileView ? 3 : 5;
  const rows = 32;
  let selectedCell = { column: 0, row: -selected };
  let inspectionCell = { ...selectedCell };
  let pendingCell = null;
  let pendingInspectionCell = null;
  let holdTimer = 0;
  const columnArticleOffset = Math.max(1, Math.ceil(buttons.length / 5));
  const columnPitch = 2.53;
  const rowPitch = 0.365;
  // Share a slower clock across the lift, camera and waves, without delaying input.
  const motionRate = 0.72;
  const liftHeight = 2.10;
  const travel = { value: 0, velocity: 0 };
  let dragOffset = 0;
  const shoulder = { value: selectedCell.row, velocity: 0 };
  const laneFocus = { value: selectedCell.column, velocity: 0 };
  const extraction = { value: 0 };
  const inspection = { value: 0 };
  let viewIntent = false;
  let viewPhase = 'overview';
  let inspectionIndex = selected;
  let pendingOpenIndex = null;
  let overviewSpan = 7;
  let inspectionSpan = 2.6;
  let inspectionOffsetY = 0;
  let pulses = [];
  let renderer;

  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
  } catch (_) {
    mount.dataset.webgl = 'unavailable';
    mount.hidden = true;
    stage.dispatchEvent(new Event('welkin-flat-cover'));
    return;
  }

  const scene = new THREE.Scene();
  const night = { value: document.body.classList.contains('reading-dark') ? 1 : 0 };
  const background = new THREE.Color(night.value ? '#22241f' : '#efede7');
  renderer.autoClear = false;
  scene.fog = new THREE.Fog(background, 24, 32);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(background, 1);
  const canvas = renderer.domElement;
  const renderingContext = renderer.getContext();
  const maximumTextureSize = renderer.capabilities.maxTextureSize;
  const maximumRenderbufferSize = renderingContext.getParameter(renderingContext.MAX_RENDERBUFFER_SIZE);
  const maximumViewport = renderingContext.getParameter(renderingContext.MAX_VIEWPORT_DIMS);
  const maximumBufferWidth = Math.min(maximumTextureSize, maximumRenderbufferSize, maximumViewport[0]);
  const maximumBufferHeight = Math.min(maximumTextureSize, maximumRenderbufferSize, maximumViewport[1]);
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  // The stage Touch Events controller sets the complete ancestor chain before
  // gestures begin; detail and expanded-list modes remain native-scrollable.
  canvas.style.touchAction = 'auto';
  // Keep the transparent stage visible until the first complete draw.
  canvas.style.opacity = '0';
  mount.appendChild(canvas);
  mount.dataset.webgl = 'ready';
  mount.dataset.archiveCount = String(buttons.length);
  mount.dataset.uniqueArticleCount = String(buttons.length);
  mount.dataset.maxTextureSize = String(maximumTextureSize);
  mount.dataset.titleHoverPending = '';
  mount.dataset.titleHoverVisible = '';
  mount.dataset.titleHoverOpacity = '0';
  stage.dataset.archiveView = 'overview';
  stage.dataset.archiveSettling = 'false';
  stage.dataset.archiveDetail = '0';
  stage.dataset.glassCover = 'none';
  stage.style.setProperty('--archive-detail', '0');

  scene.add(new THREE.HemisphereLight('#fffcf6', '#b2a38f', 1.78));
  const key = new THREE.DirectionalLight('#fffaf4', 1.6);
  key.position.set(-6, 14, 7);
  scene.add(key);

  const layoutFocus = new THREE.Vector3();
  const focusTarget = new THREE.Vector3();
  const cameraTarget = new THREE.Vector3();
  const planeUp = new THREE.Vector3();
  const planeRight = new THREE.Vector3();
  const restOffset = new THREE.Vector3();
  const lightX = { value: 0, velocity: 0 };
  const lightY = { value: 0, velocity: 0 };
  // A restrained perspective gives the nearer shelves scale and parallax.
  // Keep a matching reference camera for the subpixel return test.
  const surveyDistance = 23;
  const readingDistance = 14;
  const camera = new THREE.PerspectiveCamera(10, 1, 3, 55);
  const returnProbeCamera = new THREE.PerspectiveCamera(10, 1, 3, 55);
  const currentReturnProbe = new THREE.Vector3();
  const settledReturnProbe = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const cameraRight = new THREE.Vector3();
  const cameraUp = new THREE.Vector3();
  const inspectionDirection = new THREE.Vector3(-.275, .197, .941).normalize();
  const liveDirection = new THREE.Vector3();
  function setCameraAngle(mobile) {
    const yaw = THREE.MathUtils.degToRad(57);
    const elevation = THREE.MathUtils.degToRad(mobile ? 23 : 19);
    direction.set(-Math.sin(yaw) * Math.cos(elevation), Math.sin(elevation), Math.cos(yaw) * Math.cos(elevation));
    cameraRight.set(Math.cos(yaw), 0, Math.sin(yaw));
    cameraUp.set(Math.sin(yaw) * Math.sin(elevation), Math.cos(elevation), -Math.cos(yaw) * Math.sin(elevation));
  }
  setCameraAngle(columns === 3);
  const cameraPosition = focusTarget.clone().addScaledVector(direction, surveyDistance);
  camera.position.copy(cameraPosition);
  camera.lookAt(focusTarget);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const pointerTarget = new THREE.Vector2();
  const pointerCurrent = new THREE.Vector2();
  const reflectionSpot = new THREE.Vector3();
  const pixelScale = new THREE.Vector2();
  const poolLight = { value: 0, velocity: 0 };
  const archives = [];
  const poolCells = [];
  const cellStates = new Map();
  let shellBatch;
  let hitBatch;
  let insertBatch;
  let tabBatch;
  let shadowBatch;
  let titleBatch;
  let atlasAttribute;
  let titleOpacityAttribute;
  let glassAttribute;
  const resources = new Set();
  const textures = new Set();
  const registry = resource => { resources.add(resource); return resource; };
  const tabMaterial = registry(new THREE.MeshPhongMaterial({
    color: '#fffdf4', specular: '#bca577', shininess: 34, toneMapped: false, transparent: true, depthWrite: false,
  }));
  tabMaterial.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float tabWeight; varying float brass;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nbrass = tabWeight;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float brass;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= brass;');
  };
  tabMaterial.customProgramCacheKey = () => 'welkin-brass-1';

  function textureFrom(draw, width, height) {
    const surface = document.createElement('canvas');
    surface.width = width;
    surface.height = height;
    draw(surface.getContext('2d'), width, height);
    const texture = new THREE.CanvasTexture(surface);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    textures.add(texture);
    return texture;
  }

  const shadowTexture = textureFrom((context, width, height) => {
    const gradient = context.createRadialGradient(width / 2, height / 2, 1, width / 2, height / 2, width / 2);
    gradient.addColorStop(0, 'rgba(74,67,59,.27)');
    gradient.addColorStop(0.22, 'rgba(74,67,59,.20)');
    gradient.addColorStop(0.58, 'rgba(74,67,59,.07)');
    gradient.addColorStop(1, 'rgba(74,67,59,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  }, 256, 256);
  const shadowGeometry = registry(new THREE.PlaneGeometry(1, 1));
  const width = 2.35;
  const height = 1.73;
  const baseY = height / 2 + 0.09;
  const fallbackCoverTexture = textureFrom((context, w, h) => {
    context.fillStyle = '#eeebe4';
    context.fillRect(0, 0, w, h);
    context.strokeStyle = 'rgba(141,145,133,0.25)';
    context.lineWidth = 1.2;
    for (let i = 0; i < 8; i += 1) {
      context.beginPath();
      context.moveTo(w * 0.46 + i * 18, h + 2);
      context.bezierCurveTo(w * 0.12 + i * 17, h * 0.45, w * 0.98 + i * 14, h * 0.79, w + 4, h * 0.28 - i * 17);
      context.stroke();
    }
  }, 512, 560);
  // The artwork is sampled inside the sleeve, at the end of a refracted ray.
  // A record holds texture references, never a second stack of rendered faces.
  const blankPaperTexture = textureFrom(context => { context.fillStyle = '#f8f6ef'; context.fillRect(0, 0, 1, 1); }, 1, 1);
  const insertGeometry = registry(new THREE.BoxGeometry(width - .20, height - .20, .014));
  insertGeometry.translate(0, 0, -.086);
  const corners = insertGeometry.attributes.position;
  const paperColors = new THREE.BufferAttribute(new Float32Array(corners.count * 3), 3);
  for (let i = 0; i < corners.count; i++) {
    const value = .67 + corners.getY(i) * .275;
    paperColors.setXYZ(i, value * 1.018, value, value * .958);
  }
  insertGeometry.setAttribute('color', paperColors);
  const insertMaterial = registry(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  const paperFade = { value: 0 };
  // Fade the backing into the studio before the surrounding row is culled.
  insertMaterial.onBeforeCompile = shader => {
    shader.uniforms.paperFade = paperFade;
    shader.uniforms.roomColor = { value: background };
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float paperFade; uniform vec3 roomColor;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, roomColor, paperFade);');
  };
  insertMaterial.customProgramCacheKey = () => 'welkin-backing-1';
  for (let index = 0; index < buttons.length; index += 1) {
    const record = { index, printMap: blankPaperTexture, printReady: false, coverMap: fallbackCoverTexture, aperture: new THREE.Vector4() };
    const [w, h] = Array.isArray(posts[index]?.glassSize) ? posts[index].glassSize : [];
    record.aspect = Number.isFinite(w / h) && w > 0 && h > 0 ? w / h : 0;
    positionPrint(record, record.aspect || 16 / 9);
    archives.push(record);
  }

  // Diffuse shadow on the studio sweep. It softens with distance and is
  // visible only after the file clears its neighbours.
  const extractedPose = new THREE.Group();
  extractedPose.visible = false;
  scene.add(extractedPose);
  const shadeMap = textureFrom((ctx, w, h) => {
    ctx.scale(w / 360, h / 300);
    for (const [blur, opacity] of [[21, .21], [7, .12]]) {
      ctx.shadowOffsetX = w;
      ctx.shadowOffsetY = 0;
      ctx.shadowBlur = blur * w / 360;
      ctx.shadowColor = 'rgba(48, 57, 53,' + opacity + ')';
      ctx.fillRect(-360 + 64, 66, 232, 168);
    }
  }, 512, 420);
  const shadeMaterial = registry(new THREE.MeshBasicMaterial({ map: shadeMap, transparent: true, depthWrite: false, toneMapped: false }));
  // Match the instanced shadow program used on the first frame. Some drivers
  // otherwise defer a second shader compilation until the first extraction.
  const shade = registry(new THREE.InstancedMesh(registry(new THREE.PlaneGeometry(3.6, 3)), shadeMaterial, 1));
  shade.position.set(.016, -.099, -.24);
  shade.renderOrder = -1;
  extractedPose.add(shade);

  // One atlas supplies every top-edge title, regardless of how many physical
  // repeats appear on screen. Padding keeps adjacent titles out of the mipmaps.
  const atlasColumns = Math.max(1, Math.ceil(Math.sqrt(buttons.length / 8)));
  const atlasTileWidth = 512;
  const atlasTileHeight = 64;
  const atlasWidth = THREE.MathUtils.ceilPowerOfTwo(atlasColumns * atlasTileWidth);
  const atlasHeight = THREE.MathUtils.ceilPowerOfTwo(Math.ceil(buttons.length / atlasColumns) * atlasTileHeight);
  const spineAtlas = textureFrom(context => {
    context.textAlign = 'left';
    context.textBaseline = 'middle';
    context.font = '500 27px "Microsoft YaHei", "PingFang SC", Arial, sans-serif';
    context.fillStyle = 'rgba(61,55,48,0.72)';
    posts.forEach((post, index) => {
      const characters = Array.from(post.title || '未命名文章');
      const title = characters.slice(0, 16).join('') + (characters.length > 16 ? '…' : '');
      const x = (index % atlasColumns) * atlasTileWidth + 16;
      const y = Math.floor(index / atlasColumns) * atlasTileHeight + atlasTileHeight / 2;
      context.fillText(title, x, y, atlasTileWidth - 32);
    });
  }, atlasWidth, atlasHeight);
  const spineMaterial = registry(new THREE.MeshBasicMaterial({ map: spineAtlas, transparent: true, opacity: 0.78, depthTest: true, depthWrite: false, toneMapped: false, side: THREE.FrontSide, forceSinglePass: true }));
  spineMaterial.onBeforeCompile = shader => {
    shader.uniforms.welkinNight = night;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 instanceAtlas;\nattribute float instanceTitleOpacity;\nvarying vec2 vArchiveUv;\nvarying float vTitleOpacity;');
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvArchiveUv = uv * instanceAtlas.zw + instanceAtlas.xy;\nvTitleOpacity = instanceTitleOpacity;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float welkinNight;\nvarying vec2 vArchiveUv;\nvarying float vTitleOpacity;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', THREE.ShaderChunk.map_fragment.replaceAll('vMapUv', 'vArchiveUv') + '\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(.85,.82,.69), welkinNight);\ndiffuseColor.a *= vTitleOpacity;\nif (diffuseColor.a < 0.003) discard;');
  };
  spineMaterial.customProgramCacheKey = () => 'welkin-spine-atlas-v1';
  const spineGeometry = registry(new THREE.PlaneGeometry(width - 0.35, 0.16));
  spineGeometry.rotateX(-Math.PI / 2);
  spineGeometry.translate(0, height / 2 + 0.0015, 0.035);
  const poolCapacity = 5 * rows;
  atlasAttribute = new THREE.InstancedBufferAttribute(new Float32Array(poolCapacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
  spineGeometry.setAttribute('instanceAtlas', atlasAttribute);
  titleOpacityAttribute = new THREE.InstancedBufferAttribute(new Float32Array(poolCapacity), 1).setUsage(THREE.DynamicDrawUsage);
  spineGeometry.setAttribute('instanceTitleOpacity', titleOpacityAttribute);

  // One convex glass sleeve per file. Depth testing keeps a single interface
  // over the opaque inserts; the edge reflections need no extra scene pass.
  const thickness = 0.292;
  const shellGeometry = registry(new RoundedBoxGeometry(width, height, thickness, 1, 0.022));
  glassAttribute = new THREE.InstancedBufferAttribute(new Float32Array(poolCapacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
  shellGeometry.setAttribute('instanceGlass', glassAttribute);
  const poolShellMaterial = registry(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      halfSize: { value: new THREE.Vector3(width / 2, height / 2, thickness / 2) },
      lightShift: { value: pointerCurrent },
      reflectionSpot: { value: reflectionSpot },
      pixelScale: { value: pixelScale },
      aperture: { value: new THREE.Vector4() },
      printMap: { value: blankPaperTexture },
      photoMap: { value: fallbackCoverTexture },
      paperPattern: { value: fallbackCoverTexture },
      photoMix: { value: 0 },
      welkinNight: night,
    },
    vertexShader: glassVertex,
    fragmentShader: glassFragment,
  }));
  const poolTabGeometry = registry(new RoundedBoxGeometry(.17, .038, .061, 2, .009));
  const tabWeight = new THREE.InstancedBufferAttribute(new Float32Array(poolCapacity), 1).setUsage(THREE.DynamicDrawUsage);
  poolTabGeometry.setAttribute('tabWeight', tabWeight);
  const poolShadowMaterial = registry(new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false, opacity: 0.22, toneMapped: false }));
  function batch(geometry, material) {
    const mesh = new THREE.InstancedMesh(geometry, material, poolCapacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    scene.add(mesh);
    resources.add(mesh);
    return mesh;
  }
  shellBatch = batch(shellGeometry, poolShellMaterial);
  shellBatch.renderOrder = 1;
  hitBatch = batch(registry(new THREE.BoxGeometry(width, height, 0.30)), registry(new THREE.MeshBasicMaterial()));
  hitBatch.visible = false;
  insertBatch = batch(insertGeometry, insertMaterial);
  tabBatch = batch(poolTabGeometry, tabMaterial);
  tabBatch.renderOrder = 3;
  shadowBatch = batch(shadowGeometry, poolShadowMaterial);
  titleBatch = batch(spineGeometry, spineMaterial);
  titleBatch.renderOrder = 2;
  // All surfaces share a pose. Upload one transform buffer for the whole file.
  for (const mesh of [insertBatch, titleBatch, hitBatch]) mesh.instanceMatrix = shellBatch.instanceMatrix;
  const restingTab = new THREE.Color('#c1a475');
  const selectedTab = new THREE.Color('#b78b4c');
  // Include instance colors in the program compiled before the first draw.
  tabBatch.setColorAt(0, selectedTab);
  const poolMatrix = new THREE.Object3D();
  const poolShadowMatrix = new THREE.Object3D();
  const poolColor = new THREE.Color();

  function cellKey(cell) { return `${cell.column}:${cell.row}`; }
  function articleAt(cell) { return articleIndexAt(cell, buttons.length, columnArticleOffset); }
  function nearestCellFor(index) {
    return nearestArticleCell(index, selectedCell, buttons.length, columnArticleOffset);
  }

  function surfaceAt(column, row, time) {
    const columnDistance = column - laneFocus.value;
    const columnStrength = 0.25 + 0.75 * Math.exp(-0.5 * (columnDistance / 0.55) ** 2);
    const rowDistance = (row - shoulder.value) * 1.5 + columnDistance * 0.38;
    const shoulderHeight = standingWave(rowDistance) * columnStrength;
    const valley = 0.10 * Math.sin((row - shoulder.value) * 0.82 + columnDistance * 0.71) * (0.3 + 0.7 * columnStrength);
    let wave = 0;
    if (!reduced) {
      for (const pulse of pulses) wave += selectionWave(Math.hypot(row - pulse.row, (column - pulse.column) * 2.2), (time - pulse.time) * motionRate / 1000);
    }
    return shoulderHeight + valley + THREE.MathUtils.clamp(wave, -0.6, 0.6) * 0.11;
  }

  function advanceTitleFade(state, target, time) {
    if (reduced) {
      state.title = target;
      state.titleTarget = target;
      state.titleFrom = target;
      state.titleStartedAt = time;
      return false;
    }
    if (state.titleTarget !== target) {
      state.titleFrom = state.title;
      state.titleTarget = target;
      state.titleStartedAt = time;
    }
    const progress = Math.min(1, Math.max(0, (time - state.titleStartedAt) / 650));
    state.title = state.titleFrom + (target - state.titleFrom) * smooth(progress);
    if (progress === 1) state.title = target;
    return state.title !== target;
  }

  function detailMixes(extracted, cameraProgress, ready = 1) {
    // The print appears only after its file begins to clear the surrounding row.
    const contents = smooth((cameraProgress - 0.07) / 0.54) * smooth((extracted - 0.2) / 0.55) * ready;
    const glass = smooth((cameraProgress - 0.25) / 0.65) * contents;
    return { contents, glass };
  }

  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const bounds = new THREE.Box3();
  // Conservative extent includes the rounded lip, index tab and extraction tilt.
  const extent = new THREE.Vector3(width + .12, height + .14, thickness + .26);
  const liveCells = [];
  const tabOffset = new THREE.Matrix4();
  let pass = 0;
  let shownKey = '';
  let shownRecord;
  let previewAlpha = 0;
  const photo = { value: 0, velocity: 0 };

  function bindArtwork(selectedKey, inspectedKey, blend, dt) {
    // Fade the old file in its own slot. Never transfer a previous photograph
    // to the next article while the decode is pending.
    const inspecting = viewPhase !== 'overview';
    const key = inspecting ? inspectedKey : selectedKey;
    const record = archives[inspecting ? inspectionIndex : selected];
    if (key !== shownKey && (inspecting || previewAlpha <= .022 || reduced)) {
      shownRecord = record;
      shownKey = key;
      previewAlpha = 0;
      // A cached photo already fades with the whole sleeve. If it arrives
      // late, expose it separately over the already typeset insert.
      photo.value = record.coverMap === fallbackCoverTexture ? 0 : 1;
      photo.velocity = 0;
    }
    const ready = shownRecord?.printReady && shownRecord.coverMap !== fallbackCoverTexture;
    const target = ready && shownKey === key && key === selectedKey ? .92 : 0;
    previewAlpha += (target - previewAlpha) * (reduced ? 1 : Math.min(1, blend * (target ? 1.12 : 2)));
    if (Math.abs(previewAlpha - target) < .003) previewAlpha = target;
    const uniforms = poolShellMaterial.uniforms;
    uniforms.aperture.value.copy(shownRecord.aperture);
    uniforms.printMap.value = shownRecord.printMap;
    uniforms.photoMap.value = shownRecord.coverMap;
    const developing = spring(photo, ready ? 1 : 0, 18, dt);
    uniforms.photoMix.value = photo.value;
    mount.dataset.printMix = photo.value.toFixed(3);
    return developing || previewAlpha !== target || shownKey !== key;
  }

  function updatePool(time, blend, dt) {
    const half = Math.floor(columns / 2);
    const regularColumn = Math.round(laneFocus.value);
    const anchorColumn = viewPhase === 'overview' && !extraction.value ? regularColumn :
      THREE.MathUtils.clamp(regularColumn, inspectionCell.column - half, inspectionCell.column + half);
    const anchorRow = Math.floor(shoulder.value);
    const selectedKey = cellKey(selectedCell);
    const inspectedKey = cellKey(inspectionCell);
    const mixes = detailMixes(extraction.value, inspection.value, readiness.value);
    let moving = bindArtwork(selectedKey, inspectedKey, blend, dt);
    let titleOpacity = 0;
    let count = 0;
    pass++;
    extractedPose.visible = false;
    for (let c = -half; c <= half; c++) {
      const column = anchorColumn + c;
      for (let r = -rows / 2; r < rows / 2; r++) {
        const row = anchorRow + r;
        const key = column + ':' + row;
        const chosen = key === selectedKey;
        const inspected = key === inspectedKey;
        let cell = cellStates.get(key);
        if (!cell) {
          cell = { column, row, key, active: chosen ? 1 : 0, hover: 0, title: 0, titleFrom: 0,
            marker: { value: chosen ? 1 : 0, velocity: 0, since: null }, titleTarget: 0, titleStartedAt: time, worldPosition: new THREE.Vector3() };
          cell.postIndex = articleAt(cell);
          cellStates.set(key, cell);
        }
        cell.pass = pass;
        liveCells[count++] = cell;
        const activeTarget = chosen ? 1 : 0;
        const hoverTarget = viewPhase === 'overview' && key === hoverCellKey ? 1 : 0;
        cell.active = Math.abs(cell.active - activeTarget) < .001 ? activeTarget : cell.active + (activeTarget - cell.active) * blend;
        const hoverBlend = reduced ? 1 : 1 - Math.exp(-(hoverTarget ? 9 : 14) * dt);
        cell.hover = Math.abs(cell.hover - hoverTarget) < .002 ? hoverTarget : cell.hover + (hoverTarget - cell.hover) * hoverBlend;
        moving = updateMarker(cell.marker, hoverTarget, chosen, time, dt / motionRate, reduced) || moving;
        moving ||= cell.active !== activeTarget || cell.hover !== hoverTarget;
        moving = advanceTitleFade(cell, viewPhase === 'overview' && key === titleVisibleKey ? 1 : 0, time) || moving;
        titleOpacity = Math.max(titleOpacity, cell.title);
        const extracted = inspected ? extraction.value : 0;
        const retreat = inspected ? 0 : inspection.value;
        const contents = inspected ? mixes.contents : 0;
        const preview = key === shownKey ? previewAlpha : 0;
        cell.clarity = preview + (1 - preview) * contents;
        cell.detailed = contents > 0;
        cell.retreat = retreat;
        cell.turn = extracted * (1 - inspection.value);
        const y = baseY + surfaceAt(column, row, time) + cell.active * .40 + extracted * liftHeight - retreat * .33 + cell.hover * .008;
        const liveScroll = inspected ? THREE.MathUtils.lerp(shoulder.value, inspectionCell.anchorScroll ?? shoulder.value, extracted) : shoulder.value;
        cell.worldPosition.set(column * columnPitch, y, (liveScroll - row) * rowPitch + smooth((extracted - .82) / .18) * .36);
        if (inspected) {
          extractedPose.position.copy(cell.worldPosition);
          extractedPose.rotation.set(-.046 * cell.turn, -.045 * cell.turn, -.016 * cell.turn);
          extractedPose.visible = cell.detailed;
        }
      }
    }
    liveCells.length = count;
    for (const [key, cell] of cellStates) if (cell.pass !== pass) cellStates.delete(key);
    shadeMaterial.opacity = mixes.glass;
    let shadowSlot = 0;
    for (let column = -half; column <= half; column++) {
      poolShadowMatrix.position.set((anchorColumn + column) * columnPitch + .08, -.009, 0);
      poolShadowMatrix.rotation.set(-Math.PI / 2, 0, 0);
      poolShadowMatrix.scale.set(3.1, rows * rowPitch + 6, 1);
      poolShadowMatrix.updateMatrix();
      shadowBatch.setMatrixAt(shadowSlot++, poolShadowMatrix.matrix);
    }
    shadowBatch.count = shadowSlot;
    paperFade.value = smooth((inspection.value - .2) / .68);
    poolShadowMaterial.opacity = .22 * (1 - smooth(inspection.value / .84));
    shadowBatch.visible = poolShadowMaterial.opacity > .001;
    shadowBatch.instanceMatrix.needsUpdate = true;
    mount.dataset.shadowCount = String(shadowSlot);
    mount.dataset.poolCount = String(count);
    mount.dataset.contentsMix = mixes.contents.toFixed(3);
    mount.dataset.glassMix = mixes.glass.toFixed(3);
    mount.dataset.titleHoverOpacity = titleOpacity.toFixed(3);
    return moving;
  }

  function submitVisible() {
    camera.updateMatrixWorld();
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection);
    let slot = 0, tabs = 0;
    // Compact after the camera settles for this frame. Drawing and picking use
    // the same dense instance order, including on resize and mid-flight reversal.
    // Work from far to near. The back insert occludes deep layers, while
    // the slivers between inserts transmit the neighbouring glass and cover.
    for (let k = liveCells.length - 1; k >= 0; k--) {
      const cell = liveCells[k];
      bounds.setFromCenterAndSize(cell.worldPosition, extent);
      if (!frustum.intersectsBox(bounds) || cell.retreat >= .94) continue;
      poolMatrix.position.copy(cell.worldPosition);
      poolMatrix.rotation.set(-.046 * cell.turn, -.045 * cell.turn, -.016 * cell.turn);
      poolMatrix.updateMatrix();
      shellBatch.setMatrixAt(slot, poolMatrix.matrix);
      // A fixed-size insert settles into the top lip. Vary its reflection and
      // depth instead of flattening a solid object into a one-pixel sliver.
      const strength = cell.marker.value;
      const weight = strength * strength * (3 - 2 * strength) * (1 - smooth(cell.retreat / .56));
      if (weight > .002) {
        tabOffset.makeTranslation(.68, height / 2 - .010 + .021 * strength, -.067);
        tabOffset.premultiply(poolMatrix.matrix);
        tabBatch.setMatrixAt(tabs, tabOffset);
        tabWeight.setX(tabs, weight);
        tabBatch.setColorAt(tabs++, poolColor.copy(restingTab).lerp(selectedTab, cell.active));
      }
      const index = cell.postIndex;
      atlasAttribute.setXYZW(slot, (index % atlasColumns) * atlasTileWidth / atlasWidth, 1 - (Math.floor(index / atlasColumns) + 1) * atlasTileHeight / atlasHeight, atlasTileWidth / atlasWidth, atlasTileHeight / atlasHeight);
      const centralInk = .23 * Math.exp(-.5 * ((cell.row - shoulder.value) / 3) ** 2) + .77 * cell.active;
      titleOpacityAttribute.setX(slot, Math.max(cell.column === 0 ? centralInk : 0, cell.title) * (1 - inspection.value));
      glassAttribute.setXYZW(slot, cell.clarity, .58 * cell.hover + .4 * cell.active, cell.retreat, (index * 7 % 13) / 13);
      poolCells[slot++] = cell;
    }
    poolCells.length = slot;
    tabWeight.needsUpdate = true;
    tabBatch.count = tabs;
    tabBatch.instanceMatrix.needsUpdate = true;
    if (tabBatch.instanceColor) tabBatch.instanceColor.needsUpdate = true;
    for (const mesh of [shellBatch, hitBatch, insertBatch, titleBatch]) mesh.count = slot;
    titleBatch.visible = inspection.value < .995;
    shellBatch.instanceMatrix.needsUpdate = true;
    hitBatch.boundingSphere = null;
    atlasAttribute.needsUpdate = true;
    titleOpacityAttribute.needsUpdate = true;
    glassAttribute.needsUpdate = true;
    mount.dataset.visibleShellCount = String(slot);
    mount.dataset.visibleArchiveCount = String(slot);
  }

  function smooth(value) {
    const t = THREE.MathUtils.clamp(value, 0, 1);
    return t * t * t * (10 - 15 * t + 6 * t * t);
  }

  function spring(state, target, rate, dt) {
    return advanceSpring(state, target, rate, dt, reduced);
  }

  // A standing wave supplies the scene's layered silhouette even when
  // no input occurs. Its centre migrates continuously between rows and columns.
  function standingWave(distance) {
    const age = 1.51 - 0.065 * Math.abs(distance);
    const envelope = Math.max(-0.42, 2.15 - 0.17 * (Math.sqrt(distance * distance + 1) - 1));
    const shoulderRise = smooth(age / 0.62);
    const crest = age > 0 ? 0.18 * Math.sin(age * 5.1) * Math.exp(-age * 1.3) * smooth(age / 0.16) : 0;
    return envelope * (shoulderRise + crest) * 0.4676;
  }

  function selectionWave(distance, age) {
    if (age < 0 || age > 1.35) return 0;
    const t = Math.max(0, Math.min(1, age / 0.13));
    const onset = t * t * t * (10 - 15 * t + 6 * t * t);
    const travelled = distance - age * 10;
    return 0.68 * onset * Math.exp(-age * 2.5) * smooth((1.35 - age) / 0.4) * Math.cos(travelled * 0.58) * Math.exp(-0.5 * (travelled / 3.4) ** 2);
  }

  function qualityProfile(crisp) {
    const cap = crisp || !lowThroughput ? 2 : (mobileView ? 1.25 : 1.5);
    // Drop resolution only during movement on a consistently slow renderer.
    // Never resize mid-flight, and always resolve to native quality at rest.
    const pixelBudget = crisp ? (mobileView ? 4000000 : 3840 * 2160)
      : lowThroughput ? (mobileView ? 325000 : 410000) : 2250000;
    const dpr = Math.min(window.devicePixelRatio || 1, cap, Math.sqrt(pixelBudget / Math.max(1, renderWidth * renderHeight)), maximumBufferWidth / Math.max(1, renderWidth), maximumBufferHeight / Math.max(1, renderHeight));
    return { dpr, name: crisp ? 'crisp' : 'balanced' };
  }

  function publishDrawingBuffer() {
    const width = renderingContext.drawingBufferWidth;
    const height = renderingContext.drawingBufferHeight;
    pixelScale.set(2 / Math.max(width, 1), 2 / Math.max(height, 1));
    mount.dataset.drawingBufferWidth = String(width);
    mount.dataset.drawingBufferHeight = String(height);
    mount.dataset.drawingBufferPixels = String(width * height);
  }

  function publishRafStats(time) {
    const sorted = Array.from(rafIntervals.subarray(0, rafWindowSize)).sort((a, b) => a - b);
    const p95 = sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] : 0;
    mount.dataset.rafCycle = String(rafCycle);
    mount.dataset.rafSampleCount = String(rafCycleSamples);
    mount.dataset.rafWindowCount = String(rafWindowSize);
    mount.dataset.rafLastMs = rafLatestMs.toFixed(2);
    mount.dataset.rafMeanMs = (rafCycleSamples ? rafCycleTotalMs / rafCycleSamples : 0).toFixed(2);
    mount.dataset.rafP95Ms = p95.toFixed(2);
    mount.dataset.rafActive = String(rafCycleActive);
    rafLastPublishedAt = time;
    publishDrawingBuffer();
  }

  function recordRafInterval(time, interval, moving) {
    if (interval === 0) {
      // A lone first/quality-restoration frame is not an FPS sample. Preserve
      // the completed motion's measurements while the page is stationary.
      if (moving) {
        rafCycle += 1;
        rafCycleActive = true;
        rafWindowSize = 0;
        rafCursor = 0;
        rafCycleSamples = 0;
        rafCycleTotalMs = 0;
        rafLatestMs = 0;
        publishRafStats(time);
      } else if (rafCycleActive) {
        rafCycleActive = false;
        publishRafStats(time);
      }
      return;
    }
    if (!rafCycleActive || !Number.isFinite(interval) || interval <= 0) return;
    if (!lowThroughput && moving && interval < 300) {
      slowFrames = interval > 38 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
      if (slowFrames >= 3) lowThroughput = true;
    }
    rafIntervals[rafCursor] = interval;
    rafCursor = (rafCursor + 1) % rafIntervals.length;
    rafWindowSize = Math.min(rafWindowSize + 1, rafIntervals.length);
    rafCycleSamples += 1;
    rafCycleTotalMs += interval;
    rafLatestMs = interval;
    if (!moving) rafCycleActive = false;
    if (!moving || time - rafLastPublishedAt >= 250) publishRafStats(time);
  }

  function applyQuality(profile) {
    if (appliedQuality && Math.abs(appliedQuality.dpr - profile.dpr) < 0.01) return;
    renderer.setPixelRatio(profile.dpr);
    appliedQuality = { ...profile };
    qualityChangeCount += 1;
    mount.dataset.qualityChangeCount = String(qualityChangeCount);
    mount.dataset.qualityChanges = String(qualityChangeCount);
    publishDrawingBuffer();
  }

  function cancelQualityRestore() {
    if (qualityRestoreTimer) clearTimeout(qualityRestoreTimer);
    qualityRestoreTimer = 0;
  }

  function lockTransitionQuality() {
    cancelQualityRestore();
    if (!qualityLocked && !reduced) applyQuality(qualityProfile(false));
    // Reversals inherit the current drawing buffer until motion settles.
    qualityLocked = true;
    mount.dataset.qualityLocked = 'true';
  }

  function restoreCrispAfterRest() {
    if (qualityLocked || qualityRestoreTimer || pointerStart || touchGestures?.isActive() || !visible()) return;
    const profile = qualityProfile(true);
    if (appliedQuality && Math.abs(profile.dpr - appliedQuality.dpr) < 0.01) return;
    qualityRestoreTimer = setTimeout(() => {
      qualityRestoreTimer = 0;
      if (disposed || qualityLocked || pointerStart || touchGestures?.isActive() || !visible() || (viewPhase !== 'overview' && viewPhase !== 'open')) return;
      applyQuality(qualityProfile(true));
      invalidate();
    }, 220);
  }

  function releaseLabel(record) {
    labelCache.delete(record);
    const map = record.printMap;
    if (map !== blankPaperTexture) {
      textures.delete(map);
      map.dispose();
      record.printMap = blankPaperTexture;
    }
    record.printReady = false;
  }

  function prepareLabel(record) {
    if (!record || disposed || mount.dataset.webgl !== 'ready') return;
    if (record.printReady) {
      labelCache.delete(record);
      labelCache.add(record);
      return;
    }
    // One full-resolution sheet at a time, plus two recently inspected ones.
    if (labelCache.size >= 3) releaseLabel(labelCache.values().next().value);
    try {
      const texture = textureFrom(ctx => drawPrint(ctx, posts[record.index] || {}, record.index, record.layout), sheetWidth, sheetHeight);
      record.printMap = texture;
      renderer.initTexture(texture);
    } catch (_) {
      mount.dataset.labelWarmup = 'failed';
    }
    record.printReady = true;
    labelCache.add(record);
  }

  function coverSources(index) {
    const post = posts[index] || {};
    const local = typeof post.glassCover === 'string' ? post.glassCover.trim() : '';
    const original = typeof post.cover === 'string' ? post.cover.trim() : '';
    const sources = [];
    if (local) {
      try { sources.push(new URL(local, window.location.href).href); }
      catch (_) { /* Invalid generated URLs still permit the original fallback. */ }
    }
    if (original) {
      try {
        const url = new URL(original, window.location.href);
        if (/\.oss-[^.]+\.aliyuncs\.com$/i.test(url.hostname) && !url.search) {
          url.searchParams.set('x-oss-process', 'image/resize,w_2000/format,webp/quality,q_90');
          sources.push(url.href);
        }
        sources.push(new URL(original, window.location.href).href);
      } catch (_) { /* An invalid cover falls back to the local paper plate. */ }
    }
    return [...new Set(sources)];
  }

  function positionPrint(record, ratio) {
    if (record.ratio === ratio) return;
    record.ratio = ratio;
    const layout = record.layout = printLayout(ratio);
    const { x, y, w, h } = layout;
    record.aperture.set(x / sheetWidth, 1 - (y + h) / sheetHeight, w / sheetWidth, h / sheetHeight);
    if (record.printReady) {
      releaseLabel(record);
      if (record.index === activeCoverIndex) prepareLabel(record);
    }
  }

  function publishLayout(record) {
    mount.dataset.printLayout = record.layout.portrait ? 'portrait' : record.layout.wide ? 'panorama' : 'landscape';
  }

  function assignCover(record, entry) {
    record.coverMap = entry.texture || fallbackCoverTexture;
    const ready = entry.status === 'ready';
    positionPrint(record, ready ? entry.width / entry.height : record.aspect || 16 / 9);
    if (record.index === activeCoverIndex) {
      publishLayout(record);
    }
  }

  async function loadBoundedCover(url, entry) {
    const controller = new AbortController();
    entry.cancel = () => controller.abort();
    const timeout = setTimeout(() => controller.abort(), 12000);
    let objectUrl = '';
    try {
      const resolved = new URL(url, location.href);
      const sameOrigin = resolved.origin === location.origin;
      // Only generated, size-bounded WebPs already loaded by this document can
      // use its decoded-image cache. Keep a separate Image for the texture:
      // the visible crossfade layers change src when selecting another article.
      const generatedCover = sameOrigin && !resolved.search && !resolved.hash &&
        /\/assets\/welkin\/covers\/[a-f0-9]{64}\.webp$/.test(resolved.pathname);
      const loadedCover = generatedCover && ['cover-a', 'cover-b'].some(id => {
        const image = document.getElementById(id);
        return image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0 &&
          image.naturalWidth * image.naturalHeight <= 24000000 &&
          image.crossOrigin === 'anonymous' && (image.currentSrc || image.src) === resolved.href;
      });
      if (!loadedCover) {
        // External originals and other local images retain the streamed byte
        // limit, so a raw 100 MB source cannot be downloaded by the WebGL path.
        const response = await fetch(url, { mode: 'cors', credentials: sameOrigin ? 'same-origin' : 'omit', signal: controller.signal, cache: 'default' });
        if (!response.ok) throw new Error('Cover response failed');
        const maxBytes = 8 * 1024 * 1024;
        const advertised = Number(response.headers.get('content-length'));
        if (advertised > maxBytes) { controller.abort(); throw new Error('Cover exceeds byte budget'); }
        if (!response.body) throw new Error('Cover stream is unavailable');
        const reader = response.body.getReader();
        const chunks = [];
        let bytes = 0;
        while (true) {
          const next = await reader.read();
          if (next.done) break;
          bytes += next.value.byteLength;
          if (bytes > maxBytes) { controller.abort(); throw new Error('Cover exceeds byte budget'); }
          chunks.push(next.value);
        }
        const blob = new Blob(chunks, { type: response.headers.get('content-type') || 'image/jpeg' });
        objectUrl = URL.createObjectURL(blob);
      }
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.decoding = 'async';
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error('Cover decode failed'));
        controller.signal.addEventListener('abort', () => reject(new Error('Cover request cancelled')), { once: true });
        image.src = objectUrl || resolved.href;
      });
      image.onload = null;
      image.onerror = null;
      if (typeof image.decode === 'function') {
        try { await image.decode(); }
        catch (_) { if (!image.naturalWidth) throw new Error('Cover decode failed'); }
      }
      if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 24000000) throw new Error('Cover dimensions exceed budget');
      return image;
    } finally {
      clearTimeout(timeout);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      entry.cancel = null;
    }
  }

  function discardCover(key, entry) {
    entry.cancelled = true;
    entry.cancel?.();
    if (entry.texture) {
      for (const record of archives) if (record.coverMap === entry.texture) assignCover(record, { status: 'none', texture: fallbackCoverTexture });
      textures.delete(entry.texture);
      entry.texture.dispose();
    }
    if (coverCache.get(key) === entry) coverCache.delete(key);
  }

  function trimCoverCache() {
    const protectedKeys = new Set([coverSources(activeCoverIndex)[0], viewPhase === 'overview' ? '' : coverSources(inspectionIndex)[0]]);
    while (coverCache.size > coverCacheLimit) {
      let oldest = null;
      for (const item of coverCache) if (!protectedKeys.has(item[0]) && (!oldest || item[1].usedAt < oldest[1].usedAt)) oldest = item;
      if (!oldest) break;
      discardCover(oldest[0], oldest[1]);
    }
  }

  function ensureCover(index) {
    const sources = coverSources(index);
    if (!sources.length) return Promise.resolve({ status: 'none', texture: fallbackCoverTexture });
    const key = sources[0];
    let entry = coverCache.get(key);
    if (entry) { entry.usedAt = performance.now(); return entry.promise || Promise.resolve(entry); }
    entry = { status: 'loading', texture: null, cancelled: false, cancel: null, usedAt: performance.now(), promise: null };
    coverCache.set(key, entry);
    trimCoverCache();
    entry.promise = (async () => {
      for (const source of sources) {
        try {
          const image = await loadBoundedCover(source, entry);
          if (disposed || entry.cancelled || coverCache.get(key) !== entry || mount.dataset.webgl !== 'ready') return entry;
          const texture = new THREE.Texture(image);
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
          texture.needsUpdate = true;
          try { renderer.initTexture(texture); }
          catch (error) { texture.dispose(); throw error; }
          textures.add(texture);
          entry.texture = texture;
          entry.width = image.naturalWidth;
          entry.height = image.naturalHeight;
          entry.status = 'ready';
          return entry;
        } catch (_) {
          if (disposed || entry.cancelled || mount.dataset.webgl !== 'ready') return entry;
        }
      }
      entry.status = 'fallback';
      return entry;
    })();
    return entry.promise;
  }

  function requestCover(index, immediate = false) {
    if (coverWarmTimer) clearTimeout(coverWarmTimer);
    coverWarmTimer = 0;
    activeCoverIndex = index;
    publishLayout(archives[index]);
    const generation = ++coverGeneration;
    const sources = coverSources(index);
    if (!sources.length) {
      assignCover(archives[index], { status: 'none', texture: fallbackCoverTexture });
      stage.dataset.glassCover = 'none';
      return;
    }
    const cached = coverCache.get(sources[0]);
    stage.dataset.glassCover = cached?.status === 'ready' ? 'ready' : cached?.status === 'fallback' ? 'fallback' : 'loading';
    const load = () => {
      coverWarmTimer = 0;
      if (disposed || generation !== coverGeneration || mount.dataset.webgl !== 'ready') return;
      ensureCover(index).then(entry => {
        if (disposed || generation !== coverGeneration || activeCoverIndex !== index || entry.cancelled || mount.dataset.webgl !== 'ready') return;
        assignCover(archives[index], entry);
        stage.dataset.glassCover = entry.status === 'ready' ? 'ready' : entry.status === 'none' ? 'none' : 'fallback';
        if (!archives[index].printReady) scheduleWarmup(true);
        invalidate();
      });
    };
    if (immediate || cached?.status === 'ready') load();
    else coverWarmTimer = setTimeout(load, 220);
  }

  function cancelCovers(disposeTextures = false) {
    coverGeneration += 1;
    if (coverWarmTimer) clearTimeout(coverWarmTimer);
    coverWarmTimer = 0;
    for (const [key, entry] of coverCache) if (disposeTextures || entry.status === 'loading') discardCover(key, entry);
  }

  function cancelWarmup() {
    if (!prewarmHandle) return;
    if (prewarmHandle.idle) window.cancelIdleCallback(prewarmHandle.id);
    else clearTimeout(prewarmHandle.id);
    prewarmHandle = null;
  }

  function scheduleWarmup(priority = false) {
    if (disposed || mount.dataset.webgl !== 'ready') return;
    if (priority) cancelWarmup();
    if (prewarmHandle) return;
    const run = () => {
      prewarmHandle = null;
      if (disposed || mount.dataset.webgl !== 'ready') return;
      const label = archives[viewPhase === 'overview' ? selected : inspectionIndex];
      const wasReady = label.printReady;
      // The decoded aspect ratio sets the aperture. Avoid uploading a
      // provisional full-size insert on every step through the shelf.
      if (stage.dataset.glassCover !== 'loading' || (viewPhase !== 'overview' && label.aspect)) prepareLabel(label);
      if (!wasReady && label.printReady) invalidate();
      if (!prewarmPromise) {
        mount.dataset.prewarm = 'pending';
        try {
          renderer.initTexture(shadeMap);
          // Compile the shelf and its printed insert in parallel. Reading a
          // first-use program log during a lift can block an entire frame.
          prewarmPromise = renderer.compileAsync(scene, camera);
        } catch (error) {
          prewarmPromise = Promise.reject(error);
        }
        prewarmPromise = prewarmPromise.then(() => {
          if (!disposed) mount.dataset.prewarm = 'ready';
        }).catch(() => {
          if (!disposed) mount.dataset.prewarm = 'failed';
        }).finally(() => {
          prewarmComplete = true;
          if (disposed || mount.dataset.webgl !== 'ready') return;
          if (viewPhase === 'overview' && reduced) { readiness.value = archives[selected].printReady ? 1 : 0; readiness.velocity = 0; }
          invalidate();
        });
      }
    };
    if (!priority && typeof window.requestIdleCallback === 'function') prewarmHandle = { idle: true, id: window.requestIdleCallback(run, { timeout: 350 }) };
    else prewarmHandle = { idle: false, id: setTimeout(run, priority ? 0 : 32) };
  }

  function advanceSceneMotion(dt) {
    let moving = false;
    let remaining = dt;
    const maxStep = Math.max(1 / 120, dt / 32);
    // Substep the frame delta, bounding a long stall so the next frame
    // cannot skip the whole trajectory. Reversals retain the live velocity.
    while (remaining > 0.000001) {
      const step = Math.min(remaining, maxStep);
      moving = spring(shoulder, selectedCell.row + dragOffset, dragOffset ? 31 : 13.8, step) || moving;
      moving = spring(laneFocus, 0, 4, step) || moving;
      moving = advanceTravel(travel, viewIntent, step, reduced) || moving;
      extraction.value = liftAt(travel.value);
      inspection.value = turnAt(travel.value);
      const readyTarget = prewarmComplete && archives[viewPhase === 'overview' ? selected : inspectionIndex]?.printReady ? 1 : 0;
      moving = spring(readiness, readyTarget, 13, step) || moving;
      remaining -= step;
    }
    return moving;
  }

  function visible() {
    return inView && !externallyPaused && !document.hidden && !disposed && !mount.hidden && !homeView?.hidden;
  }

  function invalidate() {
    cancelQualityRestore();
    if (prewarmComplete && !frame && visible()) frame = requestAnimationFrame(render);
  }

  function render(time) {
    frame = 0;
    if (!visible()) { previousTime = 0; return; }
    const frameStart = performance.now();
    const frameInterval = previousTime ? Math.max(0, time - previousTime) : 0;
    const dt = motionRate * (previousTime ? Math.min(46, frameInterval) / 1000 : 1 / 60);
    previousTime = time;
    const blend = reduced ? 1 : 1 - Math.exp(-11 * dt);
    pulses = reduced ? [] : pulses.filter(pulse => (time - pulse.time) * motionRate < 1350);
    let unsettled = pulses.length > 0;
    unsettled = advanceSceneMotion(dt) || unsettled;
    unsettled = updatePool(time, blend, dt) || unsettled;
    const detail = THREE.MathUtils.clamp(inspection.value, 0, 1);
    const distance = THREE.MathUtils.lerp(surveyDistance, readingDistance, detail);
    const span = THREE.MathUtils.lerp(overviewSpan, inspectionSpan, detail);
    liveDirection.copy(direction).lerp(inspectionDirection, detail).normalize();
    // Compose the real 3D sleeve along a single arc in the viewfinder. Keep
    // perspective, but cancel the apparent side kick as its depth changes.
    cameraTarget.copy(focusTarget);
    if (travel.value > 0) {
      const file = extractedPose.position;
      const rise = extraction.value;
      const offset = (inspectionCell.anchorScroll ?? shoulder.value) - shoulder.value;
      restOffset.copy(file).sub(focusTarget);
      restOffset.y -= liftHeight * rise;
      restOffset.z -= rise * offset * rowPitch + smooth((rise - .82) / .18) * .36;
      const initialDepth = restOffset.dot(direction);
      const initialFrame = overviewSpan * (1 - initialDepth / surveyDistance);
      const depth = initialDepth * (1 - detail);
      const frameSpan = span * (1 - depth / distance);
      const x = THREE.MathUtils.lerp(restOffset.dot(cameraRight) / initialFrame, mobileView ? 0 : -.18 * camera.aspect, detail);
      const lift = (mobileView ? .028 : .112) * rise * (1 - detail);
      const y = THREE.MathUtils.lerp(restOffset.dot(cameraUp) / initialFrame, -inspectionOffsetY, detail) + lift;
      planeRight.set(liveDirection.z, 0, -liveDirection.x).normalize();
      planeUp.crossVectors(liveDirection, planeRight);
      cameraTarget.copy(file).addScaledVector(planeRight, -x * frameSpan)
        .addScaledVector(planeUp, -y * frameSpan).addScaledVector(liveDirection, -depth);
    }
    unsettled = spring(lightX, pointerTarget.x, 21, dt) || unsettled;
    unsettled = spring(lightY, pointerTarget.y, 21, dt) || unsettled;
    const following = !reduced && hoverCellKey && viewPhase === 'overview';
    unsettled = spring(poolLight, following ? 1 : 0, following ? 16 : 11, dt) || unsettled;
    reflectionSpot.set(lightX.value / .78, lightY.value / .68, poolLight.value * (1 - detail));
    pointerCurrent.set(lightX.value, lightY.value);
    cameraPosition.copy(cameraTarget).addScaledVector(liveDirection, distance);
    camera.position.copy(cameraPosition);
    camera.position.x += pointerCurrent.x * .50 * detail;
    camera.position.y += pointerCurrent.y * .34 * detail;
    camera.lookAt(cameraTarget);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(span / (2 * distance)));
    camera.updateProjectionMatrix();
    scene.fog.near = distance + 1.65;
    scene.fog.far = distance + 8.5;
    const detailText = detail.toFixed(4);
    const pathTime = travel.value.toFixed(4);
    if (stage.dataset.archiveTravel !== pathTime) {
      stage.dataset.archiveTravel = pathTime;
      stage.style.setProperty('--archive-travel', pathTime);
      if (masthead) {
        const value = travel.value < .22 ? pathTime : '1';
        if (masthead.style.getPropertyValue('--archive-travel') !== value) masthead.style.setProperty('--archive-travel', value);
      }
    }
    if (stage.dataset.archiveDetail !== detailText) {
      stage.dataset.archiveDetail = detailText;
      stage.style.setProperty('--archive-detail', detailText);
    }
    submitVisible();
    const renderStart = performance.now();
    renderer.clear();
    // Omit the area fully covered by the caption backdrop, after clearing
    // the complete buffer. The scissor opens as the camera moves in.
    if (detail < .02) {
      const bottom = mobileView ? Math.floor(renderHeight * .17) : 0;
      const right = mobileView ? renderWidth : Math.ceil(renderWidth * .85);
      renderer.setScissor(0, bottom, right, renderHeight - bottom);
      renderer.setScissorTest(true);
    }
    renderer.render(scene, camera);
    if (!measuredFrames) canvas.style.opacity = '1';
    if (detail < .02) renderer.setScissorTest(false);
    const renderMs = performance.now() - renderStart;
    renderAverage = measuredFrames ? renderAverage * 0.88 + renderMs * 0.12 : renderMs;
    measuredFrames += 1;
    mount.dataset.renderMs = renderAverage.toFixed(2);
    mount.dataset.frameMs = frameInterval.toFixed(2);
    mount.dataset.frameCpuMs = (performance.now() - frameStart).toFixed(2);
    mount.dataset.drawCalls = String(renderer.info.render.calls);
    mount.dataset.renderFrames = String(measuredFrames);
    mount.dataset.detailedArchiveCount = extractedPose.visible ? '1' : '0';
    finishViewTransition();
    recordRafInterval(time, frameInterval, unsettled);
    if (unsettled) invalidate();
    else {
      if ((viewPhase === 'overview' || viewPhase === 'open') && qualityLocked) {
        qualityLocked = false;
        mount.dataset.qualityLocked = 'false';
        stage.dataset.archiveSettling = 'false';
      }
      previousTime = 0;
      if (viewPhase === 'overview' && !archives[selected].printReady && stage.dataset.glassCover !== 'loading') scheduleWarmup();
      restoreCrispAfterRest();
    }
    mount.dataset.quality = `${qualityLocked ? 'locked' : appliedQuality.name}-${inspection.value > 0.035 ? 'detail' : 'shell'}@${appliedQuality.dpr.toFixed(2)}`;
  }

  function resize() {
    const bounds = mount.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const mobile = stackedLayout();
    mobileView = mobile;
    renderWidth = Math.round(bounds.width);
    renderHeight = Math.round(bounds.height);
    const aspect = bounds.width / bounds.height;
    const nextColumns = mobile ? 3 : 5;
    if (nextColumns !== columns) pulses = [];
    columns = nextColumns;
    setCameraAngle(mobile);
    mount.dataset.archiveColumns = String(columns);
    mount.dataset.archiveRows = String(rows);
    // This is a viewport into an archive field, not a product grid fitted into a
    // box. Background layers deliberately continue beyond the screen edges.
    layoutFocus.set(0, mobile ? 1.57 : 1.42, 0);
    updateFocusTarget();
    overviewSpan = mobile ? Math.max(5.65, 2.38 / aspect) : Math.max(3.8, Math.min(4.65, 7.5 / aspect));
    if (!mobile) {
      layoutFocus.addScaledVector(cameraRight, 0.16 * overviewSpan * aspect);
      layoutFocus.addScaledVector(cameraUp, 0.16 * overviewSpan);
      updateFocusTarget();
    }
    // Reserve the actual text column on desktop; fitting the glass to 80% of
    // the entire viewport clipped its left edge behind a narrow desktop panel.
    if (mobile) {
      // Fit between the back control and the actual sheet, including safe areas.
      const top = bounds.height <= 670 ? 52 : 64;
      const bottom = document.getElementById('feature-media').offsetTop;
      const room = Math.max(1, bottom - top - 20);
      inspectionOffsetY = (top + bottom) / (2 * bounds.height) - 0.5;
      inspectionSpan = Math.max(1.91 * bounds.height / room, 2.5 / (aspect * 0.80));
    } else {
      inspectionOffsetY = 0;
      inspectionSpan = Math.max(1.91 / 0.76, 2.5 / (aspect * 0.54));
    }
    if (!appliedQuality) applyQuality(qualityProfile(false));
    else if (!qualityLocked) applyQuality(qualityProfile(appliedQuality.name === 'crisp'));
    else {
      // Only a real viewport resize can force a safety clamp while buffers are
      // locked; animation timing never feeds back into the resolution.
      const safeDpr = Math.min(appliedQuality.dpr, maximumBufferWidth / renderWidth, maximumBufferHeight / renderHeight);
      if (safeDpr < appliedQuality.dpr) applyQuality({ ...appliedQuality, dpr: safeDpr });
    }
    renderer.setSize(renderWidth, renderHeight, false);
    publishDrawingBuffer();
    camera.aspect = aspect;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(overviewSpan / (2 * surveyDistance)));
    camera.updateProjectionMatrix();
    invalidate();
  }

  function updateFocusTarget() {
    focusTarget.copy(layoutFocus);
  }

  function updateSelection() {
    const index = Number(stage.dataset.selectedIndex);
    if (!Number.isInteger(index) || index < 0 || index >= archives.length || (index === selected && !pendingCell && !pendingInspectionCell)) return;
    if (pendingInspectionCell) {
      inspectionCell = { ...pendingInspectionCell, anchorScroll: shoulder.value };
    } else {
      selectedCell = pendingCell || nearestCellFor(index);
      selectedCell.column = 0;
    }
    pendingCell = null;
    selected = index;
    requestCover(index);
    scheduleWarmup();
    clearTitleHover();
    if (!qualityLocked && !reduced) applyQuality(qualityProfile(false));
    if (!pendingInspectionCell && viewPhase !== 'overview' && index !== inspectionIndex) {
      lockTransitionQuality();
      pendingOpenIndex = index;
      viewIntent = false;
      setViewPhase('closing');
    }
    updateFocusTarget();
    if (!reduced) {
      if (!pendingInspectionCell) pulses.push({ row: selectedCell.row, column: 0, time: performance.now() });
      pulses = pulses.slice(-6);
    }
    invalidate();
  }

  function setViewPhase(state) {
    if (viewPhase === state) return;
    viewPhase = state;
    stage.dataset.archiveView = state;
    stage.toggleAttribute('data-returning-selection', state === 'closing' && selected !== articleAt(selectedCell));
    if (state !== 'overview') wheelInput?.reset();
    touchGestures?.refresh();
    if (state === 'open' || state === 'overview') {
      stage.dataset.archiveSettling = String(qualityLocked);
      scheduleWarmup();
      window.dispatchEvent(new CustomEvent('welkin-view-change', { detail: { state, index: selected } }));
    }
  }

  function beginOpen(index) {
    if (!Number.isInteger(index) || index < 0 || index >= archives.length) return;
    clearTitleHover();
    const continuingInspection = (viewPhase !== 'overview' || travel.value > 0) && inspectionIndex === index;
    const nextCell = pendingInspectionCell || selectedCell;
    // A late re-open can reverse the same file immediately. A different
    // file waits for the remaining few pixels so the lift never teleports.
    if ((viewPhase !== 'overview' || travel.value > 0) &&
        (inspectionIndex !== index || (viewPhase === 'overview' && cellKey(nextCell) !== cellKey(inspectionCell)))) {
      lockTransitionQuality();
      pendingOpenIndex = index;
      viewIntent = false;
      setViewPhase('closing');
      invalidate();
      return;
    }
    if (index !== selected) { buttons[index].click(); updateSelection(); }
    extractedPose.visible = false;
    inspectionIndex = index;
    inspectionCell = pendingInspectionCell ? { ...pendingInspectionCell, anchorScroll: shoulder.value } : continuingInspection ? inspectionCell : { ...selectedCell, anchorScroll: shoulder.value };
    pendingInspectionCell = null;
    pendingOpenIndex = null;
    lockTransitionQuality();
    if (!continuingInspection && (!prewarmComplete || !archives[index].printReady)) { readiness.value = 0; readiness.velocity = 0; }
    dragOffset = 0;
    viewIntent = true;
    hoverCellKey = '';
    pointerTarget.set(0, 0);
    setViewPhase('opening');
    requestCover(index, true);
    scheduleWarmup(true);
    if (reduced) {
      travel.value = 1;
      travel.velocity = 0;
      extraction.value = 1;
      inspection.value = 1;
    }
    invalidate();
  }

  function openEvent(event) {
    const index = event.detail?.index === undefined ? selected : Number(event.detail.index);
    beginOpen(index);
    if (event.detail && pendingOpenIndex === index) event.detail.queued = true;
  }

  function closeEvent() {
    clearTitleHover();
    pendingOpenIndex = null;
    pendingInspectionCell = null;
    viewIntent = false;
    pointerTarget.set(0, 0);
    if (viewPhase !== 'overview') { lockTransitionQuality(); setViewPhase('closing'); }
    if (reduced) {
      travel.value = 0;
      travel.velocity = 0;
      extraction.value = 0;
      inspection.value = 0;
    }
    invalidate();
  }

  function returnPixelError() {
    if (extraction.value === 0 && inspection.value === 0) return 0;
    const record = archives[inspectionIndex];
    if (!record) return Infinity;
    returnProbeCamera.aspect = camera.aspect;
    returnProbeCamera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(overviewSpan / (2 * surveyDistance)));
    returnProbeCamera.position.copy(focusTarget).addScaledVector(direction, surveyDistance);
    returnProbeCamera.lookAt(focusTarget);
    returnProbeCamera.updateProjectionMatrix();
    returnProbeCamera.updateMatrixWorld();
    camera.updateMatrixWorld();
    const lift = extraction.value * liftHeight;
    const depth = smooth((extraction.value - .82) / .18) * .36 + extraction.value * ((inspectionCell.anchorScroll ?? shoulder.value) - shoulder.value) * rowPitch;
    let maximum = Math.abs(inspection.value) * 2.5 * renderHeight / overviewSpan;
    for (const [x, y] of [[-1, -1], [-1, 1], [1, -1], [1, 1], [0, 0]]) {
      currentReturnProbe.copy(extractedPose.position).add(new THREE.Vector3(x * width / 2, y * height / 2, 0.16));
      settledReturnProbe.copy(currentReturnProbe);
      settledReturnProbe.y -= lift;
      settledReturnProbe.z -= depth;
      currentReturnProbe.project(camera);
      settledReturnProbe.project(returnProbeCamera);
      maximum = Math.max(maximum, Math.hypot((currentReturnProbe.x - settledReturnProbe.x) * renderWidth / 2, (currentReturnProbe.y - settledReturnProbe.y) * renderHeight / 2));
    }
    return maximum;
  }

  function finishViewTransition() {
    if (viewIntent && extraction.value >= .99 && inspection.value >= .968) {
      setViewPhase('open');
      const error = (1 - extraction.value) * liftHeight + (1 - inspection.value) * 2.5;
      if (error * renderHeight / inspectionSpan < .65) {
        travel.value = 1;
        travel.velocity = 0;
        extraction.value = inspection.value = 1;
      }
    } else if (!viewIntent && (viewPhase === 'closing' || (viewPhase === 'overview' && qualityLocked))) {
      const remainingPixels = returnPixelError();
      mount.dataset.returnPixelError = Number.isFinite(remainingPixels) ? remainingPixels.toFixed(3) : 'pending';
      // The navigation fades back in as the sleeve enters its slot. Unlock
      // wheel, keyboard and touch then, while the camera finishes its glide.
      if (remainingPixels > .5) {
        if (viewPhase === 'closing' && travel.value < .115 && travel.velocity <= 0 &&
            pendingOpenIndex === null && selected === articleAt(selectedCell)) setViewPhase('overview');
        return;
      }
      travel.value = 0;
      travel.velocity = 0;
      extraction.value = inspection.value = 0;
      if (viewPhase === 'overview') return;
      let restoredIndex = null;
      if (pendingOpenIndex === null) {
        const centralIndex = articleAt(selectedCell);
        if (selected !== centralIndex) {
          // This restores the caption, not a new user selection. Set the local
          // identity first so the queued MutationObserver does not enqueue a
          // fresh wave, replace selectedCell, or move the standing shoulder.
          selected = centralIndex;
          requestCover(centralIndex);
          restoredIndex = centralIndex;
        }
      }
      setViewPhase('overview');
      // The detail controller blocks selector clicks until overview. Restore
      // its DOM caption only after releasing that guard; local identity is
      // already synchronized, so the observer cannot start another wave.
      if (restoredIndex !== null) {
        stage.dataset.selectionRestore = 'true';
        try { buttons[restoredIndex].click(); }
        finally { delete stage.dataset.selectionRestore; }
      }
      if (pendingOpenIndex !== null) {
        const index = pendingOpenIndex;
        pendingOpenIndex = null;
        beginOpen(index);
      }
    }
  }

  function relight() {
    night.value = document.body.classList.contains('reading-dark') ? 1 : 0;
    background.set(night.value ? '#22241f' : '#efede7');
    scene.fog.color.copy(background);
    renderer.setClearColor(background, 1);
    insertMaterial.color.set(night.value ? '#39443f' : '#ffffff');
    restingTab.set(night.value ? '#d1af7e' : '#c1a475');
    selectedTab.set(night.value ? '#dca45a' : '#b78b4c');
    mount.dataset.palette = night.value ? 'dark' : 'light';
    // Reuse geometry and maps, including the currently inspected article.
    // Wake one frame even when the shelf was at rest.
    if (measuredFrames) invalidate();
  }

  function pauseEvent(event) {
    externallyPaused = event.detail?.paused !== false;
    touchGestures?.refresh();
    if (externallyPaused) {
      wheelInput?.reset();
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      previousTime = 0;
      clearHold();
      clearTitleHover();
      cancelQualityRestore();
      cancelWarmup();
    } else { scheduleWarmup(); invalidate(); }
  }

  function hitCell(event) {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
    // Ignore the part of the field faded out beneath the caption.
    if (viewPhase === 'overview' && (mobileView ? pointer.y < -0.31 : pointer.x > 0.24)) return null;
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObject(hitBatch, false)[0];
    return hit && hit.instanceId !== undefined ? poolCells[hit.instanceId] : null;
  }

  function step(direction) {
    pendingCell = { column: 0, row: selectedCell.row + direction };
    const index = articleAt(pendingCell);
    if (index !== selected) buttons[index].click();
    updateSelection();
  }

  function openCell(cell) {
    if (!cell || cell.detailed) return;
    pendingInspectionCell = { column: cell.column, row: cell.row };
    beginOpen(cell.postIndex);
  }

  function wheel(event) {
    // WheelEvent already incorporates the operating system's scroll setting.
    if (!wheelInput) return;
    if (event.ctrlKey || event.defaultPrevented || !canNavigateArchives() || !classifyArchiveTarget(event.target, stage)) {
      wheelInput.reset();
      return;
    }
    // Some browsers only allow cancelling the first event in a wheel stream.
    // Continue that owned stream, but never seize an already-native gesture.
    if (!event.cancelable && !wheelInput.hasActiveSession()) { wheelInput.reset(); return; }
    if (!wheelInput.push(event, { width: stage.clientWidth, height: stage.clientHeight })) return;
    if (event.cancelable) event.preventDefault();
    cancelQualityRestore();
    clearTitleHover();
    hoverCellKey = '';
  }

  function interruptWheelInput() { wheelInput?.reset(); }

  function clearHold() {
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = 0;
  }

  function clearTitleHover() {
    const hadTitle = titleHoverTimer || titlePendingKey || titleVisibleKey;
    titleHoverGeneration += 1;
    if (titleHoverTimer) clearTimeout(titleHoverTimer);
    titleHoverTimer = 0;
    titlePendingKey = '';
    titleVisibleKey = '';
    mount.dataset.titleHoverPending = '';
    mount.dataset.titleHoverVisible = '';
    if (hadTitle) invalidate();
  }

  function prepareTitleHover(cell) {
    clearTitleHover();
    if (!cell || cell.column === 0 || viewPhase !== 'overview') return;
    const key = cell.key;
    const generation = titleHoverGeneration;
    titlePendingKey = key;
    mount.dataset.titleHoverPending = key;
    titleHoverTimer = setTimeout(() => {
      if (generation !== titleHoverGeneration) return;
      titleHoverTimer = 0;
      const heldHere = pointerStart?.type === 'touch' && pointerStart.cell?.key === key && !pointerStart.moved && !pointerStart.cancelled;
      if (titlePendingKey !== key || viewPhase !== 'overview' || !visible() || (hoverCellKey !== key && !heldHere)) {
        clearTitleHover();
        return;
      }
      titlePendingKey = '';
      titleVisibleKey = key;
      mount.dataset.titleHoverPending = '';
      mount.dataset.titleHoverVisible = key;
      // A stopped renderer must wake after the intentional dwell delay.
      invalidate();
    }, 350);
  }

  // A short horizontal mouse pull and the touch preview share one spring.
  // Only a completed step changes the selected article.
  function previewPull(fraction) {
    if (fraction && (reduced || !canNavigateArchives())) return;
    const offset = .53 * THREE.MathUtils.clamp(fraction, -1, 1);
    if (dragOffset === offset) return;
    dragOffset = offset;
    invalidate();
  }

  function pointerMove(event) {
    if (touchGestures?.ignoresPointer(event)) return;
    if (pointerStart) {
      if (event.pointerId !== pointerStart.id || pointerStart.cancelled || pointerStart.held) return;
      const dx = event.clientX - pointerStart.x, dy = event.clientY - pointerStart.y;
      if (Math.hypot(dx, dy) > 8) {
        pointerStart.moved = true;
        clearHold();
        clearTitleHover();
      }
      if (pointerStart.moved && pointerStart.phase === 'overview') {
        previewPull(Math.abs(dx) >= Math.abs(dy) * 1.3 ? dx / 36 : 0);
      }
      return;
    }
    if (!pointerQuery.matches || event.pointerType === 'touch') return;
    if (viewPhase === 'closing') {
      canvas.style.cursor = hitCell(event)?.key === cellKey(inspectionCell) ? 'pointer' : 'default';
      return;
    }
    if (viewPhase === 'open') {
      const cell = hitCell(event);
      canvas.style.cursor = cell?.key === cellKey(inspectionCell) ? 'pointer' : 'zoom-out';
      if (reduced) return;
      const rect = canvas.getBoundingClientRect();
      pointerTarget.set(THREE.MathUtils.clamp((event.clientX - rect.left) / rect.width * (mobileView ? 2 : 3) - 1, -1, 1),
        THREE.MathUtils.clamp(1 - (event.clientY - rect.top) / rect.height * 2, -1, 1));
      invalidate();
      return;
    }
    if (viewPhase !== 'overview') return;
    const cell = hitCell(event);
    canvas.style.cursor = cell ? 'pointer' : 'default';
    // Hover only gives this one object a small highlight. It never changes the
    // selected article, the standing wave centre, or the camera target.
    const key = cell?.key || '';
    // Flow across the entire surface, including travel inside a wide file.
    if (!reduced) {
      pointerTarget.set(pointer.x * .78, pointer.y * .68);
      invalidate();
    }
    if (hoverCellKey !== key) {
      hoverCellKey = key;
      prepareTitleHover(cell);
      invalidate();
    }
    else if (cell && cell.column !== 0 && !titlePendingKey && !titleVisibleKey) prepareTitleHover(cell);
  }

  function pointerLeave(event) {
    if (touchGestures?.ignoresPointer(event)) return;
    clearTitleHover();
    hoverCellKey = '';
    canvas.style.cursor = 'default';
    pointerTarget.set(0, 0);
    invalidate();
  }

  function inspectClick(cell, phase) {
    if (!cell || cell.key !== cellKey(inspectionCell)) closeEvent();
    else if (phase === 'open' && viewPhase === 'open') document.getElementById('detail-original')?.click();
  }

  function resumeInspection(cell) {
    // The pane can travel considerably between press and release. Use the
    // original hit, and never select a different pane that slid underneath.
    if (cell?.key !== cellKey(inspectionCell) || pendingOpenIndex !== null || selected !== inspectionIndex) return;
    if (viewPhase === 'closing' || (viewPhase === 'overview' && cell.key === cellKey(selectedCell))) {
      beginOpen(inspectionIndex);
    }
  }

  function click(event) {
    const origin = lastPointerClick;
    lastPointerClick = null;
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    if (origin?.phase === 'closing') {
      if (!origin.moved) resumeInspection(origin.cell);
      return;
    }
    if (viewPhase === 'open' || viewPhase === 'opening') {
      // The pointer that opened an archive belongs to overview and must not
      // immediately close it as the same click bubbles through the page.
      if (!origin || origin.phase === 'overview' || origin.moved) return;
      inspectClick(hitCell(event), origin.phase);
      return;
    }
    if (viewPhase !== 'overview' || (origin && origin.phase !== 'overview')) return;
    openCell(hitCell(event));
  }

  function pointerDown(event) {
    if (touchGestures?.ignoresPointer(event)) return;
    if (touchMode() === 'inactive') return;
    cancelQualityRestore();
    wheelInput?.reset();
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (pointerStart && event.pointerId !== pointerStart.id) {
      pointerStart.cancelled = true;
      clearHold();
      clearTitleHover();
      suppressNextClick = true;
      return;
    }
    suppressNextClick = false;
    lastPointerClick = null;
    clearTitleHover();
    pointerStart = { id: event.pointerId, type: event.pointerType, phase: viewPhase, x: event.clientX, y: event.clientY, time: performance.now(), moved: false, cancelled: false, held: false, cell: hitCell(event) };
    canvas.setPointerCapture(event.pointerId);
    if (event.pointerType === 'touch' && pointerStart.phase === 'overview' && pointerStart.cell) {
      prepareTitleHover(pointerStart.cell);
      holdTimer = setTimeout(() => {
        holdTimer = 0;
        if (!pointerStart || pointerStart.moved || pointerStart.cancelled) return;
        pointerStart.held = true;
        hoverCellKey = pointerStart.cell.key;
        invalidate();
      }, 300);
    }
  }

  function pointerUp(event) {
    if (touchGestures?.ignoresPointer(event)) return;
    clearHold();
    clearTitleHover();
    if (pointerStart) {
      const dx = event.clientX - pointerStart.x;
      const dy = event.clientY - pointerStart.y;
      const elapsed = performance.now() - pointerStart.time;
      const swipe = pointerStart.phase === 'overview' && viewPhase === 'overview' && !pointerStart.cancelled && !pointerStart.held && Math.abs(dx) >= 36 && Math.abs(dx) >= Math.abs(dy) * 1.3 && elapsed <= 1400;
      const detailHold = pointerStart.phase !== 'overview' && elapsed > 650;
      suppressNextClick = pointerStart.cancelled || pointerStart.held || pointerStart.moved || detailHold || Math.hypot(dx, dy) > 8;
      lastPointerClick = { phase: pointerStart.phase, moved: suppressNextClick, cell: pointerStart.cell };
      if (pointerStart.held) { hoverCellKey = ''; invalidate(); }
      pointerStart = null;
      previewPull(0);
      if (swipe && canNavigateArchives()) step(fingerDirection(dx));
    }
    if (viewPhase === 'overview' || viewPhase === 'open') restoreCrispAfterRest();
  }

  function pointerCancel(event) {
    if (touchGestures?.ignoresPointer(event) || !pointerStart) return;
    clearHold();
    clearTitleHover();
    pointerStart = null;
    lastPointerClick = null;
    suppressNextClick = true;
    previewPull(0);
    pointerLeave();
  }

  function visibilityChange() {
    if (document.hidden) {
      wheelInput?.reset();
      clearHold();
      clearTitleHover();
      cancelQualityRestore();
      cancelWarmup();
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      previousTime = 0;
    } else { scheduleWarmup(); invalidate(); }
  }

  function motionPreference() {
    dragOffset = 0;
    reduced = reducedQuery.matches;
    if (reduced) {
      pointerTarget.set(0, 0);
      pointerCurrent.set(0, 0);
      pulses = [];
      shoulder.value = selectedCell.row;
      shoulder.velocity = 0;
      laneFocus.value = 0;
      laneFocus.velocity = 0;
      travel.value = viewIntent ? 1 : 0;
      travel.velocity = 0;
      extraction.value = viewIntent ? 1 : 0;
      inspection.value = viewIntent ? 1 : 0;
    }
    invalidate();
  }

  function touchMode() {
    if (disposed || document.hidden || externallyPaused || homeView?.hidden || mount.dataset.webgl !== 'ready') return 'inactive';
    return viewPhase;
  }

  function canNavigateArchives() {
    return touchMode() === 'overview' && buttons.length > 1 && (!articleList || articleList.hidden) && !document.body.classList.contains('articles-visible') && visible();
  }

  touchGestures = createArchiveTouchGestures({
    surface: stage,
    touchSurfaces: [mount, canvas],
    observeTargets: [homeView, articleList, mount],
    getMode: touchMode,
    canPan: canNavigateArchives,
    onPress(gesture) {
      wheelInput?.reset();
      cancelQualityRestore();
      clearHold();
      clearTitleHover();
      lastPointerClick = null;
      suppressNextClick = false;
      const cell = gesture.kind === 'feature-link'
        ? poolCells.find(item => item.key === cellKey(selectedCell))
        : hitCell(gesture.start);
      if (gesture.pan && cell) prepareTitleHover(cell);
      return { cell };
    },
    onDrag: previewPull,
    onStep(direction) {
      dragOffset = 0;
      cancelQualityRestore();
      clearTitleHover();
      hoverCellKey = '';
      step(direction);
    },
    onHold(gesture) {
      if (viewPhase !== 'overview' || !gesture.payload?.cell) return;
      hoverCellKey = gesture.payload.cell.key;
      invalidate();
    },
    onPreviewEnd() {
      clearTitleHover();
      if (hoverCellKey) { hoverCellKey = ''; invalidate(); }
    },
    onTap(gesture) {
      if (gesture.kind === 'feature-link') {
        // Keep the title's own target/metadata; do not open an unrelated tile
        // behind its overlay. Programmatic clicks bypass only the ghost guard.
        featureTitleLink?.click();
        return;
      }
      const cell = gesture.payload?.cell;
      if (gesture.mode === 'closing') resumeInspection(cell);
      else if (gesture.mode === 'overview' && viewPhase === 'overview') openCell(cell);
      else if ((gesture.mode === 'open' || gesture.mode === 'opening') && (viewPhase === 'open' || viewPhase === 'opening')) {
        inspectClick(cell, gesture.mode);
      }
    },
    onRelease() {
      previewPull(0);
      if (viewPhase === 'overview' || viewPhase === 'open') restoreCrispAfterRest();
    },
  });

  wheelInput = createWheelAccumulator({ onStep: step, canRun: canNavigateArchives, onEnd: restoreCrispAfterRest });

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(mount);
  const selectionObserver = new MutationObserver(updateSelection);
  selectionObserver.observe(stage, { attributes: true, attributeFilter: ['data-selected-index'] });
  const intersectionObserver = new IntersectionObserver(entries => {
    inView = entries[0].isIntersecting;
    touchGestures?.refresh();
    if (inView) invalidate();
    else {
      wheelInput?.reset();
      clearHold();
      clearTitleHover();
      cancelQualityRestore();
      cancelWarmup();
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      previousTime = 0;
    }
  }, { rootMargin: '60px 0px' });
  intersectionObserver.observe(mount);
  canvas.addEventListener('pointermove', pointerMove, { passive: true });
  canvas.addEventListener('pointerdown', pointerDown, { passive: true });
  canvas.addEventListener('pointerup', pointerUp, { passive: true });
  canvas.addEventListener('pointercancel', pointerCancel, { passive: true });
  canvas.addEventListener('lostpointercapture', pointerCancel, { passive: true });
  canvas.addEventListener('pointerleave', pointerLeave, { passive: true });
  canvas.addEventListener('click', click);
  stage.addEventListener('wheel', wheel, { passive: false });
  stage.addEventListener('pointerdown', interruptWheelInput, { capture: true, passive: true });
  stage.addEventListener('touchstart', interruptWheelInput, { capture: true, passive: true });
  stage.addEventListener('keydown', interruptWheelInput, true);
  function canvasContextMenu(event) { event.preventDefault(); }
  canvas.addEventListener('contextmenu', canvasContextMenu);
  document.addEventListener('visibilitychange', visibilityChange);
  reducedQuery.addEventListener('change', motionPreference);
  window.addEventListener('welkin-open', openEvent);
  window.addEventListener('welkin-close', closeEvent);
  window.addEventListener('welkin-pause', pauseEvent);
  window.addEventListener('welkin-appearance', relight);
  relight();

  function contextLost(event) {
    event.preventDefault();
    wheelInput?.reset();
    clearHold();
    clearTitleHover();
    cancelQualityRestore();
    cancelWarmup();
    cancelCovers();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    mount.dataset.webgl = 'unavailable';
    mount.dataset.detailedArchiveCount = '0';
    mount.hidden = true;
    touchGestures?.refresh();
    viewIntent = false;
    viewPhase = 'overview';
    qualityLocked = false;
    mount.dataset.qualityLocked = 'false';
    extraction.value = 0;
    inspection.value = 0;
    stage.dataset.archiveView = 'overview';
    stage.dataset.archiveSettling = 'false';
    stage.dataset.archiveDetail = '0';
    stage.dataset.glassCover = 'fallback';
    stage.dataset.archiveTravel = '0';
    stage.style.setProperty('--archive-travel', '0');
    masthead?.style.removeProperty('--archive-travel');
    stage.style.setProperty('--archive-detail', '0');
    window.dispatchEvent(new CustomEvent('welkin-view-change', { detail: { state: 'overview', index: selected } }));
  }
  canvas.addEventListener('webglcontextlost', contextLost);

  disposeScene = () => {
    disposed = true;
    wheelInput?.destroy();
    touchGestures?.destroy();
    touchGestures = null;
    clearHold();
    clearTitleHover();
    cancelQualityRestore();
    cancelWarmup();
    cancelCovers(true);
    if (frame) cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    selectionObserver.disconnect();
    intersectionObserver.disconnect();
    canvas.removeEventListener('pointermove', pointerMove);
    canvas.removeEventListener('pointerdown', pointerDown);
    canvas.removeEventListener('pointerup', pointerUp);
    canvas.removeEventListener('pointercancel', pointerCancel);
    canvas.removeEventListener('lostpointercapture', pointerCancel);
    canvas.removeEventListener('pointerleave', pointerLeave);
    canvas.removeEventListener('click', click);
    stage.removeEventListener('wheel', wheel);
    stage.removeEventListener('pointerdown', interruptWheelInput, true);
    stage.removeEventListener('touchstart', interruptWheelInput, true);
    stage.removeEventListener('keydown', interruptWheelInput, true);
    canvas.removeEventListener('contextmenu', canvasContextMenu);
    canvas.removeEventListener('webglcontextlost', contextLost);
    document.removeEventListener('visibilitychange', visibilityChange);
    reducedQuery.removeEventListener('change', motionPreference);
    window.removeEventListener('welkin-open', openEvent);
    window.removeEventListener('welkin-close', closeEvent);
    window.removeEventListener('welkin-pause', pauseEvent);
    window.removeEventListener('welkin-appearance', relight);
    const releaseGpu = () => {
      for (const resource of resources) resource.dispose();
      for (const texture of textures) texture.dispose();
      renderer.dispose();
    };
    // compileAsync polls its program objects; keep them valid until that job
    // finishes, while DOM listeners, timers and all rendering stop immediately.
    if (prewarmPromise && !prewarmComplete) prewarmPromise.finally(releaseGpu);
    else releaseGpu();
    canvas.remove();
    delete mount.dataset.webgl;
    disposeScene = null;
  };

  resize();
  mount.dataset.prewarm = 'pending';
  scheduleWarmup(true);
  requestCover(selected, Boolean(document.getElementById('cover-a')?.complete));
}

// Let the semantic title and links paint first. A navigation made before
// WebGL is ready follows the normal article URL.
function scheduleScene() {
  const mount = document.getElementById('glass-scene');
  if (!mount || mount.dataset.webgl || !document.querySelector('#post-selector button')) return;
  mount.dataset.webgl = 'pending';
  requestAnimationFrame(() => requestAnimationFrame(() => {
    try { initializeGlassScene(); }
    catch (error) {
      mount.dataset.webgl = 'unavailable';
      mount.hidden = true;
      document.getElementById('feature-stage')?.dispatchEvent(new Event('welkin-flat-cover'));
      console.error(error);
    }
  }));
}
window.addEventListener('welkin-ready', scheduleScene);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scheduleScene, { once: true });
else scheduleScene();
