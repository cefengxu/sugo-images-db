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
    const data = await lookupByName(String(req.query.name));
    res.json(data);
  }),
);