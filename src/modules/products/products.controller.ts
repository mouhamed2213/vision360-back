import type { Request, Response } from 'express';
import { AppError } from '../../shared/errors/app-error.js';
import type { AuthContext } from '../../shared/middlewares/auth.js';
import type { ProductsService } from './products.service.js';
import type {
  AdminProductsQuery,
  CreateProductInput,
  CreateVariantInput,
  PublicProductsQuery,
  UpdateProductInput,
  UpdateVariantInput,
  UploadImageBodyInput,
} from './products.validators.js';

export class ProductsController {
  private readonly productsService: ProductsService;

  constructor(productsService: ProductsService) {
    this.productsService = productsService;
  }

  listPublic = async (_req: Request, res: Response): Promise<void> => {
    const query = (res.locals.validated as { query: PublicProductsQuery }).query;
    const result = await this.productsService.listPublic(query);
    res.status(200).json(result);
  };

  getPublicBySlug = async (req: Request, res: Response): Promise<void> => {
    const slug = req.params.slug as string;
    const product = await this.productsService.getPublicBySlug(slug);
    res.status(200).json({ data: product });
  };

  listAdmin = async (_req: Request, res: Response): Promise<void> => {
    const query = (res.locals.validated as { query: AdminProductsQuery }).query;
    const result = await this.productsService.listAdmin(query);
    res.status(200).json(result);
  };

  createProduct = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const body = req.body as CreateProductInput;
    const product = await this.productsService.createProduct(body, auth.userId);
    res.status(201).json({ data: product });
  };

  updateProduct = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const id = req.params.id as string;
    const body = req.body as UpdateProductInput;
    const product = await this.productsService.updateProduct(id, body, auth.userId);
    res.status(200).json({ data: product });
  };

  deleteProduct = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const id = req.params.id as string;
    await this.productsService.deleteProduct(id, auth.userId);
    res.status(204).send();
  };

  addVariant = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const productId = req.params.id as string;
    const body = req.body as CreateVariantInput;
    const variant = await this.productsService.addVariant(productId, body, auth.userId);
    res.status(201).json({ data: variant });
  };

  updateVariant = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const variantId = req.params.id as string;
    const body = req.body as UpdateVariantInput;
    const variant = await this.productsService.updateVariant(variantId, body, auth.userId);
    res.status(200).json({ data: variant });
  };

  deleteVariant = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const variantId = req.params.id as string;
    await this.productsService.deleteVariant(variantId, auth.userId);
    res.status(204).send();
  };

  uploadImage = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const productId = req.params.id as string;
    const body = req.body as UploadImageBodyInput;
    const file = req.file;

    if (!file) {
      throw AppError.validation([{ path: 'file', message: 'Aucun fichier image fourni.' }]);
    }

    const image = await this.productsService.uploadProductImage(
      productId,
      file,
      {
        alt: body.alt,
        ...(body.position !== undefined ? { position: body.position } : {}),
      },
      auth.userId,
    );
    res.status(201).json({ data: image });
  };

  deleteImage = async (req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as AuthContext;
    const productId = req.params.id as string;
    const imageId = req.params.imageId as string;
    await this.productsService.deleteProductImage(productId, imageId, auth.userId);
    res.status(204).send();
  };

  sitemapXml = async (_req: Request, res: Response): Promise<void> => {
    const xml = await this.productsService.buildSitemapXml();
    res.status(200).type('application/xml').send(xml);
  };

  robotsTxt = (_req: Request, res: Response): void => {
    const txt = this.productsService.buildRobotsTxt();
    res.status(200).type('text/plain').send(txt);
  };
}
