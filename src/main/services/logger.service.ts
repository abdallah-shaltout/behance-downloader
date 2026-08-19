import * as path from 'node:path';
import log from 'electron-log/main.js';

export type LogLevel = 'error' | 'warn' | 'info' | 'debug';

// Structured logging to userData/logs/main.log, rotating automatically.
// startCatching() hooks process-level uncaughtException/unhandledRejection
// so a crash is captured to disk instead of only ever appearing in a
// DevTools console nobody has open (task 3.6, task 1.11) — it does not
// intercept plain console.error calls, so call sites that want a failure on
// record should log through electron-log directly (see ipc/handlers.ts).
// logsDir is explicit rather than electron-log's own default
// (app.getPath('logs'), a different OS folder than our userData) so logs
// land where paths.service.ts documents them.
export function initLogger(level: LogLevel, logsDir: string): typeof log {
  log.transports.file.resolvePathFn = () => path.join(logsDir, 'main.log');
  log.transports.file.level = level;
  log.transports.console.level = level;
  log.errorHandler.startCatching({
    showDialog: false,
  });
  return log;
}
