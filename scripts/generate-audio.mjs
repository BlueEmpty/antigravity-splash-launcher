import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const assetsDir = path.join(rootDir, 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

const SAMPLE_RATE = 48000;
const forceVoices = process.argv.includes('--force-voices');

function writeStereoWav(outPath, durationSec, renderSample) {
  const numFrames = Math.floor(durationSec * SAMPLE_RATE);
  const dataSize = numFrames * 4; // 2 channels * 16-bit
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numFrames; i++) {
    const t = i / SAMPLE_RATE;
    const [lRaw, rRaw] = renderSample(t);
    const l = Math.max(-1, Math.min(1, Math.tanh(lRaw)));
    const r = Math.max(-1, Math.min(1, Math.tanh(rRaw)));
    buf.writeInt16LE(Math.round(l * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(r * 32767), 44 + i * 4 + 2);
  }
  fs.writeFileSync(outPath, buf);
}

function createNoiseGen() {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let seed = 133742;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
    return pink;
  };
}

function generateIntroSfx(outPath) {
  const duration = 5.55;
  const noiseL = createNoiseGen();
  const noiseR = createNoiseGen();

  const notes = [
    // Stage 1 (0.00 - 0.72s): Single crystalline purple-star ignition bell
    { time: 0.04, freq: 659.25, dur: 1.65, amp: 0.15, pan: 0.0, fm: 2.0 },
    { time: 0.12, freq: 1318.51, dur: 1.50, amp: 0.09, pan: 0.0, fm: 2.5 },

    // Stage 2 (0.72s, 1.58s, 2.44s): 3 slower concentric ripple shimmer chimes
    { time: 0.72, freq: 987.77, dur: 1.85, amp: 0.12, pan: -0.26, fm: 2.0 },
    { time: 0.83, freq: 1479.98, dur: 1.75, amp: 0.08, pan: 0.26, fm: 2.5 },
    { time: 1.58, freq: 1108.73, dur: 1.85, amp: 0.12, pan: 0.28, fm: 2.0 },
    { time: 1.70, freq: 1661.22, dur: 1.75, amp: 0.08, pan: -0.24, fm: 2.5 },
    { time: 2.44, freq: 1318.51, dur: 1.90, amp: 0.12, pan: -0.20, fm: 2.0 },
    { time: 2.56, freq: 1975.53, dur: 1.75, amp: 0.08, pan: 0.22, fm: 2.4 },

    // Stage 3 (3.22 - 4.55s): Ethereal ascending celestial harp arpeggio as chest star locks in
    { time: 3.22, freq: 440.00, dur: 1.9, amp: 0.11, pan: -0.35, fm: 1.5 },
    { time: 3.43, freq: 659.25, dur: 1.9, amp: 0.11, pan: 0.30, fm: 1.5 },
    { time: 3.64, freq: 880.00, dur: 1.8, amp: 0.10, pan: -0.25, fm: 1.8 },
    { time: 3.85, freq: 1108.73, dur: 1.8, amp: 0.10, pan: 0.25, fm: 2.0 },
    { time: 4.06, freq: 1318.51, dur: 1.7, amp: 0.09, pan: -0.20, fm: 2.0 },
    { time: 4.27, freq: 1661.22, dur: 1.6, amp: 0.08, pan: 0.20, fm: 2.2 },
    { time: 4.46, freq: 1975.53, dur: 1.4, amp: 0.07, pan: 0.0, fm: 2.5 },

    // Stage 4 (4.50 - 5.55s): Warm harmonic bloom crossfading softly into the video's opening piano
    { time: 4.50, freq: 220.00, dur: 1.25, amp: 0.13, pan: 0.0, fm: 1.0 },
    { time: 4.54, freq: 329.63, dur: 1.25, amp: 0.11, pan: -0.2, fm: 1.0 },
    { time: 4.58, freq: 554.37, dur: 1.25, amp: 0.09, pan: 0.2, fm: 1.0 },
    { time: 4.62, freq: 880.00, dur: 1.15, amp: 0.07, pan: 0.0, fm: 1.2 },
  ];

  const rippleTimes = [0.72, 1.58, 2.44];
  let lpL = 0, lpR = 0;

  writeStereoWav(outPath, duration, (t) => {
    const fadeIn = Math.min(1, t / 0.10);
    let fadeOut = 1;
    if (t > 4.75) {
      const u = Math.min(1, (t - 4.75) / 0.80);
      fadeOut = Math.pow(Math.cos(u * Math.PI * 0.5), 2);
    }
    const masterEnv = fadeIn * fadeOut;

    // Deep cosmic silence-to-sub-bass hum + warm pad + gentle ripple sub-bloom pulses
    let rippleBloom = 0;
    for (const rt of rippleTimes) {
      const dt = t - rt;
      if (dt > 0 && dt < 0.85) {
        rippleBloom += Math.sin((dt / 0.85) * Math.PI) * Math.exp(-dt * 1.6) * 0.14;
      }
    }

    const padRise = Math.min(1, t / 1.05);
    const padEnv = padRise * Math.sin(Math.PI * Math.min(1, t / duration)) * 0.34 + rippleBloom;
    const pad1 = Math.sin(2 * Math.PI * 55 * t) * 0.56;
    const pad2 = Math.sin(2 * Math.PI * 110.2 * t + 0.3) * 0.30;
    const pad3 = Math.sin(2 * Math.PI * 164.81 * t + 1.1) * 0.18;
    const pad4 = Math.sin(2 * Math.PI * 109.8 * t + 2.1) * 0.30;
    let l = (pad1 + pad2 + pad3) * padEnv;
    let r = (pad1 + pad4 + pad3) * padEnv;

    // Gentle starlight sweep across Stage 2 -> Stage 3
    const sweepEnv = Math.exp(-Math.pow((t - 3.35) / 1.25, 2)) * 0.20;
    const cutoff = 0.02 + 0.15 * Math.min(1, t / 4.2);
    lpL += cutoff * (noiseL() - lpL);
    lpR += cutoff * (noiseR() - lpR);
    l += lpL * sweepEnv;
    r += lpR * sweepEnv;

    for (const n of notes) {
      const dt = t - n.time;
      if (dt < 0 || dt > n.dur) continue;
      const env = Math.min(1, dt / 0.010) * Math.exp(-dt * 2.35);
      const mod = Math.sin(2 * Math.PI * n.freq * n.fm * dt) * Math.exp(-dt * 5.6) * 1.0;
      const sig = (Math.sin(2 * Math.PI * n.freq * dt + mod) * 0.72 +
                   Math.sin(2 * Math.PI * n.freq * 2.0 * dt) * 0.20 * Math.exp(-dt * 4.5)) * env * n.amp;
      const panL = Math.cos((n.pan + 1) * Math.PI * 0.25);
      const panR = Math.sin((n.pan + 1) * Math.PI * 0.25);
      l += sig * panL;
      r += sig * panR;
    }

    return [l * masterEnv * 0.95, r * masterEnv * 0.95];
  });
  console.log(`[generate-audio] Created ${outPath}`);
}

function generateTransitionSfx(outPath) {
  const duration = 1.45;
  const chimes = [
    { time: 0.04, freq: 659.25, dur: 1.25, amp: 0.12, pan: -0.28 },
    { time: 0.14, freq: 830.61, dur: 1.18, amp: 0.12, pan: 0.28 },
    { time: 0.25, freq: 987.77, dur: 1.10, amp: 0.11, pan: -0.18 },
    { time: 0.38, freq: 1318.51, dur: 0.98, amp: 0.09, pan: 0.20 },
    { time: 0.52, freq: 1661.22, dur: 0.85, amp: 0.07, pan: 0.0 },
  ];
  const nL = createNoiseGen();
  const nR = createNoiseGen();
  let lpL = 0, lpR = 0;

  writeStereoWav(outPath, duration, (t) => {
    const fadeIn = Math.min(1, t / 0.16);
    let fadeOut = 1;
    if (t >= 1.40) {
      fadeOut = 0;
    } else if (t > 0.95) {
      const u = (t - 0.95) / 0.45;
      fadeOut = 0.5 * (1 + Math.cos(Math.PI * u));
    }

    const airEnv = fadeIn * Math.sin(Math.PI * Math.min(1, t / 1.15)) * 0.13;
    lpL += 0.10 * (nL() - lpL);
    lpR += 0.10 * (nR() - lpR);
    let l = lpL * airEnv;
    let r = lpR * airEnv;

    for (const c of chimes) {
      const dt = t - c.time;
      if (dt < 0 || dt > c.dur) continue;
      const env = Math.min(1, dt / 0.024) * Math.exp(-dt * 3.1);
      const sig = (Math.sin(2 * Math.PI * c.freq * dt) * 0.82 +
                   Math.sin(2 * Math.PI * c.freq * 2.002 * dt) * 0.18 * Math.exp(-dt * 4.0)) * env * c.amp;
      const panL = Math.cos((c.pan + 1) * Math.PI * 0.25);
      const panR = Math.sin((c.pan + 1) * Math.PI * 0.25);
      l += sig * panL;
      r += sig * panR;
    }
    return [l * fadeIn * fadeOut, r * fadeIn * fadeOut];
  });
  console.log(`[generate-audio] Created ${outPath}`);
}

async function generateVoiceWithEdgeTts(text, outMp3) {
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');
  const voices = ['en-US-JennyNeural', 'en-US-AriaNeural', 'en-US-MichelleNeural'];
  let lastErr;

  for (const voice of voices) {
    try {
      const tts = new MsEdgeTTS();
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
      const rawMp3 = outMp3 + '.raw.mp3';
      const { audioStream } = await tts.toStream(text, { rate: '+5%', pitch: '+12%' });
      await new Promise((resolve, reject) => {
        const ws = fs.createWriteStream(rawMp3);
        audioStream.pipe(ws);
        audioStream.on('error', reject);
        ws.on('finish', resolve);
        ws.on('error', reject);
      });
      const filterComplex = [
        'aresample=48000,',
        'silenceremove=start_periods=1:start_silence=0.04:start_threshold=-45dB,',
        'areverse,silenceremove=start_periods=1:start_silence=0.04:start_threshold=-45dB,areverse,',
        'highpass=f=110,equalizer=f=260:t=q:w=1.2:g=-2.2,equalizer=f=5500:t=q:w=0.9:g=1.8,',
        'pan=stereo|c0=c0|c1=c0,apad=pad_dur=0.35,asplit=2[dry][wet_in];',
        '[dry]volume=0.92[dry_out];',
        '[wet_in]highpass=f=320,lowpass=f=4400,aecho=0.8:0.82:60|115|185:0.24|0.15|0.08,adelay=0|12,volume=0.20[wet_out];',
        '[dry_out][wet_out]amix=inputs=2:duration=longest:normalize=0,loudnorm=I=-15:TP=-1.5:LRA=11[out]'
      ].join('');
      execFileSync(ffmpegPath, [
        '-y', '-i', rawMp3,
        '-filter_complex', filterComplex,
        '-map', '[out]',
        '-c:a', 'libmp3lame', '-b:a', '128k',
        outMp3
      ], { stdio: 'pipe' });
      fs.unlinkSync(rawMp3);
      console.log(`[generate-audio] Edge TTS (${voice}) -> ${outMp3}`);
      return true;
    } catch (err) {
      lastErr = err;
      console.warn(`[generate-audio] Edge TTS (${voice}) failed: ${err.message}`);
    }
  }
  throw lastErr;
}

function generateVoiceWithSapiFallback(text, outMp3) {
  console.log(`[generate-audio] Using Windows SAPI fallback for: "${text}"`);
  const tmpWav = outMp3 + '.sapi.wav';
  const safeText = text.replace(/'/g, "''");
  const safeWav = tmpWav.replace(/'/g, "''");
  const psScript = [
    'Add-Type -AssemblyName System.Speech;',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
    'try { $s.SelectVoice("Microsoft Zira Desktop") } catch {};',
    '$s.Rate = 0;',
    `$s.SetOutputToWaveFile('${safeWav}');`,
    `$s.Speak('${safeText}');`,
    '$s.Dispose();'
  ].join(' ');

  execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], { stdio: 'pipe' });
  execFileSync(ffmpegPath, [
    '-y', '-i', tmpWav,
    '-af', 'asetrate=22050*1.04,aresample=48000,highpass=f=90,aecho=0.8:0.75:38:0.20,loudnorm=I=-15:TP=-1.5:LRA=11',
    '-c:a', 'libmp3lame', '-b:a', '128k',
    outMp3
  ], { stdio: 'pipe' });
  fs.unlinkSync(tmpWav);
  console.log(`[generate-audio] SAPI fallback -> ${outMp3}`);
}

async function generateVoices() {
  const lines = [
    { file: 'voice_1.mp3', text: 'Beyond the stars, gravity lets go.' },
    { file: 'voice_2.mp3', text: "Hi, I'm Gemini. Where to today?" }
  ];

  for (const item of lines) {
    const outPath = path.join(assetsDir, item.file);
    if (!forceVoices && fs.existsSync(outPath) && fs.statSync(outPath).size > 5120) {
      console.log(`[generate-audio] Reusing existing ${item.file} (${fs.statSync(outPath).size} bytes)`);
      continue;
    }
    try {
      await generateVoiceWithEdgeTts(item.text, outPath);
    } catch {
      generateVoiceWithSapiFallback(item.text, outPath);
    }
  }
}

async function main() {
  generateIntroSfx(path.join(assetsDir, 'sfx_intro.wav'));
  generateTransitionSfx(path.join(assetsDir, 'sfx_transition.wav'));
  await generateVoices();

  console.log('\n[generate-audio] Audio verification:');
  for (const f of ['sfx_intro.wav', 'sfx_transition.wav', 'voice_1.mp3', 'voice_2.mp3']) {
    const p = path.join(assetsDir, f);
    const st = fs.statSync(p);
    if (st.size < 5120) throw new Error(`Audio file too small: ${p} (${st.size} bytes)`);
    console.log(`  OK ${f} (${(st.size / 1024).toFixed(1)} KB)`);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('[generate-audio] Fatal error:', err);
  process.exit(1);
});
