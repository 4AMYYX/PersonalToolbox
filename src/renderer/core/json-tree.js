import { h } from './dom.js';

export function describeJsonValue(value) {
  if (Array.isArray(value)) {
    return {
      kind: 'array',
      open: '[',
      close: ']',
      count: value.length,
      summary: `Array · ${value.length} 项`,
      collapsible: value.length > 0
    };
  }

  if (value !== null && typeof value === 'object') {
    const count = Object.keys(value).length;
    return {
      kind: 'object',
      open: '{',
      close: '}',
      count,
      summary: `Object · ${count} 项`,
      collapsible: count > 0
    };
  }

  const kind = value === null ? 'null' : typeof value;
  return {
    kind,
    text: JSON.stringify(value) ?? String(value),
    collapsible: false
  };
}

export function getJsonEntries(value, start = 0, end = Infinity) {
  if (Array.isArray(value)) {
    const stop = Math.min(value.length, end);
    const entries = [];
    for (let index = Math.max(0, start); index < stop; index += 1) {
      entries.push({ index, key: null, value: value[index] });
    }
    return entries;
  }

  if (value === null || typeof value !== 'object') return [];
  return Object.keys(value)
    .slice(Math.max(0, start), end)
    .map((key, offset) => ({ index: Math.max(0, start) + offset, key, value: value[key] }));
}

export function createJsonFoldController(value, depth) {
  const descriptor = describeJsonValue(value);
  let expanded = descriptor.collapsible;

  return {
    get expanded() {
      return expanded;
    },
    get collapsible() {
      return descriptor.collapsible;
    },
    toggle() {
      if (!descriptor.collapsible) return expanded;
      expanded = !expanded;
      return expanded;
    }
  };
}

function appendKey(line, key, value, path) {
  if (key === null || key === undefined) return;
  const keyNode = h('span', { class: 'json-tree__key j-key', text: JSON.stringify(key) });
  keyNode.jsonValue = value;
  keyNode.jsonPath = path;
  line.append(keyNode, h('span', { class: 'json-tree__colon', text: ': ' }));
}

function appendComma(line, comma) {
  if (comma) line.appendChild(h('span', { class: 'json-tree__comma', text: ',' }));
}

function fieldContext(line, value, path) {
  line.dataset.jsonPath = path;
  line.jsonValue = value;
  line.jsonPath = path;
  return line;
}

/** Render expanded containers iteratively so deeply nested JSON does not overflow the JS call stack. */
export function renderJsonTree(value) {
  const root = h('div', { class: 'json-tree', role: 'tree', 'aria-label': '格式化 JSON' });
  const expandedContainers = [];
  const first = createValueNode(value, null, './', 0, false, expandedContainers);
  root.appendChild(first);
  populateExpanded(expandedContainers);
  return root;
}

function createValueNode(value, key, path, depth, comma, expandedContainers) {
  const descriptor = describeJsonValue(value);
  if (descriptor.kind !== 'array' && descriptor.kind !== 'object') {
    const line = fieldContext(h('div', { class: `json-tree__line json-tree__line--value json-tree__value--${descriptor.kind}`, role: 'treeitem' }), value, path);
    if (depth > 0) line.appendChild(h('span', { class: 'json-tree__toggle-spacer', 'aria-hidden': 'true' }));
    appendKey(line, key, value, path);
    line.appendChild(h('span', { class: 'json-tree__primitive', text: descriptor.text }));
    appendComma(line, comma);
    return line;
  }

  if (!descriptor.collapsible) {
    const line = fieldContext(h('div', { class: `json-tree__line json-tree__line--container json-tree__line--empty`, role: 'treeitem' }), value, path);
    if (depth > 0) line.appendChild(h('span', { class: 'json-tree__toggle-spacer', 'aria-hidden': 'true' }));
    appendKey(line, key, value, path);
    line.append(h('span', { class: 'json-tree__bracket', text: descriptor.open }), h('span', { class: 'json-tree__bracket', text: descriptor.close }));
    appendComma(line, comma);
    return line;
  }

  const controller = createJsonFoldController(value, depth);
  const node = h('div', {
    class: `json-tree__node json-tree__node--${descriptor.kind}`,
    dataset: { jsonKind: descriptor.kind, jsonDepth: String(depth), jsonCount: String(descriptor.count) },
    role: 'treeitem',
    'aria-expanded': String(controller.expanded)
  });
  const head = fieldContext(h('div', { class: 'json-tree__line json-tree__line--container' }), value, path);
  const toggle = h(
    'button',
    {
      class: 'json-tree__toggle',
      type: 'button',
      'aria-expanded': String(controller.expanded),
      'aria-label': controller.expanded ? '折叠节点' : '展开节点',
      title: controller.expanded ? '折叠节点' : '展开节点',
      text: controller.expanded ? '−' : '+'
    }
  );
  appendKey(head, key, value, path);
  head.prepend(toggle);

  const open = h('span', { class: 'json-tree__bracket', text: descriptor.open });
  const summary = h('span', { class: 'json-tree__summary', text: descriptor.summary, hidden: controller.expanded });
  const inlineClose = h('span', { class: 'json-tree__bracket', text: descriptor.close, hidden: controller.expanded });
  appendComma(inlineClose, comma);
  head.append(open, summary, inlineClose);

  const children = h('div', { class: 'json-tree__children', hidden: !controller.expanded, role: 'group' });
  const closing = h('div', { class: 'json-tree__line json-tree__line--closing', hidden: !controller.expanded });
  closing.appendChild(h('span', { class: 'json-tree__bracket', text: descriptor.close }));
  appendComma(closing, comma);
  node.append(head, children, closing);

  const context = { value, path, depth, children, controller, initialized: false };
  const syncExpanded = (expanded) => {
    node.setAttribute('aria-expanded', String(expanded));
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.setAttribute('aria-label', expanded ? '折叠节点' : '展开节点');
    toggle.title = expanded ? '折叠节点' : '展开节点';
    toggle.textContent = expanded ? '−' : '+';
    children.hidden = !expanded;
    closing.hidden = !expanded;
    summary.hidden = expanded;
    inlineClose.hidden = expanded;
  };

  toggle.addEventListener('click', () => {
    const expanded = controller.toggle();
    if (expanded && !context.initialized) populateExpanded([context]);
    syncExpanded(expanded);
  });

  if (controller.expanded) expandedContainers.push(context);
  return node;
}

function populateExpanded(pending) {
  while (pending.length) {
    const context = pending.pop();
    if (context.initialized) continue;
    context.initialized = true;

    const entries = getJsonEntries(context.value);
    entries.forEach((entry) => {
      const descriptor = describeJsonValue(context.value);
      const line = createValueNode(
        entry.value,
        entry.key,
        Array.isArray(context.value)
          ? `${context.path}[${entry.index}]`
          : `${context.path === './' ? context.path : `${context.path}/`}${String(entry.key).replace(/~/g, '~0').replace(/\//g, '~1')}`,
        context.depth + 1,
        entry.index < descriptor.count - 1,
        pending
      );
      context.children.appendChild(line);
    });
  }
}
