import crypto from 'node:crypto';
import config from '../config.json' with { type: 'json' };
import { requestContext, jsonObject, sorted, entriesWithout, finishRequest } from '../../common/main/request.js';

/**
 * 唯品会 VOP：公共参数放 Query，业务报文原样放 body。
 * 签名 = HMAC-MD5(secret, 排序后的 key+value 串联 + 原始报文)，大写十六进制。
 * 与 ExpressApi 的 wph 分支一致：secret、templateUrl、targetPlatform 不参与签名。
 */
export function prepareVipshopRequest(payload) {
  const ctx = requestContext(payload, config);
  const bodyless = ['GET', 'HEAD', 'TRACE'].includes(ctx.method);
  const body = bodyless ? '' : ctx.logicalBody;
  if (!bodyless) {
    if (!body.trim()) throw new Error('请先填写请求报文');
    jsonObject(body);
  }
  const entries = entriesWithout(ctx, ['secret', 'sign', 'templateUrl', 'targetPlatform']);
  const sortedEntries = sorted(entries).map((row) => ({ ...row, source: 'query' }));
  const signString = sortedEntries.map(({ key, value }) => key + value).join('') + body;
  const sign = crypto.createHmac('md5', ctx.get('secret')).update(signString, 'utf8').digest('hex').toUpperCase();
  return finishRequest(ctx, {
    query: [...entries, { key: 'sign', value: sign }], body, sign, signString,
    sortedEntries: [...sortedEntries, ...(body ? [{ key: 'body', value: body, source: 'body' }] : [])]
  });
}
