import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const root = path.resolve(__dirname, '../..');

// ponytail: 빌드 없이 패키지 src를 바로 쓴다. react·@stackflow는 루트 node_modules에서 하나만 풀린다.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: '@happydoran/stackflow-kit/styles.css', replacement: path.join(root, 'styles.css') },
      { find: /^@happydoran\/stackflow-kit$/, replacement: path.join(root, 'src/index.ts') },
    ],
  },
});
