import { copyFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';

const dist = path.resolve(import.meta.dirname, '../dist');
copyFileSync(path.join(dist, 'index.html'), path.join(dist, 'app.html'));
unlinkSync(path.join(dist, 'index.html'));
console.log('Prepared Vercel routes: / uses login.html and /app uses app.html');
