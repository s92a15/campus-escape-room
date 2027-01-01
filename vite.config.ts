import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), {
    name: 'offline-expedition',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter(name => !/\/(Host|BlueprintEditor|PrintableKit|Projector|AiCopilot)/.test(name));
      const version = createHash('sha256').update(files.join(':')).digest('hex').slice(0, 16);
      const worker = readFileSync(new URL('./src/offline-worker.js', import.meta.url), 'utf8');
      this.emitFile({ type: 'asset', fileName: 'offline.js', source: `const version = '${version}', files = ${JSON.stringify(files)};\n${worker}` });
    },
  }],
  build: {
    target: 'esnext',
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/lucide-react/')) return 'icons';
          if (id.endsWith('/vendor/three.js')) return 'three';
        },
      },
    },
  },
});
