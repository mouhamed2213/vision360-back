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

export function createLogger(level: LevelWithSilent = 'info'): Logger {
  return pino({
    level,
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

export const logger = createLogger(
  resolveLogLevel(
    (process.env.NODE_ENV as 'development' | 'test' | 'production' | undefined) ?? 'development',
  ),
);
