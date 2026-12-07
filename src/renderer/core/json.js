/**
 * 共享 JSON 渲染工具：安全转义 + 语法高亮 + 错误定位。
 * 只转义 & < >，保留引号以便高亮正则识别字符串。
 */
export function highlightJson(text) {
  const escaped = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return escaped.replace(
    /("(?:\\u[\da-fA-F]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+\-]?\d+)?)/g,
    (match) => {
      let className = 'j-num';
      if (match.charAt(0) === '"') className = /:\s*$/.test(match) ? 'j-key' : 'j-str';
      else if (/true|false/.test(match)) className = 'j-bool';
      else if (/null/.test(match)) className = 'j-null';
      return `<span class="${className}">${match}</span>`;
    }
  );
}

export function jsonErrorSummary(error, source) {
  const message = String(error?.message || error);
  const positionMatch = message.match(/position\s+(\d+)/i);
  if (!positionMatch) return message;

  const position = Number(positionMatch[1]);
  const before = String(source).slice(0, position);
  const line = before.split('\n').length;
  const column = position - before.lastIndexOf('\n');
  const detail = message.replace(/\s*at position \d+.*$/i, '');
  return `第 ${line} 行，第 ${column} 列：${detail}`;
}
