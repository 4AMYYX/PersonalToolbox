import { registerTool } from '../core/registry.js';
import home from './home/index.js';
import josTester from './jos-tester/manifest.js';
import jsonTool from './json-tool/index.js';
import xmlTool from './xml-tool/index.js';
import settings from './settings/index.js';
import about from './about/index.js';

const TOOLS = [home, josTester, jsonTool, xmlTool, settings, about];

for (const tool of TOOLS) {
  registerTool(tool);
}

export const registeredCount = TOOLS.length;
