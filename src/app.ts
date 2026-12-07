import express from 'express';
import path from 'node:path';
import { config } from './config.js';
import { errorHandler } from './errors.js';
import { attractionsRouter } from './routes/attractions.js';
import { healthRouter } from './routes/health.js';
import { imagesRouter } from './routes/images.js';
import { lookupRouter } from './routes/lookup.js';
import { lookupLogsRouter } from './routes/lookupLogs.js';
import { stockRouter } from './routes/stock.js';
import { geoRouter } from './routes/geo.js';

export function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/uploads', express.static(path.resolve(config.uploadDir)));
  app.use(express.static(path.resolve('public')));
  app.use('/api/health', healthRouter);
  app.use('/api/stock', stockRouter);
  app.use('/api/attractions', attractionsRouter);
  app.use('/api/geo', geoRouter);
  app.use('/api/images', imagesRouter);
  app.use('/api/v1/lookup', lookupRouter);
  app.use('/api/lookup-logs', lookupLogsRouter);
  app.use(errorHandler);
  return app;
}