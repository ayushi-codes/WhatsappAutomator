import fs from 'fs';
import JSZip from 'jszip';
import path from 'path';

const EXCLUDED_NAMES = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.local-data',
  '.wwebjs_auth',
  '.wwebjs_cache',
  'server.js',
  '.env',
  '.env.local',
  '.env.production',
  'android',
  'ios',
]);

function shouldExclude(name: string): boolean {
  if (EXCLUDED_NAMES.has(name)) return true;
  if (name.endsWith('.zip')) return true;
  if (name.endsWith('.log')) return true;
  if (name.startsWith('.env') && name !== '.env.example') return true;
  if (name.includes('wwebjs') || name.includes('session-relaydesk')) return true;
  return false;
}

function addDirectoryToZip(zip: JSZip, rootDir: string, currentDir: string): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (shouldExclude(entry.name)) continue;

    const fullPath = path.join(currentDir, entry.name);
    const relPath = path.relative(rootDir, fullPath).split(path.sep).join('/');

    if (entry.isDirectory()) {
      addDirectoryToZip(zip, rootDir, fullPath);
    } else if (entry.isFile()) {
      const content = fs.readFileSync(fullPath);
      zip.file(relPath, content);
    }
  }
}

export async function buildCleanProjectZip(projectRoot: string): Promise<Buffer> {
  const zip = new JSZip();
  addDirectoryToZip(zip, projectRoot, projectRoot);
  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
