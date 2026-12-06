import {
  BADGE_COLORS,
  DEFAULT_COLORS,
  DEFAULT_ICONS,
  formatDuration,
  formatJsonEntry,
  formatMessage,
  formatTimestamp,
  ICON_PRESETS,
  normalizeIconStyle,
  shouldUseColors,
} from './formatter.js';
import {
  LOG_LEVELS,
  normalizeConfigLevel,
  normalizeLogLevel,
  shouldLog,
} from './levels.js';
import {
  hasPromises,
  isRedactedKey,
  isThenable,
  normalizeData,
  processData,
  resolveNestedPromises,
} from './serializer.js';
import { createConsoleTransport, dispatchTransports } from './transports.js';
import type {
  ChildLoggerOptions,
  LogEntry,
  Logger,
  LoggerConfig,
  LogLevel,
  LogMethod,
  ResolvedLoggerConfig,
  SerializeOptions,
  StopTimer,
  Transport,
} from './types.js';

const DEFAULT_CONFIG: ResolvedLoggerConfig = {
  level: 'info',
  timestamp: true,
  colors: 'auto',
  icons: true,
  iconStyle: 'emoji',
  debug: undefined,
  format: 'pretty',
  prefix: undefined,
  context: undefined,
  redact: [],
  redactReplacement: '[REDACTED]',
  maxDepth: 10,
  customIcons: {},
  customColors: {},
  useStderr: false,
  transports: undefined,
};

function validateAndSanitizeConfig(
  userConfig: Partial<LoggerConfig>
): Partial<LoggerConfig> {
  const sanitized: Partial<LoggerConfig> = { ...userConfig };

  if (sanitized.level !== undefined) {
    sanitized.level = normalizeConfigLevel(sanitized.level);
  }

  if (sanitized.iconStyle !== undefined) {
    sanitized.iconStyle = normalizeIconStyle(sanitized.iconStyle);
  }

  if (
    sanitized.maxDepth !== undefined &&
    (!Number.isInteger(sanitized.maxDepth) || sanitized.maxDepth < 1)
  ) {
    throw new RangeError(
      `Invalid maxDepth "${String(sanitized.maxDepth)}". Expected a positive integer.`
    );
  }

  return sanitized;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  if (
    Array.isArray(value) ||
    value instanceof Date ||
    value instanceof RegExp ||
    value instanceof Error ||
    value instanceof Map ||
    value instanceof Set ||
    value instanceof ArrayBuffer ||
    ArrayBuffer.isView(value)
  ) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function normalizeMessageAndData(
  message: unknown,
  data: unknown
): { text: string; payload: unknown } {
  if (data === undefined) {
    if (message instanceof Error) {
      return {
        text: message.message || message.name,
        payload: message,
      };
    }

    if (
      message !== null &&
      typeof message === 'object' &&
      !(message instanceof Date) &&
      !(message instanceof RegExp)
    ) {
      return {
        text: '',
        payload: message,
      };
    }
  }

  const text =
    typeof message === 'string'
      ? message
      : message === null || message === undefined
        ? ''
        : String(message);

  return { text, payload: data };
}

function createLoggerInternal(
  userConfig: LoggerConfig = {},
  parentGetConfig?: () => ResolvedLoggerConfig
): Logger {
  const ownConfig: Partial<LoggerConfig> =
    validateAndSanitizeConfig(userConfig);
  const timers = new Map<string, number>();

  function hasOwn<K extends keyof LoggerConfig>(key: K): boolean {
    return Object.prototype.hasOwnProperty.call(ownConfig, key);
  }

  function getEffectiveConfig(): ResolvedLoggerConfig {
    const base: ResolvedLoggerConfig = parentGetConfig
      ? parentGetConfig()
      : DEFAULT_CONFIG;

    const combinedPrefix =
      base.prefix && ownConfig.prefix
        ? `${base.prefix}:${ownConfig.prefix}`
        : hasOwn('prefix')
          ? ownConfig.prefix
          : base.prefix;

    const combinedContext =
      base.context || ownConfig.context
        ? { ...base.context, ...ownConfig.context }
        : undefined;

    const combinedRedact =
      ownConfig.redact !== undefined
        ? parentGetConfig
          ? [...base.redact, ...ownConfig.redact]
          : [...ownConfig.redact]
        : [...base.redact];

    return {
      level: ownConfig.level ?? base.level,
      timestamp: hasOwn('timestamp')
        ? (ownConfig.timestamp ?? true)
        : base.timestamp,
      colors: hasOwn('colors') ? (ownConfig.colors ?? 'auto') : base.colors,
      icons: hasOwn('icons') ? (ownConfig.icons ?? true) : base.icons,
      iconStyle: ownConfig.iconStyle ?? base.iconStyle,
      debug: hasOwn('debug') ? ownConfig.debug : base.debug,
      format: ownConfig.format ?? base.format,
      prefix: combinedPrefix,
      context: combinedContext,
      redact: combinedRedact,
      redactReplacement: ownConfig.redactReplacement ?? base.redactReplacement,
      maxDepth: ownConfig.maxDepth ?? base.maxDepth,
      customIcons: { ...base.customIcons, ...ownConfig.customIcons },
      customColors: { ...base.customColors, ...ownConfig.customColors },
      useStderr: hasOwn('useStderr')
        ? (ownConfig.useStderr ?? false)
        : base.useStderr,
      transports: hasOwn('transports') ? ownConfig.transports : base.transports,
    };
  }

  function getActiveTransports(cfg: ResolvedLoggerConfig): Transport[] {
    if (cfg.transports !== undefined) {
      return cfg.transports;
    }
    return [createConsoleTransport({ useStderr: cfg.useStderr })];
  }

  function emitResolved(
    level: LogLevel,
    text: string,
    resolvedData: unknown,
    resolvedContext: Record<string, unknown> | undefined,
    now: Date,
    cfg: ResolvedLoggerConfig
  ): void | Promise<void> {
    const serializeOptions: SerializeOptions = {
      maxDepth: cfg.maxDepth,
      redact: cfg.redact,
      redactReplacement: cfg.redactReplacement,
    };

    const normalizedContext =
      resolvedContext && Object.keys(resolvedContext).length > 0
        ? (normalizeData(resolvedContext, {
            ...serializeOptions,
            splitErrorStack: false,
          }) as Record<string, unknown>)
        : undefined;

    const hasData = resolvedData !== null && resolvedData !== undefined;
    const normalizedDataForEntry = hasData
      ? normalizeData(resolvedData, {
          ...serializeOptions,
          splitErrorStack: false,
        })
      : undefined;

    let formatted: string;

    if (cfg.format === 'json') {
      formatted = formatJsonEntry({
        level,
        message: text,
        date: now,
        timestampOption: cfg.timestamp,
        prefix: cfg.prefix,
        context: normalizedContext,
        data: normalizedDataForEntry,
      });
    } else {
      let fullMessage = text;
      const blocks: string[] = [];

      if (normalizedContext && hasData && isPlainObject(resolvedData)) {
        const merged = { ...resolvedContext, ...resolvedData };
        const bordered = processData(merged, {
          ...serializeOptions,
          splitErrorStack: true,
        });
        if (bordered) blocks.push(bordered);
      } else {
        if (normalizedContext) {
          const borderedContext = processData(resolvedContext, {
            ...serializeOptions,
            splitErrorStack: true,
          });
          if (borderedContext) blocks.push(borderedContext);
        }
        if (hasData) {
          const borderedData = processData(resolvedData, {
            ...serializeOptions,
            splitErrorStack: true,
          });
          if (borderedData) blocks.push(borderedData);
        }
      }

      if (blocks.length > 0) {
        const joinedBlocks = blocks.join('\n');
        fullMessage = fullMessage
          ? `${fullMessage}\n${joinedBlocks}`
          : joinedBlocks;
      }

      formatted = formatMessage(level, fullMessage, cfg, now);
    }

    const entry: LogEntry = {
      level,
      message: text,
      timestamp: now,
      formattedTimestamp: formatTimestamp(cfg.timestamp, now),
      ...(cfg.prefix ? { prefix: cfg.prefix } : {}),
      ...(normalizedDataForEntry !== undefined
        ? { data: normalizedDataForEntry }
        : {}),
      ...(normalizedContext ? { context: normalizedContext } : {}),
      formatted,
    };

    return dispatchTransports(getActiveTransports(cfg), entry);
  }

  function log(
    rawLevel: LogLevel,
    message: unknown,
    data?: unknown
  ): void | Promise<void> {
    const level = normalizeLogLevel(rawLevel);
    const cfg = getEffectiveConfig();

    if (!shouldLog(level, cfg)) return;

    const now = new Date();
    const { text, payload } = normalizeMessageAndData(message, data);

    const dataHasPromises =
      payload !== null &&
      payload !== undefined &&
      hasPromises(payload, cfg.maxDepth);
    const contextHasPromises =
      cfg.context !== undefined && hasPromises(cfg.context, cfg.maxDepth);

    if (dataHasPromises || contextHasPromises) {
      return (async () => {
        try {
          const [resolvedPayload, resolvedContext] = await Promise.all([
            dataHasPromises
              ? resolveNestedPromises(payload, cfg.maxDepth)
              : Promise.resolve(payload),
            contextHasPromises
              ? (resolveNestedPromises(cfg.context, cfg.maxDepth) as Promise<
                  Record<string, unknown>
                >)
              : Promise.resolve(cfg.context),
          ]);

          await emitResolved(
            level,
            text,
            resolvedPayload,
            resolvedContext,
            now,
            cfg
          );
        } catch (error: unknown) {
          const errMessage =
            error instanceof Error ? error.message : String(error);
          await emitResolved(
            'error',
            `Error processing async log: ${errMessage}`,
            undefined,
            undefined,
            new Date(),
            cfg
          );
        }
      })();
    }

    return emitResolved(level, text, payload, cfg.context, now, cfg);
  }

  function createLogMethod(level: LogLevel): LogMethod {
    return function logAtLevel(
      message: unknown,
      data?: unknown
    ): void | Promise<void> {
      return log(level, message, data);
    };
  }

  const loggerInstance: Logger = {
    fatal: createLogMethod('fatal'),
    error: createLogMethod('error'),
    warn: createLogMethod('warn'),
    info: createLogMethod('info'),
    success: createLogMethod('success'),
    debug: createLogMethod('debug'),
    trace: createLogMethod('trace'),

    log,

    updateConfig(newConfig: Partial<LoggerConfig>): void {
      const sanitized = validateAndSanitizeConfig(newConfig);

      if (sanitized.customIcons) {
        ownConfig.customIcons = {
          ...ownConfig.customIcons,
          ...sanitized.customIcons,
        };
        delete sanitized.customIcons;
      }

      if (sanitized.customColors) {
        ownConfig.customColors = {
          ...ownConfig.customColors,
          ...sanitized.customColors,
        };
        delete sanitized.customColors;
      }

      Object.assign(ownConfig, sanitized);
    },

    getConfig(): ResolvedLoggerConfig {
      return getEffectiveConfig();
    },

    child(options: ChildLoggerOptions): Logger {
      const childConfig: LoggerConfig =
        typeof options === 'string' ? { prefix: options } : options;
      return createLoggerInternal(childConfig, getEffectiveConfig);
    },

    time(label: string): void {
      timers.set(label, performance.now());
    },

    timeEnd(
      label: string,
      data?: unknown,
      level: LogLevel = 'info'
    ): number | undefined {
      const start = timers.get(label);
      if (start === undefined) {
        log('warn', `Timer "${label}" does not exist`);
        return undefined;
      }
      timers.delete(label);
      const elapsed = performance.now() - start;
      log(level, `${label} (${formatDuration(elapsed)})`, data);
      return elapsed;
    },

    startTimer(label: string): StopTimer {
      const start = performance.now();
      return function stop(data?: unknown, level: LogLevel = 'info'): number {
        const elapsed = performance.now() - start;
        log(level, `${label} (${formatDuration(elapsed)})`, data);
        return elapsed;
      };
    },
  };

  return loggerInstance;
}

/**
 * Creates a new LeafLogger instance.
 */
export function LeafLogger(userConfig: LoggerConfig = {}): Logger {
  return createLoggerInternal(userConfig);
}

/**
 * Alias for {@link LeafLogger}.
 */
export const createLogger = LeafLogger;

/**
 * Ready-to-use default LeafLogger instance.
 */
export const logger: Logger = LeafLogger();

export default LeafLogger;

export {
  BADGE_COLORS,
  createConsoleTransport,
  DEFAULT_COLORS,
  DEFAULT_ICONS,
  formatDuration,
  formatJsonEntry,
  formatMessage,
  formatTimestamp,
  hasPromises,
  ICON_PRESETS,
  isRedactedKey,
  isThenable,
  LOG_LEVELS,
  normalizeData,
  processData,
  resolveNestedPromises,
  shouldLog,
  shouldUseColors,
};

export type {
  ChildLoggerOptions,
  ColorMode,
  ColorPalette,
  ConfigLogLevel,
  IconStyle,
  LogEntry,
  Logger,
  LoggerConfig,
  LogLevel,
  LogMethod,
  OutputFormat,
  ResolvedLoggerConfig,
  SerializeOptions,
  StopTimer,
  TimestampFormat,
  Transport,
} from './types.js';
