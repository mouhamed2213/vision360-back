import 'dotenv/config';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { disconnectPrisma } from './infrastructure/database/prisma.js';
import { createEmailService } from './infrastructure/email/email.service.js';
import { createLogger, resolveLogLevel } from './infrastructure/logger/logger.js';

const env = loadEnv();
const appLogger = createLogger(resolveLogLevel(env.NODE_ENV, env.LOG_LEVEL), {
  pretty: env.NODE_ENV === 'development',
});

if (env.PAYMENT_MODE === 'mock') {
  appLogger.warn(
    'PAYMENT_MODE=mock actif : les paiements Wave et Orange Money sont SIMULÉS (interdit en production).',
  );
}

const emailService = createEmailService({
  ...(env.RESEND_API_KEY ? { resendApiKey: env.RESEND_API_KEY } : {}),
  mailFrom: env.MAIL_FROM,
  frontOrigin: env.FRONT_ORIGIN,
  logger: appLogger,
});

const app = createApp({
  frontOrigin: env.FRONT_ORIGIN,
  cookieDomain: env.COOKIE_DOMAIN,
  jwtSecret: env.JWT_ACCESS_SECRET,
  logger: appLogger,
  emailService,
});

const server = app.listen(env.PORT, () => {
  appLogger.info(
    { port: env.PORT, nodeEnv: env.NODE_ENV, paymentMode: env.PAYMENT_MODE },
    'API Vision 360 démarrée',
  );
});

async function shutdown(signal: string): Promise<void> {
  appLogger.info({ signal }, 'Arrêt propre du serveur en cours');
  server.close(async () => {
    await disconnectPrisma();
    appLogger.info('Serveur arrêté');
    process.exit(0);
  });
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
