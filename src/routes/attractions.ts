import { Router } from 'express';
import multer from 'multer';
import { asyncHandler, AppError } from '../errors.js';
import { optionalAuth } from '../middleware/auth.js';
import { parseImageMeta, savePendingImage } from '../services/images.js';
import { getAttraction, listAttractions, type AttractionFilter } from '../services/attractions.js';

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
    const data = await listAttractions({
      q: req.query.q ? String(req.query.q) : undefined,
      filter,
      page,
      pageSize,
    });
    res.json(data);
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