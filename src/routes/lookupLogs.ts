import { Router } from 'express';
import { asyncHandler, AppError } from '../errors.js';
import { optionalAuth } from '../middleware/auth.js';
import {
  deleteLookupQueryLog,
  listLookupQueryLogs,
  resolveLookupQueryLog,
} from '../services/lookupQueryLogs.js';

export const lookupLogsRouter = Router();

lookupLogsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = req.query.page != null ? Number(req.query.page) : undefined;
    const pageSize = req.query.pageSize != null ? Number(req.query.pageSize) : undefined;
    const data = await listLookupQueryLogs({ page, pageSize });
    res.json(data);
  }),
);

lookupLogsRouter.delete(
  '/:id',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) throw new AppError(400, 'VALIDATION', 'invalid id');
    await deleteLookupQueryLog(id);
    res.json({ ok: true });
  }),
);

lookupLogsRouter.patch(
  '/:id/resolve',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) throw new AppError(400, 'VALIDATION', 'invalid id');
    const wikidata_qid = req.body?.wikidata_qid;
    const data = await resolveLookupQueryLog(id, wikidata_qid);
    res.json(data);
  }),
);
