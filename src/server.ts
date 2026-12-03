import fs from 'node:fs';
import { config } from './config.js';
import { createApp } from './app.js';

fs.mkdirSync(config.uploadDir, { recursive: true });
const app = createApp();
app.listen(config.port, () => {
  console.log(`listening on http://127.0.0.1:${config.port}`);
});