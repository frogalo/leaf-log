/**
 * Available log method levels in LeafLogger.
 */
export type LogLevel =
  'fatal' | 'error' | 'warn' | 'info' | 'success' | 'debug' | 'trace';

/**
 * Valid configuration values for `level`, including `'silent'` to disable all output.
 */
export type ConfigLogLevel = LogLevel | 'silent';

/**
 * Color output mode:
 * - `true`: Always emit ANSI color codes
 * - `false`: Never emit ANSI color codes
 * - `'auto'`: Respect `FORCE_COLOR`, `NO_COLOR`, and `process.stdout.isTTY`
 */
export type ColorMode = boolean | 'auto';

/**
 * Output serialization format.
 */
export type OutputFormat = 'pretty' | 'json';

/**
 * Built-in icon & visual layout presets for pretty terminal output.
 * - `'emoji'`: Signature botanical leaf emojis (default, v2.0 compatible)
 * - `'minimal'`: Crisp 1-cell monochrome Unicode symbols that inherit level RGB colors
 * - `'badge'`: Fixed-width aligned level pills with soft RGB styling
 * - `'ascii'`: Pure 7-bit ASCII symbols for legacy terminals and CI logs
 * - `'nerd'`: Opt-in Nerd Font vector glyphs (requires a Nerd Font in your terminal)
 */
export type IconStyle = 'emoji' | 'minimal' | 'badge' | 'ascii' | 'nerd';

/**
 * Timestamp formatting strategy.
 */
export type TimestampFormat =
  boolean | 'locale' | 'iso' | 'time' | ((date: Date) => string);

/**
 * ANSI color escape sequences used by the pretty formatter.
 */
export interface ColorPalette {
  fatal: string;
  error: string;
  warn: string;
  info: string;
  success: string;
  debug: string;
  trace: string;
  reset: string;
  dim: string;
  timestamp: string;
  prefix: string;
}

/**
 * Structured representation of a single log event passed to transports.
 */
export interface LogEntry {
  /** Severity level of the log entry */
  level: LogLevel;
  /** Primary log message */
  message: string;
  /** Timestamp captured when the log call was initiated */
  timestamp: Date;
  /** Formatted timestamp string (empty string if timestamps are disabled) */
  formattedTimestamp: string;
  /** Optional scope/namespace prefix */
  prefix?: string;
  /** Normalized/redacted data payload, if provided */
  data?: unknown;
  /** Normalized/redacted persistent context from logger/child config, if any */
  context?: Record<string, unknown>;
  /** Final formatted string ready for console/stream output */
  formatted: string;
}

/**
 * Custom output handler invoked for every emitted log entry.
 */
export type Transport = (entry: LogEntry) => void | Promise<void>;

/**
 * User configuration options for creating or updating a LeafLogger instance.
 */
export interface LoggerConfig {
  /** Minimum log level to display (default: `'info'`) */
  level?: ConfigLogLevel;
  /** Timestamp formatting option or custom formatter (default: `true`) */
  timestamp?: TimestampFormat;
  /** Enable/disable ANSI colors, or `'auto'` for NO_COLOR/FORCE_COLOR/TTY detection (default: `'auto'`) */
  colors?: ColorMode;
  /** Show/hide level icons/badges (default: `true`) */
  icons?: boolean;
  /** Built-in icon preset: `'emoji'` | `'minimal'` | `'badge'` | `'ascii'` | `'nerd'` (default: `'emoji'`) */
  iconStyle?: IconStyle;
  /**
   * Independent override for debug messages:
   * - `true`: Always show debug logs (unless `level` is `'silent'`)
   * - `false`: Never show debug logs, even when `level` is `'debug'` or `'trace'`
   * - `undefined`: Follow `level` normally
   */
  debug?: boolean;
  /** Output format: `'pretty'` for human-readable terminal logs or `'json'` for NDJSON (default: `'pretty'`) */
  format?: OutputFormat;
  /** Optional scope prefix displayed in brackets, e.g. `'Auth'` -> `[Auth]` */
  prefix?: string;
  /** Persistent key-value metadata included with every log entry */
  context?: Record<string, unknown>;
  /** Key names (case-insensitive) or RegExp patterns to redact in logged data and context */
  redact?: Array<string | RegExp>;
  /** Replacement string used for redacted fields (default: `'[REDACTED]'`) */
  redactReplacement?: string;
  /** Maximum object nesting depth during serialization (default: `10`) */
  maxDepth?: number;
  /** Partial icon overrides merged with the active icon preset */
  customIcons?: Partial<Record<LogLevel, string>>;
  /** Partial ANSI color overrides merged with the default palette */
  customColors?: Partial<ColorPalette>;
  /**
   * When `true`, routes `fatal`/`error` to `console.error` and `warn` to `console.warn`.
   * Defaults to `false` (uses `console.log` for all levels) for v2.0 compatibility.
   */
  useStderr?: boolean;
  /** Custom output transports. When provided, overrides the default console transport */
  transports?: Transport[];
}

/**
 * Fully resolved internal configuration snapshot.
 */
export interface ResolvedLoggerConfig {
  level: ConfigLogLevel;
  timestamp: TimestampFormat;
  colors: ColorMode;
  icons: boolean;
  iconStyle: IconStyle;
  debug: boolean | undefined;
  format: OutputFormat;
  prefix: string | undefined;
  context: Record<string, unknown> | undefined;
  redact: Array<string | RegExp>;
  redactReplacement: string;
  maxDepth: number;
  customIcons: Partial<Record<LogLevel, string>>;
  customColors: Partial<ColorPalette>;
  useStderr: boolean;
  transports: Transport[] | undefined;
}

/**
 * Options for creating a scoped child logger via `logger.child(...)`.
 */
export type ChildLoggerOptions = string | LoggerConfig;

/**
 * Function signature for each level logging method (`info`, `error`, etc.).
 * Returns `void` for synchronous logs or a `Promise<void>` when resolving async promises or async transports.
 */
export type LogMethod = (
  message: unknown,
  data?: unknown
) => void | Promise<void>;

/**
 * Handle returned by `logger.startTimer(label)` to complete timing and log the duration.
 */
export type StopTimer = (data?: unknown, level?: LogLevel) => number;

/**
 * LeafLogger instance API.
 */
export interface Logger {
  fatal: LogMethod;
  error: LogMethod;
  warn: LogMethod;
  info: LogMethod;
  success: LogMethod;
  debug: LogMethod;
  trace: LogMethod;
  /** Log a message with an explicit level */
  log: (
    level: LogLevel,
    message: unknown,
    data?: unknown
  ) => void | Promise<void>;
  /** Dynamically update configuration options on this logger */
  updateConfig: (newConfig: Partial<LoggerConfig>) => void;
  /** Retrieve a snapshot of the current effective configuration */
  getConfig: () => ResolvedLoggerConfig;
  /** Create a scoped child logger with an optional prefix and/or config overrides */
  child: (options: ChildLoggerOptions) => Logger;
  /** Start a named performance timer */
  time: (label: string) => void;
  /** End a named performance timer, log elapsed duration, and return duration in milliseconds */
  timeEnd: (
    label: string,
    data?: unknown,
    level?: LogLevel
  ) => number | undefined;
  /** Start an isolated timer and return a stop function (safe for concurrent operations) */
  startTimer: (label: string) => StopTimer;
}

/**
 * Options controlling data serialization and redaction.
 */
export interface SerializeOptions {
  maxDepth?: number;
  redact?: Array<string | RegExp>;
  redactReplacement?: string;
  splitErrorStack?: boolean;
}
