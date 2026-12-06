import type { SerializeOptions } from './types.js';

const DEFAULT_MAX_DEPTH = 10;
const DEFAULT_REDACT_REPLACEMENT = '[REDACTED]';

/**
 * Checks whether a value is a Promise or thenable (works across realms).
 */
export function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

/**
 * Checks whether a value contains any Promise or thenable (circular-safe).
 */
export function hasPromises(
  value: unknown,
  maxDepth: number = DEFAULT_MAX_DEPTH
): boolean {
  const seen = new WeakSet<object>();

  function visit(current: unknown, depth: number): boolean {
    if (isThenable(current)) return true;
    if (current === null || typeof current !== 'object') return false;
    if (depth >= maxDepth) return false;

    if (
      current instanceof Date ||
      current instanceof RegExp ||
      current instanceof Error ||
      current instanceof ArrayBuffer ||
      ArrayBuffer.isView(current)
    ) {
      return false;
    }

    if (seen.has(current)) return false;
    seen.add(current);

    if (Array.isArray(current)) {
      return current.some((item) => visit(item, depth + 1));
    }

    if (current instanceof Set) {
      for (const item of current) {
        if (visit(item, depth + 1)) return true;
      }
      return false;
    }

    if (current instanceof Map) {
      for (const [k, v] of current.entries()) {
        if (visit(k, depth + 1) || visit(v, depth + 1)) return true;
      }
      return false;
    }

    for (const val of Object.values(current as Record<string, unknown>)) {
      if (visit(val, depth + 1)) return true;
    }
    return false;
  }

  return visit(value, 0);
}

/**
 * Recursively and concurrently resolves promises/thenables within an object, array, Map, or Set.
 * Handles circular references, preserves built-in types (Date, Error, RegExp, Buffer),
 * and captures individual promise rejections without discarding sibling data.
 */
export async function resolveNestedPromises(
  value: unknown,
  maxDepth: number = DEFAULT_MAX_DEPTH
): Promise<unknown> {
  const ancestors = new Set<object>();

  async function resolve(current: unknown, depth: number): Promise<unknown> {
    if (current === null || current === undefined) return current;

    if (isThenable(current)) {
      try {
        const awaited = await current;
        return await resolve(awaited, depth);
      } catch (reason: unknown) {
        return { '[Rejected]': reason };
      }
    }

    if (typeof current !== 'object') return current;

    if (
      current instanceof Date ||
      current instanceof RegExp ||
      current instanceof Error ||
      current instanceof ArrayBuffer ||
      ArrayBuffer.isView(current)
    ) {
      return current;
    }

    if (ancestors.has(current)) return '[Circular]';
    if (depth >= maxDepth) return '[MaxDepth]';

    ancestors.add(current);
    try {
      if (Array.isArray(current)) {
        return await Promise.all(
          current.map((item) => resolve(item, depth + 1))
        );
      }

      if (current instanceof Set) {
        const items = await Promise.all(
          Array.from(current).map((item) => resolve(item, depth + 1))
        );
        return new Set(items);
      }

      if (current instanceof Map) {
        const entries = await Promise.all(
          Array.from(current.entries()).map(
            async ([k, v]): Promise<[unknown, unknown]> => [
              await resolve(k, depth + 1),
              await resolve(v, depth + 1),
            ]
          )
        );
        return new Map(entries);
      }

      const entries = await Promise.all(
        Object.entries(current as Record<string, unknown>).map(
          async ([k, v]): Promise<[string, unknown]> => [
            k,
            await resolve(v, depth + 1),
          ]
        )
      );
      return Object.fromEntries(entries);
    } finally {
      ancestors.delete(current);
    }
  }

  return resolve(value, 0);
}

/**
 * Tests whether a property key matches any configured redaction pattern.
 */
export function isRedactedKey(
  key: string,
  patterns: Array<string | RegExp>
): boolean {
  if (patterns.length === 0) return false;
  const lowerKey = key.toLowerCase();

  for (const pattern of patterns) {
    if (typeof pattern === 'string') {
      if (pattern.toLowerCase() === lowerKey) return true;
    } else {
      pattern.lastIndex = 0;
      if (pattern.test(key)) return true;
    }
  }

  return false;
}

/**
 * Converts arbitrary JS values into JSON-safe structures while handling
 * Error, BigInt, Map, Set, Date, RegExp, Buffer, Symbol, Function,
 * circular references, max depth, and sensitive field redaction.
 */
export function normalizeData(
  value: unknown,
  options: SerializeOptions = {}
): unknown {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const redact = options.redact ?? [];
  const redactReplacement =
    options.redactReplacement ?? DEFAULT_REDACT_REPLACEMENT;
  const splitErrorStack = options.splitErrorStack ?? false;

  const ancestors = new Set<object>();

  function normalize(current: unknown, depth: number): unknown {
    if (current === null || current === undefined) return current;

    switch (typeof current) {
      case 'string':
      case 'boolean':
        return current;
      case 'number':
        return Number.isFinite(current) ? current : String(current);
      case 'bigint':
        return `${current.toString()}n`;
      case 'symbol':
        return current.toString();
      case 'function':
        return `[Function: ${current.name || 'anonymous'}]`;
      default:
        break;
    }

    if (current instanceof Date) {
      return Number.isNaN(current.getTime())
        ? 'Invalid Date'
        : current.toISOString();
    }

    if (current instanceof RegExp) {
      return current.toString();
    }

    if (Buffer.isBuffer(current)) {
      return `[Buffer (${current.byteLength} bytes)]`;
    }

    if (ArrayBuffer.isView(current)) {
      const name = current.constructor?.name || 'TypedArray';
      return `[${name} (${current.byteLength} bytes)]`;
    }

    if (current instanceof ArrayBuffer) {
      return `[ArrayBuffer (${current.byteLength} bytes)]`;
    }

    const obj = current as object;
    if (ancestors.has(obj)) return '[Circular]';
    if (depth >= maxDepth) return '[MaxDepth]';

    ancestors.add(obj);
    try {
      if (current instanceof Error) {
        const serialized: Record<string, unknown> = {
          name: current.name,
          message: current.message,
        };

        if (current.stack) {
          serialized.stack = splitErrorStack
            ? current.stack.split('\n').map((line) => line.trim())
            : current.stack;
        }

        if ('cause' in current && current.cause !== undefined) {
          serialized.cause = normalize(current.cause, depth + 1);
        }

        for (const key of Object.keys(current)) {
          if (key === 'name' || key === 'message' || key === 'stack') continue;
          if (isRedactedKey(key, redact)) {
            serialized[key] = redactReplacement;
          } else {
            serialized[key] = normalize(
              (current as unknown as Record<string, unknown>)[key],
              depth + 1
            );
          }
        }

        return serialized;
      }

      if (Array.isArray(current)) {
        return current.map((item) => normalize(item, depth + 1));
      }

      if (current instanceof Set) {
        return Array.from(current).map((item) => normalize(item, depth + 1));
      }

      if (current instanceof Map) {
        const entries = Array.from(current.entries());
        const allPrimitiveKeys = entries.every(
          ([k]) =>
            typeof k === 'string' ||
            typeof k === 'number' ||
            typeof k === 'boolean' ||
            typeof k === 'bigint'
        );

        if (allPrimitiveKeys) {
          const mapObj: Record<string, unknown> = {};
          for (const [k, v] of entries) {
            const keyStr = String(k);
            mapObj[keyStr] = isRedactedKey(keyStr, redact)
              ? redactReplacement
              : normalize(v, depth + 1);
          }
          return mapObj;
        }

        return entries.map(([k, v]) => [
          normalize(k, depth + 1),
          normalize(v, depth + 1),
        ]);
      }

      const result: Record<string, unknown> = {};
      for (const key of Object.keys(current as Record<string, unknown>)) {
        if (isRedactedKey(key, redact)) {
          result[key] = redactReplacement;
          continue;
        }

        try {
          const val = (current as Record<string, unknown>)[key];
          result[key] = normalize(val, depth + 1);
        } catch {
          result[key] = '[Unreadable]';
        }
      }
      return result;
    } finally {
      ancestors.delete(obj);
    }
  }

  return normalize(value, 0);
}

/**
 * Formats a direct Error instance into clean bordered lines for pretty terminal output.
 */
function formatErrorPretty(error: Error, options: SerializeOptions): string {
  const lines: string[] = [];

  if (error.stack) {
    for (const line of error.stack.split('\n')) {
      lines.push(`│ ${line}`);
    }
  } else {
    lines.push(`│ ${error.name}: ${error.message}`);
  }

  const extras: Record<string, unknown> = {};
  const redact = options.redact ?? [];
  const redactReplacement =
    options.redactReplacement ?? DEFAULT_REDACT_REPLACEMENT;

  if ('cause' in error && error.cause !== undefined) {
    extras.cause = normalizeData(error.cause, {
      ...options,
      splitErrorStack: true,
    });
  }

  for (const key of Object.keys(error)) {
    if (key === 'name' || key === 'message' || key === 'stack') continue;
    extras[key] = isRedactedKey(key, redact)
      ? redactReplacement
      : normalizeData((error as unknown as Record<string, unknown>)[key], {
          ...options,
          splitErrorStack: true,
        });
  }

  if (Object.keys(extras).length > 0) {
    const serializedExtras = JSON.stringify(extras, null, 2);
    if (serializedExtras) {
      for (const line of serializedExtras.split('\n')) {
        lines.push(`│ ${line}`);
      }
    }
  }

  return lines.join('\n');
}

/**
 * Formats data into a bordered string representation for pretty output.
 * Returns `null` when `data` is `null` or `undefined`.
 */
export function processData(
  data: unknown,
  options: SerializeOptions = {}
): string | null {
  if (data === null || data === undefined) return null;

  try {
    if (data instanceof Error) {
      return formatErrorPretty(data, options);
    }

    const normalized = normalizeData(data, {
      ...options,
      splitErrorStack: options.splitErrorStack ?? true,
    });

    const json = JSON.stringify(normalized, null, 2);
    if (json === undefined) {
      return `│ ${String(normalized)}`;
    }

    return json
      .split('\n')
      .map((line) => `│ ${line}`)
      .join('\n');
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return `│ [Error serializing data]: ${message}`;
  }
}
