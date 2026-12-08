// Deletes the local database so the next start re-creates it with demo data.
// Stop the dev server first.
import fs from 'node:fs';
fs.rmSync('./data', { recursive: true, force: true });
console.log('Local database deleted. Run "npm run dev" to start fresh with demo data.');
