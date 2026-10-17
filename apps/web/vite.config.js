import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
 const env = loadEnv(mode, process.cwd(), '');
 const target = env.TNM_LOCAL_API_URL || 'http://127.0.0.1:3000';
 const url = new URL(target);
 if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.pathname !== '/' || url.username || url.password || url.search || url.hash) throw new Error('TNM_LOCAL_API_URL must be a local loopback HTTP origin');
 return {
  plugins: [react()],
  define: { 'import.meta.env.VITE_DATA_MODE': JSON.stringify(mode === 'demo' ? 'DEMO' : env.VITE_DATA_MODE || 'API') },
  server: { proxy: { '/api': { target, changeOrigin: false } } },
 };
});
