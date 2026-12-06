(() => {
  const stage = document.getElementById('stage');
  const darkBg = document.getElementById('darkBg');
  const introVideo = document.getElementById('introVideo');
  const introCanvas = document.getElementById('introCanvas');
  const brandBadge = document.getElementById('brandBadge');
  const subtitleBox = document.getElementById('subtitleBox');
  const subtitleText = document.getElementById('subtitleText');
  const greetingLayer = document.getElementById('greetingLayer');
  const greetingLine = document.getElementById('greetingLine');

  // Exact chest star center & radii measured on 1920x1080 intro_closed_frame.png
  const ANCHOR_NX = 969.5 / 1920; // 0.50495
  const ANCHOR_NY = 732.0 / 1080; // 0.67778
  const CHEST_STAR_RX_NORM = 73.5 / 1920;
  const CHEST_STAR_RY_NORM = 79.0 / 1080;
  const CHEST_ASPECT = 73.5 / 79.0;

  // Slower, graceful 4-stage timeline constants (seconds)
  const T_WAVE1 = 0.72;
  const T_WAVE2 = 1.58;
  const T_WAVE3 = 2.44;
  const T_ALIGN_START = 2.44;
  const T_ALIGN_END = 3.38;
  const T_OUTLINE_START = 3.22;
  const T_OUTLINE_END = 4.62;
  const T_VIDEO_BLOOM_START = 4.35;
  const T_VIDEO_BLOOM_END = 5.55;
  const T_VIDEO_PLAY = 4.85;
  const T_MELT_START = 4.50;
  const T_MELT_END = 5.85;

  let config = {
    userName: 'Starfarer',
    introVolume: 0.9
  };

  let rafId = 0;
  let finishing = false;
  let videoStarted = false;
  let voice1Played = false;
  let voice2Played = false;
  let canvasHidden = false;
  let canvasMelting = false;
  let audioExiting = false;
  let activeSubtitleKey = '';

  // Web Audio
  let audioCtx = null;
  let introSourceNode = null;
  let introFilterNode = null;
  let introGainNode = null;
  let sfxIntroBuf = null;
  let sfxTransBuf = null;
  let voice1Buf = null;
  let voice2Buf = null;
  let activeSources = [];

  // Line-art & starfield buffers
  let lineArtCanvas = null;
  let lineMaskedCanvas = null;
  let bgStars = [];

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp01((x - edge0) / (edge1 - edge0));
    return t * t * (3 - 2 * t);
  }

  function smootherstep(edge0, edge1, x) {
    const t = clamp01((x - edge0) / (edge1 - edge0));
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  function easeInOutSine(t) {
    return 0.5 * (1 - Math.cos(Math.PI * clamp01(t)));
  }

  // Smooth rapid swell to peak followed by silky decay back to baseline
  function wavePulse(elapsed, startT, attackDur, decayDur) {
    const dt = elapsed - startT;
    if (dt <= 0 || dt >= attackDur + decayDur) return 0;
    if (dt < attackDur) {
      return Math.sin((dt / attackDur) * Math.PI * 0.5);
    }
    const u = (dt - attackDur) / decayDur;
    return Math.pow(0.5 * (1 + Math.cos(Math.PI * u)), 1.35);
  }

  function easeOutCubic(t) {
    const u = 1 - clamp01(t);
    return 1 - u * u * u;
  }

  function easeInOutCubic(t) {
    const x = clamp01(t);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function setWindowMode(isMaximized) {
    document.body.classList.toggle('maximized', Boolean(isMaximized));
    document.body.classList.toggle('windowed', !isMaximized);
  }

  function getGreetingPrefix() {
    const h = new Date().getHours();
    if (h >= 5 && h < 12) return 'Good morning';
    if (h >= 12 && h < 18) return 'Good afternoon';
    return 'Good evening';
  }

  function initBgStars() {
    bgStars = [];
    // Generate ~1,050 stars split across 3 wave tiers so ripples progressively expand the cosmos outward
    const tiers = [
      { count: 280, minD: 0.04, span: 0.52, pow: 0.85 }, // Wave 1: inner-mid ring
      { count: 370, minD: 0.16, span: 0.68, pow: 0.90 }, // Wave 2: mid-outer ring
      { count: 400, minD: 0.30, span: 0.72, pow: 0.92 }  // Wave 3: outer full-screen cosmos
    ];
    const palette = [
      '255, 236, 172', // warm starlight gold (~38%)
      '255, 245, 218', // champagne cream (~22%)
      '224, 206, 255', // pale lavender (~22%)
      '242, 246, 255'  // crisp white (~18%)
    ];

    for (let t = 0; t < tiers.length; t++) {
      const cfg = tiers[t];
      for (let i = 0; i < cfg.count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const distNorm = cfg.minD + Math.pow(Math.random(), cfg.pow) * cfg.span;
        const cRand = Math.random();
        const rgb = cRand < 0.38 ? palette[0] : (cRand < 0.60 ? palette[1] : (cRand < 0.82 ? palette[2] : palette[3]));
        const sRand = Math.random();
        const isFourPoint = sRand >= 0.90;
        const r = isFourPoint
          ? (1.7 + Math.random() * 1.3)
          : (sRand < 0.62 ? (0.55 + Math.random() * 0.70) : (1.30 + Math.random() * 0.95));

        bgStars.push({
          tier: t,
          angle,
          distNorm,
          driftPx: 14 + Math.random() * 24,
          r,
          brightness: 0.55 + Math.random() * 0.45,
          phase: Math.random() * Math.PI * 2,
          speed: 1.4 + Math.random() * 2.6,
          rgb,
          isFourPoint
        });
      }
    }
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  async function loadAudioBuffer(ctx, url) {
    const res = await fetch(url);
    const arr = await res.arrayBuffer();
    return await ctx.decodeAudioData(arr);
  }

  async function ensureAudioReady() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      introFilterNode = audioCtx.createBiquadFilter();
      introFilterNode.type = 'lowpass';
      introFilterNode.frequency.value = 20000;
      introFilterNode.Q.value = 0.7;

      introGainNode = audioCtx.createGain();
      introGainNode.gain.value = config.introVolume;

      introSourceNode = audioCtx.createMediaElementSource(introVideo);
      introSourceNode.connect(introFilterNode);
      introFilterNode.connect(introGainNode);
      introGainNode.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }
    const loads = [];
    if (!sfxIntroBuf) loads.push(loadAudioBuffer(audioCtx, '../assets/sfx_intro.wav').then((b) => { sfxIntroBuf = b; }).catch(() => {}));
    if (!sfxTransBuf) loads.push(loadAudioBuffer(audioCtx, '../assets/sfx_transition.wav').then((b) => { sfxTransBuf = b; }).catch(() => {}));
    if (!voice1Buf) loads.push(loadAudioBuffer(audioCtx, '../assets/voice_1.mp3').then((b) => { voice1Buf = b; }).catch(() => {}));
    if (!voice2Buf) loads.push(loadAudioBuffer(audioCtx, '../assets/voice_2.mp3').then((b) => { voice2Buf = b; }).catch(() => {}));
    await Promise.all(loads);
  }

  function playOneShotBuffer(buf, volume, duckIntro = false) {
    if (!audioCtx || !buf) return;
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    const gain = audioCtx.createGain();
    gain.gain.value = Math.max(0, Math.min(1.5, volume));
    src.connect(gain);
    gain.connect(audioCtx.destination);

    if (duckIntro && introGainNode && !audioExiting) {
      const now = audioCtx.currentTime;
      const baseVol = Math.max(0.01, config.introVolume);
      const duckedVol = baseVol * 0.36;
      const dur = buf.duration || 2.2;
      introGainNode.gain.cancelScheduledValues(now);
      introGainNode.gain.setValueAtTime(introGainNode.gain.value, now);
      introGainNode.gain.linearRampToValueAtTime(duckedVol, now + 0.18);
      introGainNode.gain.setValueAtTime(duckedVol, now + Math.max(0.25, dur - 0.25));
      introGainNode.gain.linearRampToValueAtTime(baseVol, now + dur + 0.25);
    }

    const entry = { src, gain };
    activeSources.push(entry);
    src.onended = () => {
      activeSources = activeSources.filter((item) => item !== entry);
    };
    src.start();
  }

  // Dedicated channel excluded from activeSources so the closing chime rings out cleanly
  function playTransitionSfx(volume) {
    if (!audioCtx || !sfxTransBuf) return;
    const src = audioCtx.createBufferSource();
    src.buffer = sfxTransBuf;
    const gain = audioCtx.createGain();
    const now = audioCtx.currentTime;
    const targetVol = Math.max(0.01, Math.min(1.2, volume));
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(targetVol, now + 0.08);
    src.connect(gain);
    gain.connect(audioCtx.destination);
    src.start();
  }

  function beginSoftAudioExit() {
    if (!audioCtx || audioExiting) return;
    audioExiting = true;
    const now = audioCtx.currentTime;
    if (introGainNode) {
      const curGain = Math.max(0.001, introGainNode.gain.value);
      introGainNode.gain.cancelScheduledValues(now);
      introGainNode.gain.setValueAtTime(curGain, now);
      introGainNode.gain.linearRampToValueAtTime(curGain * 0.55, now + 0.65);
      introGainNode.gain.linearRampToValueAtTime(curGain * 0.16, now + 1.30);
      introGainNode.gain.linearRampToValueAtTime(0.0001, now + 1.85);
    }
    if (introFilterNode) {
      introFilterNode.frequency.cancelScheduledValues(now);
      introFilterNode.frequency.setValueAtTime(Math.max(900, introFilterNode.frequency.value), now);
      introFilterNode.frequency.exponentialRampToValueAtTime(900, now + 1.60);
    }
  }

  function fadeOutAllAudio(fadeDur = 0.95) {
    if (!audioCtx) return;
    const dur = Math.max(0.08, fadeDur);
    const now = audioCtx.currentTime;
    if (introGainNode) {
      const cur = Math.max(0.0001, introGainNode.gain.value);
      introGainNode.gain.cancelScheduledValues(now);
      introGainNode.gain.setValueAtTime(cur, now);
      introGainNode.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    }
    if (introFilterNode) {
      introFilterNode.frequency.cancelScheduledValues(now);
      introFilterNode.frequency.setValueAtTime(Math.max(850, introFilterNode.frequency.value), now);
      introFilterNode.frequency.exponentialRampToValueAtTime(850, now + dur);
    }
    for (const item of activeSources) {
      try {
        const g = item.gain.gain;
        const cur = Math.max(0.0001, g.value);
        g.cancelScheduledValues(now);
        g.setValueAtTime(cur, now);
        g.exponentialRampToValueAtTime(0.0001, now + dur);
        item.src.stop(now + dur + 0.02);
      } catch {}
    }
  }

  /**
   * High-precision anime line-art extractor:
   * 1) 3x3 Gaussian blur on luminance
   * 2) Isotropic Scharr gradient + 4-direction non-maximum thinning -> razor-fine strokes
   * 3) Warm champagne-gold to pearl-white ink + soft glow buffer
   */
  function buildFineLineArt(img) {
    const w = 1440;
    const h = Math.round((img.height / img.width) * w) || 810;
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const tctx = tmp.getContext('2d', { willReadFrequently: true });
    tctx.drawImage(img, 0, 0, w, h);
    const src = tctx.getImageData(0, 0, w, h).data;

    const luma = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const idx = i * 4;
      luma[i] = 0.299 * src[idx] + 0.587 * src[idx + 1] + 0.114 * src[idx + 2];
    }

    // 3x3 Gaussian smooth
    const smooth = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        smooth[i] = (
          luma[i - w - 1] + 2 * luma[i - w] + luma[i - w + 1] +
          2 * luma[i - 1] + 4 * luma[i] + 2 * luma[i + 1] +
          luma[i + w - 1] + 2 * luma[i + w] + luma[i + w + 1]
        ) * 0.0625;
      }
    }

    // Scharr gradient magnitude & direction
    const mag = new Float32Array(w * h);
    const dirX = new Float32Array(w * h);
    const dirY = new Float32Array(w * h);

    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        const gx =
          -3 * smooth[i - w - 1] + 3 * smooth[i - w + 1] -
          10 * smooth[i - 1] + 10 * smooth[i + 1] -
          3 * smooth[i + w - 1] + 3 * smooth[i + w + 1];
        const gy =
          -3 * smooth[i - w - 1] - 10 * smooth[i - w] - 3 * smooth[i - w + 1] +
          3 * smooth[i + w - 1] + 10 * smooth[i + w] + 3 * smooth[i + w + 1];
        const m = Math.hypot(gx, gy) * 0.0625; // normalize Scharr (weight sum = 16)
        mag[i] = m;
        if (m > 0.001) {
          dirX[i] = gx / (m * 16);
          dirY[i] = gy / (m * 16);
        }
      }
    }

    const rawCanvas = document.createElement('canvas');
    rawCanvas.width = w;
    rawCanvas.height = h;
    const rctx = rawCanvas.getContext('2d');
    const outImg = rctx.createImageData(w, h);
    const out = outImg.data;

    for (let y = 2; y < h - 2; y++) {
      const row = y * w;
      for (let x = 2; x < w - 2; x++) {
        const i = row + x;
        const m = mag[i];
        if (m < 8.5) continue;

        // Quantized gradient normal for gentle non-max thinning
        const ax = Math.abs(dirX[i]);
        const ay = Math.abs(dirY[i]);
        let sx = 0, sy = 0;
        if (ax > ay * 2.0) { sx = 1; sy = 0; }
        else if (ay > ax * 2.0) { sx = 0; sy = 1; }
        else { sx = 1; sy = (dirX[i] * dirY[i] >= 0) ? 1 : -1; }

        const n1 = mag[(y + sy) * w + (x + sx)];
        const n2 = mag[(y - sy) * w + (x - sx)];
        const isRidge = (m >= n1 * 0.92 && m >= n2 * 0.92);
        const weight = isRidge ? 1.0 : 0.28;

        const norm = clamp01((m - 8.5) / 36.0) * weight;
        if (norm < 0.03) continue;

        const idx = i * 4;
        // Champagne-gold -> warm pearl white highlights
        out[idx] = Math.round(238 + norm * 17);
        out[idx + 1] = Math.round(212 + norm * 34);
        out[idx + 2] = Math.round(186 + norm * 50);
        out[idx + 3] = Math.round(norm * 245);
      }
    }
    rctx.putImageData(outImg, 0, 0);

    // Bake soft subtle luminous glow pass
    const finalCanvas = document.createElement('canvas');
    finalCanvas.width = w;
    finalCanvas.height = h;
    const fctx = finalCanvas.getContext('2d');
    fctx.shadowColor = 'rgba(232, 200, 255, 0.55)';
    fctx.shadowBlur = 4;
    fctx.drawImage(rawCanvas, 0, 0);
    fctx.shadowBlur = 0;
    fctx.drawImage(rawCanvas, 0, 0);

    lineArtCanvas = finalCanvas;
    lineMaskedCanvas = document.createElement('canvas');
    lineMaskedCanvas.width = w;
    lineMaskedCanvas.height = h;
  }

  function getCoverTransform(vw, vh, iw, ih) {
    const scale = Math.max(vw / iw, vh / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (vw - dw) * 0.5;
    const dy = (vh - dh) * 0.5;
    return {
      dx,
      dy,
      dw,
      dh,
      cx: dx + ANCHOR_NX * dw,
      cy: dy + ANCHOR_NY * dh
    };
  }

  // Authentic Google Gemini concave 4-point sparkle (cubic Bezier arcs)
  function drawGeminiStar(ctx, cx, cy, rx, ry, fillStyle, glowColor, glowBlur, k = 0.448) {
    const kx = rx * k;
    const ky = ry * k;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = fillStyle;
    if (glowBlur > 0 && glowColor) {
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = glowBlur;
    }
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.bezierCurveTo(0, -ky, kx, 0, rx, 0);
    ctx.bezierCurveTo(kx, 0, 0, ky, 0, ry);
    ctx.bezierCurveTo(0, ky, -kx, 0, -rx, 0);
    ctx.bezierCurveTo(-kx, 0, 0, -ky, 0, -ry);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Persistent monotonic wavefront radius so awakened stars stay lit after each ring completes
  function getWaveFrontR(elapsed, startT, duration, targetMaxR) {
    const dt = elapsed - startT;
    if (dt <= 0) return 0;
    if (dt >= duration) return targetMaxR;
    const p = dt / duration;
    return (1 - Math.pow(1 - p, 1.85)) * targetMaxR;
  }

  function drawRippleRing(ctx, cx, cy, elapsed, startT, duration, maxR, strokeAlphaMax, colorRgb) {
    const dt = elapsed - startT;
    if (dt <= 0 || dt >= duration) return 0;
    const p = dt / duration;
    const eased = 1 - Math.pow(1 - p, 1.85);
    const r = eased * maxR;
    const fade = Math.sin(Math.min(1, p) * Math.PI) * (1 - p * 0.30);

    ctx.save();
    ctx.strokeStyle = `rgba(${colorRgb}, ${(strokeAlphaMax * fade).toFixed(3)})`;
    ctx.lineWidth = 1.6;
    ctx.shadowColor = `rgba(${colorRgb}, ${(0.7 * fade).toFixed(3)})`;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle soft inner halo band
    ctx.strokeStyle = `rgba(218, 198, 255, ${(0.18 * fade).toFixed(3)})`;
    ctx.lineWidth = 5;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(2, r - 2), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    return r;
  }

  function resizeCanvasIfNeeded() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.max(1, Math.round(window.innerWidth * dpr));
    const ch = Math.max(1, Math.round(window.innerHeight * dpr));
    if (introCanvas.width !== cw || introCanvas.height !== ch) {
      introCanvas.width = cw;
      introCanvas.height = ch;
    }
    return { dpr, vw: window.innerWidth, vh: window.innerHeight };
  }

  function renderIntroFrame(elapsed) {
    const { dpr, vw, vh } = resizeCanvasIfNeeded();
    const ctx = introCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);

    const iw = lineArtCanvas ? lineArtCanvas.width : 1440;
    const ih = lineArtCanvas ? lineArtCanvas.height : 810;
    const tr = getCoverTransform(vw, vh, iw, ih);
    const startCx = vw * 0.5;
    const startCy = vh * 0.5;
    const cx = tr.cx;
    const cy = tr.cy;
    const maxCornerDist = (px, py) => Math.max(
      Math.hypot(px, py),
      Math.hypot(vw - px, py),
      Math.hypot(px, vh - py),
      Math.hypot(vw - px, vh - py)
    );
    const maxR = Math.max(maxCornerDist(startCx, startCy), maxCornerDist(cx, cy)) * 1.08;

    // Global dissolve during Stage 4 (4.50s -> 5.85s)
    const meltFade = 1 - easeOutCubic((elapsed - T_MELT_START) / (T_MELT_END - T_MELT_START));
    if (meltFade <= 0.004) return;

    // Switch canvas to screen blend during Stage 4 melt so line-art illuminates like magic light
    if (elapsed >= T_MELT_START && !canvasMelting) {
      canvasMelting = true;
      introCanvas.classList.add('melting');
    }

    // Stage 2: 3 slower concentric ripple rings (0.72s, 1.58s, 2.44s) expanding progressively outward
    const w1MaxR = maxR * 0.64;
    const w2MaxR = maxR * 0.88;
    const w3MaxR = maxR * 1.08;
    const w1ActiveR = drawRippleRing(ctx, startCx, startCy, elapsed, T_WAVE1, 2.50, w1MaxR, 0.72 * meltFade, '174, 144, 255');
    const w2ActiveR = drawRippleRing(ctx, startCx, startCy, elapsed, T_WAVE2, 2.60, w2MaxR, 0.58 * meltFade, '196, 168, 255');
    const w3ActiveR = drawRippleRing(ctx, startCx, startCy, elapsed, T_WAVE3, 2.70, w3MaxR, 0.45 * meltFade, '238, 212, 175');

    // Stage 3 lock-in shimmer ring radiating from the character chest star
    if (elapsed >= T_OUTLINE_START) {
      drawRippleRing(ctx, cx, cy, elapsed, T_OUTLINE_START, 1.45, maxR, 0.36 * meltFade, '214, 184, 255');
    }

    // Stage 2 -> 4: Progressive 3-wave cosmic starfield awakening & outward expansion
    if (elapsed >= T_WAVE1) {
      const waveFronts = [
        getWaveFrontR(elapsed, T_WAVE1, 2.50, w1MaxR),
        getWaveFrontR(elapsed, T_WAVE2, 2.60, w2MaxR),
        getWaveFrontR(elapsed, T_WAVE3, 2.70, w3MaxR)
      ];
      const activeRings = [w1ActiveR, w2ActiveR, w3ActiveR];
      const starGlobalAlpha = meltFade * 0.94;

      for (const s of bgStars) {
        const front = waveFronts[s.tier];
        if (front <= 1) continue;
        const baseDist = s.distNorm * maxR;
        const wake = smoothstep(baseDist - 55, baseDist + 45, front);
        if (wake <= 0.008) continue;

        const curDist = Math.max(2, baseDist - s.driftPx * (1 - wake * wake));
        let flare = 0;
        for (let w = 0; w < 3; w++) {
          const ar = activeRings[w];
          if (ar > 0) {
            const dRing = Math.abs(curDist - ar);
            if (dRing < 44) flare = Math.max(flare, (1 - dRing / 44) * 0.38);
          }
        }

        const twinkle = 0.48 + 0.52 * Math.sin(elapsed * s.speed + s.phase);
        const alpha = Math.min(1, wake * (twinkle * s.brightness + flare) * starGlobalAlpha);
        const sx = startCx + Math.cos(s.angle) * curDist;
        const sy = startCy + Math.sin(s.angle) * curDist;
        if (sx < -12 || sx > vw + 12 || sy < -12 || sy > vh + 12) continue;

        if (s.isFourPoint) {
          ctx.fillStyle = `rgba(${s.rgb}, ${(alpha * 0.22).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, s.r * 2.2, 0, Math.PI * 2);
          ctx.fill();
          drawGeminiStar(ctx, sx, sy, s.r * 2.7, s.r * 2.7, `rgba(${s.rgb}, ${alpha.toFixed(3)})`, null, 0, 0.448);
        } else {
          if (s.r >= 1.15) {
            ctx.fillStyle = `rgba(${s.rgb}, ${(alpha * 0.22).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(sx, sy, s.r * 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = `rgba(${s.rgb}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Stage 3 -> 4: Feathered radial character outline diffusion from chest star (3.22s -> 4.62s)
    if (lineArtCanvas && lineMaskedCanvas && elapsed >= T_OUTLINE_START) {
      const outlineP = easeInOutCubic((elapsed - T_OUTLINE_START) / (T_OUTLINE_END - T_OUTLINE_START));
      const outlineR = outlineP * maxR * 1.15;

      if (outlineR > 4) {
        const mw = lineMaskedCanvas.width;
        const mh = lineMaskedCanvas.height;
        const mctx = lineMaskedCanvas.getContext('2d');
        mctx.globalCompositeOperation = 'source-over';
        mctx.clearRect(0, 0, mw, mh);
        mctx.drawImage(lineArtCanvas, 0, 0);

        // Soft feathered radial mask in source image space centered on chest star
        const imgCx = ANCHOR_NX * mw;
        const imgCy = ANCHOR_NY * mh;
        const imgR = outlineR / (tr.dw / mw);
        const innerR = Math.max(0, imgR * 0.42);
        const outerR = Math.max(innerR + 40, imgR * 1.15);

        mctx.globalCompositeOperation = 'destination-in';
        const grad = mctx.createRadialGradient(imgCx, imgCy, innerR, imgCx, imgCy, outerR);
        grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
        grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.72)');
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        mctx.fillStyle = grad;
        mctx.fillRect(0, 0, mw, mh);

        ctx.save();
        ctx.globalAlpha = meltFade;
        ctx.drawImage(lineMaskedCanvas, tr.dx, tr.dy, tr.dw, tr.dh);
        ctx.restore();
      }
    }

    // Stage 1 -> 4: Rotating, ripple-pulsing central 4-point star locking 1:1 onto chest star
    const ignition = smoothstep(0.0, 0.36, elapsed);
    const starAlpha = ignition * meltFade;
    if (starAlpha > 0.01) {
      const alignP = smootherstep(T_ALIGN_START, T_ALIGN_END, elapsed);
      const starX = startCx + (cx - startCx) * alignP;
      const starY = startCy + (cy - startCy) * alignP;

      // Each ripple smoothly turns the star +90 degrees, landing upright at 270deg (3 * Math.PI / 2)
      const rot1 = easeInOutSine((elapsed - T_WAVE1) / 0.84) * (Math.PI * 0.5);
      const rot2 = easeInOutSine((elapsed - T_WAVE2) / 0.84) * (Math.PI * 0.5);
      const rot3 = easeInOutSine((elapsed - T_WAVE3) / 0.92) * (Math.PI * 0.5);
      const starAngle = rot1 + rot2 + rot3;

      // Scale evolves from crisp initial spark to exact chest star vertical radius (~79px at 1080p)
      const targetRy = tr.dh * CHEST_STAR_RY_NORM;
      const baseR0 = targetRy * 0.28;
      const step1 = targetRy * 0.05 * smootherstep(T_WAVE1, T_WAVE1 + 0.45, elapsed);
      const step2 = targetRy * 0.07 * smootherstep(T_WAVE2, T_WAVE2 + 0.45, elapsed);
      const preAlignBase = baseR0 + step1 + step2;
      const settledBase = preAlignBase + (targetRy - preAlignBase) * alignP;

      // Rapid swell + silky shrink coupled to each ripple wave
      const pulse1 = wavePulse(elapsed, T_WAVE1, 0.16, 0.66) * (targetRy * 0.28);
      const pulse2 = wavePulse(elapsed, T_WAVE2, 0.16, 0.66) * (targetRy * 0.34);
      const pulse3 = wavePulse(elapsed, T_WAVE3, 0.18, 0.76) * (targetRy * 0.34);
      const idleBreath = 1 + 0.04 * (1 - alignP) * Math.sin(elapsed * 4.2);
      const starRy = Math.max(4, (settledBase + pulse1 + pulse2 + pulse3) * idleBreath);

      ctx.save();
      ctx.translate(starX, starY);

      // Soft radial purple aura that blooms as the star locks onto the chest jewel
      const auraR = starRy * (1.25 + 0.35 * alignP);
      const aura = ctx.createRadialGradient(0, 0, starRy * 0.12, 0, 0, auraR);
      aura.addColorStop(0, `rgba(210, 152, 255, ${(0.34 * starAlpha).toFixed(3)})`);
      aura.addColorStop(0.55, `rgba(148, 92, 240, ${(0.14 * starAlpha).toFixed(3)})`);
      aura.addColorStop(1, 'rgba(120, 72, 220, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, auraR, 0, Math.PI * 2);
      ctx.fill();

      // Match exact chest star width/height ratio (73.5 / 79.0) before local rotation
      ctx.scale(1 + (CHEST_ASPECT - 1) * alignP, 1);
      ctx.rotate(starAngle);

      // Authentic Gemini 4-point concave sparkle with luminous purple-lavender gradient
      ctx.globalAlpha = starAlpha;
      const starGrad = ctx.createLinearGradient(-starRy, -starRy, starRy, starRy);
      starGrad.addColorStop(0, '#f7e4ff');
      starGrad.addColorStop(0.5, '#c988ff');
      starGrad.addColorStop(1, '#8e5cff');
      drawGeminiStar(
        ctx,
        0,
        0,
        starRy,
        starRy,
        starGrad,
        'rgba(202, 134, 255, 0.92)',
        26,
        0.448
      );
      drawGeminiStar(
        ctx,
        0,
        0,
        starRy * 0.50,
        starRy * 0.50,
        'rgba(255, 242, 255, 0.96)',
        'rgba(255, 232, 255, 0.9)',
        10,
        0.448
      );
      ctx.restore();
    }

    // Stage 4: Feathered radial video reveal + smooth opacity bloom
    if (elapsed >= T_VIDEO_BLOOM_START) {
      const bloomP = easeInOutCubic((elapsed - T_VIDEO_BLOOM_START) / (T_VIDEO_BLOOM_END - T_VIDEO_BLOOM_START));
      introVideo.style.opacity = bloomP.toFixed(3);
      darkBg.style.opacity = (1 - bloomP).toFixed(3);

      if (bloomP < 0.995) {
        const maskR = bloomP * maxR * 1.15;
        const innerStop = Math.round(maskR * 0.45);
        const outerStop = Math.round(Math.max(innerStop + 40, maskR * 1.1));
        const maskCss = `radial-gradient(circle at ${cx.toFixed(1)}px ${cy.toFixed(1)}px, #000 ${innerStop}px, transparent ${outerStop}px)`;
        introVideo.style.webkitMaskImage = maskCss;
        introVideo.style.maskImage = maskCss;
      } else {
        introVideo.style.webkitMaskImage = 'none';
        introVideo.style.maskImage = 'none';
      }
    }
  }

  function showSubtitle(key, parts) {
    if (!key) {
      activeSubtitleKey = '';
      subtitleBox.classList.remove('visible');
      return;
    }
    if (activeSubtitleKey !== key) {
      activeSubtitleKey = key;
      const frag = document.createDocumentFragment();
      for (const part of parts) {
        if (typeof part === 'string') {
          frag.appendChild(document.createTextNode(part));
        } else if (part && part.highlight === 'gemini') {
          const wrap = document.createElement('span');
          wrap.className = 'gemini-accent';
          const spark = document.createElement('span');
          spark.className = 'gemini-spark';
          spark.textContent = '\u2726';
          wrap.appendChild(spark);
          wrap.appendChild(document.createTextNode(part.text));
          frag.appendChild(wrap);
        }
      }
      subtitleText.replaceChildren(frag);
    }
    subtitleBox.classList.add('visible');
  }

  function finishAndReveal(skipped = false) {
    if (finishing) return;
    finishing = true;
    if (rafId) cancelAnimationFrame(rafId);

    if (skipped) {
      fadeOutAllAudio(0.28);
      window.launcherAPI.requestReveal();
      stage.classList.add('revealing-fast');
      setTimeout(() => {
        window.launcherAPI.notifyFinished();
      }, 360);
      return;
    }

    fadeOutAllAudio(0.95);
    playTransitionSfx(config.introVolume * 0.88);
    window.launcherAPI.requestReveal();
    setTimeout(() => {
      stage.classList.add('revealing');
      setTimeout(() => {
        window.launcherAPI.notifyFinished();
      }, 1380);
    }, 100);
  }

  async function startSplashSequence() {
    greetingLine.textContent = `${getGreetingPrefix()}, ${config.userName || 'Starfarer'}`;

    introVideo.pause();
    introVideo.currentTime = 0;
    introVideo.style.opacity = '0';

    await ensureAudioReady().catch(() => {});
    playOneShotBuffer(sfxIntroBuf, config.introVolume * 0.92, false);

    const t0 = performance.now();
    const tick = () => {
      if (finishing) return;
      const elapsed = (performance.now() - t0) / 1000;

      if (!canvasHidden) {
        renderIntroFrame(elapsed);
        if (elapsed >= T_MELT_END + 0.05) {
          canvasHidden = true;
          introCanvas.style.display = 'none';
          introVideo.style.opacity = '1';
          introVideo.style.webkitMaskImage = 'none';
          introVideo.style.maskImage = 'none';
          darkBg.style.opacity = '0';
        }
      }

      if (elapsed >= 5.0) {
        brandBadge.classList.add('visible');
      }

      if (!videoStarted && elapsed >= T_VIDEO_PLAY) {
        videoStarted = true;
        introVideo.currentTime = 0;
        introVideo.play().catch(() => {});
      }

      if (videoStarted) {
        const vt = introVideo.currentTime || 0;
        const vdur = Number.isFinite(introVideo.duration) ? introVideo.duration : 10.72;

        if (vt >= 0.65 && vt <= 4.15) {
          showSubtitle('line1', ['Beyond the stars, gravity lets go.']);
          if (!voice1Played && vt >= 0.70) {
            voice1Played = true;
            playOneShotBuffer(voice1Buf, config.introVolume * 1.15, true);
          }
        } else if (vt >= 4.70 && vt <= 8.75) {
          showSubtitle('line2', ["Hi, I'm ", { highlight: 'gemini', text: 'Gemini' }, '. Where to today?']);
          if (!voice2Played && vt >= 4.75) {
            voice2Played = true;
            playOneShotBuffer(voice2Buf, config.introVolume * 1.15, true);
          }
        } else {
          showSubtitle('', null);
        }

        if (vt >= Math.max(7.2, vdur - 2.8)) {
          introVideo.classList.add('softening');
          greetingLayer.classList.add('visible');
        }

        if (!audioExiting && vdur > 1 && vt >= vdur - 2.1) {
          beginSoftAudioExit();
        }

        if (vdur > 1 && vt >= vdur - 1.55) {
          finishAndReveal(false);
          return;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  }

  introVideo.addEventListener('ended', () => finishAndReveal(false));

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') finishAndReveal(true);
  });

  window.addEventListener('dblclick', () => finishAndReveal(true));

  window.launcherAPI.onWindowMode((st) => {
    if (st) setWindowMode(st.isMaximized);
  });

  async function bootstrap() {
    initBgStars();
    const state = await window.launcherAPI.getInitialState();
    if (state && state.config) config = { ...config, ...state.config };
    setWindowMode(Boolean(state && state.isMaximized));

    try {
      const closedImg = await loadImage('../assets/intro_closed_frame.png');
      buildFineLineArt(closedImg);
    } catch (err) {
      console.warn('[overlay] Failed to load closed-eye frame:', err);
    }

    startSplashSequence();
  }

  bootstrap();
})();
