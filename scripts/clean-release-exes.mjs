import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RELEASE_DIR = path.resolve(__dirname, '..', 'release');

if (fs.existsSync(RELEASE_DIR)) {
  for (const name of fs.readdirSync(RELEASE_DIR)) {
    if (/^ComboCut-.*\.exe$/i.test(name) && name !== 'ComboCut-Setup.exe') {
      fs.rmSync(path.join(RELEASE_DIR, name), { force: true });
      console.log(`[clean-release-exes] Removed stale installer: ${name}`);
    }
  }
}
