import { registerTool } from '../core/registry.js';
import home from './home/index.js';
import josTester from './jos-tester/manifest.js';
import logisticsCloud from './jd-logistics-cloud/manifest.js';
import douyin from './douyin/manifest.js';
import pinduoduo from './pinduoduo/manifest.js';
import cainiao from './cainiao/manifest.js';
import meituan from './meituan/manifest.js';
import vipshop from './vipshop/manifest.js';
import kuaishou from './kuaishou/manifest.js';
import xiaohongshu from './xiaohongshu/manifest.js';
import weixin from './weixin/manifest.js';
import aikucun from './aikucun/manifest.js';
import youzan from './youzan/manifest.js';
import jsonTool from './json-tool/index.js';
import xmlTool from './xml-tool/index.js';
import diffTool from './diff-tool/index.js';
import { csvCompare, resCompare, resEdit } from './tabular-tool/index.js';
import { encryptTool, decryptTool } from './crypto-tool/index.js';
import settings from './settings/index.js';
import environment from './environment-tool/index.js';
import about from './about/index.js';
import { jarUpdate, warUpdate } from './archive-update/index.js';
import jarCompare from './archive-update/compare.js';
import javaDecompile from './archive-update/decompile.js';

const TOOLS = [home, josTester, logisticsCloud, douyin, pinduoduo, cainiao, meituan, vipshop, kuaishou, xiaohongshu, weixin, aikucun, youzan, jsonTool, xmlTool, diffTool, csvCompare, resCompare, resEdit, encryptTool, decryptTool, javaDecompile, jarCompare, jarUpdate, warUpdate, environment, settings, about];

for (const tool of TOOLS) {
  registerTool(tool);
}

export const registeredCount = TOOLS.length;
