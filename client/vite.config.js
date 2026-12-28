import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        // Use the Node backend's IPv6 loopback listener. On Windows another
        // application can occupy the IPv4 listener on the same port.
        target: process.env.VITE_PROXY_TARGET || 'http://[::1]:5000',
        changeOrigin: true,
      },
    },
  },
});
