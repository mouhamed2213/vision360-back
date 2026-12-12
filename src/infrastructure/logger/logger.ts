import pino, { type LevelWithSilent, type Logger } from 'pino';

export function resolveLogLevel(
  nodeEnv: 'development' | 'test' | 'production' = 'development',
  configuredLevel?: LevelWithSilent,
): LevelWithSilent {
  if (configuredLevel) {
    return configuredLevel;
  }
  if (nodeEnv === 'test') {
    return 'silent';
  }
  if (nodeEnv === 'production') {
    return 'info';
  }
  return 'debug';
}

export function createLogger(
  level: LevelWithSilent = 'info',
  options: { pretty?: boolean } = {},
): Logger {
  return pino({
    level,
    ...(options.pretty
      ? {
          transport: {
            target: 'pino-pretty',
            options: {
              colorize: true,
              colorizeObjects: true,
              translateTime: 'SYS:HH:MM:ss',
              ignore: 'pid,hostname',
            },
          },
        }
      : {}),
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.password',
        '*.passwordHash',
        '*.token',
        '*.refreshToken',
        '*.secret',
      ],
      censor: '[REDACTED]',
    },
  });
}

const currentNodeEnv =
  (process.env.NODE_ENV as 'development' | 'test' | 'production' | undefined) ?? 'development';

export const logger = createLogger(resolveLogLevel(currentNodeEnv), {
  pretty: currentNodeEnv === 'development',
});
