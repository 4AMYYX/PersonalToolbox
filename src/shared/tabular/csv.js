// Keep source spans so edits preserve metadata, quoting, BOM and line endings.
export function parseCsv(text) {
  const source = String(text);
  const start = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const candidates = [',', '\t', ';'];
  const counts = new Map(candidates.map(c => [c, 0]));
  let quoted = false;
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (c === '"') { if (quoted && source[i + 1] === '"') i++; else quoted = !quoted; }
    else if (!quoted && (c === '\n' || c === '\r')) break;
    else if (!quoted && counts.has(c)) counts.set(c, counts.get(c) + 1);
  }
  const delimiter = candidates.reduce((a, b) => counts.get(b) > counts.get(a) ? b : a, ',');
  const rows = [];
  let row = [], pos = start;
  while (pos < source.length) {
    const begin = pos;
    let value = '';
    if (source[pos] === '"') {
      pos++;
      let closed = false;
      while (pos < source.length) {
        if (source[pos] !== '"') { value += source[pos++]; continue; }
        if (source[pos + 1] === '"') { value += '"'; pos += 2; continue; }
        pos++; closed = true; break;
      }
      if (!closed) throw new Error('CSV 引号未闭合');
      if (pos < source.length && ![delimiter, '\r', '\n'].includes(source[pos])) throw new Error('CSV 引号后存在无效字符');
    } else {
      while (pos < source.length && ![delimiter, '\r', '\n'].includes(source[pos])) value += source[pos++];
    }
    row.push({ value, start: begin, end: pos, quoted: source[begin] === '"' });
    if (source[pos] === delimiter) {
      pos++;
      if (pos === source.length) {
        row.push({ value: '', start: pos, end: pos, quoted: false });
        rows.push(row); row = [];
      }
      continue;
    }
    rows.push(row); row = [];
    if (source[pos] === '\r' && source[pos + 1] === '\n') pos += 2;
    else if (pos < source.length) pos++;
  }
  const tabSuffix = rows.some(r => r.length > 1) && rows.filter(r => r.length).every(r => r.every(c => c.value.endsWith('\t')));
  const values = rows.map(r => r.map(c => tabSuffix ? c.value.slice(0, -1) : c.value));
  const isDatahub = values.length > 5 && (
    values[5].some(v => /^\^/.test(v)) ||
    (values[0]?.[0] === '#1' && values[1]?.[1] === '#2' && values[4]?.[0]?.startsWith('#'))
  );
  return { source, delimiter, rows, values, tabSuffix, headerIndex: isDatahub ? 5 : 0, dataStart: isDatahub ? 6 : 1 };
}

export function writeCsv(document, changes) {
  const edits = [];
  for (const { row, column, value } of changes) {
    const cell = document.rows[row]?.[column];
    if (!cell || row < document.dataStart) throw new Error('数据单元格不存在');
    const raw = String(value) + (document.tabSuffix ? '\t' : '');
    const quote = cell.quoted || raw.includes(document.delimiter) || /["\r\n]/.test(raw);
    edits.push({ start: cell.start, end: cell.end, text: quote ? `"${raw.replaceAll('"', '""')}"` : raw });
  }
  edits.sort((a, b) => b.start - a.start);
  let result = document.source, last = result.length;
  for (const edit of edits) {
    if (edit.end > last) throw new Error('重复的单元格修改');
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
    last = edit.start;
  }
  return result;
}

export function compareTables(left, right, keyColumns = []) {
  const a = left.values.slice(left.dataStart), b = right.values.slice(right.dataStart);
  const key = (row, index) => keyColumns.length ? JSON.stringify(keyColumns.map(c => row[c] ?? '')) : String(index);
  const index = rows => {
    const map = new Map();
    rows.forEach((row, i) => {
      if (keyColumns.length && keyColumns.some(c => !row[c])) throw new Error(`第 ${i + 1} 条记录缺少匹配键`);
      const k = key(row, i);
      if (map.has(k)) throw new Error(`第 ${i + 1} 条记录的匹配键重复`);
      map.set(k, { row, index: i });
    });
    return map;
  };
  const ma = index(a), mb = index(b);
  return [...new Set([...ma.keys(), ...mb.keys()])].map(k => {
    const x = ma.get(k), y = mb.get(k);
    const width = Math.max(x?.row.length || 0, y?.row.length || 0);
    return { left: x || null, right: y || null, different: Array.from({ length: width }, (_, i) => !x || !y || x.row[i] !== y.row[i]) };
  });
}
