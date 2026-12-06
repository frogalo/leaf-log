import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  hasPromises,
  isRedactedKey,
  normalizeData,
  processData,
  resolveNestedPromises,
} from '../dist/index.js';

describe('Serializer', () => {
  describe('normalizeData & processData', () => {
    it('returns null for null and undefined in processData', () => {
      assert.equal(processData(null), null);
      assert.equal(processData(undefined), null);
    });

    it('serializes Error with name, message, stack, cause, and custom properties', () => {
      const rootCause = new TypeError('Bad input');
      const err = new Error('Request failed', { cause: rootCause });
      err.statusCode = 400;

      const normalized = normalizeData(err);
      assert.equal(normalized.name, 'Error');
      assert.equal(normalized.message, 'Request failed');
      assert.equal(typeof normalized.stack, 'string');
      assert.equal(normalized.statusCode, 400);
      assert.equal(normalized.cause.name, 'TypeError');
      assert.equal(normalized.cause.message, 'Bad input');

      const pretty = processData(err);
      assert.match(pretty, /│ Error: Request failed/);
      assert.match(pretty, /"statusCode": 400/);
      assert.match(pretty, /"Bad input"/);
    });

    it('handles circular references while preserving shared DAG references', () => {
      const shared = { id: 1 };
      const obj = { a: shared, b: shared };
      obj.self = obj;

      const normalized = normalizeData(obj);
      assert.deepEqual(normalized.a, { id: 1 });
      assert.deepEqual(normalized.b, { id: 1 });
      assert.equal(normalized.self, '[Circular]');
    });

    it('serializes BigInt, Date, RegExp, Map, Set, Symbol, Function, Buffer, and special numbers', () => {
      const date = new Date('2026-01-15T12:00:00.000Z');
      const invalidDate = new Date('not-a-date');
      function myHelper() {}

      const input = {
        big: 9007199254740993n,
        date,
        invalidDate,
        regex: /leaf-\d+/gi,
        map: new Map([
          ['a', 1],
          ['b', 2],
        ]),
        objKeyMap: new Map([[{ k: 1 }, 'val']]),
        set: new Set(['x', 'y']),
        sym: Symbol('leaf'),
        fn: myHelper,
        anonFn: () => {},
        buf: Buffer.from('hello'),
        u8: new Uint8Array([1, 2, 3]),
        nanVal: Number.NaN,
        infVal: Number.POSITIVE_INFINITY,
      };

      const normalized = normalizeData(input);
      assert.equal(normalized.big, '9007199254740993n');
      assert.equal(normalized.date, '2026-01-15T12:00:00.000Z');
      assert.equal(normalized.invalidDate, 'Invalid Date');
      assert.equal(normalized.regex, '/leaf-\\d+/gi');
      assert.deepEqual(normalized.map, { a: 1, b: 2 });
      assert.deepEqual(normalized.objKeyMap, [[{ k: 1 }, 'val']]);
      assert.deepEqual(normalized.set, ['x', 'y']);
      assert.equal(normalized.sym, 'Symbol(leaf)');
      assert.equal(normalized.fn, '[Function: myHelper]');
      assert.equal(normalized.anonFn, '[Function: anonFn]');
      assert.equal(normalized.buf, '[Buffer (5 bytes)]');
      assert.equal(normalized.u8, '[Uint8Array (3 bytes)]');
      assert.equal(normalized.nanVal, 'NaN');
      assert.equal(normalized.infVal, 'Infinity');
    });

    it('enforces maxDepth cleanly', () => {
      const deep = { a: { b: { c: { d: 'too deep' } } } };
      const normalized = normalizeData(deep, { maxDepth: 2 });
      assert.deepEqual(normalized, { a: { b: '[MaxDepth]' } });
    });

    it('handles throwing property getters safely', () => {
      const tricky = {};
      Object.defineProperty(tricky, 'boom', {
        enumerable: true,
        get() {
          throw new Error('getter exploded');
        },
      });
      const normalized = normalizeData(tricky);
      assert.deepEqual(normalized, { boom: '[Unreadable]' });
    });
  });

  describe('Sensitive field redaction', () => {
    it('redacts string keys case-insensitively and RegExp patterns (including /g)', () => {
      const patterns = ['password', /api[_-]?key/gi];
      assert.equal(isRedactedKey('Password', patterns), true);
      assert.equal(isRedactedKey('api_key', patterns), true);
      assert.equal(isRedactedKey('apiKey', patterns), true);
      assert.equal(isRedactedKey('username', patterns), false);

      const original = {
        username: 'alice',
        Password: 'secret',
        nested: {
          api_key: 'k1',
          apiKey: 'k2',
          safe: true,
        },
        headers: new Map([
          ['Authorization', 'Bearer xyz'],
          ['Content-Type', 'application/json'],
        ]),
      };

      const normalized = normalizeData(original, {
        redact: ['password', 'authorization', /api[_-]?key/gi],
        redactReplacement: '***',
      });

      assert.equal(normalized.username, 'alice');
      assert.equal(normalized.Password, '***');
      assert.equal(normalized.nested.api_key, '***');
      assert.equal(normalized.nested.apiKey, '***');
      assert.equal(normalized.nested.safe, true);
      assert.equal(normalized.headers.Authorization, '***');
      assert.equal(normalized.headers['Content-Type'], 'application/json');

      // Ensure original object was never mutated
      assert.equal(original.Password, 'secret');
      assert.equal(original.nested.api_key, 'k1');
    });
  });

  describe('Promise detection & concurrent resolution', () => {
    it('does not overflow stack on circular references in hasPromises and resolveNestedPromises', async () => {
      const cyclic = { name: 'loop' };
      cyclic.self = cyclic;

      assert.equal(hasPromises(cyclic), false);

      const cyclicWithPromise = { p: Promise.resolve(42) };
      cyclicWithPromise.self = cyclicWithPromise;
      assert.equal(hasPromises(cyclicWithPromise), true);

      const resolved = await resolveNestedPromises(cyclicWithPromise);
      assert.equal(resolved.p, 42);
      assert.equal(resolved.self, '[Circular]');
    });

    it('preserves Date, RegExp, Error, and Buffer when resolving sibling promises', async () => {
      const now = new Date('2026-06-01T00:00:00.000Z');
      const err = new Error('oops');
      const regex = /abc/;
      const buf = Buffer.from('hi');

      const resolved = await resolveNestedPromises({
        date: now,
        err,
        regex,
        buf,
        val: Promise.resolve('done'),
      });

      assert.equal(resolved.date, now);
      assert.equal(resolved.err, err);
      assert.equal(resolved.regex, regex);
      assert.equal(resolved.buf, buf);
      assert.equal(resolved.val, 'done');
    });

    it('resolves custom thenables, Maps, Sets, and arrays concurrently', async () => {
      const customThenable = {
        then(resolve) {
          resolve('from-thenable');
        },
      };

      const input = {
        thenable: customThenable,
        arr: [Promise.resolve(1), Promise.resolve(2)],
        set: new Set([Promise.resolve('s1')]),
        map: new Map([['k', Promise.resolve('v')]]),
      };

      assert.equal(hasPromises(input), true);
      const resolved = await resolveNestedPromises(input);

      assert.equal(resolved.thenable, 'from-thenable');
      assert.deepEqual(resolved.arr, [1, 2]);
      assert.deepEqual(Array.from(resolved.set), ['s1']);
      assert.equal(resolved.map.get('k'), 'v');
    });
  });
});
