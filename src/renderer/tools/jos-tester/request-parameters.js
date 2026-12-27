import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast } from '../../core/toast.js';

const TIMESTAMP_TYPES = new Set(['standardTimestamp', 'timestamp13', 'timestamp10']);
const CONTENT_TYPES = [
  { value: '', label: '' },
  { value: 'application/json', label: 'application/json' },
  { value: 'application/x-www-form-urlencoded', label: 'application/x-www-form-urlencoded' },
  { value: 'text/plain', label: 'text/plain' },
  { value: 'multipart/form-data', label: 'multipart/form-data', disabled: true }
];

function newId(prefix) {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)}`;
}

function cloneRows(rows) {
  return (Array.isArray(rows) ? rows : []).map((row) => ({ ...row, options: Array.isArray(row.options) ? row.options.map((option) => ({ ...option })) : [] }));
}

function isTimestampRow(row) {
  return TIMESTAMP_TYPES.has(row?.controlType);
}

function timestampNow(type) {
  const now = Date.now();
  if (type === 'timestamp13') return String(now);
  if (type === 'timestamp10') return String(Math.floor(now / 1000));
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(now);
  const fields = Object.fromEntries(parts.map(({ type: part, value }) => [part, value]));
  return `${fields.year}-${fields.month}-${fields.day} ${fields.hour}:${fields.minute}:${fields.second}`;
}

function normalizeConfiguredHeader(configured, values = {}, savedRows = []) {
  const systemDefinitions = configured.filter((row) => row.fieldId !== undefined);
  const configuredCustomDefinitions = configured.filter((row) => row.fieldId === undefined);
  const savedByField = new Map();
  const savedByKey = new Map();
  for (const saved of savedRows) {
    if (saved?.fieldId || (saved?.kind && saved.kind !== 'custom')) savedByField.set(saved.fieldId || saved.kind, saved);
    if (saved?.key) savedByKey.set(String(saved.key).toLowerCase(), saved);
  }

  const systems = systemDefinitions.map((definition) => {
    const old = savedByField.get(definition.fieldId) || savedByKey.get(String(definition.key).toLowerCase());
    const kind = definition.fieldId;
    const value = Object.hasOwn(values, kind) ? values[kind] : old?.value ?? definition.defaultValue;
    const automatic = isTimestampRow(definition)
      ? old?.automatic ?? old?.autoEnabled ?? definition.autoByDefault === true
      : false;
    return {
      ...definition,
      id: `system-${definition.fieldId}`,
      kind,
      value: String(value ?? ''),
      enabled: kind === 'secret'
        ? old ? old.enabled !== false : definition.ignoreByDefault !== true
        : true,
      automatic,
      label: definition.key,
      required: definition.required === true,
      deletable: false
    };
  });

  const configuredCustomKeys = new Set(configuredCustomDefinitions.map((row) => String(row.key).toLowerCase()));
  const configuredCustom = configuredCustomDefinitions.map((definition) => {
    const old = savedByKey.get(String(definition.key).toLowerCase());
    return {
      ...definition,
      id: String(old?.id || `header-config-${String(definition.key).toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`),
      kind: 'custom',
      fieldId: null,
      key: String(definition.key ?? ''),
      value: String(old?.value ?? definition.defaultValue ?? ''),
      enabled: old ? old.enabled !== false : definition.ignoreByDefault !== true,
      required: definition.required === true,
      deletable: definition.deletable === true,
      automatic: false,
      signable: definition.signable === true
    };
  });
  const runtimeCustom = savedRows
    .filter((row) => row?.kind === 'custom' && !configuredCustomKeys.has(String(row.key ?? '').toLowerCase()))
    .map((row) => ({
      id: String(row.id || newId('header')),
      kind: 'custom',
      fieldId: null,
      key: String(row.key ?? ''),
      value: String(row.value ?? ''),
      enabled: row.enabled !== false,
      required: false,
      deletable: true,
      editable: true,
      visible: true,
      controlType: 'input',
      defaultValue: '',
      options: [],
      automatic: false,
      signable: false,
      isSignatureField: false,
      order: Number(row.order) || 0
    }));

  return [...systems, ...configuredCustom, ...runtimeCustom];
}

export function createDefaultHeaderRows({
  token = '', appKey = '', secret = '', identity = 'vender', timestamp = String(Date.now()),
  signature = '', savedRows = [], config, apiId = '', parameterConfig
} = {}) {
  if (!parameterConfig?.resolve) throw new Error('缺少平台参数配置适配器');
  const resolved = parameterConfig.resolve(config ?? parameterConfig.default, apiId);
  return normalizeConfiguredHeader(resolved.headerConfig, {
    token, appKey, secret, identity, timestamp, sign: signature
  }, cloneRows(savedRows));
}

function normalizeQueryRows(configured = []) {
  return configured.map((definition) => ({
    ...definition,
    id: newId('query'),
    kind: 'custom',
    value: String(definition.defaultValue ?? ''),
    enabled: definition.ignoreByDefault !== true,
    required: definition.required === true,
    deletable: definition.deletable !== false,
    editable: definition.editable !== false,
    visible: definition.visible !== false,
    automatic: false,
    options: Array.isArray(definition.options) ? definition.options.map((option) => ({ ...option })) : []
  }));
}

function createBlankQueryPlaceholder() {
  return {
    id: newId('query-placeholder'),
    kind: 'custom',
    fieldId: null,
    key: '',
    value: '',
    enabled: false,
    required: false,
    deletable: false,
    editable: true,
    visible: true,
    controlType: 'input',
    defaultValue: '',
    options: [],
    automatic: false,
    signable: true,
    isSignatureField: false,
    isPlaceholder: true,
    order: 0
  };
}

function ensureQueryRows(rows) {
  return rows.length ? rows : [createBlankQueryPlaceholder()];
}

function normalizeRuntimeQueryRows(rows = []) {
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    id: String(row?.id || newId('query')),
    kind: 'custom',
    fieldId: row?.fieldId ?? null,
    key: String(row?.key ?? ''),
    value: String(row?.value ?? ''),
    enabled: row?.enabled !== false,
    required: row?.required === true,
    deletable: row?.deletable !== false,
    editable: row?.editable !== false,
    visible: row?.visible !== false,
    controlType: row?.controlType || 'input',
    defaultValue: row?.defaultValue ?? '',
    options: Array.isArray(row?.options) ? row.options.map((option) => ({ ...option })) : [],
    automatic: false,
    signable: row?.signable !== false,
    isSignatureField: row?.isSignatureField === true,
    isPlaceholder: row?.isPlaceholder === true,
    order: Number(row?.order) || 0
  }));
}

function optionSelect(row, label, className = 'jos-param__value') {
  const select = h('select', { class: className, 'aria-label': `${label} 值` });
  const options = Array.isArray(row.options) ? row.options : [];
  for (const option of options) {
    select.appendChild(h('option', {
      value: String(option.value),
      text: String(option.label ?? option.value),
      disabled: option.disabled === true
    }));
  }
  if (!options.some((option) => String(option.value) === String(row.value ?? ''))) {
    select.appendChild(h('option', { value: String(row.value ?? ''), text: String(row.value ?? '') }));
  }
  select.value = String(row.value ?? '');
  return select;
}

function timestampInput(row) {
  return h('input', {
    class: 'jos-param__value jos-param__timestamp',
    type: 'text',
    spellcheck: 'false',
    autocomplete: 'off',
    'aria-label': `${row.key} 值`,
    'data-testid': row.kind === 'timestamp' ? 'jos-header-timestamp' : undefined,
    value: row.value,
    readOnly: row.automatic === true
  });
}

function resizeTableColumns(table, columns) {
  const colgroup = h('colgroup');
  const widths = columns.map((column) => column.width);
  const cols = widths.map((width) => {
    const col = h('col');
    if (width) col.style.width = `${width}px`;
    colgroup.appendChild(col);
    return col;
  });
  table.insertBefore(colgroup, table.firstChild);

  for (let columnIndex = 2; columnIndex < columns.length; columnIndex += 1) {
    const header = table.querySelector(`thead th:nth-child(${columnIndex + 1})`);
    if (!header || columns[columnIndex].resizable === false) continue;
    const handle = h('span', {
      class: 'jos-param__resize',
      role: 'separator',
      tabindex: '0',
      title: '拖动调整列宽',
      'aria-label': `调整${columns[columnIndex].label}列宽`
    });
    header.appendChild(handle);
    handle.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = cols[columnIndex].getBoundingClientRect().width || columns[columnIndex].width || 160;
      handle.setPointerCapture(event.pointerId);
      const onMove = (moveEvent) => {
        const width = Math.max(88, Math.min(760, startWidth + moveEvent.clientX - startX));
        cols[columnIndex].style.width = `${Math.round(width)}px`;
      };
      const onUp = () => {
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
      };
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
    });
    handle.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const current = cols[columnIndex].getBoundingClientRect().width || columns[columnIndex].width || 160;
      const delta = event.key === 'ArrowRight' ? 12 : -12;
      cols[columnIndex].style.width = `${Math.max(88, Math.min(760, current + delta))}px`;
    });
  }
}

export function createRequestParametersPanel({
  config,
  parameterConfig,
  apiId = '',
  headers = [],
  query = [],
  headerValues = {},
  onHeadersChange,
  onQueryChange,
  onTimestampBlur,
  onContentTypeChange
} = {}) {
  if (!parameterConfig?.resolve || !parameterConfig?.validate || !parameterConfig?.default) {
    throw new Error('缺少平台参数配置适配器');
  }
  let activeConfig = config ?? parameterConfig.default;
  try {
    parameterConfig.validate(activeConfig);
  } catch {
    activeConfig = parameterConfig.default;
  }
  const systemQuery = parameterConfig.systemLocation === 'query';
  const systemSection = systemQuery ? 'query' : 'headers';
  function systemQueryRows(definitions, saved = [], values = {}) {
    const systems = normalizeConfiguredHeader(definitions, values, saved);
    for (const row of systems) if (row.kind !== 'custom' && row.ignoreByDefault) row.enabled = false;
    return systems;
  }
  let currentApiId = String(apiId || '');
  let resolved = parameterConfig.resolve(activeConfig, currentApiId);
  let headerRows = normalizeConfiguredHeader(resolved.headerConfig, headerValues, cloneRows(headers));
  let queryRows = systemQuery
    ? systemQueryRows(resolved.queryConfig, query.length ? query : headers, headerValues)
    : ensureQueryRows(query.length ? normalizeRuntimeQueryRows(query) : normalizeQueryRows(resolved.queryConfig));
  let contentType = resolved.contentType;

  const selected = { headers: new Set(), query: new Set() };
  const valueControls = { headers: new Map(), query: new Map() };
  const sectionBodies = {};
  const deleteButtons = {};
  const rowAutomaticControls = new Map();
  let dragging = null;

  const clone = (rows) => cloneRows(rows);
  const getRows = (section) => section === 'headers' ? headerRows : queryRows;
  const setRows = (section, rows) => { if (section === 'headers') headerRows = rows; else queryRows = rows; };

  function emit(section) {
    if (section === 'headers') onHeadersChange?.(clone(headerRows));
    else onQueryChange?.(clone(queryRows));
    syncDeleteButton(section);
  }

  function canIgnore(row) {
    if (row.ignoreAllowed !== undefined) return row.ignoreAllowed === true;
    return row.kind === 'custom' || row.kind === 'secret';
  }

  function syncDeleteButton(section) {
    const deletable = getRows(section).some((row) => selected[section].has(row.id) && row.deletable === true);
    deleteButtons[section].disabled = !deletable;
  }

  function updateRowValue(section, row, value) {
    row.value = String(value ?? '');
    if (row.kind === 'timestamp' && row.automatic) row.automatic = false;
    emit(section);
  }

  function createValueControl(section, row) {
    let control;
    if (isTimestampRow(row)) {
      control = timestampInput(row);
      control.addEventListener('input', () => updateRowValue(section, row, control.value));
      control.addEventListener('blur', () => onTimestampBlur?.(control.value, control, row));
      valueControls[section].set(row.id, control);
      return control;
    }
    if (row.controlType === 'select') {
      control = optionSelect(row, row.key);
    } else if (row.editable === false) {
      control = h('code', {
        class: 'jos-param__readonly',
        text: row.value || (row.kind === 'sign' ? '验签发送后生成' : '')
      });
    } else {
      control = h('input', {
        class: 'jos-param__value',
        type: 'text',
        spellcheck: 'false',
        autocomplete: 'off',
        'aria-label': `${row.key || '参数'} 值`,
        placeholder: row.kind === 'custom'
          ? ''
          : ['token', 'appKey', 'secret'].includes(row.kind)
            ? '请输入'
            : '',
        value: row.value
      });
    }

    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.disabled = row.editable === false;
      control.addEventListener('input', () => updateRowValue(section, row, control.value));
      control.addEventListener('change', () => updateRowValue(section, row, control.value));
    }
    valueControls[section].set(row.id, control);
    return control;
  }

  function moveRow(section, sourceId, targetId) {
    const rows = getRows(section);
    const sourceIndex = rows.findIndex((row) => row.id === sourceId);
    const targetIndex = rows.findIndex((row) => row.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return;
    if (rows[sourceIndex].kind !== 'custom' || rows[targetIndex].kind !== 'custom') return;
    const [row] = rows.splice(sourceIndex, 1);
    rows.splice(targetIndex, 0, row);
    renderRows(section);
    emit(section);
  }

  function moveRowBy(section, id, direction) {
    const rows = getRows(section);
    const index = rows.findIndex((row) => row.id === id);
    let target = index + direction;
    if (target < 0 || target >= rows.length) return;
    if (section === 'headers' || systemQuery) {
      while (target >= 0 && target < rows.length && rows[target]?.kind !== 'custom') target += direction;
      if (target < 0 || target >= rows.length) return;
    }
    moveRow(section, id, rows[target].id);
    sectionBodies[section].querySelector(`[data-row-id="${CSS.escape(id)}"] .jos-param__drag`)?.focus();
  }

  function validateKeys(section, showToast = false) {
    const rows = getRows(section);
    const seen = new Set();
    let duplicate = '';
    let missing = '';
    for (const row of rows) {
      const key = String(row.key ?? '').trim();
      if (!key) {
        if (row.enabled && row.kind === 'custom') missing = section === 'headers' ? '请求头名称不能为空' : '请求参数名称不能为空';
        continue;
      }
      const normalized = section === 'headers' ? key.toLowerCase() : key;
      if (seen.has(normalized)) { duplicate = key; break; }
      seen.add(normalized);
    }
    const message = duplicate
      ? `${section === 'headers' ? '请求头' : '请求参数'}存在重复名称：${duplicate}`
      : missing;
    if (showToast && message) toast(message, { tone: 'error' });
    const table = sectionBodies[section]?.closest('table');
    table?.querySelectorAll('.jos-param__key[aria-invalid="true"]').forEach((input) => input.removeAttribute('aria-invalid'));
    if (duplicate) {
      const normalized = section === 'headers' ? duplicate.toLowerCase() : duplicate;
      const duplicateRows = rows.filter((row) => (section === 'headers' ? row.key.trim().toLowerCase() : row.key.trim()) === normalized);
      for (const row of duplicateRows) table?.querySelector(`[data-row-id="${CSS.escape(row.id)}"] .jos-param__key`)?.setAttribute('aria-invalid', 'true');
    }
    if (missing) {
      const missingRow = rows.find((row) => row.enabled && row.kind === 'custom' && !String(row.key ?? '').trim());
      if (missingRow) table?.querySelector(`[data-row-id="${CSS.escape(missingRow.id)}"] .jos-param__key`)?.setAttribute('aria-invalid', 'true');
    }
    return !message;
  }

  function createRow(section, row) {
    if (section === 'headers' && row.visible === false) return null;
    const selectable = row.deletable === true;
    const selectRow = h('input', {
      type: 'checkbox',
      class: 'jos-param__select',
      disabled: !selectable,
      checked: selected[section].has(row.id),
      'aria-label': `选择 ${row.key || '空参数名'}`
    });
    const dragHandle = h('button', {
      type: 'button',
      class: 'jos-param__drag',
      draggable: row.kind === 'custom',
      disabled: row.kind !== 'custom',
      title: '拖动排序；也可用方向键移动',
      'aria-label': `移动 ${row.key || '参数'}`,
      text: '⠿'
    });
    const keyControl = row.kind === 'custom'
      ? h('input', {
          class: 'jos-param__key', type: 'text', spellcheck: 'false', autocomplete: 'off',
          placeholder: '',
          'aria-label': `${section === 'headers' ? '请求头' : '请求参数'}名称`,
          value: row.key
        })
      : h('code', { class: 'jos-param__key jos-param__system-key', text: row.key, tabindex: '0', title: row.key });

    if (row.kind === 'custom') {
      keyControl.addEventListener('input', () => {
        row.key = keyControl.value;
        if (section === 'query' && row.isPlaceholder && row.key.trim()) {
          row.isPlaceholder = false;
          row.enabled = true;
          row.deletable = true;
          selectRow.disabled = false;
          ignoreCheckbox.disabled = !canIgnore(row);
          ignoreCheckbox.checked = !row.enabled;
          tr.classList.remove('is-placeholder');
        }
        validateKeys(section);
        emit(section);
      });
      keyControl.addEventListener('blur', () => validateKeys(section, true));
    }

    const ignoreCheckbox = h('input', {
      type: 'checkbox',
      checked: row.isPlaceholder ? false : !row.enabled,
      disabled: row.isPlaceholder || !canIgnore(row),
      class: 'jos-param__ignore',
      'aria-label': `忽略传参：${row.key || '空参数名'}`
    });
    const ignoreLabel = h('label', { class: 'checkbox jos-param__ignore-label' }, ignoreCheckbox, h('span', { text: '忽略' }));
    ignoreCheckbox.addEventListener('change', () => { row.enabled = !ignoreCheckbox.checked; emit(section); });

    const valueControl = createValueControl(section, row);
    let autoCell = h('td', { class: 'jos-param__auto-cell' });
    if (isTimestampRow(row)) {
      const automatic = h('input', {
        type: 'checkbox', class: 'jos-param__auto', checked: row.automatic === true,
        'aria-label': `自动生成：${row.key}`,
        'data-testid': row.kind === 'timestamp' ? 'jos-timestamp-auto' : undefined
      });
      rowAutomaticControls.set(row.id, automatic);
      const label = h('label', { class: 'checkbox jos-param__auto-label' }, automatic, h('span', { text: '自动' }));
      automatic.addEventListener('change', () => {
        row.automatic = automatic.checked;
        const input = valueControls[section].get(row.id);
        if (input) input.readOnly = row.automatic;
        if (row.automatic) row.value = timestampNow(row.controlType);
        if (input) input.value = row.value;
        emit(section);
      });
      autoCell.appendChild(label);
    }

    const tr = h('tr', {
      class: ['jos-param__row', row.kind !== 'custom' ? 'is-system' : '', row.isPlaceholder ? 'is-placeholder' : ''],
      draggable: row.kind === 'custom',
      'data-row-id': row.id,
      'data-field-id': row.fieldId || ''
    },
      h('td', { class: 'jos-param__select-cell' }, selectRow),
      h('td', { class: 'jos-param__drag-cell' }, dragHandle),
      h('td', { class: 'jos-param__key-cell' }, keyControl),
      h('td', { class: 'jos-param__value-cell' }, valueControl),
      h('td', { class: 'jos-param__ignore-cell' }, ignoreLabel),
      autoCell
    );

    selectRow.addEventListener('change', () => {
      if (selectRow.checked) selected[section].add(row.id); else selected[section].delete(row.id);
      tr.classList.toggle('is-selected', selectRow.checked);
      syncDeleteButton(section);
    });
    tr.addEventListener('dragstart', (event) => {
      if (row.kind !== 'custom') return;
      dragging = { section, id: row.id };
      tr.classList.add('is-dragging');
      if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', row.id); }
    });
    tr.addEventListener('dragend', () => {
      dragging = null;
      tr.classList.remove('is-dragging');
      sectionBodies[section].querySelectorAll('.is-drop-target').forEach((item) => item.classList.remove('is-drop-target'));
    });
    tr.addEventListener('dragover', (event) => {
      if (!dragging || dragging.section !== section || dragging.id === row.id) return;
      if (row.kind !== 'custom') return;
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

  function renderRows(section) {
    const body = sectionBodies[section];
    valueControls[section].clear();
    rowAutomaticControls.clear();
    body.replaceChildren(...getRows(section).map((row) => createRow(section, row)).filter(Boolean));
    syncDeleteButton(section);
  }

  const columnSpec = [
    { label: '选择', width: 36, resizable: false },
    { label: '排序', width: 34, resizable: false },
    { label: '参数名', width: 260 },
    { label: '参数值', width: 0 },
    { label: '忽略传参', width: 104 },
    { label: '自动', width: 94 }
  ];

  function createSection(section, title) {
    const body = h('tbody');
    sectionBodies[section] = body;
    const addButton = h('button', {
      type: 'button', class: 'btn btn--sm btn--ghost jos-params-add', 'data-testid': `jos-${section}-add`,
      onclick: () => {
        const defaults = resolved.customRowDefaults[section === 'headers' ? 'header' : 'query'];
        const row = {
          ...defaults, id: newId(section === 'headers' ? 'header' : 'query'), kind: 'custom', fieldId: null,
          key: '', value: '', enabled: defaults.ignoreByDefault !== true, options: [], automatic: false,
          signable: defaults.signable !== false, isSignatureField: false, isPlaceholder: false
        };
        const rows = getRows(section);
        if (section === 'query' && rows.length === 1 && rows[0].isPlaceholder) row.id = rows[0].id;
        setRows(section, section === 'query' && rows.length === 1 && rows[0].isPlaceholder ? [row] : [...rows, row]);
        renderRows(section);
        emit(section);
        sectionBodies[section].querySelector(`[data-row-id="${CSS.escape(row.id)}"] .jos-param__key`)?.focus();
      }
    }, icon('plus', 13), h('span', { text: '新增参数' }));
    const resetButton = h('button', {
      type: 'button', class: 'btn btn--sm btn--ghost jos-params-reset',
      'data-testid': `jos-${section}-reset`,
      title: section === 'headers' ? '清空授权字段和自定义请求头的值' : '删除自定义参数并恢复当前接口默认参数',
      onclick: () => {
        if (section === 'headers') {
          const authorizationFields = new Set(resolved.authorizationFieldIds);
          for (const row of headerRows) {
            if (row.kind === 'custom' || authorizationFields.has(row.fieldId || row.kind)) row.value = '';
          }
          selected.headers.clear();
          renderRows('headers');
          emit('headers');
          return;
        }

        selected.query.clear();
        queryRows = systemQuery ? systemQueryRows(resolved.queryConfig) : ensureQueryRows(normalizeQueryRows(resolved.queryConfig));
        renderRows('query');
        emit('query');
      }
    }, icon('refresh', 13), h('span', { text: '重置已输入参数' }));
    const removeButton = h('button', {
      type: 'button', class: 'btn btn--sm btn--ghost jos-params-remove', disabled: true,
      'data-testid': `jos-${section}-remove`,
      onclick: () => {
        const ids = new Set(getRows(section).filter((row) => selected[section].has(row.id) && row.deletable).map((row) => row.id));
        if (!ids.size) return;
        const remaining = getRows(section).filter((row) => !ids.has(row.id));
        setRows(section, section === 'query' ? ensureQueryRows(remaining) : remaining);
        selected[section].clear();
        renderRows(section);
        emit(section);
      }
    }, icon('trash', 13), h('span', { text: '删除选中行' }));
    deleteButtons[section] = removeButton;
    const sectionActions = h('div', { class: 'jos-params-section__actions' }, resetButton, addButton, removeButton);

    const table = h('table', { class: 'jos-params-table' },
      h('thead', {}, h('tr', {},
        ...columnSpec.map((column, index) => h('th', {
          class: [
            'jos-param__select-cell', 'jos-param__drag-cell', 'jos-param__key-cell',
            'jos-param__value-cell', 'jos-param__ignore-cell', 'jos-param__auto-cell'
          ][index],
          text: index < 2 ? '' : column.label
        }))
      )),
      body
    );
    resizeTableColumns(table, columnSpec);
    const sectionNode = h('section', {
      class: `jos-params-section jos-params-section--${section}`,
      'data-testid': `jos-${section}-section`
    },
      h('div', { class: 'jos-params-section__head' },
        h('div', {}, h('h2', { class: 'section-heading', text: title }))
      ),
      h('div', { class: 'jos-params-table-wrap' }, table),
      h('div', { class: 'jos-params-section__footer', 'data-testid': `jos-${section}-footer` }, sectionActions)
    );
    renderRows(section);
    return sectionNode;
  }

  const headersSection = createSection('headers', '请求头');
  const contentTypeSelect = h('select', { class: 'select jos-content-type__select', 'data-testid': 'jos-content-type', 'aria-label': 'Content-Type' },
    ...CONTENT_TYPES.map((option) => h('option', {
      value: option.value,
      text: option.label,
      disabled: option.disabled === true
    }))
  );
  contentTypeSelect.value = contentType;
  const contentTypeSection = h('section', { class: 'jos-content-type', 'data-testid': 'jos-content-type-section' },
    h('h2', { class: 'section-heading', text: 'Content-Type' }),
    contentTypeSelect
  );
  contentTypeSelect.addEventListener('change', () => {
    if (contentTypeSelect.value === 'multipart/form-data') {
      contentTypeSelect.value = contentType;
      return;
    }
    contentType = contentTypeSelect.value;
    onContentTypeChange?.(contentType);
  });
  const querySection = createSection('query', '请求参数');
  const root = h('div', { class: 'jos-parameters' }, ...(systemQuery
    ? [querySection, contentTypeSection, headersSection]
    : [headersSection, contentTypeSection, querySection]));

  function setSystemValue(kind, value) {
    const row = getRows(systemSection).find((item) => item.kind === kind || item.fieldId === kind);
    if (!row) return;
    row.value = String(value ?? '');
    const control = valueControls[systemSection].get(row.id);
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) control.value = row.value;
    else if (control) control.textContent = row.value || (kind === 'sign' ? '验签发送后生成' : '');
    emit(systemSection);
  }

  function refreshAutomaticValues() {
    let changed = false;
    for (const row of getRows(systemSection)) {
      if (!isTimestampRow(row) || row.automatic !== true) continue;
      const value = timestampNow(row.controlType);
      if (row.value === value) continue;
      row.value = value;
      const control = valueControls[systemSection].get(row.id);
      if (control) control.value = value;
      changed = true;
    }
    if (changed) emit(systemSection);
    return changed;
  }

  function setQueryRows(rows) {
    selected.query.clear();
    queryRows = systemQuery ? systemQueryRows(resolved.queryConfig, [...rows, ...queryRows.filter((row) => !rows.some((next) => next.key === row.key))]) : ensureQueryRows(normalizeRuntimeQueryRows(rows));
    renderRows('query');
    emit('query');
  }

  function setHeaderRows(rows) {
    const saved = cloneRows(rows);
    const values = Object.fromEntries(headerRows.map((row) => [row.kind, row.value]));
    headerRows = normalizeConfiguredHeader(resolved.headerConfig, values, saved);
    selected.headers.clear();
    renderRows('headers');
    emit('headers');
  }

  function setConfiguration(nextApiId, preserveHeaderValues = true) {
    const previousSystems = cloneRows(getRows(systemSection));
    const previousHeaders = cloneRows(headerRows);
    currentApiId = String(nextApiId || '');
    resolved = parameterConfig.resolve(activeConfig, currentApiId);
    const priorValues = preserveHeaderValues
      ? Object.fromEntries(previousHeaders.map((row) => [row.kind, row.value]))
      : {};
    headerRows = normalizeConfiguredHeader(resolved.headerConfig, priorValues, preserveHeaderValues ? previousHeaders : []);
    const carried = preserveHeaderValues ? previousSystems.filter((row) => ['token', 'appKey', 'secret', 'timestamp', 'algorithm'].includes(row.fieldId)) : [];
    queryRows = systemQuery ? systemQueryRows(resolved.queryConfig, carried) : ensureQueryRows(normalizeQueryRows(resolved.queryConfig));
    contentType = resolved.contentType;
    contentTypeSelect.value = contentType;
    selected.headers.clear();
    selected.query.clear();
    renderRows('headers');
    renderRows('query');
    emit('headers');
    emit('query');
    onContentTypeChange?.(contentType);
  }

  function replaceSystemValues(values = {}, { silent = false } = {}) {
    for (const [fieldId, value] of Object.entries(values)) {
      const row = getRows(systemSection).find((item) => (item.fieldId || item.kind) === fieldId);
      if (!row || value === undefined) continue;
      row.value = String(value ?? '');
      const control = valueControls[systemSection].get(row.id);
      if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) control.value = row.value;
      else if (control) control.textContent = row.value || (fieldId === 'sign' ? '验签发送后生成' : '');
    }
    if (!silent) emit(systemSection);
  }

  function focusSystem(kind) {
    const row = getRows(systemSection).find((item) => item.kind === kind || item.fieldId === kind);
    valueControls[systemSection].get(row?.id)?.focus();
  }

  return {
    node: root,
    getSystemRows: () => clone(getRows(systemSection)),
    getHeaderRows: () => clone(headerRows),
    getQueryRows: () => clone(queryRows),
    getContentType: () => contentType,
    setSystemValue,
    refreshAutomaticValues,
    setConfiguration,
    updateConfig(next) {
      parameterConfig.validate(next);
      const queries = clone(queryRows);
      activeConfig = next;
      setConfiguration(currentApiId, true);
      setQueryRows(queries);
    },
    setHeaderRows,
    setQueryRows,
    replaceSystemValues,
    focusSystem,
    validateKeys,
    destroy() { root.remove(); }
  };
}
