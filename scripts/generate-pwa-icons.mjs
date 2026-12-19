#!/usr/bin/env node
/**
 * Generate standard PWA icons (iOS apple-touch-icon, Android/Desktop 192 & 512, maskable)
 * from ./assets/icon.png into ./public/icons/ using macOS built-in `sips` (or fallback copy).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const sourceIcon = path.join(projectRoot, 'assets', 'icon.png');
const outDir = path.join(projectRoot, 'public', 'icons');

if (!fs.existsSync(sourceIcon)) {
  console.error(`[web:icons] Missing source icon: ${sourceIcon}`);
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

const targets = [
  { file: 'apple-touch-icon.png', size: 180 },
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
  { file: 'icon-maskable-512.png', size: 512 },
];

function hasSips() {
  try {
    execFileSync('sips', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const useSips = process.platform === 'darwin' && hasSips();

for (const { file, size } of targets) {
  const dest = path.join(outDir, file);
  if (useSips) {
    execFileSync('sips', ['-z', String(size), String(size), sourceIcon, '--out', dest], {
      stdio: 'ignore',
    });
  } else if (!fs.existsSync(dest)) {
    fs.copyFileSync(sourceIcon, dest);
  }
}

const faviconSrc = path.join(projectRoot, 'assets', 'favicon.png');
const faviconDest = path.join(projectRoot, 'public', 'favicon.png');
if (fs.existsSync(faviconSrc)) {
  fs.copyFileSync(faviconSrc, faviconDest);
}

console.log(
  `[web:icons] Generated ${targets.length} PWA icons in public/icons/ (${useSips ? 'sips resized' : 'copied'}).`
);
