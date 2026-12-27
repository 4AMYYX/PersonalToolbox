import crypto from 'node:crypto';
import config from '../config.json' with { type: 'json' };
import { requestContext, jsonObject, finishRequest } from '../../common/main/request.js';

export function prepareXiaohongshuRequest(payload) {
  const ctx = requestContext(payload, config);
  const fields = { appId: ctx.get('appId'), method: ctx.get('method'), timestamp: ctx.get('timestamp'), version: ctx.get('version'), accessToken: ctx.get('accessToken') };
  for (const { key, value } of ctx.active) if (!['appSecret', 'sign'].includes(key) && !Object.hasOwn(fields, key)) fields[key] = value;
  const data = jsonObject(ctx.logicalBody, true);
  for (const key of [...Object.keys(fields), 'sign', 'appSecret']) if (Object.hasOwn(data, key)) throw new Error(`请在请求参数区填写公共字段：${key}`);
  const signString = fields.method + '?appId=' + fields.appId + '&timestamp=' + fields.timestamp + '&version=' + fields.version + ctx.get('appSecret');
  const sign = crypto.createHash('md5').update(signString, 'utf8').digest('hex');
  const sortedEntries = ['method', 'appId', 'timestamp', 'version'].map((key) => ({ key, value: fields[key], source: 'json' }));
  return finishRequest(ctx, { body: JSON.stringify({ ...data, ...fields, sign }), sign, signString, sortedEntries });
}
