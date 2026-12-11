import { v2 as cloudinary } from 'cloudinary';
import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import { AppError } from '../../shared/errors/app-error.js';

export const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

export interface UploadImageInput {
  buffer: Buffer;
  mimeType: string;
  originalName: string;
  folder?: string;
}

export interface UploadedAsset {
  publicId: string;
  url: string;
}

export interface StorageService {
  uploadProductImage(input: UploadImageInput): Promise<UploadedAsset>;
  deleteAsset(publicId: string): Promise<void>;
}

export interface CloudinaryConfig {
  cloudName?: string;
  apiKey?: string;
  apiSecret?: string;
  logger: Logger;
}

export function validateImageFile(input: { buffer: Buffer; mimeType: string }): void {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(input.mimeType)) {
    throw new AppError(
      400,
      'INVALID_FILE_TYPE',
      'Format d’image non autorisé. Formats acceptés : JPEG, PNG, WebP.',
    );
  }

  if (input.buffer.byteLength === 0 || input.buffer.byteLength > MAX_IMAGE_SIZE_BYTES) {
    throw new AppError(
      400,
      'FILE_TOO_LARGE',
      'La taille de l’image doit être comprise entre 1 octet et 5 Mo.',
    );
  }
}

export function createCloudinaryStorageService(config: CloudinaryConfig): StorageService {
  const isConfigured = Boolean(config.cloudName && config.apiKey && config.apiSecret);

  if (isConfigured) {
    cloudinary.config({
      cloud_name: config.cloudName,
      api_key: config.apiKey,
      api_secret: config.apiSecret,
      secure: true,
    });
  }

  return {
    async uploadProductImage(input: UploadImageInput): Promise<UploadedAsset> {
      validateImageFile(input);
      const folder = input.folder ?? 'vision360/products';

      if (!isConfigured) {
        const publicId = `${folder}/local-${randomUUID()}`;
        config.logger.info(
          { publicId, mimeType: input.mimeType, mode: 'local-stub' },
          'Upload image simulé en mode local (identifiants Cloudinary absents)',
        );
        return {
          publicId,
          url: `https://res.cloudinary.com/demo/image/upload/${publicId}.webp`,
        };
      }

      return new Promise<UploadedAsset>((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            folder,
            resource_type: 'image',
            format: 'webp',
          },
          (error, result) => {
            if (error || !result) {
              config.logger.error({ error }, 'Échec upload Cloudinary');
              reject(new AppError(502, 'STORAGE_UPLOAD_FAILED', "Échec de l'envoi de l'image."));
              return;
            }
            resolve({
              publicId: result.public_id,
              url: result.secure_url,
            });
          },
        );
        stream.end(input.buffer);
      });
    },

    async deleteAsset(publicId: string): Promise<void> {
      if (!isConfigured) {
        config.logger.info({ publicId, mode: 'local-stub' }, 'Suppression image simulée en local');
        return;
      }

      await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
    },
  };
}
