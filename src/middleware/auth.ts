import type { RequestHandler } from 'express';

/**
 * Phase-1: always allow.
 * Later: if config.jwtSecret is set, verify Bearer token.
 */
export const optionalAuth: RequestHandler = (_req, _res, next) => {
  next();
};