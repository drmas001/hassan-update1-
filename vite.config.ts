import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Same rewrite as netlify.toml, for `npm run dev`.
const NEON_AUTH_URL =
  'https://ep-proud-darkness-bgsis5hl.neonauth.c-9.eu-central-1.aws.neon.tech/neondb/auth';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/neon-auth': {
        target: NEON_AUTH_URL,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/neon-auth/, ''),
      },
    },
  },
});
