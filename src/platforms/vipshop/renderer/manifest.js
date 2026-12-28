import config from '../config.json' with { type: 'json' };
import { createPlatformAdapter } from '../../common/renderer/adapter.js';

export const platform = createPlatformAdapter(config);
