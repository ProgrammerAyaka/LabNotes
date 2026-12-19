#!/usr/bin/env node
/**
 * Clean & slim down `dist-edgeone/` for maximum compatibility with EdgeOne Pages / Cloudflare Pages Direct Upload:
 * - Removes unused vector-icon font files and eliminates `assets/node_modules/@expo/...` paths
 * - Rewrites the single Ionicons font path to `/fonts/Ionicons.ttf`
 * - Removes optional `edgeone.json` / `_headers` so Direct Upload never fails config schema validation
 * - Packages clean `dist-edgeone.zip` with `index.html` at the exact archive root
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const outDir = path.join(projectRoot, 'dist-edgeone');
const zipPath = path.join(projectRoot, 'dist-edgeone.zip');

if (!fs.existsSync(outDir)) {
  console.error('[package-edgeone] dist-edgeone/ not found.');
  process.exit(1);
}

// 1. Remove config files that may trigger Direct Upload parser issues
for (const fname of ['edgeone.json', '_headers', 'metadata.json']) {
  const p = path.join(outDir, fname);
  if (fs.existsSync(p)) fs.rmSync(p, { force: true });
}

// 2. Relocate Ionicons.*.ttf to /fonts/Ionicons.ttf and rewrite JS bundle reference
const fontsSrcDir = path.join(
  outDir,
  'assets',
  'node_modules',
  '@expo',
  'vector-icons',
  'build',
  'vendor',
  'react-native-vector-icons',
  'Fonts'
);

if (fs.existsSync(fontsSrcDir)) {
  const files = fs.readdirSync(fontsSrcDir);
  const ioniconsFile = files.find((f) => /^Ionicons\.[a-f0-9]+\.ttf$/i.test(f));
  if (ioniconsFile) {
    const fontsDestDir = path.join(outDir, 'fonts');
    fs.mkdirSync(fontsDestDir, { recursive: true });
    fs.copyFileSync(
      path.join(fontsSrcDir, ioniconsFile),
      path.join(fontsDestDir, 'Ionicons.ttf')
    );

    const oldUrl = `/assets/node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/${ioniconsFile}`;
    const newUrl = '/fonts/Ionicons.ttf';

    const jsDir = path.join(outDir, '_expo', 'static', 'js', 'web');
    if (fs.existsSync(jsDir)) {
      for (const jsFile of fs.readdirSync(jsDir)) {
        if (!jsFile.endsWith('.js')) continue;
        const fullJs = path.join(jsDir, jsFile);
        const content = fs.readFileSync(fullJs, 'utf8');
        if (content.includes(oldUrl)) {
          fs.writeFileSync(fullJs, content.split(oldUrl).join(newUrl), 'utf8');
        }
      }
    }
  }
  // Remove entire assets/node_modules tree
  fs.rmSync(path.join(outDir, 'assets'), { recursive: true, force: true });
}

// 3. Remove any macOS .DS_Store files and repack zip cleanly
if (fs.existsSync(zipPath)) fs.rmSync(zipPath, { force: true });
execFileSync('zip', ['-qr', zipPath, '.', '-x', '*.DS_Store', '__MACOSX/*'], {
  cwd: outDir,
  stdio: 'inherit',
});

const stat = fs.statSync(zipPath);
console.log(
  `[package-edgeone] Built clean ${path.basename(zipPath)} (${(stat.size / 1024 / 1024).toFixed(2)} MB)`
);
