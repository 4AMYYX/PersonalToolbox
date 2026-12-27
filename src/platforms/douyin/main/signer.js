import crypto from 'node:crypto';
import config from '../config.json' with { type: 'json' };
import { requestContext, sorted, finishRequest } from '../../common/main/request.js';
import { canonicalParamJson } from '../parameters.js';
export function prepareDouyinRequest(payload) {
  const ctx = requestContext(payload, config);
  const paramJson = canonicalParamJson(ctx.logicalBody);
  const protocolMethod = ctx.url.pathname.slice(1).replaceAll('/', '.');
  const fields = { app_key: ctx.get('app_key'), method: protocolMethod, param_json: paramJson, timestamp: ctx.get('timestamp'), v: ctx.get('v') };
  const sortedEntries = sorted(Object.entries(fields).map(([key, value]) => ({ key, value, source: 'form' })));
  const secret = ctx.get('secret');
  const signString = secret + sortedEntries.map(({ key, value }) => key + value).join('') + secret;
  const sign = crypto.createHash('md5').update(signString, 'utf8').digest('hex');
  const extras = ctx.active.filter(({ key }) => !['access_token', 'app_key', 'method', 'param_json', 'timestamp', 'v', 'sign', 'secret'].includes(key));
  const form = [{ key: 'access_token', value: ctx.get('access_token') }, ...sortedEntries.map(({ key, value }) => ({ key, value })), ...extras, { key: 'sign', value: sign }];
  return finishRequest(ctx, { form, sign, signString, sortedEntries, computedValues: { protocolMethod, body: paramJson } });
}
