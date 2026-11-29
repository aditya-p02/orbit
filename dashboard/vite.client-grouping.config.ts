// Opt-in sidecar proxy; the existing Vite configuration stays frozen.
import { mergeConfig } from 'vite';
import existing from './vite.config';

export default mergeConfig(existing, {
  server: {
    proxy: {
      '/api/client-groups': {
        target: process.env.ORBIT_API_TARGET ?? 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
});
