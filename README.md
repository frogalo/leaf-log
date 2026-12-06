# LeafLogger

A lightweight, zero-dependency, customizable logger with colorful output and botanical icons for Node.js applications (JavaScript & TypeScript).

![LeafLogger Preview](https://raw.githubusercontent.com/frogalo/leaf-log/refs/heads/main/preview.png)

- [Features](#features)
- [Installation](#installation)
- [Usage](#usage)
  - [Basic Usage](#basic-usage)
  - [TypeScript Support](#typescript-support)
  - [Object & Error Logging](#object--error-logging)
  - [Scoped / Child Loggers](#scoped--child-loggers)
  - [Structured JSON Output](#structured-json-output)
  - [Performance Timers](#performance-timers)
  - [Sensitive Data Redaction](#sensitive-data-redaction)
  - [Custom Transports & stderr Routing](#custom-transports--stderr-routing)
  - [Promise Handling](#promise-handling)
  - [Customizing Icons, Colors & Timestamps](#customizing-icons-colors--timestamps)
  - [Runtime Configuration Updates](#runtime-configuration-updates)
- [Configuration Options](#configuration-options)
- [Log Levels Reference](#log-levels-reference)
- [License](#license)

## Features

- Colorful terminal output with RGB precision and automatic `NO_COLOR` / `FORCE_COLOR` / TTY detection
- Botanical emoji icons for visual distinction (`🥀 🍁 🍂 🍃 🌿 🌱 🌾`)
- Full set of log levels: `fatal`, `error`, `warn`, `info`, `success`, `debug`, `trace`, and `silent`
- Rich, circular-safe serialization for `Error` (with stack & `cause`), `BigInt`, `Map`, `Set`, `Date`, `RegExp`, `Buffer`, `Symbol`, and functions
- Automatic concurrent Promise / thenable resolution with awaitable async logging
- Scoped child loggers (`logger.child(...)`) with composed prefixes and inherited context
- Structured JSON (NDJSON) output mode for production log pipelines
- Built-in performance timers (`time` / `timeEnd` and concurrent `startTimer`)
- Recursive sensitive field redaction (case-insensitive strings & `RegExp`)
- Custom transports and optional `stderr` stream routing
- First-class TypeScript support (written in TypeScript, ships compiled ESM JS + `.d.ts` definitions)
- Zero runtime dependencies

## Installation

```bash
npm install leaf-logger
```

> Requires Node.js `>=18.0.0`. LeafLogger is an ES Module and works seamlessly in both JavaScript and TypeScript projects.

## Usage

### Basic Usage

```javascript
import LeafLogger from 'leaf-logger';

const logger = LeafLogger();

logger.fatal('Unrecoverable crash');
logger.error('This is an error');
logger.warn('This is a warning');
logger.info('This is an info message');
logger.success('This is a success message');
logger.debug('This is a debug message'); // Visible when level is 'debug'/'trace' or debug: true
logger.trace('Fine-grained trace detail'); // Visible when level is 'trace'
```

You can also use the named `createLogger` alias or the ready-to-use default `logger` singleton:

```javascript
import { createLogger, logger } from 'leaf-logger';

logger.info('Quick log with default settings');

const custom = createLogger({ level: 'debug', prefix: 'App' });
custom.debug('Ready');
```

### TypeScript Support

LeafLogger is written in TypeScript and ships built-in `.d.ts` definitions—no `@types` package needed.

```typescript
import LeafLogger, { type Logger, type LoggerConfig } from 'leaf-logger';

const config: LoggerConfig = {
  level: 'debug',
  timestamp: 'iso',
};

const logger: Logger = LeafLogger(config);
logger.info('Hello TypeScript!');
```

### Object & Error Logging

LeafLogger formats objects with vertical borders and safely handles `Error` instances (including `stack`, `cause`, and custom properties), circular references, `BigInt`, `Map`, `Set`, `Date`, `RegExp`, and `Buffer`.

```javascript
const logger = LeafLogger({ level: 'debug' });

logger.info('User login', {
  userId: 12345n,
  username: 'john_doe',
  roles: new Set(['admin', 'editor']),
});

// Log an Error directly or as the second argument
try {
  throw new Error('Connection timeout', {
    cause: new Error('ECONNREFUSED'),
  });
} catch (err) {
  logger.error('Database connection failed', err);
  // or simply: logger.error(err);
}
```

### Scoped / Child Loggers

Create scoped loggers with nested prefixes and persistent contextual metadata. Child loggers automatically inherit parent configuration updates unless overridden locally.

```javascript
const root = LeafLogger({
  prefix: 'API',
  context: { service: 'billing' },
});

const auth = root.child('Auth');
const oauth = auth.child({
  prefix: 'OAuth',
  context: { provider: 'github' },
});

oauth.info('Token issued', { userId: 42 });
// [MM/DD/YYYY, HH:MM:SS] [API:Auth:OAuth] 🍃 Token issued
// │ {
// │   "service": "billing",
// │   "provider": "github",
// │   "userId": 42
// │ }
```

### Structured JSON Output

Switch to single-line NDJSON output for production log aggregators (Datadog, CloudWatch, Loki, ELK):

```javascript
const logger = LeafLogger({
  format: process.env.NODE_ENV === 'production' ? 'json' : 'pretty',
  prefix: 'Billing',
  context: { env: 'prod' },
});

logger.info('Charge succeeded', { amount: 2500 });
// {"timestamp":"2026-05-10T14:30:45.123Z","level":"info","prefix":"Billing","message":"Charge succeeded","context":{"env":"prod"},"data":{"amount":2500}}
```

### Performance Timers

Measure durations with labeled timers or isolated timer handles (safe for concurrent async tasks):

```javascript
// Labeled timer
logger.time('db-query');
await runQuery();
const elapsedMs = logger.timeEnd('db-query'); // logs: 🍃 db-query (14.23ms)

// Concurrent-safe timer handle
const stop = logger.startTimer('fetch-users');
const users = await fetchUsers();
stop({ count: users.length }, 'success'); // logs: 🌿 fetch-users (42.10ms) + data
```

### Sensitive Data Redaction

Automatically redact sensitive fields recursively across objects, `Map`s, and `Error` properties without mutating your original data:

```javascript
const logger = LeafLogger({
  redact: ['password', 'authorization', /api[_-]?key/i],
  redactReplacement: '[REDACTED]',
});

logger.info('Auth payload', {
  username: 'alice',
  password: 'super-secret',
  nested: { apiKey: 'sk-live-123' },
});
// password and nested.apiKey are logged as "[REDACTED]"
```

### Custom Transports & stderr Routing

By default, all levels write to `console.log` (for v2.0 compatibility). Enable `useStderr: true` to route `fatal`/`error` to `console.error` and `warn` to `console.warn`, or provide custom transports:

```javascript
import LeafLogger, { createConsoleTransport } from 'leaf-logger';

const entries = [];

const logger = LeafLogger({
  transports: [
    createConsoleTransport({ useStderr: true }),
    async (entry) => {
      entries.push(entry);
      // Forward entry.level, entry.message, entry.data, entry.formatted to a file or remote sink
    },
  ],
});

await logger.error('Payment failed', { orderId: 'ord_123' });
```

### Promise Handling

LeafLogger detects promises and thenables anywhere inside logged data or context, resolves them concurrently before formatting, and returns a `Promise<void>` you can `await`. Individual rejected promises are captured inline (`[Rejected]`) so sibling fields are never lost.

```javascript
const logger = LeafLogger();

await logger.info('API response received', {
  statusCode: 200,
  user: Promise.resolve({ id: 123, name: 'John Doe' }),
  metrics: Promise.reject(new Error('Metrics timeout')),
});
```

### Customizing Icons, Colors & Timestamps

LeafLogger defaults to its signature botanical `'emoji'` preset and also includes lightweight built-in `iconStyle` presets (`'emoji'`, `'minimal'`, `'badge'`, `'ascii'`, `'nerd'`) with dimmed secondary chrome for a clean, modern terminal aesthetic:

```javascript
const logger = LeafLogger({
  iconStyle: 'minimal', // 'emoji' (default) | 'minimal' | 'badge' | 'ascii' | 'nerd'
  timestamp: 'time', // true | false | 'locale' | 'iso' | 'time' | (date) => string
  colors: 'auto', // 'auto' respects FORCE_COLOR, NO_COLOR, and stdout.isTTY
  customIcons: { info: '🚀', success: '✅' }, // Optional per-level overrides
  customColors: { info: '\x1b[36m' },
});
```

| `iconStyle` | Icons (`fatal` / `error` / `warn` / `info` / `success` / `debug` / `trace`) | Notes                                                                          |
| ----------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `'emoji'`   | `🥀` `🍁` `🍂` `🍃` `🌿` `🌱` `🌾`                                          | Default signature botanical theme (v2.0 compatible)                            |
| `'minimal'` | `◉` `✖` `▲` `◆` `✔` `◇` `·`                                                 | Monochrome 1-cell Unicode symbols inheriting your RGB palette + dimmed borders |
| `'badge'`   | `FATAL` `ERROR` `WARN ` `INFO ` `DONE ` `DEBUG` `TRACE`                     | Fixed-width aligned soft RGB pills (falls back to `[INFO ]` without color)     |
| `'ascii'`   | `[X]` `[!]` `[W]` `[i]` `[+]` `[*]` `[.]`                                   | Pure 7-bit ASCII for legacy terminals & CI logs                                |
| `'nerd'`    | Nerd Font FontAwesome glyphs (leaf `\uf06c`, check, flame, bug, etc.)       | Opt-in for terminals with a Nerd Font installed                                |

### Runtime Configuration Updates

Update configuration dynamically and inspect the current snapshot with `getConfig()`:

```javascript
const logger = LeafLogger({ level: 'info' });

logger.updateConfig({ level: 'debug', colors: false });
console.log(logger.getConfig().level); // 'debug'
```

## Configuration Options

| Option              | Type                                                                                    | Default        | Description                                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------- |
| `level`             | `'silent' \| 'fatal' \| 'error' \| 'warn' \| 'info' \| 'success' \| 'debug' \| 'trace'` | `'info'`       | Minimum log level to display (`'silent'` disables all output)                                                  |
| `timestamp`         | `boolean \| 'locale' \| 'iso' \| 'time' \| ((date: Date) => string)`                    | `true`         | Timestamp display or custom formatter                                                                          |
| `colors`            | `boolean \| 'auto'`                                                                     | `'auto'`       | Enable/disable ANSI colors, or `'auto'` for `FORCE_COLOR` / `NO_COLOR` / TTY detection                         |
| `icons`             | `boolean`                                                                               | `true`         | Show/hide level icons/badges                                                                                   |
| `iconStyle`         | `'emoji' \| 'minimal' \| 'badge' \| 'ascii' \| 'nerd'`                                  | `'emoji'`      | Built-in icon & visual layout preset                                                                           |
| `debug`             | `boolean \| undefined`                                                                  | `undefined`    | Optional explicit override for `debug` logs (`true` always shows, `false` always hides, unset follows `level`) |
| `format`            | `'pretty' \| 'json'`                                                                    | `'pretty'`     | Human-readable colored terminal logs or single-line NDJSON                                                     |
| `prefix`            | `string`                                                                                | `undefined`    | Scope/namespace prefix shown in brackets (`[Prefix]`)                                                          |
| `context`           | `Record<string, unknown>`                                                               | `undefined`    | Persistent key-value metadata included with every log entry                                                    |
| `redact`            | `Array<string \| RegExp>`                                                               | `[]`           | Keys (case-insensitive) or regex patterns to redact recursively                                                |
| `redactReplacement` | `string`                                                                                | `'[REDACTED]'` | Replacement string for redacted fields                                                                         |
| `maxDepth`          | `number`                                                                                | `10`           | Maximum object nesting depth during serialization                                                              |
| `customIcons`       | `Partial<Record<LogLevel, string>>`                                                     | `{}`           | Override icons for specific log levels                                                                         |
| `customColors`      | `Partial<ColorPalette>`                                                                 | `{}`           | Override ANSI color codes for specific levels or tokens                                                        |
| `useStderr`         | `boolean`                                                                               | `false`        | Route `fatal`/`error` to `console.error` and `warn` to `console.warn`                                          |
| `transports`        | `Transport[]`                                                                           | `undefined`    | Custom output transport functions (replaces default console transport when provided)                           |

## Log Levels Reference

| Priority | Level     | Color        | Icon | Use Case                                         |
| -------- | --------- | ------------ | ---- | ------------------------------------------------ |
| `-1`     | `silent`  | —            | —    | Config-only level that suppresses all log output |
| `0`      | `fatal`   | Bold Crimson | 🥀   | Unrecoverable crashes and critical failures      |
| `1`      | `error`   | Red          | 🍁   | Errors and operational failures                  |
| `2`      | `warn`    | Amber        | 🍂   | Warnings and non-critical issues                 |
| `3`      | `info`    | Sky Blue     | 🍃   | General informational messages                   |
| `3`      | `success` | Mint Green   | 🌿   | Successful operations and positive confirmations |
| `4`      | `debug`   | Lavender     | 🌱   | Detailed debugging information                   |
| `5`      | `trace`   | Soft Slate   | 🌾   | High-verbosity diagnostic tracing                |

## License

MIT © 2025
