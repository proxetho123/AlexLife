import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';

function getAppVersion() {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');

  let count = '001';
  try {
    const raw = execSync('git rev-list --count HEAD', { encoding: 'utf8' }).trim();
    count = String(Number(raw) || 1).padStart(3, '0');
  } catch {
    // Fallback if git isn't available during build
  }

  return `v1.${yy}.${mm}${count}`;
}

export default defineConfig({
  base: '/',
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(getAppVersion()),
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/@supabase')) {
            return 'supabase';
          }
        },
      },
    },
  },
});
