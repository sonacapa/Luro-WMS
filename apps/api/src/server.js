// Sobe a API em LURO_API_PORT (padrão 3000).
import { createApp } from './app.js';

// Localmente sobe em 127.0.0.1:3000. Na Vercel a API roda pela função em api/index.js, sem este arquivo.
const PORT = Number(process.env.LURO_API_PORT ?? process.env.PORT ?? 3000);
const HOST = process.env.LURO_API_HOST ?? '127.0.0.1';

createApp().listen(PORT, HOST, () => {
  console.log(`API do LuRo WMS em http://${HOST}:${PORT}/api/v1`);
});
