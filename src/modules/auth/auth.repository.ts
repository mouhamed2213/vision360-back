import { EmailTokenType, Role, type PrismaClient } from '../../generated/prisma/client.js';
import { getPrisma } from '../../infrastructure/database/prisma.js';
import type { DbClient } from '../../infrastructure/database/transaction.js';
import type { AuthUserRecord } from './auth.dto.js';

export interface CreateUserData {
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  phone?: string;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface EmailTokenRecord {
  id: string;
  userId: string;
  type: 'VERIFY' | 'RESET';
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
}

export class AuthRepository {
  private readonly injectedClient: PrismaClient | undefined;

  constructor(prisma?: PrismaClient) {
    this.injectedClient = prisma;
  }

  getPrismaClient(): PrismaClient {
    return this.injectedClient ?? getPrisma();
  }

  private resolveDb(db?: DbClient): DbClient {
    return db ?? this.getPrismaClient();
  }

  async findUserByEmail(email: string, db?: DbClient): Promise<AuthUserRecord | null> {
    return this.resolveDb(db).user.findUnique({ where: { email } });
  }

  async findUserById(id: string, db?: DbClient): Promise<AuthUserRecord | null> {
    return this.resolveDb(db).user.findUnique({ where: { id } });
  }

  async createUser(data: CreateUserData, db?: DbClient): Promise<AuthUserRecord> {
    return this.resolveDb(db).user.create({
      data: {
        email: data.email,
        passwordHash: data.passwordHash,
        firstName: data.firstName,
        lastName: data.lastName,
        phone: data.phone ?? null,
        role: Role.CUSTOMER,
      },
    });
  }

  async markEmailVerified(userId: string, verifiedAt: Date, db?: DbClient): Promise<void> {
    await this.resolveDb(db).user.update({
      where: { id: userId },
      data: { emailVerifiedAt: verifiedAt },
    });
  }

  async updatePasswordHash(userId: string, passwordHash: string, db?: DbClient): Promise<void> {
    await this.resolveDb(db).user.update({
      where: { id: userId },
      data: { passwordHash },
    });
  }

  async createRefreshToken(
    data: { userId: string; tokenHash: string; expiresAt: Date },
    db?: DbClient,
  ): Promise<RefreshTokenRecord> {
    return this.resolveDb(db).refreshToken.create({ data });
  }

  async findRefreshTokenByHash(
    tokenHash: string,
    db?: DbClient,
  ): Promise<RefreshTokenRecord | null> {
    return this.resolveDb(db).refreshToken.findUnique({ where: { tokenHash } });
  }

  async revokeRefreshTokenById(id: string, revokedAt: Date, db?: DbClient): Promise<void> {
    await this.resolveDb(db).refreshToken.update({
      where: { id },
      data: { revokedAt },
    });
  }

  async revokeAllUserRefreshTokens(userId: string, revokedAt: Date, db?: DbClient): Promise<void> {
    await this.resolveDb(db).refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt },
    });
  }

  async createEmailToken(
    data: { userId: string; type: 'VERIFY' | 'RESET'; tokenHash: string; expiresAt: Date },
    db?: DbClient,
  ): Promise<EmailTokenRecord> {
    return this.resolveDb(db).emailToken.create({
      data: {
        userId: data.userId,
        type: data.type === 'VERIFY' ? EmailTokenType.VERIFY : EmailTokenType.RESET,
        tokenHash: data.tokenHash,
        expiresAt: data.expiresAt,
      },
    });
  }

  async findEmailTokenByHash(tokenHash: string, db?: DbClient): Promise<EmailTokenRecord | null> {
    return this.resolveDb(db).emailToken.findUnique({ where: { tokenHash } });
  }

  async markEmailTokenUsed(id: string, usedAt: Date, db?: DbClient): Promise<void> {
    await this.resolveDb(db).emailToken.update({
      where: { id },
      data: { usedAt },
    });
  }

  async invalidateUnusedEmailTokens(
    userId: string,
    type: 'VERIFY' | 'RESET',
    usedAt: Date,
    db?: DbClient,
  ): Promise<void> {
    await this.resolveDb(db).emailToken.updateMany({
      where: {
        userId,
        type: type === 'VERIFY' ? EmailTokenType.VERIFY : EmailTokenType.RESET,
        usedAt: null,
      },
      data: { usedAt },
    });
  }
}
