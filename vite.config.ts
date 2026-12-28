import { defineConfig } from 'vite';
// `npm run share` serves the finished game to the home network.
export default defineConfig({ preview: { port: 8080, strictPort: true, allowedHosts: ['.local'] } });
