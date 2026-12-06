import type {
  ColorMode,
  ColorPalette,
  LogLevel,
  ResolvedLoggerConfig,
  TimestampFormat,
} from './types.js';

/**
 * Default RGB ANSI color palette for LeafLogger.
 */
export const DEFAULT_COLORS: Readonly<ColorPalette> = Object.freeze({
  fatal: '\x1b[1;38;2;255;50;80m',
  error: '\x1b[38;2;255;85;85m',
  warn: '\x1b[38;2;255;204;102m',
  info: '\x1b[38;2;102;204;255m',
  success: '\x1b[38;2;102;255;153m',
  debug: '\x1b[38;2;204;153;255m',
  trace: '\x1b[38;2;160;170;185m',
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  timestamp: '\x1b[38;2;176;138;95m',
  prefix: '\x1b[38;2;140;210;180m',
});

/**
 * Default botanical emoji icons per log level.
 */
export const DEFAULT_ICONS: Readonly<Record<LogLevel, string>> = Object.freeze({
  fatal: '🥀',
  error: '🍁',
  warn: '🍂',
  info: '🍃',
  success: '🌿',
  debug: '🌱',
  trace: '🌾',
});

/**
 * Resolves whether ANSI colors should be emitted based on config,
 * `FORCE_COLOR`, `NO_COLOR`, and TTY status.
 */
export function shouldUseColors(
  colorMode: ColorMode,
  env: NodeJS.ProcessEnv = process.env,
  isTTY: boolean | undefined = process.stdout?.isTTY
): boolean {
  if (colorMode === true) return true;
  if (colorMode === false) return false;

  // 'auto' mode: FORCE_COLOR > NO_COLOR > isTTY
  if (env.FORCE_COLOR !== undefined && env.FORCE_COLOR !== '') {
    const val = env.FORCE_COLOR.trim().toLowerCase();
    return val !== '0' && val !== 'false';
  }

  if (env.NO_COLOR !== undefined && env.NO_COLOR !== '') {
    return false;
  }

  return Boolean(isTTY);
}

/**
 * Formats a Date according to the configured timestamp option.
 */
export function formatTimestamp(
  timestampOption: TimestampFormat,
  date: Date = new Date()
): string {
  if (!timestampOption) return '';

  if (typeof timestampOption === 'function') {
    return timestampOption(date);
  }

  if (timestampOption === 'iso') {
    return date.toISOString();
  }

  if (timestampOption === 'time') {
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    const ss = String(date.getSeconds()).padStart(2, '0');
    const ms = String(date.getMilliseconds()).padStart(3, '0');
    return `${hh}:${mm}:${ss}.${ms}`;
  }

  // `true` or `'locale'` — preserves v2.0.0 default format
  return date.toLocaleString('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/**
 * Formats a duration in milliseconds into a human-friendly string.
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${ms.toFixed(2)}ms`;
  }
  if (ms < 60_000) {
    return `${(ms / 1000).toFixed(2)}s`;
  }
  const minutes = Math.floor(ms / 60_000);
  const seconds = ((ms % 60_000) / 1000).toFixed(1);
  return `${minutes}m ${seconds}s`;
}

export interface FormatMessageOptions {
  timestamp?: TimestampFormat;
  colors?: ColorMode;
  icons?: boolean;
  prefix?: string;
  customIcons?: Partial<Record<LogLevel, string>>;
  customColors?: Partial<ColorPalette>;
  date?: Date;
}

/**
 * Formats a log message in pretty terminal style with optional timestamp,
 * scope prefix, leaf icon, and ANSI colors.
 */
export function formatMessage(
  level: LogLevel,
  message: string,
  config: Pick<
    ResolvedLoggerConfig,
    'timestamp' | 'colors' | 'icons' | 'prefix' | 'customIcons' | 'customColors'
  >,
  date: Date = new Date()
): string {
  const useColors = shouldUseColors(config.colors);
  const palette: ColorPalette = { ...DEFAULT_COLORS, ...config.customColors };
  const iconMap: Record<LogLevel, string> = {
    ...DEFAULT_ICONS,
    ...config.customIcons,
  };

  const time = formatTimestamp(config.timestamp, date);
  const icon = config.icons ? `${iconMap[level]} ` : '';
  const colorStart = useColors ? palette[level] : '';
  const colorEnd = useColors ? palette.reset : '';

  const parts: string[] = [];

  if (time) {
    const tsStart = useColors ? palette.timestamp : '';
    const tsEnd = useColors ? palette.reset : '';
    parts.push(`${tsStart}[${time}]${tsEnd}`);
  }

  if (config.prefix) {
    const prefixStart = useColors ? palette.prefix : '';
    const prefixEnd = useColors ? palette.reset : '';
    parts.push(`${prefixStart}[${config.prefix}]${prefixEnd}`);
  }

  parts.push(`${colorStart}${icon}${message}${colorEnd}`);

  return parts.join(' ');
}

/**
 * Formats a log entry as a single-line structured JSON (NDJSON) string.
 */
export function formatJsonEntry(params: {
  level: LogLevel;
  message: string;
  date: Date;
  timestampOption: TimestampFormat;
  prefix?: string;
  context?: Record<string, unknown>;
  data?: unknown;
}): string {
  const record: Record<string, unknown> = {};

  if (params.timestampOption) {
    record.timestamp =
      typeof params.timestampOption === 'function'
        ? params.timestampOption(params.date)
        : params.date.toISOString();
  }

  record.level = params.level;

  if (params.prefix) {
    record.prefix = params.prefix;
  }

  record.message = params.message;

  if (params.context && Object.keys(params.context).length > 0) {
    record.context = params.context;
  }

  if (params.data !== undefined && params.data !== null) {
    record.data = params.data;
  }

  return JSON.stringify(record);
}
