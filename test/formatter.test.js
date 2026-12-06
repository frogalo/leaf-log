import { describe, it, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import LeafLogger, {
  formatDuration,
  formatJsonEntry,
  formatMessage,
  formatTimestamp,
  shouldUseColors,
} from '../dist/index.js';

describe('Formatter', () => {
  describe('shouldUseColors (NO_COLOR / FORCE_COLOR / TTY)', () => {
    it('respects explicit boolean true and false regardless of env', () => {
      assert.equal(shouldUseColors(true, { NO_COLOR: '1' }, false), true);
      assert.equal(shouldUseColors(false, { FORCE_COLOR: '1' }, true), false);
    });

    it('evaluates FORCE_COLOR > NO_COLOR > isTTY in auto mode', () => {
      assert.equal(
        shouldUseColors('auto', { FORCE_COLOR: '1', NO_COLOR: '1' }, false),
        true
      );
      assert.equal(shouldUseColors('auto', { FORCE_COLOR: '0' }, true), false);
      assert.equal(
        shouldUseColors('auto', { FORCE_COLOR: 'false' }, true),
        false
      );
      assert.equal(shouldUseColors('auto', { NO_COLOR: '1' }, true), false);
      assert.equal(shouldUseColors('auto', {}, true), true);
      assert.equal(shouldUseColors('auto', {}, false), false);
      assert.equal(shouldUseColors('auto', {}, undefined), false);
    });
  });

  describe('formatTimestamp', () => {
    const fixedDate = new Date('2026-05-10T14:30:45.123Z');

    it('supports false, iso, time, locale, and custom function', () => {
      assert.equal(formatTimestamp(false, fixedDate), '');
      assert.equal(
        formatTimestamp('iso', fixedDate),
        '2026-05-10T14:30:45.123Z'
      );
      assert.match(
        formatTimestamp('time', fixedDate),
        /^\d{2}:\d{2}:\d{2}\.123$/
      );
      assert.match(formatTimestamp('locale', fixedDate), /\d{2}\/\d{2}\/2026/);
      assert.equal(
        formatTimestamp((d) => `epoch:${d.getTime()}`, fixedDate),
        `epoch:${fixedDate.getTime()}`
      );
    });
  });

  describe('formatDuration', () => {
    it('formats milliseconds, seconds, and minutes cleanly', () => {
      assert.equal(formatDuration(12.345), '12.35ms');
      assert.equal(formatDuration(1500), '1.50s');
      assert.equal(formatDuration(72500), '1m 12.5s');
    });
  });

  describe('formatMessage (pretty output)', () => {
    const fixedDate = new Date('2026-05-10T14:30:45.000Z');

    it('renders timestamp, prefix, custom icon, and custom color', () => {
      const output = formatMessage(
        'info',
        'Server started',
        {
          timestamp: 'iso',
          colors: true,
          icons: true,
          prefix: 'HTTP',
          customIcons: { info: '🚀' },
          customColors: { info: '\x1b[32m' },
        },
        fixedDate
      );

      assert.match(output, /\[2026-05-10T14:30:45\.000Z\]/);
      assert.match(output, /\[HTTP\]/);
      assert.ok(output.includes('\x1b[32m🚀 Server started\x1b[0m'));
    });

    it('renders minimal, badge, ascii, and nerd iconStyle presets cleanly', () => {
      const minimal = formatMessage(
        'success',
        'Connected\n│ { "ok": true }',
        {
          timestamp: false,
          colors: true,
          icons: true,
          iconStyle: 'minimal',
          customIcons: {},
          customColors: {},
        },
        fixedDate
      );
      assert.ok(minimal.includes('✔'));
      assert.ok(minimal.includes('\x1b[2m│\x1b[0m { "ok": true }'));

      const badgeColored = formatMessage(
        'info',
        'Listening',
        {
          timestamp: false,
          colors: true,
          icons: true,
          iconStyle: 'badge',
          customIcons: {},
          customColors: {},
        },
        fixedDate
      );
      assert.ok(badgeColored.includes(' INFO  '));
      assert.ok(badgeColored.includes('Listening'));

      const badgePlain = formatMessage(
        'success',
        'Deployed',
        {
          timestamp: false,
          colors: false,
          icons: true,
          iconStyle: 'badge',
          customIcons: {},
          customColors: {},
        },
        fixedDate
      );
      assert.equal(badgePlain, '[DONE ] Deployed');

      const ascii = formatMessage(
        'warn',
        'Slow query',
        {
          timestamp: false,
          colors: false,
          icons: true,
          iconStyle: 'ascii',
          customIcons: {},
          customColors: {},
        },
        fixedDate
      );
      assert.equal(ascii, '[W] Slow query');

      const nerd = formatMessage(
        'info',
        'Leaf glyph',
        {
          timestamp: false,
          colors: false,
          icons: true,
          iconStyle: 'nerd',
          customIcons: {},
          customColors: {},
        },
        fixedDate
      );
      assert.equal(nerd, '\uf06c Leaf glyph');
    });

    it('validates iconStyle and inherits it in child loggers', () => {
      assert.throws(() => LeafLogger({ iconStyle: 'unknown' }), RangeError);

      const parent = LeafLogger({ iconStyle: 'minimal' });
      const child = parent.child('Auth');
      assert.equal(child.getConfig().iconStyle, 'minimal');

      parent.updateConfig({ iconStyle: 'badge' });
      assert.equal(child.getConfig().iconStyle, 'badge');
    });
  });

  describe('JSON output mode', () => {
    let logMock;

    beforeEach(() => {
      logMock = mock.method(console, 'log', () => {});
    });

    afterEach(() => {
      logMock.mock.restore();
    });

    it('emits valid single-line NDJSON with context, data, prefix, and redaction', () => {
      const log = LeafLogger({
        format: 'json',
        prefix: 'Billing',
        context: { env: 'prod' },
        redact: ['cardNumber'],
      });

      log.info('Charge succeeded', { amount: 2500, cardNumber: '4111-1111' });

      assert.equal(logMock.mock.callCount(), 1);
      const raw = logMock.mock.calls[0].arguments[0];
      assert.equal(raw.includes('\n'), false);

      const parsed = JSON.parse(raw);
      assert.equal(parsed.level, 'info');
      assert.equal(parsed.prefix, 'Billing');
      assert.equal(parsed.message, 'Charge succeeded');
      assert.deepEqual(parsed.context, { env: 'prod' });
      assert.deepEqual(parsed.data, { amount: 2500, cardNumber: '[REDACTED]' });
      assert.equal(typeof parsed.timestamp, 'string');
    });

    it('omits optional fields in formatJsonEntry when disabled/empty', () => {
      const raw = formatJsonEntry({
        level: 'warn',
        message: 'Low disk',
        date: new Date(),
        timestampOption: false,
      });

      const parsed = JSON.parse(raw);
      assert.deepEqual(parsed, { level: 'warn', message: 'Low disk' });
    });
  });
});
