import config from '../config.json' with { type: 'json' };
import { createPlatformAdapter } from '../../common/renderer/adapter.js';
import { canonicalParamJson } from '../parameters.js';
export const platform = createPlatformAdapter(config, { bodyPreview: canonicalParamJson });
