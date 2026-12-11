import type { DbClient } from '../../infrastructure/database/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import { generateOpaqueToken, hashToken } from '../../shared/utils/crypto.js';
import type { DownloadsRepository } from './downloads.repository.js';

const DOWNLOAD_TOKEN_TTL_MS = 72 * 60 * 60 * 1000;
const DEFAULT_MAX_DOWNLOADS = 5;

export interface IssuedDownloadToken {
  orderItemId: string;
  token: string;
  expiresAt: Date;
  downloadsLeft: number;
}

export class DownloadsService {
  private readonly downloadsRepo: DownloadsRepository;

  constructor(downloadsRepository: DownloadsRepository) {
    this.downloadsRepo = downloadsRepository;
  }

  async issueTokensForDigitalItems(
    orderItemIds: string[],
    db?: DbClient,
  ): Promise<IssuedDownloadToken[]> {
    const issued: IssuedDownloadToken[] = [];
    const expiresAt = new Date(Date.now() + DOWNLOAD_TOKEN_TTL_MS);

    for (const orderItemId of orderItemIds) {
      const rawToken = generateOpaqueToken(24);
      const tokenHash = hashToken(rawToken);

      await this.downloadsRepo.createToken(
        {
          orderItemId,
          tokenHash,
          expiresAt,
          downloadsLeft: DEFAULT_MAX_DOWNLOADS,
        },
        db,
      );

      issued.push({
        orderItemId,
        token: rawToken,
        expiresAt,
        downloadsLeft: DEFAULT_MAX_DOWNLOADS,
      });
    }

    return issued;
  }

  async consumeDownloadToken(rawToken: string) {
    if (!rawToken || rawToken.length < 16) {
      throw new AppError(400, 'INVALID_DOWNLOAD_TOKEN', 'Jeton de téléchargement invalide.');
    }

    const tokenHash = hashToken(rawToken);
    const record = await this.downloadsRepo.findByTokenHash(tokenHash);
    const now = new Date();

    if (!record) {
      throw AppError.notFound('Jeton de téléchargement introuvable.');
    }

    if (record.expiresAt <= now) {
      throw new AppError(410, 'DOWNLOAD_TOKEN_EXPIRED', 'Ce lien de téléchargement a expiré.');
    }

    if (record.downloadsLeft <= 0) {
      throw new AppError(
        410,
        'DOWNLOAD_LIMIT_REACHED',
        'Le nombre maximal de téléchargements pour ce lien est atteint.',
      );
    }

    const asset = record.orderItem.variant.digitalAsset;
    if (!asset) {
      throw AppError.notFound('Fichier numérique introuvable pour cet article.');
    }

    const decremented = await this.downloadsRepo.decrementDownloadAtomic(record.id, now);
    if (!decremented) {
      throw new AppError(410, 'DOWNLOAD_LIMIT_REACHED', 'Téléchargement non disponible.');
    }

    return {
      fileName: asset.fileName,
      signedUrl: `https://download.vision360.local/private/${encodeURIComponent(asset.storageRef)}?exp=${Math.floor(Date.now() / 1000) + 300}`,
      downloadsLeft: record.downloadsLeft - 1,
      expiresAt: record.expiresAt.toISOString(),
    };
  }
}
