/* Small, interruptible transitions for the featured article selector. */
(() => {
  'use strict';

  let disposePrevious = null;
  const EASE_OUT = 'cubic-bezier(.22, 1, .36, 1)';
  const EASE_IMAGE = 'cubic-bezier(.16, 1, .3, 1)';

  window.initWelkinMotion = function initWelkinMotion(input, startIndex = 0) {
    if (disposePrevious) disposePrevious();

    const posts = Array.isArray(input) ? input : [];
    const stage = document.getElementById('feature-stage');
    const selector = document.getElementById('post-selector');
    if (!stage || !selector || !posts.length) return null;

    const media = document.getElementById('feature-media');
    const layers = [document.getElementById('cover-a'), document.getElementById('cover-b')].filter(Boolean);
    const link = document.getElementById('feature-link');
    const category = document.getElementById('feature-category');
    const date = document.getElementById('feature-date');
    const title = document.getElementById('feature-title');
    const position = document.getElementById('feature-position');
    const status = document.getElementById('cover-status');
    const buttons = Array.from(selector.querySelectorAll('button[data-post-index]'));
    // Balance Chinese headlines at word boundaries where a segmenter is
    // available. Preserve the full text and ordinary wrapping on old engines.
    const words = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;
    const textElements = [category, date, title].filter(Boolean);
    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mediaMotion = new Map();
    const textMotion = new Map();
    const failedCovers = new Set();
    const listeners = [];
    let reduced = reducedQuery.matches;
    let destroyed = false;
    let selected = -1;
    let sequence = 0;
    let statusDelay = null;
    let coverRequestDelay = null;
    let requestFallback = null;
    let cancelLoad = null;
    let latestDecoded = null;
    let coverUnavailable = false;
    let coverTimedOut = false;

    function listen(target, event, handler, options) {
      target.addEventListener(event, handler, options);
      listeners.push(() => target.removeEventListener(event, handler, options));
    }

    function opacityOf(element) {
      const value = Number.parseFloat(getComputedStyle(element).opacity);
      return Number.isFinite(value) ? value : 0;
    }

    // Read the live interpolated values before cancelling a previous transition.
    // A new selection can therefore take over without jumping to either endpoint.
    function stop(map, element, preserve = true) {
      const record = map.get(element);
      if (!record) return;
      const current = preserve ? getComputedStyle(element) : null;
      const opacity = current && current.opacity;
      const transform = current && current.transform;
      map.delete(element);
      record.animation.onfinish = null;
      record.animation.oncancel = null;
      record.animation.cancel();
      if (preserve) {
        element.style.opacity = opacity;
        element.style.transform = transform;
      }
      element.style.removeProperty('will-change');
      record.resolve(false);
    }

    function stopAll(map) {
      Array.from(map.keys()).forEach(element => stop(map, element));
    }

    function tween(map, element, from, to, duration, easing = EASE_OUT) {
      stop(map, element);
      if (reduced || typeof element.animate !== 'function') {
        Object.assign(element.style, to);
        return Promise.resolve(true);
      }
      element.style.willChange = 'opacity, transform';
      return new Promise(resolve => {
        const animation = element.animate([from, to], { duration, easing, fill: 'both' });
        const record = { animation, resolve };
        map.set(element, record);
        animation.onfinish = () => {
          if (map.get(element) !== record) return;
          Object.assign(element.style, to);
          map.delete(element);
          animation.onfinish = null;
          animation.oncancel = null;
          animation.cancel();
          element.style.removeProperty('will-change');
          resolve(true);
        };
        animation.oncancel = () => {
          if (map.get(element) === record) {
            map.delete(element);
            element.style.removeProperty('will-change');
          }
          resolve(false);
        };
      });
    }

    function frameOf(element) {
      const current = getComputedStyle(element);
      return { opacity: current.opacity, transform: current.transform };
    }

    function setCoverState(state) {
      if (statusDelay !== null) window.clearTimeout(statusDelay);
      statusDelay = null;
      if (media) {
        media.dataset.coverState = state;
        media.classList.toggle('is-loading', state === 'loading');
        media.classList.toggle('is-cover-unavailable', state === 'unavailable');
      }
      if (status) {
        status.textContent = state === 'loading' ? '载入封面…' : state === 'unavailable' ? '暂无封面' : '';
        status.hidden = state !== 'unavailable';
        if (state === 'loading') {
          // Cached covers should not flash a loading badge between transitions.
          statusDelay = window.setTimeout(() => {
            statusDelay = null;
            if (!destroyed) status.hidden = false;
          }, 180);
        }
      }
    }

    function loadCover(source) {
      if (!source || failedCovers.has(source)) return Promise.resolve(null);
      return new Promise(resolve => {
        // The first cover is discoverable in HTML. Decode that same element
        // instead of creating another image and restarting its request in JS.
        const existing = layers.find(layer => layer.getAttribute('src') === source);
        const image = existing || new Image();
        image.decoding = 'async';
        image.fetchPriority = 'high';
        let complete = false;
        let decoding = false;
        let timeout = null;
        const finish = result => {
          if (complete) return;
          complete = true;
          if (timeout !== null) window.clearTimeout(timeout);
          image.removeEventListener('load', loaded);
          image.removeEventListener('error', failed);
          if (cancelLoad === cancel) cancelLoad = null;
          resolve(result);
        };
        const cancel = () => finish(null);
        cancelLoad = cancel;
        const loaded = async () => {
          if (complete || decoding) return;
          decoding = true;
          try {
            if (typeof image.decode === 'function') await image.decode();
          } catch (_) {
            // Some browsers reject decode for an otherwise usable loaded image.
          }
          if (complete) return;
          if (image.naturalWidth > 0) finish(source);
          else {
            failedCovers.add(source);
            finish(null);
          }
        };
        const failed = () => {
          failedCovers.add(source);
          finish(null);
        };
        image.addEventListener('load', loaded);
        image.addEventListener('error', failed);
        // Only inspect `complete` after assigning src. Empty images are also
        // complete, but cannot be used as a visible first cover.
        timeout = window.setTimeout(() => {
          // Timeouts are transient: selecting this article again can retry.
          coverTimedOut = true;
          finish(null);
        }, 15000);
        if (!existing) image.src = source;
        if (image.complete && image.naturalWidth > 0) void loaded();
        else if (existing && image.complete) failed();
      });
    }

    function assignCover(layer, source, post) {
      if (layer.getAttribute('src') !== source) {
        // Match the same-origin WebGL fetch while allowing original external
        // covers without CORS headers to remain usable by the 2D fallback.
        try {
          if (new URL(source, window.location.href).origin === window.location.origin) layer.crossOrigin = 'anonymous';
          else layer.removeAttribute('crossorigin');
        } catch (_) { layer.removeAttribute('crossorigin'); }
        layer.src = source;
      }
      layer.alt = post.title ? `${post.title} · 文章封面` : '文章封面';
    }

    function displayInstant(source, post) {
      stopAll(mediaMotion);
      layers.forEach((layer, index) => {
        if (index === 0) assignCover(layer, source, post);
        layer.style.opacity = index === 0 ? '1' : '0';
        layer.style.transform = 'none';
      });
      if (media) media.classList.add('has-cover');
      setCoverState('ready');
    }

    async function presentCover(source, post, request) {
      if (!layers.length || destroyed || request !== sequence) return;
      if (reduced || layers.length === 1) {
        displayInstant(source, post);
        return;
      }

      stopAll(mediaMotion);
      let incoming = layers.find(layer => layer.getAttribute('src') === source);
      if (!incoming) {
        incoming = opacityOf(layers[0]) <= opacityOf(layers[1]) ? layers[0] : layers[1];
        const survivor = layers.find(layer => layer !== incoming);
        if (opacityOf(incoming) > 0.012) {
          // Two buffers may both still be visible after a fast change. Clear the
          // quieter one before replacing its pixels; never swap a visible src.
          await Promise.all([
            tween(mediaMotion, incoming, frameOf(incoming), { opacity: '0', transform: 'translateY(-3px) scale(1.008)' }, 130),
            tween(mediaMotion, survivor, frameOf(survivor), { opacity: '1', transform: 'none' }, 130),
          ]);
          if (destroyed || request !== sequence) return;
          if (reduced) {
            displayInstant(source, post);
            return;
          }
        }
        assignCover(incoming, source, post);
        incoming.style.opacity = '0';
        incoming.style.transform = 'translateY(9px) scale(1.022)';
      } else {
        assignCover(incoming, source, post);
      }

      const outgoing = layers.find(layer => layer !== incoming);
      if (media) media.classList.add('has-cover');
      setCoverState('ready');
      void tween(mediaMotion, incoming, frameOf(incoming), { opacity: '1', transform: 'none' }, 620, EASE_IMAGE);
      void tween(mediaMotion, outgoing, frameOf(outgoing), { opacity: '0', transform: 'translateY(-5px) scale(1.008)' }, 560, EASE_IMAGE);
    }

    function presentFallback() {
      stopAll(mediaMotion);
      setCoverState('unavailable');
      if (status && coverTimedOut) status.textContent = '封面载入超时 · 再次选文重试';
      if (media) media.classList.remove('has-cover');
      layers.forEach(layer => {
        void tween(mediaMotion, layer, frameOf(layer), { opacity: '0', transform: 'none' }, 320);
      });
    }

    function changeText(post, initial, direction) {
      const animate = !initial && !reduced && stage.dataset.archiveView !== 'closing' && stage.dataset.selectionRestore !== 'true';
      const previousTop = animate && title ? title.getBoundingClientRect().top : null;
      const oldCategory = category?.textContent;
      stopAll(textMotion);
      if (link) link.href = String(post.url || '#');
      if (category) category.textContent = String(post.category || '随笔');
      if (date) {
        const parts = String(post.date || '').match(/^(\d{4})[-./](\d{2})[-./](\d{2})/)
          || String(post.publishedAt || '').match(/^(\d{4})[-./](\d{2})[-./](\d{2})/);
        date.textContent = parts ? parts.slice(1).join('.') : '';
        if (parts) date.dateTime = parts.slice(1).join('-');
        else date.removeAttribute('datetime');
      }
      if (title) {
        const headline = String(post.title || '未命名文章');
        title.toggleAttribute('data-hanging', /^[【「『《]/.test(headline));
        if (words && headline.length > 9) {
          const parts = Array.from(words.segment(headline), ({ segment }) => {
            if (!/^[\u3400-\u9fff]{2,5}$/.test(segment)) return segment;
            const word = document.createElement('span');
            word.textContent = segment;
            return word;
          });
          title.replaceChildren(...parts);
        } else title.textContent = headline;
      }
      // The closing scene already fades the whole heading. Restoring its home
      // text underneath that fade must not start a second, competing entrance.
      if (!animate) {
        textElements.forEach(element => {
          element.style.opacity = '1';
          element.style.transform = 'none';
        });
        return;
      }
      // Preserve the heading's visual baseline across a one/two-line change.
      // Resolve the new geometry once, before starting any of the animations.
      textElements.forEach(element => element.style.transform = 'none');
      const offset = previousTop === null ? 0 : previousTop - title.getBoundingClientRect().top;
      const shift = Math.max(-24, Math.min(24, offset)) + direction * 9;
      textElements.forEach(element => {
        const headline = element === title;
        const unchanged = element === category && oldCategory === element.textContent;
        const from = { opacity: unchanged ? '1' : headline ? '.22' : '.48', transform: 'translateY(' + (unchanged ? offset : shift) + 'px)' };
        void tween(textMotion, element, from, { opacity: '1', transform: 'none' }, headline ? 640 : 560, 'cubic-bezier(.2,.68,.25,1)');
      });
    }

    function select(index) {
      if (destroyed || !Number.isInteger(index) || index < 0 || index >= posts.length || !posts[index] || (index === selected && !coverUnavailable)) return;
      const initial = selected === -1;
      const post = posts[index];
      const request = ++sequence;
      const previous = selected;
      selected = index;
      latestDecoded = null;
      requestFallback = null;
      coverUnavailable = false;
      coverTimedOut = false;
      if (coverRequestDelay !== null) window.clearTimeout(coverRequestDelay);
      coverRequestDelay = null;
      if (cancelLoad) cancelLoad();
      stage.dataset.selectedIndex = String(index);
      buttons[previous]?.setAttribute('aria-pressed', 'false');
      buttons[index]?.setAttribute('aria-pressed', 'true');
      position?.style.setProperty('--progress', String((index + 1) / posts.length));
      if (position) position.textContent = `${String(index + 1).padStart(2, '0')} / ${String(posts.length).padStart(2, '0')}`;
      const backwards = (index - previous + posts.length) % posts.length > posts.length / 2;
      changeText(post, initial, backwards ? -1 : 1);
      if (!layers.length) return;
      // Keep the previous cover calm while a wheel/swipe moves through articles.
      // Only the article left selected after the dwell needs an image request.
      setCoverState('pending');
      const originalCover = typeof post.cover === 'string' ? post.cover.trim() : '';
      const displayCover = typeof post.displayCover === 'string' ? post.displayCover.trim() : '';
      const preferredCover = displayCover || originalCover;
      const loadSelectedCover = async () => {
        if (destroyed || request !== sequence) return;
        setCoverState('loading');
        let source = await loadCover(preferredCover);
        if (destroyed || request !== sequence) return;
        if (!source && originalCover && preferredCover !== originalCover) {
          // A processed CDN rendition may fail independently of its original.
          // Try that original once, while keeping old selections out of the UI.
          coverTimedOut = false;
          source = await loadCover(originalCover);
          if (destroyed || request !== sequence) return;
        }
        if (!source) {
          coverUnavailable = true;
          presentFallback();
          return;
        }
        latestDecoded = { source, post, request };
        void presentCover(source, post, request);
      };
      if (initial) void loadSelectedCover();
      else {
        coverRequestDelay = window.setTimeout(() => {
          coverRequestDelay = null;
          // Only one consumer needs the image. While WebGL owns the cover,
          // don't race a hidden HTML request against its bounded download.
          if (document.getElementById('glass-scene')?.dataset.webgl === 'ready' &&
              stage.dataset.glassCover !== 'fallback' && !stage.hasAttribute('data-flat-cover')) {
            requestFallback = loadSelectedCover;
          } else void loadSelectedCover();
        }, 200);
      }
    }

    const fallback = new MutationObserver(() => {
      if (!requestFallback || (stage.dataset.glassCover !== 'fallback' && !stage.hasAttribute('data-flat-cover'))) return;
      const load = requestFallback;
      requestFallback = null;
      void load();
    });
    fallback.observe(stage, { attributes: true, attributeFilter: ['data-glass-cover', 'data-flat-cover'] });

    // These hidden buttons bridge the scene and the accessible step controls.
    listen(selector, 'click', event => {
      const button = event.target.closest('button[data-post-index]');
      if (button) select(Number(button.dataset.postIndex));
    });

    function onMotionPreference(event) {
      reduced = event.matches;
      stage.dataset.motion = reduced ? 'reduced' : 'full';
      if (!reduced) return;
      stopAll(mediaMotion);
      stopAll(textMotion);
      textElements.forEach(element => {
        element.style.opacity = '1';
        element.style.transform = 'none';
      });
      if (latestDecoded && latestDecoded.request === sequence) {
        displayInstant(latestDecoded.source, latestDecoded.post);
      } else if (coverUnavailable) {
        layers.forEach(layer => {
          layer.style.opacity = '0';
          layer.style.transform = 'none';
        });
      } else {
        const visible = layers.slice().sort((a, b) => opacityOf(b) - opacityOf(a))[0];
        const hasVisible = visible && opacityOf(visible) > 0;
        layers.forEach(layer => {
          layer.style.opacity = hasVisible && layer === visible ? '1' : '0';
          layer.style.transform = 'none';
        });
      }
    }

    listen(reducedQuery, 'change', onMotionPreference);
    stage.dataset.motion = reduced ? 'reduced' : 'full';
    layers.forEach((layer, index) => {
      layer.style.opacity = '0';
      // A parser-loaded first layer enters with the same motion as a cover
      // assigned only after JavaScript starts.
      layer.style.transform = index === 0 && layer.getAttribute('src') ? 'translateY(9px) scale(1.022)' : 'none';
      layer.setAttribute('aria-hidden', 'true');
    });

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      fallback.disconnect();
      requestFallback = null;
      ++sequence;
      if (statusDelay !== null) window.clearTimeout(statusDelay);
      if (coverRequestDelay !== null) window.clearTimeout(coverRequestDelay);
      if (cancelLoad) cancelLoad();
      stopAll(mediaMotion);
      stopAll(textMotion);
      listeners.forEach(remove => remove());
      if (disposePrevious === destroy) disposePrevious = null;
    }

    disposePrevious = destroy;
    select(Number.isInteger(startIndex) && posts[startIndex] ? startIndex : 0);
    return { select, destroy };
  };
})();
