// Construit 3 pages HTML autonomes (CSS + JS intégrés) dans ../public :
//   index.html (accueil)  chef.html (/chef)  operateur.html (/operateur)
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
for (const page of ['index', 'chef', 'operateur']) {
  await build({
    root,
    configFile: false,
    logLevel: 'warn',
    plugins: [react(), viteSingleFile()],
    build: { outDir: path.join(root, '..', 'public'), emptyOutDir: false, rollupOptions: { input: path.join(root, `${page}.html`) } },
  });
  console.log(`✓ public/${page}.html`);
}
