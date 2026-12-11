import { Router, type Request, type Response } from 'express';
import type { DownloadsService } from './downloads.service.js';

export function createDownloadsRouter(downloadsService: DownloadsService): Router {
  const router = Router();

  router.get('/:token', async (req: Request, res: Response) => {
    const token = req.params.token as string;
    const result = await downloadsService.consumeDownloadToken(token);
    res.status(200).json({ data: result });
  });

  return router;
}
