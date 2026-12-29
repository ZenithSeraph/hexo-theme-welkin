/* Reading remains complete without JavaScript; only bounded decoration moves. */
(() => {
  'use strict';
  // Only traverse to the immediately preceding archive on this origin.
  // A direct visit, new tab or external referrer retains the normal home link.
  const back = document.querySelector('[data-back-to-archive]');
  const navigation = window.navigation;
  if (back && navigation?.currentEntry) {
    const entry = navigation.entries()[navigation.currentEntry.index - 1];
    const previous = entry?.url ? new URL(entry.url) : null;
    if (previous?.origin === location.origin && previous.pathname === back.pathname) {
      back.addEventListener('click', event => {
        if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        if (!navigation.entries().some(item => item.key === entry.key)) return;
        event.preventDefault();
        navigation.traverseTo(entry.key).committed.catch(() => location.assign(back.href));
      });
    }
  } else if (back && document.referrer && history.length > 1 && !location.hash) {
    const previous = new URL(document.referrer);
    if (previous.origin === location.origin && previous.pathname === back.pathname) {
      back.addEventListener('click', event => {
        if (location.hash || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        history.back();
      });
    }
  }
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const themeButton = document.getElementById('reading-theme');
  // The layout applies the saved palette before the first visible content.
  const initialDark = document.body.classList.contains('reading-dark');

  function applyTheme(dark) {
    document.body.classList.toggle('reading-dark', dark);
    if (themeButton) {
      themeButton.setAttribute('aria-pressed', String(dark));
      themeButton.textContent = dark ? '浅色阅读' : '深色阅读';
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#22241f' : '#efede7');
  }
  applyTheme(initialDark);
  if (themeButton) {
    themeButton.hidden = false;
    themeButton.addEventListener('click', () => {
      const dark = !document.body.classList.contains('reading-dark');
      document.body.classList.add('theme-changing');
      applyTheme(dark);
      try { localStorage.setItem('welkin-reading-theme', dark ? 'dark' : 'light'); } catch (_) { /* The current page still changes theme. */ }
    });
  }

  if (document.getElementById('reading-view')) {
    const progress = document.createElement('div');
    progress.className = 'reading-progress';
    progress.setAttribute('aria-hidden', 'true');
    document.body.append(progress);
    // A scroll event already runs at the display cadence. Write the indicator
    // in that event, without an extra animation frame or a layout read when
    // the document size has not changed.
    const timeline = window.CSS?.supports('animation-timeline', 'scroll(root block)');
    let manual = false;
    let range = 0;
    let observer;
    function paint() {
      const fraction = range > 0 ? Math.min(1, Math.max(0, scrollY / range)) : 0;
      progress.style.transform = 'scaleX(' + fraction + ')';
    }
    function measure() {
      range = document.documentElement.scrollHeight - innerHeight;
      paint();
    }
    const onScroll = 'ResizeObserver' in window ? paint : measure;
    function syncProgress() {
      const required = !timeline || reduced.matches;
      if (manual === required) return;
      manual = required;
      progress.classList.toggle('manual', manual);
      if (manual) {
        if ('ResizeObserver' in window) {
          observer = new ResizeObserver(measure);
          observer.observe(document.body);
        }
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', measure);
        window.addEventListener('pageshow', measure);
        measure();
      } else {
        observer?.disconnect();
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', measure);
        window.removeEventListener('pageshow', measure);
        progress.style.removeProperty('transform');
      }
    }
    syncProgress();
    if (timeline) reduced.addEventListener('change', syncProgress);
  }

  // The aligned glass frame stays static, even on very long articles. Only the
  // small header receives an entrance; no full-page GPU layer is allocated.
  if (!reduced.matches && !location.hash && typeof Element.prototype.animate === 'function') {
    const header = document.querySelector('.reading-header, .collection-header');
    const animations = [];
    if (header) animations.push(header.animate([
      { opacity: .72, transform: 'translateY(7px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 710, easing: 'cubic-bezier(.19,.72,.24,1)' }));
    reduced.addEventListener('change', event => { if (event.matches) animations.forEach(animation => animation.finish()); }, { once: true });
  }

  // A keyboard reader can inspect an overflowing code sample or table without
  // turning every ordinary content block into a tab stop.
  const overflowBlocks = document.querySelectorAll('.prose pre,.prose table');
  function updateOverflow(element) {
    if (element.scrollWidth > element.clientWidth) element.tabIndex = 0;
    else element.removeAttribute('tabindex');
  }
  if ('ResizeObserver' in window && overflowBlocks.length) {
    const observer = new ResizeObserver(items => items.forEach(item => updateOverflow(item.target)));
    overflowBlocks.forEach(element => observer.observe(element));
  } else overflowBlocks.forEach(updateOverflow);

  // A native modal gives image inspection its own focus scope without loading a
  // gallery library, preloading neighbouring files, or touching the source HTML.
  if (typeof HTMLDialogElement === 'undefined' || typeof HTMLDialogElement.prototype.showModal !== 'function') return;
  const zoomable = new WeakSet();
  document.querySelectorAll('.prose img').forEach(image => {
    // Existing image links and controls retain their original browser behaviour.
    if (image.closest('a,button,[role="button"],[contenteditable="true"]')) return;
    zoomable.add(image);
    image.classList.add('is-zoomable');
    image.tabIndex = 0;
    image.setAttribute('role', 'button');
    image.setAttribute('aria-haspopup', 'dialog');
    image.setAttribute('aria-label', '查看大图' + (image.alt ? '：' + image.alt : ''));
  });

  let viewer = null;
  let viewerImage = null;
  let viewerStatus = null;
  let triggerImage = null;

  function createViewer() {
    viewer = document.createElement('dialog');
    viewer.className = 'image-viewer';
    viewer.setAttribute('aria-label', '图片预览');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'image-viewer-close';
    close.textContent = '关闭 ×';
    close.setAttribute('aria-label', '关闭图片预览');
    close.autofocus = true;
    const stage = document.createElement('div');
    stage.className = 'image-viewer-stage';
    viewerImage = document.createElement('img');
    viewerImage.className = 'image-viewer-image';
    viewerImage.decoding = 'async';
    viewerStatus = document.createElement('p');
    viewerStatus.className = 'image-viewer-status';
    viewerStatus.setAttribute('role', 'status');
    stage.append(viewerImage, viewerStatus);
    viewer.append(close, stage);
    document.body.append(viewer);

    close.addEventListener('click', () => viewer.close());
    viewer.addEventListener('click', event => {
      if (event.target === viewer || event.target === stage) viewer.close();
    });
    // Escape uses the dialog's native cancel behaviour. Its close event also
    // releases the large image and restores focus after every closing method.
    viewer.addEventListener('close', () => {
      document.documentElement.classList.remove('image-viewer-open');
      viewerImage.removeAttribute('src');
      viewerImage.alt = '';
      viewerStatus.textContent = '';
      if (triggerImage?.isConnected) triggerImage.focus({ preventScroll: true });
      triggerImage = null;
    });
    viewerImage.addEventListener('load', () => {
      if (viewer.open) viewerStatus.textContent = '';
    });
    viewerImage.addEventListener('error', () => {
      if (viewer.open && viewerImage.hasAttribute('src')) viewerStatus.textContent = '图片暂时无法载入，请关闭后重试。';
    });
  }

  function inspectImage(image) {
    const source = image.currentSrc || image.src;
    if (!source) return;
    if (!viewer) createViewer();
    triggerImage = image;
    viewerImage.alt = image.alt || '文章图片';
    viewerStatus.textContent = '正在载入图片…';
    viewer.showModal();
    document.documentElement.classList.add('image-viewer-open');
    // Only this selected image receives a request; the article's lazy loading
    // and its original src values remain unchanged.
    viewerImage.src = source;
  }

  document.querySelectorAll('.prose').forEach(prose => {
    prose.addEventListener('click', event => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (zoomable.has(event.target)) inspectImage(event.target);
    });
    prose.addEventListener('keydown', event => {
      if (event.defaultPrevented || !['Enter', ' '].includes(event.key) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (!zoomable.has(event.target)) return;
      event.preventDefault();
      inspectImage(event.target);
    });
  });
})();
