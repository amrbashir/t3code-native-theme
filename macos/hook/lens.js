'use strict';

/**
 * Real-time refraction for the theme's glass surfaces. Runs in the page.
 *
 * Each surface gets an SVG filter built around a displacement map shaped like a convex glass edge.
 * The theme uses it as a `backdrop-filter` through `--glass-lens`, so the browser bends whatever is
 * behind the surface as it moves. The theme blurs the backdrop first, evenly up to the rim, so the
 * lens bends soft shapes instead of readable text, as in the native material.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Glass surfaces. Keep the selectors in step with the liquid glass recipe in src/theme.css.
 *
 *   bezel   depth of the curved edge, in px
 *   power   how far the edge bends the backdrop, in px
 *   radius  corner radius; read from the element when omitted
 *   extend  how far the glass reaches past the element, [x, y]; negative values shrink it
 *   size    fixed glass size, [width, height], instead of the element's own
 */
const TOOLBAR_GLASS = { radius: 18, bezel: 12, power: 14 };
const SURFACES = [
  { selector: '[data-slot="sidebar-trigger"]', ...TOOLBAR_GLASS, size: [36, 36] },
  { selector: '[data-panel-layout-controls]', ...TOOLBAR_GLASS, extend: [4, -8] },
  {
    selector: 'div:has(> [data-slot="button"][aria-label="Go back"])',
    ...TOOLBAR_GLASS,
    extend: [0, 4],
  },
  { selector: '[data-scroll-to-end]', bezel: 10, power: 12 },
  {
    selector: [
      '[data-slot="composer-host"]:not(:has([data-chat-composer-main-surface]))',
      '[data-chat-composer-main-surface]',
    ].join(),
    bezel: 20,
    power: 30,
  },
  {
    selector: [
      '[data-context-menu]',
      '[data-slot="menu-popup"]',
      '[data-slot="menu-sub-content"]',
      '[data-slot="select-popup"]',
      '[data-slot="combobox-popup"]',
      '[data-slot="autocomplete-popup"]',
    ].join(),
    bezel: 14,
    power: 20,
  },
  {
    selector: [
      '[data-slot="popover-popup"]',
      '[data-thread-details-card]',
      '[data-slot="toast-popup"]',
      '[data-slot="alert-dialog-popup"]',
      '[data-slot="command-dialog-popup"]',
    ].join(),
    bezel: 20,
    power: 28,
  },
];

const DEFAULT_RADIUS = 12;
const MIN_SIZE = 8;
const MAX_WIDTH = 1600;
const MAX_HEIGHT = 1200;

// Filters are cached by size. Past the limit, the least recently used ones off screen are dropped.
const CACHE_LIMIT = 60;
const CACHE_TARGET = 40;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// ---------- optics ----------

const REFRACTIVE_INDEX = 1.5;
const GLASS_THICKNESS = 0.35; // flat glass under the bezel, relative to the bezel's height
const OUTER_RIM = 0.06; // bends the most; any closer to the edge the glass is too steep to matter

/**
 * How far the glass shifts light at `depth` into the bezel (0 = rim, 1 = where it turns flat), by
 * Snell's law. The edge is a quarter circle, so the angle light arrives at has sine `1 - depth`.
 */
function shiftAt(depth) {
  const sine = 1 - clamp(depth, OUTER_RIM, 1);
  const height = Math.sqrt(1 - sine ** 2);
  return (height + GLASS_THICKNESS) * Math.tan(Math.asin(sine) - Math.asin(sine / REFRACTIVE_INDEX));
}

const LARGEST_SHIFT = shiftAt(0);

/** Distance from a point to the edge of a centered rounded rectangle, and the outward direction. */
function roundedRectEdge(x, y, width, height, radius) {
  // position relative to the center of the nearest corner's circle
  const cornerX = Math.abs(x) - (width / 2 - radius);
  const cornerY = Math.abs(y) - (height / 2 - radius);
  const outsideX = Math.max(cornerX, 0);
  const outsideY = Math.max(cornerY, 0);
  const cornerDistance = Math.hypot(outsideX, outsideY);
  const distance = radius - cornerDistance - Math.min(Math.max(cornerX, cornerY), 0);

  if (cornerDistance > 0) {
    return {
      distance,
      normalX: (outsideX / cornerDistance) * Math.sign(x),
      normalY: (outsideY / cornerDistance) * Math.sign(y),
    };
  }
  return cornerX > cornerY
    ? { distance, normalX: Math.sign(x), normalY: 0 }
    : { distance, normalX: 0, normalY: Math.sign(y) };
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Displacement map. Red and green hold the x and y bend. */
function drawMap(width, height, radius, bezel) {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  const image = context.createImageData(width, height);

  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const x = column + 0.5 - width / 2;
      const y = row + 0.5 - height / 2;
      const { distance, normalX, normalY } = roundedRectEdge(x, y, width, height, radius);
      const bend = shiftAt(distance / bezel) / LARGEST_SHIFT;
      const pixel = [127.5 - normalX * bend * 127.5, 127.5 - normalY * bend * 127.5, 0, 255];
      image.data.set(pixel, 4 * (row * width + column)); // rounds to whole levels
    }
  }

  context.putImageData(image, 0, 0);
  return canvas;
}

const smallMaps = new Map(); // "radius,bezel" -> smallest map with those corners

/**
 * Same map, stretched from a small one: only the corners are unique, the edges and the middle
 * repeat a single row or column. Glass too small to stretch is drawn directly.
 */
function stretchMap(width, height, radius, bezel) {
  const corner = Math.ceil(Math.max(radius, bezel));
  const smallSize = 2 * corner + 1;
  if (width < smallSize || height < smallSize) return drawMap(width, height, radius, bezel);

  const key = `${radius},${bezel}`;
  if (!smallMaps.has(key)) smallMaps.set(key, drawMap(smallSize, smallSize, radius, bezel));
  const smallMap = smallMaps.get(key);

  // [source start, source length, target start, target length]
  const slices = length => [
    [0, corner, 0, corner],
    [corner, 1, corner, length - 2 * corner],
    [corner + 1, corner, length - corner, corner],
  ];
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = false;
  for (const [sy, sHeight, y, h] of slices(height)) {
    for (const [sx, sWidth, x, w] of slices(width)) {
      context.drawImage(smallMap, sx, sy, sWidth, sHeight, x, y, w, h);
    }
  }
  return canvas;
}

// ---------- SVG filter ----------

function svgElement(name, attributes, ...children) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  element.append(...children);
  return element;
}

function createFilter(id, { width, height, radius, bezel, power }) {
  const box = { x: 0, y: 0, width, height };
  const map = stretchMap(width, height, radius, Math.min(bezel, width / 2, height / 2)).toDataURL();

  return svgElement(
    'filter',
    {
      id,
      ...box,
      filterUnits: 'userSpaceOnUse',
      primitiveUnits: 'userSpaceOnUse',
      'color-interpolation-filters': 'sRGB',
    },
    svgElement('feImage', { href: map, ...box, preserveAspectRatio: 'none', result: 'map' }),
    svgElement('feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'map',
      scale: power * 2,
      xChannelSelector: 'R',
      yChannelSelector: 'G',
    }),
  );
}

// ---------- page ----------

/** Size and shape of the glass for an element, or null when there is nothing sensible to draw. */
function measureGlass(element, surface) {
  const [extendX, extendY] = surface.extend ?? [0, 0];
  const [width, height] = surface.size ?? [
    Math.round(element.offsetWidth + 2 * extendX),
    Math.round(element.offsetHeight + 2 * extendY),
  ];
  if (width < MIN_SIZE || height < MIN_SIZE || width > MAX_WIDTH || height > MAX_HEIGHT)
    return null;

  const cornerRadius =
    surface.radius ?? (parseFloat(getComputedStyle(element).borderTopLeftRadius) || DEFAULT_RADIUS);
  const { bezel, power } = surface;
  return {
    width,
    height,
    radius: Math.min(cornerRadius, width / 2, height / 2),
    bezel,
    power,
  };
}

/** Starts the lens. Running it again replaces the previous one. */
module.exports = function installLens() {
  window.__t3Lens?.dispose();

  const svg = svgElement('svg', { id: 't3-lens', width: 0, height: 0, 'aria-hidden': 'true' });
  svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
  document.body.append(svg);

  const active = new Map(); // element -> { surface, filterId }
  const cache = new Map(); // glass shape -> <filter>, least recently used first
  let filterCount = 0;

  function trimCache() {
    if (cache.size <= CACHE_LIMIT) return;
    const onScreen = new Set([...active.values()].map(entry => entry.filterId));
    for (const [key, filter] of cache) {
      if (onScreen.has(filter.id)) continue;
      filter.remove();
      cache.delete(key);
      if (cache.size <= CACHE_TARGET) return;
    }
  }

  function filterFor(glass) {
    const key = Object.values(glass).join();
    let filter = cache.get(key);
    if (filter) {
      cache.delete(key); // re-added below as the most recently used
    } else {
      filter = createFilter(`t3-lens-${++filterCount}`, glass);
      svg.append(filter);
    }
    cache.set(key, filter);
    return filter.id;
  }

  function update(element) {
    const entry = active.get(element);
    const glass = entry && measureGlass(element, entry.surface);
    if (!glass) return;

    const filterId = filterFor(glass);
    if (filterId === entry.filterId) return;
    entry.filterId = filterId;
    element.style.setProperty('--glass-lens', `url(#${filterId})`);
    trimCache();
  }

  const resizeObserver = new ResizeObserver(changes => {
    for (const { target } of changes) update(target);
  });

  function scan() {
    for (const element of active.keys()) {
      if (element.isConnected) continue;
      resizeObserver.unobserve(element);
      active.delete(element);
    }
    for (const surface of SURFACES) {
      for (const element of document.querySelectorAll(surface.selector)) {
        if (active.has(element)) continue;
        active.set(element, { surface, filterId: null });
        resizeObserver.observe(element);
        update(element);
      }
    }
  }

  // The page changes constantly while an agent is writing; scan at most once per frame.
  let queuedScan = null;
  const mutationObserver = new MutationObserver(() => {
    if (queuedScan !== null) return;
    queuedScan = requestAnimationFrame(() => {
      queuedScan = null;
      scan();
    });
  });

  mutationObserver.observe(document.body, { childList: true, subtree: true });
  scan();

  window.__t3Lens = {
    active,
    cache,
    dispose() {
      mutationObserver.disconnect();
      cancelAnimationFrame(queuedScan);
      resizeObserver.disconnect();
      for (const element of active.keys()) element.style.removeProperty('--glass-lens');
      svg.remove();
    },
  };
};
