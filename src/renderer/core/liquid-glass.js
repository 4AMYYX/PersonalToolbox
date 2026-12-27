import { createGlassMap } from './liquid-glass-map.js';

const SURFACES = '.sidebar,.topbar,.hero,.card,.panel,.jos-address-card,.jos-params-section,.jos-content-type-section,.jos-auth-actions,.modal-card,.history-card,.authorization-history-card,.palette,.drawer';
const CONTROLS = '.btn:not(.btn--ghost),.request-tab-group,.json-report-group,.sidebar-search,.tabs';
const SELECTOR = `${SURFACES},${CONTROLS}`;
const NS = 'http://www.w3.org/2000/svg';

/** Static, size-aware SVG backdrop refraction. No animation loop, DOM screenshots,
 * remote resources, copied editors, or reads of request/credential values. */
export function initLiquidGlass() {
  const svg = document.createElementNS(NS, 'svg');
  svg.classList.add('liquid-glass-definitions');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  const defs = document.createElementNS(NS, 'defs');
  svg.append(defs);
  document.body.append(svg);
  const maps = new Map();
  const targets = new Map();
  const pending = new Set();
  const preference = matchMedia('(prefers-reduced-transparency: reduce)');
  let frame = 0;
  let nextId = 0;
  let generated = 0;

  function release(entry) {
    if (entry.map) { entry.map.users--; entry.map = null; }
  }

  function trim() {
    const unused = [...maps.entries()].filter(([, entry]) => !entry.users);
    for (const [key, entry] of unused.slice(0, Math.max(0, unused.length - 24))) {
      entry.filter.remove();
      maps.delete(key);
    }
  }

  function update(node) {
    const entry = targets.get(node);
    if (!entry || !node.isConnected) return;
    if (preference.matches) {
      release(entry);
      node.style.removeProperty('--liquid-filter');
      node.removeAttribute('data-liquid-glass');
      return;
    }
    // Round to CSS pixels: zoom and fractional layouts must not rebuild maps forever.
    const width = Math.round(node.offsetWidth);
    const height = Math.round(node.offsetHeight);
    if (!width || !height) return;
    const control = node.matches(CONTROLS);
    const radius = Math.min(parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0, width / 2, height / 2);
    const key = `${width}:${height}:${radius}:${control}`;
    if (entry.map?.key === key) return;
    release(entry);
    let map = maps.get(key);
    if (!map) {
      const texture = createGlassMap(width, height, radius, control);
      const canvas = document.createElement('canvas');
      canvas.width = texture.width;
      canvas.height = texture.height;
      canvas.getContext('2d').putImageData(new ImageData(texture.data, texture.width, texture.height), 0, 0);
      const filter = document.createElementNS(NS, 'filter');
      const id = `liquid-edge-${++nextId}`;
      filter.setAttribute('id', id);
      filter.setAttribute('filterUnits', 'userSpaceOnUse');
      filter.setAttribute('primitiveUnits', 'userSpaceOnUse');
      filter.setAttribute('x', '0'); filter.setAttribute('y', '0');
      filter.setAttribute('width', String(width)); filter.setAttribute('height', String(height));
      filter.setAttribute('color-interpolation-filters', 'sRGB');
      const image = document.createElementNS(NS, 'feImage');
      image.setAttribute('href', canvas.toDataURL('image/png'));
      image.setAttribute('preserveAspectRatio', 'none');
      image.setAttribute('width', String(width)); image.setAttribute('height', String(height));
      image.setAttribute('result', 'bevel');
      const displacement = document.createElementNS(NS, 'feDisplacementMap');
      displacement.setAttribute('in', 'SourceGraphic');
      displacement.setAttribute('in2', 'bevel');
      displacement.setAttribute('scale', String(texture.scale));
      displacement.setAttribute('xChannelSelector', 'R');
      displacement.setAttribute('yChannelSelector', 'G');
      filter.append(image, displacement);
      defs.append(filter);
      map = { key, id, filter, users: 0 };
      maps.set(key, map);
      generated++;
    }
    map.users++;
    entry.map = map;
    node.dataset.liquidGlass = control ? 'control' : 'surface';
    node.style.setProperty('--liquid-filter', `url("#${map.id}")`);
    trim();
  }

  const resize = new ResizeObserver((entries) => {
    for (const { target } of entries) update(target);
  });
  function scan(root) {
    if (!(root instanceof HTMLElement)) return;
    const nodes = [...root.querySelectorAll(SELECTOR)];
    if (root.matches(SELECTOR)) nodes.unshift(root);
    for (const node of nodes) {
      if (!node.isConnected || targets.has(node)) continue;
      targets.set(node, { map: null });
      resize.observe(node);
      update(node);
    }
  }
  function flush() {
    frame = 0;
    for (const [node, entry] of targets) {
      if (node.isConnected) continue;
      release(entry);
      resize.unobserve(node);
      node.style.removeProperty('--liquid-filter');
      node.removeAttribute('data-liquid-glass');
      targets.delete(node);
    }
    for (const node of pending) scan(node);
    pending.clear();
    trim();
  }
  const observer = new MutationObserver((records) => {
    let changed = false;
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof HTMLElement) { pending.add(node); changed = true; }
      }
      if ([...record.removedNodes].some((node) => node instanceof HTMLElement)) changed = true;
    }
    if (changed && !frame) frame = requestAnimationFrame(flush);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  const onPreference = () => {
    document.documentElement.dataset.glassEffects = preference.matches ? 'reduced' : 'full';
    for (const node of targets.keys()) update(node);
    trim();
  };
  preference.addEventListener('change', onPreference);
  scan(document.body);
  onPreference();

  return {
    diagnostics: () => ({ targets: targets.size, filters: maps.size, unused: [...maps.values()].filter((map) => !map.users).length, generated }),
    destroy() {
      observer.disconnect(); resize.disconnect(); cancelAnimationFrame(frame);
      preference.removeEventListener('change', onPreference);
      for (const [node, entry] of targets) {
        release(entry); node.style.removeProperty('--liquid-filter'); node.removeAttribute('data-liquid-glass');
      }
      targets.clear(); maps.clear(); pending.clear(); svg.remove();
    }
  };
}
