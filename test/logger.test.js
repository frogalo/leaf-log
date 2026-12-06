import { describe, it, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import LeafLogger, {
  createLogger,
  logger as defaultLogger,
} from '../dist/index.js';

describe('LeafLogger', () => {
  let logMock;
  let errorMock;
  let warnMock;

  beforeEach(() => {
    logMock = mock.method(console, 'log', () => {});
    errorMock = mock.method(console, 'error', () => {});
    warnMock = mock.method(console, 'warn', () => {});
  });

  afterEach(() => {
    logMock.mock.restore();
    errorMock.mock.restore();
    warnMock.mock.restore();
  });

  describe('Core logging & v2.0 compatibility', () => {
    it('logs info message with default config and icon', () => {
      const log = LeafLogger();
      log.info('Test message');

      assert.equal(logMock.mock.callCount(), 1);
      const output = logMock.mock.calls[0].arguments[0];
      assert.match(output, /Test message/);
      assert.match(output, /🍃/);
    });

    it('exports createLogger alias and default logger singleton', () => {
      assert.equal(createLogger, LeafLogger);
      assert.equal(typeof defaultLogger.info, 'function');
    });

    it('supports all log levels including fatal and trace', () => {
      const log = LeafLogger({
        level: 'trace',
        colors: false,
        timestamp: false,
      });
      log.fatal('Fatal msg');
      log.error('Error msg');
      log.warn('Warn msg');
      log.info('Info msg');
      log.success('Success msg');
      log.debug('Debug msg');
      log.trace('Trace msg');

      assert.equal(logMock.mock.callCount(), 7);
      const outputs = logMock.mock.calls.map((c) => c.arguments[0]);
      assert.equal(outputs[0], '🥀 Fatal msg');
      assert.equal(outputs[1], '🍁 Error msg');
      assert.equal(outputs[2], '🍂 Warn msg');
      assert.equal(outputs[3], '🍃 Info msg');
      assert.equal(outputs[4], '🌿 Success msg');
      assert.equal(outputs[5], '🌱 Debug msg');
      assert.equal(outputs[6], '🌾 Trace msg');
    });

    it('formats object data with vertical borders', () => {
      const log = LeafLogger({ timestamp: false, colors: false, icons: false });
      log.info('Data message', { key: 'value' });

      const output = logMock.mock.calls[0].arguments[0];
      assert.equal(output, 'Data message\n│ {\n│   "key": "value"\n│ }');
    });

    it('supports direct Error and direct object logging', () => {
      const log = LeafLogger({ timestamp: false, colors: false, icons: false });
      const err = new Error('Boom');
      log.error(err);
      log.info({ userId: 7 });

      assert.equal(logMock.mock.callCount(), 2);
      const errOut = logMock.mock.calls[0].arguments[0];
      assert.match(errOut, /^Boom\n│ Error: Boom/);

      const objOut = logMock.mock.calls[1].arguments[0];
      assert.equal(objOut, '│ {\n│   "userId": 7\n│ }');
    });

    it('updates config dynamically and returns isolated snapshot from getConfig', () => {
      const log = LeafLogger({ level: 'error' });
      log.info('Hidden info');
      assert.equal(logMock.mock.callCount(), 0);

      log.updateConfig({ level: 'info' });
      log.info('Visible info');
      assert.equal(logMock.mock.callCount(), 1);

      const snapshot = log.getConfig();
      assert.equal(snapshot.level, 'info');
      snapshot.level = 'silent';
      assert.equal(log.getConfig().level, 'info');
    });
  });

  describe('Log levels & debug flag behavior', () => {
    it('hides debug by default when level is info', () => {
      const log = LeafLogger();
      log.debug('Hidden debug');
      assert.equal(logMock.mock.callCount(), 0);
    });

    it('shows debug when debug: true even if level is info', () => {
      const log = LeafLogger({ level: 'info', debug: true });
      log.debug('Visible debug');
      assert.equal(logMock.mock.callCount(), 1);
      assert.match(logMock.mock.calls[0].arguments[0], /🌱/);
    });

    it('shows debug when level: debug and debug flag is omitted', () => {
      const log = LeafLogger({ level: 'debug' });
      log.debug('Debug via level');
      assert.equal(logMock.mock.callCount(), 1);
    });

    it('hides debug when debug: false explicitly overrides level: debug', () => {
      const log = LeafLogger({ level: 'debug', debug: false });
      log.debug('Suppressed debug');
      assert.equal(logMock.mock.callCount(), 0);
      log.info('Info still visible');
      assert.equal(logMock.mock.callCount(), 1);
    });

    it('silences all logs including debug when level is silent', () => {
      const log = LeafLogger({ level: 'silent', debug: true });
      log.fatal('Fatal');
      log.error('Error');
      log.debug('Debug');
      assert.equal(logMock.mock.callCount(), 0);
    });

    it('accepts case-insensitive level names and throws RangeError on invalid level or maxDepth', () => {
      const log = LeafLogger({ level: 'WARN' });
      log.info('Hidden');
      log.warn('Shown');
      assert.equal(logMock.mock.callCount(), 1);

      assert.throws(() => LeafLogger({ level: 'invalid' }), RangeError);
      assert.throws(() => log.updateConfig({ level: 'nope' }), RangeError);
      assert.throws(() => LeafLogger({ maxDepth: 0 }), RangeError);
      assert.throws(() => LeafLogger({ maxDepth: -2 }), RangeError);
    });
  });

  describe('Awaitable async promise logging', () => {
    it('returns a Promise that resolves after nested promises finish logging', async () => {
      const log = LeafLogger({ timestamp: false, colors: false, icons: false });

      const pending = log.info('Async message', {
        data: new Promise((resolve) =>
          setTimeout(() => resolve('resolved value'), 10)
        ),
      });

      assert.ok(pending instanceof Promise);
      assert.equal(logMock.mock.callCount(), 0);

      await pending;

      assert.equal(logMock.mock.callCount(), 1);
      const output = logMock.mock.calls[0].arguments[0];
      assert.match(output, /Async message/);
      assert.match(output, /resolved value/);
    });

    it('handles rejected promises inside data without losing sibling fields', async () => {
      const log = LeafLogger({ timestamp: false, colors: false, icons: false });

      await log.info('Partial failure', {
        ok: Promise.resolve('good'),
        bad: Promise.reject(new Error('network down')),
      });

      assert.equal(logMock.mock.callCount(), 1);
      const output = logMock.mock.calls[0].arguments[0];
      assert.match(output, /"ok": "good"/);
      assert.match(output, /\[Rejected\]/);
      assert.match(output, /network down/);
    });
  });

  describe('Scoped child loggers', () => {
    it('composes nested prefixes and merges context', () => {
      const root = LeafLogger({
        timestamp: false,
        colors: false,
        icons: false,
        prefix: 'API',
        context: { service: 'billing' },
      });

      const auth = root.child('Auth');
      const oauth = auth.child({
        prefix: 'OAuth',
        context: { provider: 'github' },
      });

      oauth.info('Token issued', { userId: 42 });

      const output = logMock.mock.calls[0].arguments[0];
      assert.match(output, /^\[API:Auth:OAuth\] Token issued/);
      assert.match(output, /"service": "billing"/);
      assert.match(output, /"provider": "github"/);
      assert.match(output, /"userId": 42/);
    });

    it('inherits parent dynamic config updates unless overridden on child', () => {
      const root = LeafLogger({
        level: 'info',
        timestamp: false,
        colors: false,
        icons: false,
      });
      const child = root.child('Worker');
      const pinnedChild = root.child({ prefix: 'Pinned', level: 'error' });

      child.debug('Before update');
      assert.equal(logMock.mock.callCount(), 0);

      root.updateConfig({ level: 'debug' });
      child.debug('After update');
      pinnedChild.warn('Still hidden on pinned');

      assert.equal(logMock.mock.callCount(), 1);
      assert.equal(logMock.mock.calls[0].arguments[0], '[Worker] After update');
    });

    it('combines parent and child redaction lists', () => {
      const root = LeafLogger({
        timestamp: false,
        colors: false,
        icons: false,
        redact: ['password'],
      });
      const child = root.child({ prefix: 'Auth', redact: ['token'] });

      child.info('Login', { password: '123', token: 'abc', user: 'alice' });
      const output = logMock.mock.calls[0].arguments[0];
      assert.match(output, /"password": "\[REDACTED\]"/);
      assert.match(output, /"token": "\[REDACTED\]"/);
      assert.match(output, /"user": "alice"/);
    });
  });

  describe('Performance timers', () => {
    it('measures duration with time and timeEnd', () => {
      const log = LeafLogger({ timestamp: false, colors: false, icons: false });
      log.time('db-query');
      const elapsed = log.timeEnd('db-query');

      assert.equal(typeof elapsed, 'number');
      assert.ok(elapsed >= 0);
      assert.equal(logMock.mock.callCount(), 1);
      assert.match(
        logMock.mock.calls[0].arguments[0],
        /^db-query \(\d+\.\d+ms\)$/
      );
    });

    it('warns when timeEnd is called for an unknown timer', () => {
      const log = LeafLogger({ timestamp: false, colors: false, icons: false });
      const elapsed = log.timeEnd('missing');

      assert.equal(elapsed, undefined);
      assert.equal(logMock.mock.callCount(), 1);
      assert.equal(
        logMock.mock.calls[0].arguments[0],
        'Timer "missing" does not exist'
      );
    });

    it('supports isolated concurrent timers via startTimer', () => {
      const log = LeafLogger({ timestamp: false, colors: false, icons: false });
      const stopA = log.startTimer('task-a');
      const stopB = log.startTimer('task-b');

      const msB = stopB({ rows: 5 }, 'success');
      const msA = stopA();

      assert.equal(typeof msA, 'number');
      assert.equal(typeof msB, 'number');
      assert.equal(logMock.mock.callCount(), 2);
      assert.match(
        logMock.mock.calls[0].arguments[0],
        /^task-b \(.+\)\n│ \{\n│ {3}"rows": 5\n│ \}$/
      );
      assert.match(logMock.mock.calls[1].arguments[0], /^task-a \(.+\)$/);
    });
  });
});
