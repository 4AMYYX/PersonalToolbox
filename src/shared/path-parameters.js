/** URL templates are retained separately from the editable, concrete address. */
function fail(message) {
  const error = new Error(message);
  error.code = 'INVALID_PATH_PARAMETERS';
  return error;
}

function decode(value) {
  try { return decodeURIComponent(value); }
  catch { throw fail('路径参数包含无效的 URL 编码'); }
}

function pathname(value) {
  const source = String(value ?? '');
  if (/^https?:\/\//i.test(source)) return new URL(source).pathname;
  return '/' + source.split(/[?#]/, 1)[0].replace(/^\/+/, '');
}

export function hasPathParameters(template) {
  return /\{[^{}]+\}/.test(decode(pathname(template)));
}

/** Display placeholders consistently without decoding actual values or Query. */
export function displayPathPlaceholders(address) {
  const source = String(address ?? '');
  const boundary = source.search(/[?#]/);
  const path = boundary < 0 ? source : source.slice(0, boundary);
  return path.replace(/%7B([A-Za-z_][A-Za-z0-9_]*)%7D/gi, '{$1}')
    + (boundary < 0 ? '' : source.slice(boundary));
}

function compilePathTemplate(template, allowEmpty = false) {
  const parts = pathname(template).split('/');
  const names = [];
  const pattern = parts.map((part) => {
    const decoded = decode(part);
    const placeholder = /^\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(decoded);
    if (placeholder) {
      if (names.includes(placeholder[1])) throw fail(`地址模板中存在重复的路径参数：${placeholder[1]}`);
      names.push(placeholder[1]);
      return allowEmpty ? '([^/]*)' : '([^/]+)';
    }
    if (/[{}]/.test(decoded)) throw fail('路径参数模板必须使用独立的 {参数名} 路径段');
    return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('/');
  return { names, parts, pattern: new RegExp(`^${pattern}$`) };
}

export function extractPathParameters(template, actualUrl) {
  const actualPath = pathname(actualUrl);
  // Decode one transport layer, then reject braces, including encoded braces.
  if (/[{}]/.test(decode(actualPath))) throw fail('请将请求地址中的 {路径参数} 替换为实际值后再发送。');
  if (!template || !hasPathParameters(template)) return [];
  const { names, pattern } = compilePathTemplate(template);
  const match = pattern.exec(actualPath);
  if (!match) throw fail(`请求地址与模板不匹配，请填写全部路径参数：${names.join('、')}`);
  return names.map((key, index) => {
    const value = decode(match[index + 1]);
    if (!value.trim() || /[{}\/\\\u0000-\u001f\u007f]/.test(value)) {
      throw fail(`路径参数 ${key} 不能为空，且不能包含占位符、斜线或控制字符`);
    }
    return { key, value };
  });
}

/** Read fixed field names and prefill completed values, tolerating empty placeholders. */
export function getPathParameterFields(template, actualUrl) {
  if (!template || !hasPathParameters(template)) return [];
  const { names, pattern } = compilePathTemplate(template, true);
  const match = pattern.exec(pathname(actualUrl));
  if (!match) throw fail(`请求地址与模板不匹配，请检查路径：${names.join('、')}`);
  return names.map((key, index) => {
    const value = decode(match[index + 1]);
    return { key, value: /[{}]/.test(value) ? '' : value };
  });
}

/** Fill only declared path segments; keep host, environment, query and fragment intact. */
export function fillPathParameters(template, actualUrl, values) {
  const fields = getPathParameterFields(template, actualUrl);
  const supplied = new Map(values.map(({ key, value }) => [key, String(value ?? '').trim()]));
  const replacements = new Map(fields.map(({ key }) => {
    const value = supplied.get(key) || '';
    if (!value || /[{}\/\\\u0000-\u001f\u007f]/.test(value) || value === '.' || value === '..') {
      throw fail(`请填写有效的 ${key}，不要包含花括号、斜线或控制字符`);
    }
    return [key, encodeURIComponent(value)];
  }));
  const parts = pathname(actualUrl).split('/');
  const templateParts = compilePathTemplate(template).parts;
  const result = parts.map((part, index) => {
    const placeholder = /^\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(decode(templateParts[index]));
    return placeholder ? replacements.get(placeholder[1]) : part;
  }).join('/');
  const url = new URL(actualUrl);
  url.pathname = result;
  extractPathParameters(template, url.toString());
  return url.toString();
}

/** Explicitly selected templates win; generic URLs use unambiguous catalog matches. */
export function resolvePathTemplate({ template = '', url, candidates = [], allowUnresolved = false }) {
  if (!allowUnresolved) extractPathParameters('', url);
  const validate = allowUnresolved ? getPathParameterFields : extractPathParameters;
  if (template && hasPathParameters(template)) {
    validate(template, url);
    return template;
  }
  const matches = [...new Set(candidates.filter(hasPathParameters))].filter((candidate) => {
    try { validate(candidate, url); return true; } catch { return false; }
  });
  if (matches.length > 1) throw fail('请求地址匹配多个动态参数模板，请选择具体接口后发送');
  if (matches[0]) return matches[0];
  if (allowUnresolved && hasPathParameters(url)) {
    getPathParameterFields(url, url);
    return url;
  }
  return '';
}
