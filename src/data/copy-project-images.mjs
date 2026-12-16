// Runs after `astro build`.
//
// Images are downloaded while Astro renders pages, which is AFTER Astro has already
// copied public/ into dist/. So files downloaded during the build would be missing
// from the deployed site. This copies them into dist/ afterwards.
import { cpSync, existsSync } from 'node:fs';

const source = 'public/project-images';
const destination = 'dist/project-images';

if (!existsSync('dist')) {
  console.error('[copy-project-images] dist/ not found. Did the Astro build fail?');
  process.exit(1);
}

if (existsSync(source)) {
  cpSync(source, destination, { recursive: true });
  console.log(`[copy-project-images] copied ${source} -> ${destination}`);
} else {
  console.log('[copy-project-images] no downloaded images to copy');
}
