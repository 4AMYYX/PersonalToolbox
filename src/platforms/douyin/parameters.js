function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, ordered(value[key])]));
  return value;
}
export function canonicalParamJson(text) {
  let value;
  try { value = JSON.parse(String(text).trim() || '{}'); } catch { throw new Error('抖音 param_json 必须是有效的 JSON 对象'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('抖音 param_json 最外层应为 JSON 对象');
  return JSON.stringify(ordered(value));
}
