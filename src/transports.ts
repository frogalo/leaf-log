import type { LogEntry, Transport } from './types.js';

export interface ConsoleTransportOptions {
  /**
   * When `true`, routes `fatal`/`error` to `console.error` and `warn` to `console.warn`.
   * Defaults to `false` (routes all levels to `console.log`).
   */
  useStderr?: boolean;
}

/**
 * Creates a standard console transport.
 */
export function createConsoleTransport(
  options: ConsoleTransportOptions = {}
): Transport {
  const { useStderr = false } = options;

  return function consoleTransport(entry: LogEntry): void {
    if (useStderr) {
      if (entry.level === 'fatal' || entry.level === 'error') {
        console.error(entry.formatted);
        return;
      }
      if (entry.level === 'warn') {
        console.warn(entry.formatted);
        return;
      }
    }
    console.log(entry.formatted);
  };
}

/**
 * Dispatches a log entry to all active transports, isolating transport errors
 * so a failing transport cannot crash the host application.
 */
export function dispatchTransports(
  transports: Transport[],
  entry: LogEntry
): void | Promise<void> {
  const pending: Promise<void>[] = [];

  for (const transport of transports) {
    try {
      const result = transport(entry);
      if (
        result !== null &&
        result !== undefined &&
        typeof (result as PromiseLike<void>).then === 'function'
      ) {
        pending.push(
          Promise.resolve(result).catch((err: unknown) => {
            reportTransportError(err);
          })
        );
      }
    } catch (err: unknown) {
      reportTransportError(err);
    }
  }

  if (pending.length > 0) {
    return Promise.all(pending).then(() => undefined);
  }
}

function reportTransportError(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[LeafLogger transport error]: ${message}`);
}
