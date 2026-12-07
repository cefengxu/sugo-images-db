import { Router } from 'express';
import { asyncHandler } from '../errors.js';
import { listLookupQueryLogs } from '../services/lookupQueryLogs.js';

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
