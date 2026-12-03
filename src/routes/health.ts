import { Router } from 'express';
import { pingDb } from '../db.js';
import { probeOss } from '../oss/probe.js';
import { asyncHandler } from '../errors.js';

export const healthRouter = Router();

healthRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    let mysqlOk = false;
    let mysqlError: string | undefined;
    try {
      mysqlOk = await pingDb();
    } catch (err: any) {
      mysqlError = err?.message || 'ping failed';
    }
    const oss = await probeOss();
    res.json({
      mysql: { ok: mysqlOk, ...(mysqlError ? { error: mysqlError } : {}) },
      oss,
    });
  }),
);