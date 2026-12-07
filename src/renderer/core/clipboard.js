import { toast } from './toast.js';

export async function copyText(text, message = '已复制到剪贴板') {
  const value = String(text ?? '');
  if (!value) {
    toast('没有可复制的内容', { tone: 'warning' });
    return false;
  }

  try {
    await window.toolbox.clipboard.write(value);
    toast(message, { tone: 'success' });
    return true;
  } catch (error) {
    try {
      await navigator.clipboard.writeText(value);
      toast(message, { tone: 'success' });
      return true;
    } catch {
      toast('复制失败：' + (error?.message || '剪贴板不可用'), { tone: 'error' });
      return false;
    }
  }
}
