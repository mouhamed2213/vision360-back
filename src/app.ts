import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import swaggerUi from 'swagger-ui-express';
import { z } from 'zod';
import { openApiSpec } from './config/openapi.js';
import type { PrismaClient } from './generated/prisma/client.js';
import { createEmailService, type EmailService } from './infrastructure/email/email.service.js';
import { logger as defaultLogger } from './infrastructure/logger/logger.js';
import { MockPaymentProvider } from './infrastructure/payment/mock-provider.js';
import {
  createCloudinaryStorageService,
  type StorageService,
} from './infrastructure/storage/cloudinary.service.js';
import { AccountController } from './modules/account/account.controller.js';
import { AccountRepository } from './modules/account/account.repository.js';
import { createAccountRouter } from './modules/account/account.routes.js';
import { AccountService } from './modules/account/account.service.js';
import { AdminController } from './modules/admin/admin.controller.js';
import { AdminRepository } from './modules/admin/admin.repository.js';
import {
  createAdminDashboardRouter,
  createAdminUsersRouter,
} from './modules/admin/admin.routes.js';
import { AdminService } from './modules/admin/admin.service.js';
import { AuditRepository } from './modules/audit/audit.repository.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { AuthRepository } from './modules/auth/auth.repository.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { AuthService } from './modules/auth/auth.service.js';
import { CartController } from './modules/cart/cart.controller.js';
import { CartRepository } from './modules/cart/cart.repository.js';
import { createCartRouter } from './modules/cart/cart.routes.js';
import { CartService } from './modules/cart/cart.service.js';
import { CategoriesController } from './modules/categories/categories.controller.js';
import { CategoriesRepository } from './modules/categories/categories.repository.js';
import {
  createAdminAttributesRouter,
  createAdminCategoriesRouter,
  createPublicCategoriesRouter,
} from './modules/categories/categories.routes.js';
import { CategoriesService } from './modules/categories/categories.service.js';
import { DownloadsRepository } from './modules/downloads/downloads.repository.js';
import { createDownloadsRouter } from './modules/downloads/downloads.routes.js';
import { DownloadsService } from './modules/downloads/downloads.service.js';
import { InventoryController } from './modules/inventory/inventory.controller.js';
import { InventoryRepository } from './modules/inventory/inventory.repository.js';
import { createAdminStockRouter } from './modules/inventory/inventory.routes.js';
import { InventoryService } from './modules/inventory/inventory.service.js';
import { OrdersController } from './modules/orders/orders.controller.js';
import { OrdersRepository } from './modules/orders/orders.repository.js';
import {
  createAdminOrdersRouter,
  createPublicOrdersRouter,
} from './modules/orders/orders.routes.js';
import { OrdersService } from './modules/orders/orders.service.js';
import { PaymentsController } from './modules/payments/payments.controller.js';
import { PaymentsRepository } from './modules/payments/payments.repository.js';
import {
  createAdminPaymentsRouter,
  createPaymentWebhooksRouter,
  createPublicPaymentsRouter,
} from './modules/payments/payments.routes.js';
import { PaymentsService } from './modules/payments/payments.service.js';
import { ProductsController } from './modules/products/products.controller.js';
import { ProductsRepository } from './modules/products/products.repository.js';
import {
  createAdminProductsRouter,
  createAdminVariantsRouter,
  createPublicProductsRouter,
} from './modules/products/products.routes.js';
import { ProductsService } from './modules/products/products.service.js';
import { publicProductsQuerySchema } from './modules/products/products.validators.js';
import { SectorsController } from './modules/sectors/sectors.controller.js';
import { SectorsRepository } from './modules/sectors/sectors.repository.js';
import {
  createAdminSectorsRouter,
  createPublicSectorsRouter,
} from './modules/sectors/sectors.routes.js';
import { SectorsService } from './modules/sectors/sectors.service.js';
import { ShippingController } from './modules/shipping/shipping.controller.js';
import { ShippingRepository } from './modules/shipping/shipping.repository.js';
import {
  createAdminShipmentsRouter,
  createAdminZonesRouter,
  createPublicZonesRouter,
} from './modules/shipping/shipping.routes.js';
import { ShippingService } from './modules/shipping/shipping.service.js';
import { createOptionalAuth, createRequireAuth } from './shared/middlewares/auth.js';
import { createCsrfOriginMiddleware } from './shared/middlewares/csrf-origin.js';
import { createErrorHandler } from './shared/middlewares/error-handler.js';
import { notFoundMiddleware } from './shared/middlewares/not-found.js';
import { createRateLimiter } from './shared/middlewares/rate-limiter.js';
import { createRequestIdMiddleware } from './shared/middlewares/request-id.js';
import { validate } from './shared/middlewares/validate.js';

export interface CreateAppOptions {
  frontOrigin?: string;
  cookieDomain?: string;
  jwtSecret?: string;
  logger?: Logger;
  prisma?: PrismaClient;
  emailService?: EmailService;
  storageService?: StorageService;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
  authRateLimitMax?: number;
  paymentMode?: 'mock' | 'live';
  paymentWebhookSecret?: string;
}

const healthQuerySchema = z
  .object({
    verbose: z.enum(['true', 'false']).optional(),
  })
  .strict();

function healthHandler(_req: Request, res: Response): void {
  const validatedQuery = (res.locals.validated as { query?: { verbose?: 'true' | 'false' } })
    ?.query;
  const payload: { status: 'ok'; timestamp: string; uptimeSeconds?: number } = {
    status: 'ok',
    timestamp: new Date().toISOString(),
  };

  if (validatedQuery?.verbose === 'true') {
    payload.uptimeSeconds = Math.round(process.uptime());
  }

  res.status(200).json(payload);
}

export function createApp(options: CreateAppOptions = {}): express.Express {
  const app = express();
  const appLogger = options.logger ?? defaultLogger;
  const frontOrigin = options.frontOrigin ?? process.env.FRONT_ORIGIN ?? 'http://localhost:5173';
  const cookieDomain = options.cookieDomain ?? process.env.COOKIE_DOMAIN ?? 'localhost';
  const jwtSecret =
    options.jwtSecret ??
    process.env.JWT_ACCESS_SECRET ??
    'dev-only-jwt-secret-change-me-in-production-32chars';
  const paymentMode =
    options.paymentMode ?? (process.env.PAYMENT_MODE === 'live' ? 'live' : 'mock');
  const paymentWebhookSecret =
    options.paymentWebhookSecret ??
    process.env.PAYMENT_WEBHOOK_SECRET ??
    'dev-only-webhook-secret-change-me';

  const auditRepository = new AuditRepository(options.prisma);
  const inventoryRepository = new InventoryRepository(options.prisma);
  const inventoryService = new InventoryService({ inventoryRepository, auditRepository });
  const downloadsRepository = new DownloadsRepository(options.prisma);
  const downloadsService = new DownloadsService(downloadsRepository);
  const paymentsRepository = new PaymentsRepository(options.prisma);
  const waveProvider = new MockPaymentProvider('WAVE', paymentWebhookSecret);
  const orangeMoneyProvider = new MockPaymentProvider('ORANGE_MONEY', paymentWebhookSecret);
  const paymentsService = new PaymentsService({
    paymentsRepository,
    inventoryService,
    downloadsService,
    auditRepository,
    providers: {
      WAVE: waveProvider,
      ORANGE_MONEY: orangeMoneyProvider,
    },
    paymentMode,
    frontOrigin,
  });
  const paymentsController = new PaymentsController(paymentsService);

  app.disable('x-powered-by');
  app.set('query parser', 'extended');
  app.use(helmet());
  app.use(
    cors({
      origin: frontOrigin,
      credentials: true,
    }),
  );
  app.use(createRequestIdMiddleware(appLogger));

  // Webhooks paiements montés AVANT express.json() pour conserver le corps brut (HMAC).
  app.use('/api/v1/webhooks/payments', createPaymentWebhooksRouter(paymentsController));

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(createCsrfOriginMiddleware(frontOrigin));
  app.use(
    createRateLimiter({
      windowMs: options.rateLimitWindowMs ?? 15 * 60 * 1000,
      limit: options.rateLimitMax ?? 300,
    }),
  );

  app.get('/api/docs.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  const healthValidator = validate({ query: healthQuerySchema });
  app.get('/health', healthValidator, healthHandler);
  app.get('/api/v1/health', healthValidator, healthHandler);

  const authRepository = new AuthRepository(options.prisma);
  const emailService =
    options.emailService ??
    createEmailService({
      ...(process.env.RESEND_API_KEY ? { resendApiKey: process.env.RESEND_API_KEY } : {}),
      mailFrom: process.env.MAIL_FROM ?? 'no-reply@vision360.sn',
      frontOrigin,
      logger: appLogger,
    });
  const authService = new AuthService({
    authRepository,
    auditRepository,
    emailService,
    jwtSecret,
  });
  const cartRepository = new CartRepository(options.prisma);
  const cartService = new CartService(cartRepository);
  const cartController = new CartController(cartService, cookieDomain);

  const authController = new AuthController(authService, cookieDomain, cartService);
  const requireAuth = createRequireAuth(jwtSecret);
  const optionalAuth = createOptionalAuth(jwtSecret);

  app.use(
    '/api/v1/auth',
    createAuthRouter({
      controller: authController,
      requireAuth,
      ...(options.authRateLimitMax !== undefined
        ? { authRateLimitMax: options.authRateLimitMax }
        : {}),
    }),
  );
  app.use('/api/v1/cart', createCartRouter(cartController, optionalAuth));

  const sectorsRepository = new SectorsRepository(options.prisma);
  const sectorsService = new SectorsService({ sectorsRepository, auditRepository });
  const sectorsController = new SectorsController(sectorsService);

  const categoriesRepository = new CategoriesRepository(options.prisma);
  const categoriesService = new CategoriesService({ categoriesRepository, auditRepository });
  const categoriesController = new CategoriesController(categoriesService);

  app.use('/api/v1/sectors', createPublicSectorsRouter(sectorsController));
  app.use('/api/v1/categories', createPublicCategoriesRouter(categoriesController));
  app.use('/api/v1/admin/sectors', createAdminSectorsRouter(sectorsController, requireAuth));
  app.use(
    '/api/v1/admin/categories',
    createAdminCategoriesRouter(categoriesController, requireAuth),
  );
  app.use(
    '/api/v1/admin/attribute-definitions',
    createAdminAttributesRouter(categoriesController, requireAuth),
  );

  const storageService =
    options.storageService ??
    createCloudinaryStorageService({
      ...(process.env.CLOUDINARY_CLOUD_NAME
        ? { cloudName: process.env.CLOUDINARY_CLOUD_NAME }
        : {}),
      ...(process.env.CLOUDINARY_API_KEY ? { apiKey: process.env.CLOUDINARY_API_KEY } : {}),
      ...(process.env.CLOUDINARY_API_SECRET
        ? { apiSecret: process.env.CLOUDINARY_API_SECRET }
        : {}),
      logger: appLogger,
    });
  const productsRepository = new ProductsRepository(options.prisma);
  const productsService = new ProductsService({
    productsRepository,
    auditRepository,
    storageService,
    frontOrigin,
  });
  const productsController = new ProductsController(productsService);

  app.use('/api/v1/products', createPublicProductsRouter(productsController));
  app.get(
    '/api/v1/search',
    validate({ query: publicProductsQuerySchema }),
    productsController.listPublic,
  );
  app.use('/api/v1/admin/products', createAdminProductsRouter(productsController, requireAuth));
  app.use('/api/v1/admin/variants', createAdminVariantsRouter(productsController, requireAuth));

  const inventoryController = new InventoryController(inventoryService);
  app.use('/api/v1/admin/stock', createAdminStockRouter(inventoryController, requireAuth));

  const shippingRepository = new ShippingRepository(options.prisma);
  const shippingService = new ShippingService({ shippingRepository, auditRepository });
  const shippingController = new ShippingController(shippingService);
  app.use('/api/v1/delivery-zones', createPublicZonesRouter(shippingController));
  app.use('/api/v1/admin/delivery-zones', createAdminZonesRouter(shippingController, requireAuth));
  app.use('/api/v1/admin/shipments', createAdminShipmentsRouter(shippingController, requireAuth));

  const ordersRepository = new OrdersRepository(options.prisma);
  const ordersService = new OrdersService({
    ordersRepository,
    cartRepository,
    shippingRepository,
    inventoryService,
    auditRepository,
    isPaymentMethodEnabled: (method) => paymentsService.isMethodEnabled(method),
  });
  const ordersController = new OrdersController(ordersService);
  app.use(
    '/api/v1/orders',
    createPublicOrdersRouter(ordersController, optionalAuth, options.authRateLimitMax ?? 30),
  );
  app.use('/api/v1/admin/orders', createAdminOrdersRouter(ordersController, requireAuth));
  app.use('/api/v1/payments', createPublicPaymentsRouter(paymentsController, optionalAuth));
  app.use('/api/v1/admin/payments', createAdminPaymentsRouter(paymentsController, requireAuth));
  app.use('/api/v1/downloads', createDownloadsRouter(downloadsService));

  const accountRepository = new AccountRepository(options.prisma);
  const accountService = new AccountService({ accountRepository, auditRepository });
  const accountController = new AccountController(accountService, cookieDomain);
  app.use('/api/v1/me', createAccountRouter(accountController, requireAuth));

  const adminRepository = new AdminRepository(options.prisma);
  const adminService = new AdminService({ adminRepository, auditRepository });
  const adminController = new AdminController(adminService);
  app.use('/api/v1/admin/users', createAdminUsersRouter(adminController, requireAuth));
  app.use('/api/v1/admin/dashboard', createAdminDashboardRouter(adminController, requireAuth));
  app.get('/sitemap.xml', productsController.sitemapXml);
  app.get('/api/v1/sitemap.xml', productsController.sitemapXml);
  app.get('/robots.txt', productsController.robotsTxt);
  app.get('/api/v1/robots.txt', productsController.robotsTxt);

  app.use(notFoundMiddleware);
  app.use(createErrorHandler(appLogger));

  return app;
}
