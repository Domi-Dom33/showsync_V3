// Construit 3 pages HTML autonomes (CSS + JS intégrés) dans ../public :
//   index.html (accueil)  chef.html (/chef)  operateur.html (/operateur)
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from "node:fs";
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
  // Ajouté après coup : Vite intégrerait le fichier dans la page, or le téléphone a besoin de son adresse
  if (page !== "index") { const f = path.join(root, "..", "public", `${page}.html`); writeFileSync(f, readFileSync(f, "utf8").replace("<title>", `<link rel="manifest" href="/${page}.webmanifest" />\n<link rel="apple-touch-icon" href="/icone-192.png" />\n<title>`)); }
  console.log(`✓ public/${page}.html`);
}
