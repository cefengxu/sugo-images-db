import { Router } from 'express';
import { asyncHandler, AppError } from '../errors.js';
import type { CatalogTier } from '../services/attractions.js';
import { getGeoFacets } from '../services/geoFacets.js';

export const geoRouter = Router();

geoRouter.get(
  '/facets',
  asyncHandler(async (req, res) => {
    const continent = req.query.continent ? String(req.query.continent) : undefined;
    const tierRaw = req.query.tier ? String(req.query.tier) : undefined;
    let tier: CatalogTier | undefined;
    if (tierRaw) {
      if (!['light', 'medium', 'heavy'].includes(tierRaw)) {
        throw new AppError(400, 'VALIDATION', 'invalid tier');
      }
      tier = tierRaw as CatalogTier;
    }
    const data = await getGeoFacets(continent, tier);
    res.json(data);
  }),
);
