import { createApp } from './app';
import { env } from './config/env';
import { startZaloPollingIfConfigured } from './modules/zalo-bot/zalo.polling';

const app = createApp();

app.listen(env.PORT, () => {
  console.log(`[HRM Server] Running on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  void startZaloPollingIfConfigured();
});
