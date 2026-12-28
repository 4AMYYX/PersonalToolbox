import crypto from 'node:crypto';
import config from '../config.json' with { type: 'json' };
import { requestContext, sorted, entriesWithout, finishRequest } from '../../common/main/request.js';

/**
 * 快手小店：全部参数放 Query（含 param 业务 JSON 字符串），默认 GET。
 * 签名 = MD5(排序后的 key=value 以 & 结尾串联 + signSecret=secret)，小写十六进制。
 * 与 ExpressTemplateService.ksTemplateGet 一致：secret、templateUrl、targetPlatform 不参与签名。
 */
export function prepareKuaishouRequest(payload) {
  const ctx = requestContext(payload, config);
  if (ctx.get('signMethod') !== 'MD5') throw new Error('快手当前支持 signMethod=MD5，请使用签名密钥 signSecret');
  const param = ctx.get('param').trim();
  if (param) {
    let parsed;
    try { parsed = JSON.parse(param); } catch { throw new Error('param 必须是有效的 JSON 对象'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('param 最外层应为 JSON 对象 {}');
  }
  const protocolMethod = ctx.url.pathname.slice(1).replaceAll('/', '.');
  if (!protocolMethod) throw new Error('请先选择快手接口或填写请求路径');
  const entries = entriesWithout(ctx, ['secret', 'sign', 'signSecret', 'templateUrl', 'targetPlatform', 'method']);
  entries.push({ key: 'method', value: protocolMethod });
  const sortedEntries = sorted(entries).map((row) => ({ ...row, source: 'query' }));
  const signString = sortedEntries.map(({ key, value }) => `${key}=${value}&`).join('') + 'signSecret=' + ctx.get('secret');
  const sign = crypto.createHash('md5').update(signString, 'utf8').digest('hex');
  return finishRequest(ctx, {
    query: [...entries, { key: 'sign', value: sign }], body: '', contentType: config.contentType,
    sign, signString, sortedEntries, computedValues: { protocolMethod }
  });
}
