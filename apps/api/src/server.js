// Sobe a API em LURO_API_PORT (padrão 3000).
import { createApp } from './app.js';

const PORT = Number(process.env.LURO_API_PORT ?? 3000);

createApp().listen(PORT, '127.0.0.1', () => {
  console.log(`API do LuRo WMS em http://127.0.0.1:${PORT}/api/v1`);
});
