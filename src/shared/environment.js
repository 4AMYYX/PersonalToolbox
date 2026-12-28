export const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;
const REFERENCE = /\{([A-Za-z_][A-Za-z0-9_.-]{0,63})\}/g;
export function variableReference(value) {
  if (typeof value !== 'string') return null;
  return /^\{([A-Za-z_][A-Za-z0-9_.-]{0,63})\}$/.exec(value)?.[1] || null;
}
export function resolveVariable(value, lookup, { interpolate = false } = {}) {
  if (typeof value !== 'string') return value;
  const name = variableReference(value);
  const get = (key) => {
    const entry = lookup(key);
    if (!entry) throw new Error('环境变量不存在：' + key);
    return entry.value;
  };
  if (name) return get(name);
  return interpolate ? value.replace(REFERENCE, (_, key) => get(key)) : value;
}
