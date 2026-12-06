import type {
  ConfigLogLevel,
  LogLevel,
  ResolvedLoggerConfig,
} from './types.js';

/**
 * Numeric priorities for all log levels (lower number = higher severity).
 */
export const LOG_LEVELS: Readonly<Record<ConfigLogLevel, number>> =
  Object.freeze({
    silent: -1,
    fatal: 0,
    error: 1,
    warn: 2,
    info: 3,
    success: 3,
    debug: 4,
    trace: 5,
  });

const VALID_CONFIG_LEVELS = new Set<string>(Object.keys(LOG_LEVELS));

const VALID_LOG_LEVELS = new Set<string>(
  Object.keys(LOG_LEVELS).filter((level) => level !== 'silent')
);

/**
 * Validates and normalizes a configured log level string.
 * @throws {RangeError} When the level is not a recognized log level.
 */
export function normalizeConfigLevel(level: string): ConfigLogLevel {
  const normalized = level.toLowerCase();
  if (!VALID_CONFIG_LEVELS.has(normalized)) {
    throw new RangeError(
      `Invalid log level "${level}". Expected one of: ${Array.from(VALID_CONFIG_LEVELS).join(', ')}`
    );
  }
  return normalized as ConfigLogLevel;
}

/**
 * Validates and normalizes an emitted log level string (excludes `'silent'`).
 * @throws {RangeError} When the level is not a recognized log level.
 */
export function normalizeLogLevel(level: string): LogLevel {
  const normalized = level.toLowerCase();
  if (!VALID_LOG_LEVELS.has(normalized)) {
    throw new RangeError(
      `Invalid log level "${level}". Expected one of: ${Array.from(VALID_LOG_LEVELS).join(', ')}`
    );
  }
  return normalized as LogLevel;
}

/**
 * Determines whether a log event at `level` should be emitted for the given configuration.
 */
export function shouldLog(
  level: LogLevel,
  config: Pick<ResolvedLoggerConfig, 'level' | 'debug'>
): boolean {
  if (config.level === 'silent') {
    return false;
  }

  if (level === 'debug' && typeof config.debug === 'boolean') {
    return config.debug;
  }

  return LOG_LEVELS[level] <= LOG_LEVELS[config.level];
}
