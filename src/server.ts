import fs from 'node:fs';
import { config } from './config.js';
import { createApp } from './app.js';

fs.mkdirSync(config.uploadDir, { recursive: true });
const app = createApp();
app.listen(config.port, config.host, () => {
  console.log(`listening on http://${config.host}:${config.port}`);
});