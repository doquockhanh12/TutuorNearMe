import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig(({ mode }) => {
 const env = loadEnv(mode, process.cwd(), '');
 const target = env.TNM_LOCAL_API_URL || 'http://127.0.0.1:3000';
 const url = new URL(target);
 if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.pathname !== '/' || url.username || url.password || url.search || url.hash) throw new Error('TNM_LOCAL_API_URL must be a local loopback HTTP origin');
 return {
  build: {
   rolldownOptions: {
    input: {
     main: fileURLToPath(new URL('./index.html', import.meta.url)),
     analytics: fileURLToPath(new URL('./analytics-frame.html', import.meta.url)),
    },
   },
  },
  plugins: [react(), {
   name: 'release-sha',
   apply: 'build',
   generateBundle() {
    const sha = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA;
    if (sha && /^[a-f0-9]{40}$/.test(sha)) {
     this.emitFile({ type: 'asset', fileName: 'release.txt', source: sha });
    }
   },
  }],
  define: { 'import.meta.env.VITE_DATA_MODE': JSON.stringify(mode === 'demo' ? 'DEMO' : env.VITE_DATA_MODE || 'API') },
  server: { proxy: { '/api': { target, changeOrigin: false } } },
 };
});
