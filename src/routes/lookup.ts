import { Router } from 'express';
import { asyncHandler, AppError } from '../errors.js';
import { lookupByName } from '../services/lookup.js';

export const lookupRouter = Router();

lookupRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    if (req.query.name == null || String(req.query.name).trim() === '') {
      throw new AppError(400, 'VALIDATION', 'name required');
    }
    const rawZh = req.query.name_zh;
    const name_zh = rawZh == null ? undefined : String(rawZh).trim() || undefined;
    const data = await lookupByName(String(req.query.name), { name_zh });
    res.json(data);
  }),
);