/**
 * Lightweight structured logger for the Invoy engine.
 * All modules log through a single instance so output is consistent and can be
 * routed (console by default; errors are also emitted on the EventBus).
 */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

export class Logger {
  private minLevel: LogLevel;
  constructor(minLevel: LogLevel = 'info') {
    this.minLevel = minLevel;
  }

  setLevel(level: LogLevel) {
    this.minLevel = level;
  }

  private emit(level: LogLevel, scope: string, args: unknown[]) {
    if (ORDER[level] < ORDER[this.minLevel]) return;
    const tag = `%c[invoy:${scope}]`;
    const style = `color:${level === 'error' ? '#f08a8a' : level === 'warn' ? '#f6c453' : '#5ad1c4'}`;
    const prefix = [tag, style];
    // eslint-disable-next-line no-console
    (console[level === 'debug' ? 'log' : level] as (...a: unknown[]) => void)(...prefix, ...args);
  }

  debug(scope: string, ...args: unknown[]) {
    this.emit('debug', scope, args);
  }
  info(scope: string, ...args: unknown[]) {
    this.emit('info', scope, args);
  }
  warn(scope: string, ...args: unknown[]) {
    this.emit('warn', scope, args);
  }
  error(scope: string, ...args: unknown[]) {
    this.emit('error', scope, args);
  }
}

export const logger = new Logger(import.meta.env?.DEV ? 'debug' : 'info');
