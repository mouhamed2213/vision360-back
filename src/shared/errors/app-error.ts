export interface ErrorDetail {
  path?: string;
  message: string;
}

export interface ErrorResponseBody {
  error: {
    code: string;
    message: string;
    details: ErrorDetail[];
  };
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details: ErrorDetail[];

  constructor(statusCode: number, code: string, message: string, details: ErrorDetail[] = []) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  static validation(details: ErrorDetail[], message = 'Les données envoyées sont invalides.') {
    return new AppError(400, 'VALIDATION_ERROR', message, details);
  }

  static notFound(message = 'Ressource introuvable.') {
    return new AppError(404, 'NOT_FOUND', message);
  }

  static unauthorized(message = 'Authentification requise.') {
    return new AppError(401, 'UNAUTHORIZED', message);
  }

  static forbidden(message = 'Accès refusé.') {
    return new AppError(403, 'FORBIDDEN', message);
  }

  static conflict(code: string, message: string) {
    return new AppError(409, code, message);
  }
}
