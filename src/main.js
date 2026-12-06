const { app, BrowserWindow, ipcMain, screen } = require('electron');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const ROOT_DIR = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets');
const PORTABLE_CONFIG_PATH = path.join(path.dirname(process.execPath), 'config.json');
const CONFIG_PATH = fs.existsSync(PORTABLE_CONFIG_PATH)
  ? PORTABLE_CONFIG_PATH
  : path.join(ROOT_DIR, 'config.json');
const TRACKER_EXE = path.join(ROOT_DIR, 'native', 'win-tracker.exe');

const LOCAL_APP_DATA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const ROAMING_APP_DATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');

const DEFAULT_CONFIG = {
  targetExe: path.join(LOCAL_APP_DATA, 'Programs', 'antigravity', 'Antigravity.exe'),
  targetArgs: ['--remote-debugging-port=0'],
  targetProcess: 'Antigravity',
  windowStatePath: path.join(ROAMING_APP_DATA, 'Antigravity', 'window_state.json'),
  userName: 'Starfarer',
  introVolume: 0.5
};

const isSmokeTest = process.argv.includes('--smoke-test');

if (!isSmokeTest) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  }
}

let config = { ...DEFAULT_CONFIG };
let splashWin = null;
let trackerProc = null;
let spawnTimer = null;
let targetSpawned = false;
let initialIsMaximized = false;

let trackerState = {
  found: false,
  processAlive: false,
  minimized: false,
  maximized: false,
  x: 0,
  y: 0,
  w: 0,
  h: 0
};

function clamp(val, min, max, fallback) {
  if (!Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function expandEnvVars(str) {
  if (typeof str !== 'string') return '';
  return str.replace(/%([^%]+)%/g, (_, key) => process.env[key] || `%${key}%`);
}

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      config = { ...DEFAULT_CONFIG, ...parsed };
    } else {
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2), 'utf8');
    }
  } catch (err) {
    console.error('[main] Failed to load config.json, using defaults:', err);
    config = { ...DEFAULT_CONFIG };
  }
  config.targetExe = expandEnvVars(config.targetExe || '').trim() || DEFAULT_CONFIG.targetExe;
  config.windowStatePath = expandEnvVars(config.windowStatePath || '').trim() || DEFAULT_CONFIG.windowStatePath;
  config.introVolume = clamp(Number(config.introVolume), 0, 1, DEFAULT_CONFIG.introVolume);
  if (typeof config.userName !== 'string' || !config.userName.trim()) {
    config.userName = 'Starfarer';
  } else {
    config.userName = config.userName.trim().slice(0, 32);
  }
  config.targetArgs = Array.isArray(config.targetArgs)
    ? config.targetArgs.filter((arg) => typeof arg === 'string' && arg.length > 0)
    : [...DEFAULT_CONFIG.targetArgs];
}

function rectsIntersect(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function resolveInitialWindowGeometry() {
  // 1) Warm start: check live Antigravity window rect first
  try {
    const raw = execFileSync(TRACKER_EXE, ['--find', config.targetProcess || 'Antigravity'], {
      encoding: 'utf8',
      windowsHide: true
    }).trim();
    if (raw) {
      const foundState = JSON.parse(raw);
      if (foundState.found && !foundState.minimized && foundState.w >= 350 && foundState.h >= 250) {
        const dipRect = screen.screenToDipRect(null, {
          x: foundState.x,
          y: foundState.y,
          width: foundState.w,
          height: foundState.h
        });
        return { bounds: dipRect, isMaximized: Boolean(foundState.maximized) };
      }
    }
  } catch (err) {
    console.warn('[main] Live window lookup skipped:', err.message);
  }

  // 2) Cold start: read Antigravity's saved window_state.json
  try {
    if (config.windowStatePath && fs.existsSync(config.windowStatePath)) {
      const saved = JSON.parse(fs.readFileSync(config.windowStatePath, 'utf8'));
      const savedRect = {
        x: Math.round(Number(saved.x)),
        y: Math.round(Number(saved.y)),
        width: Math.round(Number(saved.width)),
        height: Math.round(Number(saved.height))
      };

      const validNums =
        Number.isFinite(savedRect.x) &&
        Number.isFinite(savedRect.y) &&
        Number.isFinite(savedRect.width) &&
        Number.isFinite(savedRect.height) &&
        savedRect.width >= 350 &&
        savedRect.height >= 250;

      if (validNums) {
        const display = screen.getDisplayMatching(savedRect);
        if (saved.isMaximized) {
          return { bounds: { ...display.workArea }, isMaximized: true };
        }
        if (saved.isFullScreen) {
          return { bounds: { ...display.bounds }, isMaximized: true };
        }
        const displays = screen.getAllDisplays();
        const visibleOnAny = displays.some((d) => rectsIntersect(savedRect, d.workArea));
        if (visibleOnAny) {
          return { bounds: savedRect, isMaximized: false };
        }
      }
    }
  } catch (err) {
    console.warn('[main] Failed to parse window_state.json:', err.message);
  }

  // 3) Safe fallback: centered 82% of primary workArea
  const wa = screen.getPrimaryDisplay().workArea;
  const width = Math.round(wa.width * 0.82);
  const height = Math.round(wa.height * 0.82);
  return {
    bounds: {
      x: wa.x + Math.round((wa.width - width) / 2),
      y: wa.y + Math.round((wa.height - height) / 2),
      width,
      height
    },
    isMaximized: false
  };
}

function sendTrackerCmd(cmd) {
  if (trackerProc && !trackerProc.killed && trackerProc.stdin && trackerProc.stdin.writable) {
    try {
      trackerProc.stdin.write(cmd + '\n');
    } catch {}
  }
}

function launchTargetExe() {
  if (targetSpawned) return;
  if (!config.targetExe || !fs.existsSync(config.targetExe)) {
    console.warn('[main] Target executable not found:', config.targetExe);
    return;
  }
  try {
    targetSpawned = true;
    const args = Array.isArray(config.targetArgs) ? config.targetArgs : [];
    const child = spawn(config.targetExe, args, {
      cwd: path.dirname(config.targetExe),
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    child.unref();
  } catch (err) {
    console.error('[main] Failed to launch Antigravity:', err);
  }
}

function startTracker(hwndDecimal) {
  if (!fs.existsSync(TRACKER_EXE)) return;

  trackerProc = spawn(TRACKER_EXE, [config.targetProcess || 'Antigravity', hwndDecimal], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  });

  const rl = readline.createInterface({ input: trackerProc.stdout });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed);
      if (msg.event === 'revealReady') return;

      trackerState = msg;
      if (msg.found && splashWin && !splashWin.isDestroyed()) {
        splashWin.webContents.send('window:mode', { isMaximized: Boolean(msg.maximized) });
      }
    } catch {}
  });

  trackerProc.stderr.on('data', (chunk) => {
    const msg = chunk.toString().trim();
    if (msg) console.error('[win-tracker]', msg);
  });

  trackerProc.on('exit', () => {
    trackerProc = null;
  });

  sendTrackerCmd('SYNC_ON');
}

function createSplashWindow() {
  const { bounds, isMaximized } = resolveInitialWindowGeometry();
  initialIsMaximized = isMaximized;

  splashWin = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  splashWin.setAlwaysOnTop(true, 'screen-saver');
  splashWin.loadFile(path.join(__dirname, 'overlay.html'));

  const hwndDecimal = splashWin.getNativeWindowHandle().readBigUInt64LE(0).toString();
  startTracker(hwndDecimal);

  // Cold start: launch Antigravity almost immediately behind the splash so it finishes loading in parallel
  spawnTimer = setTimeout(() => {
    if (!trackerState.processAlive && !targetSpawned) {
      launchTargetExe();
    }
  }, 400);

  splashWin.on('closed', () => {
    splashWin = null;
  });
}

function runSmokeTest() {
  loadConfig();
  const required = [
    path.join(ASSETS_DIR, 'intro.webm'),
    path.join(ASSETS_DIR, 'intro_closed_frame.png'),
    path.join(ASSETS_DIR, 'sfx_intro.wav'),
    path.join(ASSETS_DIR, 'sfx_transition.wav'),
    path.join(ASSETS_DIR, 'voice_1.mp3'),
    path.join(ASSETS_DIR, 'voice_2.mp3'),
    TRACKER_EXE,
    path.join(__dirname, 'overlay.html'),
    path.join(__dirname, 'overlay.css'),
    path.join(__dirname, 'overlay.js'),
    path.join(__dirname, 'preload.js')
  ];
  for (const p of required) {
    if (!fs.existsSync(p)) {
      throw new Error(`Missing required file: ${p}`);
    }
  }
  const checkOut = execFileSync(TRACKER_EXE, ['--check'], { encoding: 'utf8' }).trim();
  if (checkOut !== 'OK') {
    throw new Error(`Unexpected win-tracker --check output: ${checkOut}`);
  }
  const findOut = execFileSync(TRACKER_EXE, ['--find', config.targetProcess || 'Antigravity'], { encoding: 'utf8' }).trim();
  JSON.parse(findOut);
  resolveInitialWindowGeometry();

  console.log('SMOKE_TEST_OK');
  app.exit(0);
}

app.on('second-instance', () => {
  if (splashWin && !splashWin.isDestroyed()) {
    splashWin.focus();
  }
});

app.whenReady().then(() => {
  if (isSmokeTest) {
    runSmokeTest();
    return;
  }

  loadConfig();
  createSplashWindow();

  ipcMain.handle('splash:getInitialState', () => ({
    config,
    isMaximized: initialIsMaximized
  }));

  ipcMain.on('splash:prepareReveal', () => {
    if (spawnTimer) {
      clearTimeout(spawnTimer);
      spawnTimer = null;
    }
    if (!trackerState.processAlive && !targetSpawned) {
      launchTargetExe();
    }
    if (splashWin && !splashWin.isDestroyed()) {
      splashWin.setIgnoreMouseEvents(true);
    }
    sendTrackerCmd('PREPARE_REVEAL');
  });

  ipcMain.on('splash:finished', () => {
    app.quit();
  });
});

app.on('before-quit', () => {
  if (spawnTimer) clearTimeout(spawnTimer);
  sendTrackerCmd('QUIT');
  if (trackerProc && !trackerProc.killed) {
    try { trackerProc.kill(); } catch {}
  }
});

app.on('window-all-closed', () => {
  if (!isSmokeTest) {
    app.quit();
  }
});
