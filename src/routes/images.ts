import { Router } from 'express';
import { asyncHandler, AppError } from '../errors.js';
import { optionalAuth } from '../middleware/auth.js';
import { setImageStatus, deleteImage } from '../services/images.js';

export const imagesRouter = Router();

imagesRouter.post(
  '/:id/confirm',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) throw new AppError(400, 'VALIDATION', 'invalid id');
    await setImageStatus(id, 'confirmed');
    res.json({ ok: true });
  }),
);

imagesRouter.post(
  '/:id/reject',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) throw new AppError(400, 'VALIDATION', 'invalid id');
    await setImageStatus(id, 'rejected');
    res.json({ ok: true });
  }),
);

imagesRouter.delete(
  '/:id',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) throw new AppError(400, 'VALIDATION', 'invalid id');
    await deleteImage(id);
    res.json({ ok: true });
  }),
);
