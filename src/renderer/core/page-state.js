// Detaching an editor can reset its scroll position in Chromium. Keep the
// original nodes, and restore scroll and selection after reattaching them.
export function capturePageState(root) {
  const controls = [...root.querySelectorAll('input, textarea')].map((node) => ({
    node, start: node.selectionStart, end: node.selectionEnd, direction: node.selectionDirection
  }));
  const scrolls = [root, ...root.querySelectorAll('*')]
    .filter((node) => node.scrollTop || node.scrollLeft)
    .map((node) => ({ node, top: node.scrollTop, left: node.scrollLeft }));
  return { controls, scrolls, focus: root.contains(document.activeElement) ? document.activeElement : null };
}

export function restorePageState(state) {
  if (!state) return;
  for (const { node, start, end, direction } of state.controls) {
    if (start !== null) node.setSelectionRange(start, end, direction);
  }
  state.focus?.focus({ preventScroll: true });
  for (const { node, top, left } of state.scrolls) {
    node.scrollTop = top;
    node.scrollLeft = left;
  }
}
