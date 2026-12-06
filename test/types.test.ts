import LeafLogger, {
  BADGE_COLORS,
  createConsoleTransport,
  createLogger,
  ICON_PRESETS,
  logger,
  type IconStyle,
  type LogEntry,
  type Logger,
  type LoggerConfig,
  type Transport,
} from '../src/index.js';

const style: IconStyle = 'minimal';
void ICON_PRESETS[style];
void BADGE_COLORS.info;

const config: LoggerConfig = {
  level: 'debug',
  timestamp: 'iso',
  colors: 'auto',
  icons: true,
  iconStyle: style,
  debug: true,
  format: 'pretty',
  prefix: 'App',
  context: { service: 'api' },
  redact: ['password', /token/i],
  redactReplacement: '[HIDDEN]',
  maxDepth: 8,
  customIcons: { info: '✨' },
  customColors: { info: '\x1b[36m' },
  useStderr: true,
  transports: [createConsoleTransport({ useStderr: true })],
};

const log: Logger = LeafLogger(config);
const aliasLog: Logger = createLogger({ level: 'silent' });

const customTransport: Transport = (entry: LogEntry) => {
  const _lvl: string = entry.level;
  const _msg: string = entry.message;
  const _formatted: string = entry.formatted;
  void _lvl;
  void _msg;
  void _formatted;
};

log.updateConfig({ transports: [customTransport] });
const snapshot = log.getConfig();
const _level = snapshot.level;
void _level;

const child: Logger = log.child('Auth');
const childWithCfg: Logger = child.child({ prefix: 'JWT', context: { v: 2 } });
childWithCfg.fatal('fatal');
childWithCfg.error(new Error('boom'));
childWithCfg.warn('warn', { a: 1 });
childWithCfg.info('info');
childWithCfg.success('success');
childWithCfg.debug('debug');
childWithCfg.trace('trace');

log.time('op');
const _elapsed: number | undefined = log.timeEnd('op');
const stop = log.startTimer('op2');
const _ms: number = stop({ ok: true }, 'success');

void aliasLog;
void logger;
void _elapsed;
void _ms;
