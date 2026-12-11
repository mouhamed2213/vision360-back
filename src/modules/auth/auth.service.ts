import argon2 from 'argon2';
import { runInTransaction } from '../../infrastructure/database/transaction.js';
import type { EmailService } from '../../infrastructure/email/email.service.js';
import { AppError } from '../../shared/errors/app-error.js';
import {
  REFRESH_TOKEN_TTL_DAYS,
  generateOpaqueToken,
  hashToken,
  signAccessToken,
} from '../../shared/utils/crypto.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import { toPublicUser, type PublicUser } from './auth.dto.js';
import type { AuthRepository } from './auth.repository.js';
import type {
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResendVerificationInput,
  ResetPasswordInput,
  VerifyEmailInput,
} from './auth.validators.js';

const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;
const REFRESH_TOKEN_TTL_MS = REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

export interface AuthSessionResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
}

export interface AuthServiceDeps {
  authRepository: AuthRepository;
  auditRepository: AuditRepository;
  emailService: EmailService;
  jwtSecret: string;
}

export class AuthService {
  private readonly authRepo: AuthRepository;
  private readonly auditRepo: AuditRepository;
  private readonly emailService: EmailService;
  private readonly jwtSecret: string;

  constructor(deps: AuthServiceDeps) {
    this.authRepo = deps.authRepository;
    this.auditRepo = deps.auditRepository;
    this.emailService = deps.emailService;
    this.jwtSecret = deps.jwtSecret;
  }

  async register(input: RegisterInput): Promise<PublicUser> {
    const email = input.email.toLowerCase();
    const existing = await this.authRepo.findUserByEmail(email);
    if (existing) {
      throw AppError.conflict('EMAIL_ALREADY_USED', 'Cette adresse e-mail est déjà utilisée.');
    }

    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
    const rawVerifyToken = generateOpaqueToken();
    const verifyTokenHash = hashToken(rawVerifyToken);
    const expiresAt = new Date(Date.now() + VERIFY_TOKEN_TTL_MS);

    const user = await runInTransaction(
      async (tx) => {
        const created = await this.authRepo.createUser(
          {
            email,
            passwordHash,
            firstName: input.firstName,
            lastName: input.lastName,
            ...(input.phone !== undefined ? { phone: input.phone } : {}),
          },
          tx,
        );

        await this.authRepo.createEmailToken(
          {
            userId: created.id,
            type: 'VERIFY',
            tokenHash: verifyTokenHash,
            expiresAt,
          },
          tx,
        );

        await this.auditRepo.create(
          {
            actorId: created.id,
            action: 'AUTH_REGISTER',
            entity: 'User',
            entityId: created.id,
          },
          tx,
        );

        return created;
      },
      { prisma: this.authRepo.getPrismaClient() },
    );

    await this.emailService.sendVerificationEmail({
      to: user.email,
      token: rawVerifyToken,
      firstName: user.firstName,
    });

    return toPublicUser(user);
  }

  async login(input: LoginInput): Promise<AuthSessionResult> {
    const email = input.email.toLowerCase();
    const user = await this.authRepo.findUserByEmail(email);

    if (!user || !user.isActive) {
      await this.auditRepo.create({
        actorId: user?.id ?? null,
        action: 'AUTH_LOGIN_FAILED',
        entity: 'User',
        entityId: user?.id ?? null,
        meta: { reason: user ? 'account_inactive' : 'unknown_email' },
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Identifiants invalides.');
    }

    const isPasswordValid = await argon2.verify(user.passwordHash, input.password);
    if (!isPasswordValid) {
      await this.auditRepo.create({
        actorId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        entity: 'User',
        entityId: user.id,
        meta: { reason: 'wrong_password' },
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Identifiants invalides.');
    }

    const rawRefreshToken = generateOpaqueToken();
    const refreshTokenHash = hashToken(rawRefreshToken);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

    await runInTransaction(
      async (tx) => {
        await this.authRepo.createRefreshToken(
          {
            userId: user.id,
            tokenHash: refreshTokenHash,
            expiresAt,
          },
          tx,
        );
        await this.auditRepo.create(
          {
            actorId: user.id,
            action: 'AUTH_LOGIN_SUCCESS',
            entity: 'User',
            entityId: user.id,
          },
          tx,
        );
      },
      { prisma: this.authRepo.getPrismaClient() },
    );

    const accessToken = signAccessToken({ sub: user.id, role: user.role }, this.jwtSecret);

    return {
      user: toPublicUser(user),
      accessToken,
      refreshToken: rawRefreshToken,
    };
  }

  async refresh(rawRefreshToken: string | undefined): Promise<AuthSessionResult> {
    if (!rawRefreshToken) {
      throw AppError.unauthorized('Session expirée ou invalide.');
    }

    const tokenHash = hashToken(rawRefreshToken);
    const storedToken = await this.authRepo.findRefreshTokenByHash(tokenHash);
    const now = new Date();

    if (!storedToken) {
      throw AppError.unauthorized('Session expirée ou invalide.');
    }

    if (storedToken.revokedAt !== null) {
      await runInTransaction(
        async (tx) => {
          await this.authRepo.revokeAllUserRefreshTokens(storedToken.userId, now, tx);
          await this.auditRepo.create(
            {
              actorId: storedToken.userId,
              action: 'AUTH_REFRESH_REUSE_DETECTED',
              entity: 'RefreshToken',
              entityId: storedToken.id,
            },
            tx,
          );
        },
        { prisma: this.authRepo.getPrismaClient() },
      );
      throw AppError.unauthorized('Session révoquée. Veuillez vous reconnecter.');
    }

    if (storedToken.expiresAt <= now) {
      throw AppError.unauthorized('Session expirée. Veuillez vous reconnecter.');
    }

    const user = await this.authRepo.findUserById(storedToken.userId);
    if (!user || !user.isActive) {
      throw AppError.unauthorized('Compte inactif ou introuvable.');
    }

    const nextRawRefreshToken = generateOpaqueToken();
    const nextRefreshTokenHash = hashToken(nextRawRefreshToken);
    const nextExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

    await runInTransaction(
      async (tx) => {
        await this.authRepo.revokeRefreshTokenById(storedToken.id, now, tx);
        await this.authRepo.createRefreshToken(
          {
            userId: user.id,
            tokenHash: nextRefreshTokenHash,
            expiresAt: nextExpiresAt,
          },
          tx,
        );
      },
      { prisma: this.authRepo.getPrismaClient() },
    );

    const accessToken = signAccessToken({ sub: user.id, role: user.role }, this.jwtSecret);

    return {
      user: toPublicUser(user),
      accessToken,
      refreshToken: nextRawRefreshToken,
    };
  }

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }

    const tokenHash = hashToken(rawRefreshToken);
    const storedToken = await this.authRepo.findRefreshTokenByHash(tokenHash);
    if (!storedToken || storedToken.revokedAt !== null) {
      return;
    }

    const now = new Date();
    await runInTransaction(
      async (tx) => {
        await this.authRepo.revokeRefreshTokenById(storedToken.id, now, tx);
        await this.auditRepo.create(
          {
            actorId: storedToken.userId,
            action: 'AUTH_LOGOUT',
            entity: 'User',
            entityId: storedToken.userId,
          },
          tx,
        );
      },
      { prisma: this.authRepo.getPrismaClient() },
    );
  }

  async verifyEmail(input: VerifyEmailInput): Promise<void> {
    const tokenHash = hashToken(input.token);
    const record = await this.authRepo.findEmailTokenByHash(tokenHash);
    const now = new Date();

    if (!record || record.type !== 'VERIFY' || record.usedAt !== null || record.expiresAt <= now) {
      throw new AppError(
        400,
        'INVALID_OR_EXPIRED_TOKEN',
        'Jeton de vérification invalide ou expiré.',
      );
    }

    await runInTransaction(
      async (tx) => {
        await this.authRepo.markEmailTokenUsed(record.id, now, tx);
        await this.authRepo.markEmailVerified(record.userId, now, tx);
        await this.auditRepo.create(
          {
            actorId: record.userId,
            action: 'AUTH_EMAIL_VERIFIED',
            entity: 'User',
            entityId: record.userId,
          },
          tx,
        );
      },
      { prisma: this.authRepo.getPrismaClient() },
    );
  }

  async resendVerification(input: ResendVerificationInput): Promise<void> {
    const email = input.email.toLowerCase();
    const user = await this.authRepo.findUserByEmail(email);

    if (!user || !user.isActive || user.emailVerifiedAt !== null) {
      return;
    }

    const rawToken = generateOpaqueToken();
    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(Date.now() + VERIFY_TOKEN_TTL_MS);

    await runInTransaction(
      async (tx) => {
        await this.authRepo.invalidateUnusedEmailTokens(user.id, 'VERIFY', now, tx);
        await this.authRepo.createEmailToken(
          {
            userId: user.id,
            type: 'VERIFY',
            tokenHash,
            expiresAt,
          },
          tx,
        );
      },
      { prisma: this.authRepo.getPrismaClient() },
    );

    await this.emailService.sendVerificationEmail({
      to: user.email,
      token: rawToken,
      firstName: user.firstName,
    });
  }

  async forgotPassword(input: ForgotPasswordInput): Promise<void> {
    const email = input.email.toLowerCase();
    const user = await this.authRepo.findUserByEmail(email);

    if (!user || !user.isActive) {
      return;
    }

    const rawToken = generateOpaqueToken();
    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

    await runInTransaction(
      async (tx) => {
        await this.authRepo.invalidateUnusedEmailTokens(user.id, 'RESET', now, tx);
        await this.authRepo.createEmailToken(
          {
            userId: user.id,
            type: 'RESET',
            tokenHash,
            expiresAt,
          },
          tx,
        );
        await this.auditRepo.create(
          {
            actorId: user.id,
            action: 'AUTH_PASSWORD_RESET_REQUESTED',
            entity: 'User',
            entityId: user.id,
          },
          tx,
        );
      },
      { prisma: this.authRepo.getPrismaClient() },
    );

    await this.emailService.sendPasswordResetEmail({
      to: user.email,
      token: rawToken,
      firstName: user.firstName,
    });
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const tokenHash = hashToken(input.token);
    const record = await this.authRepo.findEmailTokenByHash(tokenHash);
    const now = new Date();

    if (!record || record.type !== 'RESET' || record.usedAt !== null || record.expiresAt <= now) {
      throw new AppError(
        400,
        'INVALID_OR_EXPIRED_TOKEN',
        'Jeton de réinitialisation invalide ou expiré.',
      );
    }

    const newPasswordHash = await argon2.hash(input.password, { type: argon2.argon2id });

    await runInTransaction(
      async (tx) => {
        await this.authRepo.markEmailTokenUsed(record.id, now, tx);
        await this.authRepo.updatePasswordHash(record.userId, newPasswordHash, tx);
        await this.authRepo.revokeAllUserRefreshTokens(record.userId, now, tx);
        await this.auditRepo.create(
          {
            actorId: record.userId,
            action: 'AUTH_PASSWORD_RESET',
            entity: 'User',
            entityId: record.userId,
          },
          tx,
        );
      },
      { prisma: this.authRepo.getPrismaClient() },
    );
  }

  async getMe(userId: string): Promise<PublicUser> {
    const user = await this.authRepo.findUserById(userId);
    if (!user || !user.isActive) {
      throw AppError.unauthorized('Session invalide.');
    }
    return toPublicUser(user);
  }
}
