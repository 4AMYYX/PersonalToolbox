export function createRequestDownloadOptions({ apiId = '', body = '', now = Date.now() } = {}) {
  const content = String(body ?? '');
  if (!content.trim()) return null;

  let extension = 'txt';
  if (/^\s*</.test(content)) {
    extension = 'xml';
  } else {
    try {
      JSON.parse(content);
      extension = 'json';
    } catch {
      // Keep non-JSON, non-XML bodies as plain text.
    }
  }

  return {
    title: '保存请求报文',
    defaultName: `${String(apiId || 'request')}-${Number(now) || Date.now()}.${extension}`,
    content,
    filters: [
      { name: 'JSON', extensions: ['json'] },
      { name: 'XML', extensions: ['xml'] },
      { name: '文本', extensions: ['txt'] },
      { name: '全部文件', extensions: ['*'] }
    ]
  };
}
