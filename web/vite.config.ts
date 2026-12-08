/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import { createReadStream, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Sirve los binarios wasm de MediaPipe desde el mismo origen.
 * En desarrollo los entrega desde node_modules; en build los copia a dist/mediapipe/wasm/.
 * Así la app no depende de un CDN para el runtime (solo el modelo .task se descarga).
 */
const WASM_DIR = resolve(import.meta.dirname, 'node_modules/@mediapipe/tasks-vision/wasm');
const WASM_FILES = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'];

function mediapipeWasm(): Plugin {
  return {
    name: 'gesture-lab-mediapipe-wasm',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? '';
        const match = /\/mediapipe\/wasm\/([\w.]+)$/.exec(url.split('?')[0] ?? '');
        const file = match?.[1];
        if (!file || !WASM_FILES.includes(file)) return next();
        res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        createReadStream(resolve(WASM_DIR, file)).pipe(res);
      });
    },
    generateBundle() {
      for (const file of WASM_FILES) {
        this.emitFile({ type: 'asset', fileName: `mediapipe/wasm/${file}`, source: readFileSync(resolve(WASM_DIR, file)) });
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [mediapipeWasm()],
  server: { fs: { allow: ['..'] } },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
