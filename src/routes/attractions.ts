import { Router } from 'express';
import multer from 'multer';
import { asyncHandler, AppError } from '../errors.js';
import { optionalAuth } from '../middleware/auth.js';
import { parseImageMeta, savePendingImage } from '../services/images.js';
import { importStockImage } from '../services/stockImport.js';
import {
  createAttraction,
  getAttraction,
  listAttractions,
  type AttractionFilter,
  type CatalogTier,
} from '../services/attractions.js';
import type { StockProvider } from '../stock/types.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

export const attractionsRouter = Router();

attractionsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = String(req.query.filter || 'all') as AttractionFilter;
    if (!['all', 'pending', 'confirmed', 'none'].includes(filter)) {
      throw new AppError(400, 'VALIDATION', 'invalid filter');
    }
    const page = Number(req.query.page || 1);
    const pageSize = Number(req.query.pageSize || 50);
    const tierRaw = req.query.tier ? String(req.query.tier) : undefined;
    let tier: CatalogTier | undefined;
    if (tierRaw) {
      if (!['light', 'medium', 'heavy'].includes(tierRaw)) {
        throw new AppError(400, 'VALIDATION', 'invalid tier');
      }
      tier = tierRaw as CatalogTier;
    }
    const data = await listAttractions({
      q: req.query.q ? String(req.query.q) : undefined,
      filter,
      page,
      pageSize,
      continent: req.query.continent ? String(req.query.continent) : undefined,
      country: req.query.country ? String(req.query.country) : undefined,
      tier,
    });
    res.json(data);
  }),
);

attractionsRouter.post(
  '/',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const created = await createAttraction(req.body || {});
    res.status(201).json({ attraction: created });
  }),
);

attractionsRouter.get(
  '/:qid',
  asyncHandler(async (req, res) => {
    const includeRejected = String(req.query.includeRejected || '') === '1';
    const data = await getAttraction(req.params.qid, includeRejected);
    res.json(data);
  }),
);

attractionsRouter.post(
  '/:qid/images',
  optionalAuth,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError(400, 'VALIDATION', 'file required');
    const meta = parseImageMeta(req.body || {});
    const saved = await savePendingImage({ qid: req.params.qid, file: req.file, meta });
    res.status(201).json(saved);
  }),
);

attractionsRouter.post(
  '/:qid/images/from-stock',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const provider = String(body.provider || '') as StockProvider;
    const saved = await importStockImage({
      qid: req.params.qid,
      provider,
      imageUrl: String(body.imageUrl || ''),
      pageUrl: body.pageUrl ? String(body.pageUrl) : undefined,
      author: body.author ? String(body.author) : undefined,
      authorUrl: body.authorUrl ? String(body.authorUrl) : undefined,
      downloadLocation: body.downloadLocation ? String(body.downloadLocation) : undefined,
    });
    res.status(201).json(saved);
  }),
);