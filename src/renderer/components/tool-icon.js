import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';

/** The same artwork and fallback are used by every tool entry surface. */
export function toolIcon(tool, { size = 18, imageClass = '' } = {}) {
  const source = tool.logoUrl || tool.entryLogoUrl;
  if (source) return h('img', { class: imageClass, src: source, alt: '', 'aria-hidden': 'true' });
  if (tool.brandMark) return h('span', { class: 'tool-brand-mark', 'aria-hidden': 'true', text: tool.brandMark,
    style: { width: `${size}px`, height: `${size}px` } });
  return icon(tool.icon, size);
}
