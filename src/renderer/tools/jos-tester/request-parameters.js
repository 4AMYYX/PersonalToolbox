import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast } from '../../core/toast.js';

const HEADER_DEFINITIONS = [
  { kind: 'token', key: 'X-JOS-Access-Token', label: 'X-JOS-Access-Token', required: true },
  { kind: 'appKey', key: 'X-JOS-App-Key', label: 'X-JOS-App-Key', required: true },
  { kind: 'timestamp', key: 'X-JOS-Timestamp', label: 'X-JOS-Timestamp', required: true },
  { kind: 'identity', key: 'X-JOS-Request-Identity', label: 'X-JOS-Request-Identity', required: true },
  { kind: 'secret', key: 'X-JOS-App-Secret', label: 'X-JOS-App-Secret', required: false, enabled: false },
  { kind: 'sign', key: 'X-JOS-Sign', label: 'X-JOS-Sign', required: true, readOnly: true },
  { kind: 'signMethod', key: 'X-JOS-Sign-Method', label: 'X-JOS-Sign-Method', required: true, readOnly: true }
];

const IDENTITIES = [
  ['vender', 'vender'],
  ['supplier', 'supplier'],
  ['userPin', 'userPin']
];

function newId(prefix) {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)}`;
}

function cloneRows(rows) {
  return rows.map((row) => ({ ...row }));
}

export function createDefaultHeaderRows({
  token = '',
  appKey = '',
  secret = '',
  identity = 'vender',
  timestamp = String(Date.now()),
  signature = '',
  savedRows = []
} = {}) {
  const definitions = new Map(HEADER_DEFINITIONS.map((definition) => [definition.kind, definition]));
  const values = { token, appKey, secret, identity, timestamp, sign: signature, signMethod: 'md5' };
  const defaults = new Map(HEADER_DEFINITIONS.map((definition) => [definition.kind, {
    id: `system-${definition.kind}`,
    kind: definition.kind,
    key: definition.key,
    value: String(values[definition.kind] ?? ''),
    enabled: definition.enabled !== false,
    required: definition.required,
    readOnly: Boolean(definition.readOnly)
  }]));

  const rows = [];
  const seen = new Set();
  for (const stored of Array.isArray(savedRows) ? savedRows : []) {
    if (!stored || typeof stored !== 'object') continue;
    const definition = definitions.get(stored.kind);
    if (definition) {
      if (seen.has(stored.kind)) continue;
      const row = defaults.get(stored.kind);
      row.enabled = row.required ? true : stored.enabled !== false;
      rows.push(row);
      seen.add(stored.kind);
      continue;
    }

    const key = String(stored.key ?? '');
    const id = String(stored.id || newId('header'));
    rows.push({
      id,
      kind: 'custom',
      key,
      value: String(stored.value ?? ''),
      enabled: stored.enabled !== false,
      required: false,
      readOnly: false
    });
  }

  for (const [kind, row] of defaults) {
    if (!seen.has(kind)) rows.push(row);
  }
  return rows;
}

function normalizeQueryRows(rows = []) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => ({
    id: String(row?.id || newId('query')),
    kind: 'custom',
    key: String(row?.key ?? ''),
    value: String(row?.value ?? ''),
    enabled: row?.enabled !== false,
    required: false,
    readOnly: false
  }));
}

function identitySelect(value) {
  return h('select', { class: 'jos-param__value jos-param__identity', 'aria-label': 'X-JOS-Request-Identity' },
    ...IDENTITIES.map(([id, label]) => h('option', { value: id, text: label }))
  );
}

export function createRequestParametersPanel({
  headers = [],
  query = [],
  headerValues = {},
  timestampMode = 'auto',
  onHeadersChange,
  onQueryChange,
  onTimestampModeChange,
  onTimestampBlur,
  onSaveAuthorization,
  onShowAuthorizationHistory
} = {}) {
  let headerRows = createDefaultHeaderRows({ ...headerValues, savedRows: headers });
  let queryRows = normalizeQueryRows(query);
  const selected = { headers: new Set(), query: new Set() };
  const valueControls = { headers: new Map(), query: new Map() };
  const ignoreControls = { headers: new Map(), query: new Map() };
  const sectionBodies = {};
  const deleteButtons = {};
  let timestampAutomatic = timestampMode !== 'manual';
  let dragging = null;

  const emit = (section) => {
    if (section === 'headers') onHeadersChange?.(cloneRows(headerRows));
    else onQueryChange?.(cloneRows(queryRows));
    syncDeleteButton(section);
  };

  const getRows = (section) => section === 'headers' ? headerRows : queryRows;
  const setRows = (section, next) => {
    if (section === 'headers') headerRows = next;
    else queryRows = next;
  };

  function syncDeleteButton(section) {
    const deletable = getRows(section).some((row) => selected[section].has(row.id) && !row.required);
    deleteButtons[section].disabled = !deletable;
  }

  function createValueControl(section, row) {
    let control;
    if (row.kind === 'identity') {
      control = identitySelect(row.value || 'vender');
    } else if (row.kind === 'timestamp') {
      const input = h('input', {
        class: 'jos-param__value jos-param__timestamp',
        type: 'text',
        inputmode: 'numeric',
        spellcheck: 'false',
        autocomplete: 'off',
        'aria-label': 'X-JOS-Timestamp',
        'data-testid': 'jos-header-timestamp',
        value: row.value
      });
      const automatic = h('input', { type: 'checkbox', class: 'jos-param__auto', checked: timestampAutomatic, 'data-testid': 'jos-timestamp-auto' });
      const autoLabel = h('label', { class: 'checkbox jos-param__auto-label' }, automatic, h('span', { text: '自动' }));
      control = h('div', { class: 'jos-param__timestamp-wrap' }, input, autoLabel);
      input.addEventListener('input', () => updateRowValue(section, row.id, input.value));
      input.addEventListener('blur', () => onTimestampBlur?.(input.value, input));
      automatic.addEventListener('change', () => {
        timestampAutomatic = automatic.checked;
        input.readOnly = automatic.checked;
        onTimestampModeChange?.(automatic.checked);
      });
      input.readOnly = timestampAutomatic;
      input.dataset.timestampValue = 'true';
      valueControls[section].set(row.id, input);
      control.dataset.autoToggle = 'true';
      return control;
    } else if (row.kind === 'sign' || row.kind === 'signMethod') {
      control = h('code', { class: 'jos-param__readonly', text: row.value || (row.kind === 'sign' ? '发送后生成' : 'md5') });
    } else {
      const isSecret = row.kind === 'secret';
      control = h('input', {
        class: 'jos-param__value',
        type: isSecret ? 'password' : 'text',
        spellcheck: 'false',
        autocomplete: 'off',
        placeholder: row.kind === 'custom' ? (section === 'headers' ? '请求头名称' : '参数名称') : '',
        'aria-label': `${row.label || row.key} 值`,
        value: row.value
      });
    }

    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.addEventListener('input', () => updateRowValue(section, row.id, control.value));
      control.addEventListener('change', () => updateRowValue(section, row.id, control.value));
    }
    valueControls[section].set(row.id, control);
    return control;
  }

  function updateRowValue(section, id, value) {
    const row = getRows(section).find((item) => item.id === id);
    if (!row) return;
    row.value = String(value ?? '');
    emit(section);
  }

  function createRow(section, row) {
    const selectRow = h('input', {
      type: 'checkbox',
      class: 'jos-param__select',
      disabled: row.required,
      checked: selected[section].has(row.id),
      'aria-label': `选择 ${row.key || '空参数名'}`
    });
    const dragHandle = h('button', {
      type: 'button',
      class: 'jos-param__drag',
      draggable: true,
      title: '拖动排序；也可用方向键移动',
      'aria-label': `移动 ${row.key || '参数'}`,
      text: '⠿'
    });
    const keyControl = row.kind === 'custom'
      ? h('input', {
          class: 'jos-param__key',
          type: 'text',
          spellcheck: 'false',
          autocomplete: 'off',
          placeholder: section === 'headers' ? '请求头名称' : '参数名称',
          'aria-label': `${section === 'headers' ? '请求头' : '请求参数'}名称`,
          value: row.key
        })
      : h('code', { class: 'jos-param__key jos-param__system-key', text: row.key });

    if (row.kind === 'custom') {
      keyControl.addEventListener('input', () => {
        row.key = keyControl.value;
        validateKeys(section);
        emit(section);
      });
      keyControl.addEventListener('blur', () => validateKeys(section, true));
    }

    const ignoreInput = h('input', {
      type: 'checkbox',
      checked: !row.enabled,
      disabled: row.required,
      class: 'jos-param__ignore',
      'aria-label': `忽略传参：${row.key || '空参数名'}`
    });
    const ignoreLabel = h('label', { class: 'checkbox jos-param__ignore-label' }, ignoreInput, h('span', { text: '忽略' }));
    ignoreInput.addEventListener('change', () => {
      row.enabled = !ignoreInput.checked;
      emit(section);
    });
    ignoreControls[section].set(row.id, ignoreInput);

    const valueControl = createValueControl(section, row);
    const tr = h(
      'tr',
      { class: ['jos-param__row', row.kind !== 'custom' ? 'is-system' : ''], draggable: 'true', 'data-row-id': row.id },
      h('td', { class: 'jos-param__select-cell' }, selectRow),
      h('td', { class: 'jos-param__drag-cell' }, dragHandle),
      h('td', { class: 'jos-param__key-cell' }, keyControl),
      h('td', { class: 'jos-param__value-cell' }, valueControl),
      h('td', { class: 'jos-param__ignore-cell' }, ignoreLabel)
    );

    selectRow.addEventListener('change', () => {
      if (selectRow.checked) selected[section].add(row.id);
      else selected[section].delete(row.id);
      tr.classList.toggle('is-selected', selectRow.checked);
      syncDeleteButton(section);
    });

    tr.addEventListener('dragstart', (event) => {
      dragging = { section, id: row.id };
      tr.classList.add('is-dragging');
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', row.id);
      }
    });
    tr.addEventListener('dragend', () => {
      dragging = null;
      tr.classList.remove('is-dragging');
      sectionBodies[section].querySelectorAll('.is-drop-target').forEach((item) => item.classList.remove('is-drop-target'));
    });
    tr.addEventListener('dragover', (event) => {
      if (!dragging || dragging.section !== section || dragging.id === row.id) return;
      event.preventDefault();
      tr.classList.add('is-drop-target');
    });
    tr.addEventListener('dragleave', () => tr.classList.remove('is-drop-target'));
    tr.addEventListener('drop', (event) => {
      if (!dragging || dragging.section !== section || dragging.id === row.id) return;
      event.preventDefault();
      moveRow(section, dragging.id, row.id);
    });
    dragHandle.addEventListener('keydown', (event) => {
      if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      moveRowBy(section, row.id, event.key === 'ArrowUp' ? -1 : 1);
    });

    return tr;
  }

  function validateKeys(section, showToast = false) {
    const rows = getRows(section);
    const seen = new Set();
    let duplicate = '';
    for (const row of rows) {
      const key = String(row.key ?? '').trim();
      if (!key) continue;
      const normalized = section === 'headers' ? key.toLowerCase() : key;
      if (seen.has(normalized)) {
        duplicate = key;
        break;
      }
      seen.add(normalized);
    }
    const message = duplicate
      ? `${section === 'headers' ? '请求头' : '请求参数'}存在重复名称：${duplicate}`
      : '';
    if (showToast && message) toast(message, { tone: 'error' });
    const table = sectionBodies[section]?.closest('table');
    table?.querySelectorAll('.jos-param__key[aria-invalid="true"]').forEach((input) => input.removeAttribute('aria-invalid'));
    if (duplicate) {
      const normalized = section === 'headers' ? duplicate.toLowerCase() : duplicate;
      const duplicateRows = rows.filter((row) => (section === 'headers' ? row.key.trim().toLowerCase() : row.key.trim()) === normalized);
      for (const row of duplicateRows) {
        const input = table?.querySelector(`[data-row-id="${CSS.escape(row.id)}"] .jos-param__key`);
        input?.setAttribute('aria-invalid', 'true');
      }
    }
    return !duplicate;
  }

  function moveRow(section, sourceId, targetId) {
    const rows = getRows(section);
    const from = rows.findIndex((row) => row.id === sourceId);
    const to = rows.findIndex((row) => row.id === targetId);
    if (from < 0 || to < 0 || from === to) return;
    const [row] = rows.splice(from, 1);
    rows.splice(to, 0, row);
    renderRows(section);
    emit(section);
  }

  function moveRowBy(section, id, direction) {
    const rows = getRows(section);
    const index = rows.findIndex((row) => row.id === id);
    const next = rows[index + direction];
    if (!next) return;
    moveRow(section, id, next.id);
    sectionBodies[section].querySelector(`[data-row-id="${CSS.escape(id)}"] .jos-param__drag`)?.focus();
  }

  function renderRows(section) {
    const body = sectionBodies[section];
    valueControls[section].clear();
    ignoreControls[section].clear();
    body.replaceChildren(...getRows(section).map((row) => createRow(section, row)));
    syncDeleteButton(section);
  }

  function createSection(section, title, description) {
    const rows = getRows(section);
    const body = h('tbody');
    sectionBodies[section] = body;
    const addButton = h('button', {
      type: 'button',
      class: 'btn btn--sm btn--ghost',
      'data-testid': `jos-${section}-add`,
      onclick: () => {
        const row = { id: newId(section === 'headers' ? 'header' : 'query'), kind: 'custom', key: '', value: '', enabled: true, required: false, readOnly: false };
        setRows(section, [...getRows(section), row]);
        renderRows(section);
        emit(section);
        sectionBodies[section].querySelector(`[data-row-id="${CSS.escape(row.id)}"] .jos-param__key`)?.focus();
      }
    }, icon('plus', 13), h('span', { text: '新增参数' }));
    const removeButton = h('button', {
      type: 'button',
      class: 'btn btn--sm btn--ghost',
      disabled: true,
      'data-testid': `jos-${section}-remove`,
      onclick: () => {
        const selectedRows = getRows(section).filter((row) => selected[section].has(row.id));
        if (selectedRows.some((row) => row.required)) {
          toast('系统请求头不能删除', { tone: 'warning' });
          return;
        }
        const ids = new Set(selectedRows.map((row) => row.id));
        setRows(section, getRows(section).filter((row) => !ids.has(row.id)));
        selected[section].clear();
        renderRows(section);
        emit(section);
      }
    }, icon('trash', 13), h('span', { text: '删除选中行' }));
    deleteButtons[section] = removeButton;

    const sectionNode = h(
      'section',
      { class: `jos-params-section jos-params-section--${section}`, 'data-testid': `jos-${section}-section` },
      h(
        'div',
        { class: 'jos-params-section__head' },
        h('div', {}, h('h2', { class: 'section-heading', text: title }), h('p', { class: 'jos-params-section__description', text: description })),
        h('div', { class: 'jos-params-section__actions' }, addButton, removeButton)
      ),
      h(
        'div',
        { class: 'jos-params-table-wrap' },
        h(
          'table',
          { class: 'jos-params-table' },
          h('thead', {}, h('tr', {},
            h('th', { class: 'jos-param__select-cell', 'aria-label': '选择行' }),
            h('th', { class: 'jos-param__drag-cell', 'aria-label': '排序' }),
            h('th', { class: 'jos-param__key-cell', text: '参数名' }),
            h('th', { class: 'jos-param__value-cell', text: '参数值' }),
            h('th', { class: 'jos-param__ignore-cell', text: '忽略传参' })
          )),
          body
        )
      )
    );
    renderRows(section);
    return sectionNode;
  }

  const headersSection = createSection('headers', '请求头', '系统凭证用于签名；App-Secret 默认忽略发送。标准 Accept 与 Content-Type 自动生成。');
  const querySection = createSection('query', '请求参数', '这些参数会拼接到 URL，并按京东规则参与签名。');
  const saveButton = h('button', {
    type: 'button',
    class: 'btn btn--primary',
    'data-testid': 'jos-save-auth',
    onclick: () => onSaveAuthorization?.()
  }, icon('save', 14), h('span', { text: '保存当前授权参数' }));
  const historyButton = h('button', {
    type: 'button',
    class: 'btn',
    'data-testid': 'jos-show-auth-history',
    onclick: () => onShowAuthorizationHistory?.()
  }, icon('history', 14), h('span', { text: '显示历史授权参数' }));
  const footer = h('div', { class: 'jos-auth-actions' }, saveButton, historyButton);
  const root = h('div', { class: 'jos-parameters' }, headersSection, querySection, footer);

  function setSystemValue(kind, value) {
    const row = headerRows.find((item) => item.kind === kind);
    if (!row) return;
    row.value = String(value ?? '');
    const control = valueControls.headers.get(row.id);
    if (!control) return;
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) control.value = row.value;
    else control.textContent = row.value || (kind === 'sign' ? '发送后生成' : 'md5');
  }

  function setTimestampMode(automatic) {
    timestampAutomatic = Boolean(automatic);
    const input = valueControls.headers.get('system-timestamp');
    const toggle = input?.closest('.jos-param__timestamp-wrap')?.querySelector('.jos-param__auto');
    if (toggle) toggle.checked = timestampAutomatic;
    if (input) input.readOnly = timestampAutomatic;
  }

  function setQueryRows(rows) {
    selected.query.clear();
    queryRows = normalizeQueryRows(rows);
    renderRows('query');
  }

  function replaceCredentials({ token, appKey, secret, identity }) {
    for (const [kind, value] of Object.entries({ token, appKey, secret, identity })) {
      if (value !== undefined) setSystemValue(kind, value);
    }
    emit('headers');
  }

  function focusSystem(kind) {
    const row = headerRows.find((item) => item.kind === kind);
    const control = row ? valueControls.headers.get(row.id) : null;
    control?.focus();
  }

  return {
    node: root,
    getHeaderRows: () => cloneRows(headerRows),
    getQueryRows: () => cloneRows(queryRows),
    setSystemValue,
    setTimestampMode,
    setQueryRows,
    replaceCredentials,
    focusSystem,
    validateKeys,
    destroy() { root.remove(); }
  };
}
