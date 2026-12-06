import { describe, it, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import LeafLogger, { createConsoleTransport } from '../dist/index.js';

describe('Transports', () => {
  let logMock;
  let warnMock;
  let errorMock;

  beforeEach(() => {
    logMock = mock.method(console, 'log', () => {});
    warnMock = mock.method(console, 'warn', () => {});
    errorMock = mock.method(console, 'error', () => {});
  });

  afterEach(() => {
    logMock.mock.restore();
    warnMock.mock.restore();
    errorMock.mock.restore();
  });

  it('routes error/fatal to console.error and warn to console.warn when useStderr is true', () => {
    const log = LeafLogger({ useStderr: true, level: 'trace' });
    log.fatal('Fatal');
    log.error('Err');
    log.warn('Warn');
    log.info('Info');
    log.success('Ok');

    assert.equal(errorMock.mock.callCount(), 2);
    assert.equal(warnMock.mock.callCount(), 1);
    assert.equal(logMock.mock.callCount(), 2);
  });

  it('invokes custom sync and async transports with structured LogEntry', async () => {
    const entries = [];
    const asyncEntries = [];

    const log = LeafLogger({
      prefix: 'Sync',
      context: { app: 'leaf' },
      transports: [
        (entry) => entries.push(entry),
        async (entry) => {
          await new Promise((r) => setTimeout(r, 5));
          asyncEntries.push(entry);
        },
      ],
    });

    await log.info('Hello transport', { id: 1 });

    assert.equal(logMock.mock.callCount(), 0);
    assert.equal(entries.length, 1);
    assert.equal(asyncEntries.length, 1);
    assert.equal(entries[0].level, 'info');
    assert.equal(entries[0].prefix, 'Sync');
    assert.equal(entries[0].message, 'Hello transport');
    assert.deepEqual(entries[0].context, { app: 'leaf' });
    assert.deepEqual(entries[0].data, { id: 1 });
    assert.ok(entries[0].timestamp instanceof Date);
    assert.equal(typeof entries[0].formatted, 'string');
  });

  it('allows combining createConsoleTransport with custom transports', () => {
    const captured = [];
    const log = LeafLogger({
      transports: [
        createConsoleTransport({ useStderr: true }),
        (entry) => captured.push(entry.message),
      ],
    });

    log.error('Dual output');
    assert.equal(errorMock.mock.callCount(), 1);
    assert.deepEqual(captured, ['Dual output']);
  });

  it('isolates sync and async transport failures without crashing', async () => {
    const delivered = [];
    const log = LeafLogger({
      transports: [
        () => {
          throw new Error('sync transport failed');
        },
        async () => {
          throw new Error('async transport failed');
        },
        (entry) => {
          delivered.push(entry.message);
        },
      ],
    });

    await log.info('Still delivered');
    assert.deepEqual(delivered, ['Still delivered']);
    assert.equal(errorMock.mock.callCount(), 2);
  });
});
