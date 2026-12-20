import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Em desenvolvimento, /api vai para a API local (porta LURO_API_PORT, padrão 3000).
const API_TARGET = `http://127.0.0.1:${process.env.LURO_API_PORT ?? 3000}`;

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: { '/api': API_TARGET },
  },
});
