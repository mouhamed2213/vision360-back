import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { createPrismaDatabase, type PrismaDatabase } from '../../infrastructure/database/prisma.js';
import type { EmailService, SendEmailInput } from '../../infrastructure/email/email.service.js';
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from '../../shared/middlewares/auth.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const TEST_JWT_SECRET = 'test-jwt-secret-at-least-32-characters-long';

function extractCookiePairs(setCookieHeader: string[] | string | undefined): string[] {
  if (!setCookieHeader) {
    return [];
  }
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  return list.map((raw) => raw.split(';')[0] ?? '').filter(Boolean);
}

function getSetCookieList(setCookieHeader: string[] | string | undefined): string[] {
  if (!setCookieHeader) {
    return [];
  }
  return Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
}

describe('Module auth — tests d’intégration', () => {
  let db: PrismaDatabase;
  let sentVerificationEmails: SendEmailInput[];
  let sentResetEmails: SendEmailInput[];
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    if (!testDatabaseUrl) {
      throw new Error('DATABASE_URL ou TEST_DATABASE_URL est requise pour les tests auth.');
    }
    db = createPrismaDatabase(testDatabaseUrl);
  });

  beforeEach(async () => {
    sentVerificationEmails = [];
    sentResetEmails = [];

    const emailService: EmailService = {
      sendVerificationEmail: async (input) => {
        sentVerificationEmails.push(input);
      },
      sendPasswordResetEmail: async (input) => {
        sentResetEmails.push(input);
      },
    };

    app = createApp({
      prisma: db.client,
      jwtSecret: TEST_JWT_SECRET,
      frontOrigin: 'http://localhost:5173',
      cookieDomain: 'localhost',
      emailService,
      rateLimitMax: 1000,
      authRateLimitMax: 1000,
    });

    await db.client.$executeRawUnsafe(`
      TRUNCATE TABLE "AuditLog", "EmailToken", "RefreshToken", "User"
      RESTART IDENTITY CASCADE;
    `);
  });

  afterAll(async () => {
    await db.disconnect();
  });

  const registerPayload = {
    email: 'Awa.Diop@Example.sn',
    password: 'PasswordSolide123!',
    firstName: 'Awa',
    lastName: 'Diop',
    phone: '+221771234567',
  };

  it('inscrit un client, envoie un e-mail de vérification, journalise et refuse les doublons', async () => {
    const res = await request(app).post('/api/v1/auth/register').send(registerPayload);

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      email: 'awa.diop@example.sn',
      firstName: 'Awa',
      lastName: 'Diop',
      role: 'CUSTOMER',
      emailVerifiedAt: null,
    });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(sentVerificationEmails).toHaveLength(1);
    expect(sentVerificationEmails[0]?.to).toBe('awa.diop@example.sn');

    const auditCount = await db.client.auditLog.count({ where: { action: 'AUTH_REGISTER' } });
    expect(auditCount).toBe(1);

    const duplicate = await request(app).post('/api/v1/auth/register').send(registerPayload);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('EMAIL_ALREADY_USED');
  });

  it('vérifie l’e-mail une seule fois et permet le renvoi sans énumération', async () => {
    await request(app).post('/api/v1/auth/register').send(registerPayload);
    const firstToken = sentVerificationEmails[0]?.token ?? '';

    const unknownResend = await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'inconnu@example.sn' });
    expect(unknownResend.status).toBe(200);

    const resend = await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'awa.diop@example.sn' });
    expect(resend.status).toBe(200);
    expect(sentVerificationEmails).toHaveLength(2);
    const secondToken = sentVerificationEmails[1]?.token ?? '';

    const oldTokenAttempt = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: firstToken });
    expect(oldTokenAttempt.status).toBe(400);
    expect(oldTokenAttempt.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');

    const verify = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: secondToken });
    expect(verify.status).toBe(200);

    const replay = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: secondToken });
    expect(replay.status).toBe(400);
  });

  it('connecte avec des cookies HttpOnly, Secure, SameSite=Strict et renvoie des erreurs identiques en cas d’échec', async () => {
    await request(app).post('/api/v1/auth/register').send(registerPayload);

    const unknownLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'inconnu@example.sn', password: 'PasswordSolide123!' });
    const wrongPassLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'awa.diop@example.sn', password: 'MauvaisPassword123!' });

    expect(unknownLogin.status).toBe(401);
    expect(wrongPassLogin.status).toBe(401);
    expect(unknownLogin.body).toEqual(wrongPassLogin.body);

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'awa.diop@example.sn', password: 'PasswordSolide123!' });

    expect(login.status).toBe(200);
    const setCookies = getSetCookieList(login.headers['set-cookie']);
    const accessCookie = setCookies.find((c) => c.startsWith(`${ACCESS_COOKIE_NAME}=`));
    const refreshCookie = setCookies.find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));

    expect(accessCookie).toBeDefined();
    expect(refreshCookie).toBeDefined();
    for (const cookie of [accessCookie, refreshCookie]) {
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('Secure');
      expect(cookie).toContain('SameSite=Strict');
    }

    const meUnauth = await request(app).get('/api/v1/auth/me');
    expect(meUnauth.status).toBe(401);

    const meAuth = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', extractCookiePairs(login.headers['set-cookie']));
    expect(meAuth.status).toBe(200);
    expect(meAuth.body.user.email).toBe('awa.diop@example.sn');
  });

  it('effectue la rotation du refresh token et révoque toutes les sessions en cas de réutilisation', async () => {
    await request(app).post('/api/v1/auth/register').send(registerPayload);
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'awa.diop@example.sn', password: 'PasswordSolide123!' });
    const firstCookies = extractCookiePairs(login.headers['set-cookie']);

    const refreshed = await request(app).post('/api/v1/auth/refresh').set('Cookie', firstCookies);
    expect(refreshed.status).toBe(200);
    const secondCookies = extractCookiePairs(refreshed.headers['set-cookie']);
    expect(secondCookies).not.toEqual(firstCookies);

    const reuseAttempt = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookies);
    expect(reuseAttempt.status).toBe(401);

    const revokedAfterReuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', secondCookies);
    expect(revokedAfterReuse.status).toBe(401);

    const reuseAudit = await db.client.auditLog.count({
      where: { action: 'AUTH_REFRESH_REUSE_DETECTED' },
    });
    expect(reuseAudit).toBe(2);
  });

  it('déconnecte en révoquant le refresh token', async () => {
    await request(app).post('/api/v1/auth/register').send(registerPayload);
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'awa.diop@example.sn', password: 'PasswordSolide123!' });
    const cookies = extractCookiePairs(login.headers['set-cookie']);

    const logout = await request(app).post('/api/v1/auth/logout').set('Cookie', cookies);
    expect(logout.status).toBe(200);

    const refreshAfterLogout = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookies);
    expect(refreshAfterLogout.status).toBe(401);
  });

  it('réinitialise le mot de passe, révoque les sessions et empêche la réutilisation du jeton', async () => {
    await request(app).post('/api/v1/auth/register').send(registerPayload);
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'awa.diop@example.sn', password: 'PasswordSolide123!' });
    const sessionCookies = extractCookiePairs(login.headers['set-cookie']);

    const forgotUnknown = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'inconnu@example.sn' });
    expect(forgotUnknown.status).toBe(200);

    const forgot = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'awa.diop@example.sn' });
    expect(forgot.status).toBe(200);
    expect(sentResetEmails).toHaveLength(1);
    const resetToken = sentResetEmails[0]?.token ?? '';

    const reset = await request(app).post('/api/v1/auth/reset-password').send({
      token: resetToken,
      password: 'NouveauPassword456!',
    });
    expect(reset.status).toBe(200);

    const replayReset = await request(app).post('/api/v1/auth/reset-password').send({
      token: resetToken,
      password: 'AutrePassword789!',
    });
    expect(replayReset.status).toBe(400);

    const refreshRevoked = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', sessionCookies);
    expect(refreshRevoked.status).toBe(401);

    const oldPassLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'awa.diop@example.sn', password: 'PasswordSolide123!' });
    expect(oldPassLogin.status).toBe(401);

    const newPassLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'awa.diop@example.sn', password: 'NouveauPassword456!' });
    expect(newPassLogin.status).toBe(200);
  });

  it('refuse une requête mutante avec une origine CSRF non autorisée', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://malveillant.example')
      .send({ email: 'awa.diop@example.sn', password: 'PasswordSolide123!' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_ORIGIN_MISMATCH');
  });
});
