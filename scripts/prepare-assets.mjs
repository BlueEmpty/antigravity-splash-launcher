import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const assetsDir = path.join(rootDir, 'assets');

const INTRO_SRC = process.argv[2] ? path.resolve(process.argv[2]) : path.join(rootDir, 'raw_intro.mp4');
const CLOSED_SEEK = process.argv[3] || '0.36';

if (!ffmpegPath) {
  throw new Error('ffmpeg-static path could not be resolved.');
}
fs.mkdirSync(assetsDir, { recursive: true });

function runFfmpeg(args, label) {
  console.log(`\n[prepare-assets] ${label}...`);
  execFileSync(ffmpegPath, args, { stdio: 'inherit' });
}

function probeMedia(filePath, label) {
  console.log(`\n[prepare-assets] Probing ${label}: ${filePath}`);
  try {
    execFileSync(ffmpegPath, ['-hide_banner', '-i', filePath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    const out = (err.stderr || err.stdout || '').toString();
    const lines = out.split(/\r?\n/).filter((l) => /Duration:|Stream #/.test(l));
    for (const line of lines) console.log('  ' + line.trim());
  }
}

if (!fs.existsSync(INTRO_SRC)) {
  throw new Error(`Missing intro source: ${INTRO_SRC}\nUsage: node scripts/prepare-assets.mjs <path-to-intro.mp4> [closedSeekSec]`);
}

probeMedia(INTRO_SRC, 'Intro source');

// Remove obsolete loop/tray assets if present
for (const oldName of ['loop.webm', 'loop_ambient.ogg', 'tray_icon.png', 'intro_first_frame.png']) {
  const oldPath = path.join(assetsDir, oldName);
  if (fs.existsSync(oldPath)) {
    fs.unlinkSync(oldPath);
    console.log(`[prepare-assets] Removed obsolete asset: ${oldName}`);
  }
}

const closedFrameOut = path.join(assetsDir, 'intro_closed_frame.png');
const introWebmOut = path.join(assetsDir, 'intro.webm');

runFfmpeg([
  '-y', '-i', INTRO_SRC,
  '-ss', CLOSED_SEEK,
  '-frames:v', '1',
  '-vf', "scale='min(1920,iw)':-2",
  closedFrameOut
], `Extracting closed-eye frame at ${CLOSED_SEEK}s`);

runFfmpeg([
  '-y', '-i', INTRO_SRC,
  '-ss', CLOSED_SEEK,
  '-vf', "scale='min(1920,iw)':-2",
  '-pix_fmt', 'yuv420p',
  '-c:v', 'libvpx-vp9', '-crf', '23', '-b:v', '0', '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1', '-g', '48',
  '-c:a', 'libopus', '-b:a', '128k',
  introWebmOut
], `Transcoding intro from ${CLOSED_SEEK}s -> VP9 Profile 0 + Opus WebM`);

console.log('\n[prepare-assets] Output verification:');
for (const f of [closedFrameOut, introWebmOut]) {
  const st = fs.statSync(f);
  console.log(`  OK ${path.basename(f)} (${(st.size / 1024).toFixed(1)} KB)`);
}
probeMedia(introWebmOut, 'intro.webm');
