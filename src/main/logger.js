import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

const MAX_LOG_BYTES = 2 * 1024 * 1024;
let logFile = null;

function ensureLogFile() {
  if (logFile) return logFile;
  const dir = path.join(app.getPath('userData'), 'logs');
  fs.mkdirSync(dir, { recursive: true });
  logFile = path.join(dir, 'main.log');
  try {
    if (fs.statSync(logFile).size > MAX_LOG_BYTES) {
      fs.renameSync(logFile, logFile + '.old');
    }
  } catch {
    /* 首次启动没有日志文件 */
  }
  return logFile;
}

function fmt(value) {
  if (value instanceof Error) return value.stack || value.message;
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function write(level, args) {
  const line = `[${new Date().toISOString()}] [${level}] ${args.map(fmt).join(' ')}`;
  if (level === 'ERROR') console.error(line);
  else console.log(line);
  try {
    fs.appendFileSync(ensureLogFile(), line + '\n', 'utf8');
  } catch {
    /* 日志失败不影响主流程 */
  }
}

export const log = (...args) => write('INFO', args);
export const logWarn = (...args) => write('WARN', args);
export const logError = (...args) => write('ERROR', args);

export function getLogDir() {
  return path.dirname(ensureLogFile());
}
