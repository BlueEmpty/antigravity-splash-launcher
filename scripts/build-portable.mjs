import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const electronDistDir = path.join(rootDir, 'node_modules', 'electron', 'dist');
const releaseDir = path.join(rootDir, 'release');
const stageName = 'Antigravity-Splash-Portable';
const stageDir = path.join(releaseDir, stageName);
const appDir = path.join(stageDir, 'resources', 'app');
const zipPath = path.join(releaseDir, `${stageName}-win-x64.zip`);

if (!fs.existsSync(path.join(electronDistDir, 'electron.exe'))) {
  throw new Error(`Missing Electron runtime at ${electronDistDir}`);
}
if (!fs.existsSync(path.join(rootDir, 'native', 'win-tracker.exe'))) {
  throw new Error('Missing native/win-tracker.exe. Compile native/win-tracker.cs first.');
}

fs.rmSync(stageDir, { recursive: true, force: true });
if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
fs.mkdirSync(stageDir, { recursive: true });

console.log('[build-portable] Copying Electron runtime...');
fs.cpSync(electronDistDir, stageDir, { recursive: true });

const origExe = path.join(stageDir, 'electron.exe');
const brandedExe = path.join(stageDir, 'AntigravitySplash.exe');
fs.renameSync(origExe, brandedExe);

// Remove Electron's default_app.asar if present so resources/app is cleanly used
const defaultAsar = path.join(stageDir, 'resources', 'default_app.asar');
if (fs.existsSync(defaultAsar)) {
  fs.unlinkSync(defaultAsar);
}

console.log('[build-portable] Copying application files into resources/app...');
fs.mkdirSync(appDir, { recursive: true });

const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const portablePkg = {
  name: pkg.name,
  version: pkg.version,
  description: pkg.description,
  main: pkg.main
};
fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify(portablePkg, null, 2) + '\n', 'utf8');
fs.cpSync(path.join(rootDir, 'src'), path.join(appDir, 'src'), { recursive: true });
fs.cpSync(path.join(rootDir, 'assets'), path.join(appDir, 'assets'), { recursive: true });
fs.mkdirSync(path.join(appDir, 'native'), { recursive: true });
fs.copyFileSync(path.join(rootDir, 'native', 'win-tracker.exe'), path.join(appDir, 'native', 'win-tracker.exe'));

// Portable top-level user files
fs.copyFileSync(path.join(rootDir, 'config.example.json'), path.join(stageDir, 'config.json'));
fs.copyFileSync(path.join(rootDir, 'launch.vbs'), path.join(stageDir, 'launch.vbs'));
fs.copyFileSync(path.join(rootDir, 'README.md'), path.join(stageDir, 'README.md'));

const installShortcutBat = [
  '@echo off',
  'chcp 65001 >nul',
  'cd /d "%~dp0"',
  'powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ^',
  '  "$d = [Environment]::GetFolderPath(\'Desktop\'); ^',
  '   $lnk = Join-Path $d \'Antigravity (启动动画版).lnk\'; ^',
  '   $vbs = Join-Path \'%~dp0\' \'launch.vbs\'; ^',
  '   $ag = Join-Path $env:LOCALAPPDATA \'Programs\\antigravity\\Antigravity.exe\'; ^',
  '   $ico = if (Test-Path $ag) { $ag + \',0\' } else { (Join-Path \'%~dp0\' \'AntigravitySplash.exe\') + \',0\' }; ^',
  '   $ws = New-Object -ComObject WScript.Shell; ^',
  '   $sc = $ws.CreateShortcut($lnk); ^',
  '   $sc.TargetPath = \'C:\\Windows\\System32\\wscript.exe\'; ^',
  '   $sc.Arguments = \'//nologo \"\' + $vbs + \'\"\'; ^',
  '   $sc.WorkingDirectory = \'%~dp0\'.TrimEnd(\'\\\'); ^',
  '   $sc.IconLocation = $ico; ^',
  '   $sc.Description = \'启动 Antigravity 并播放自定义星空开场动画\'; ^',
  '   $sc.Save(); ^',
  '   Write-Host \'已成功在桌面创建快捷方式：\' $lnk"',
  'pause',
  ''
].join('\r\n');
fs.writeFileSync(path.join(stageDir, '安装桌面快捷方式.bat'), installShortcutBat, 'utf8');

console.log('[build-portable] Running smoke test on portable binary...');
const smokePs = [
  `$out = Join-Path $env:TEMP 'agy_portable_smoke_out.txt';`,
  `$err = Join-Path $env:TEMP 'agy_portable_smoke_err.txt';`,
  `$p = Start-Process -FilePath '${brandedExe.replace(/'/g, "''")}' -ArgumentList '--smoke-test' -WorkingDirectory '${stageDir.replace(/'/g, "''")}' -Wait -PassThru -RedirectStandardOutput $out -RedirectStandardError $err;`,
  `$stdout = (Get-Content $out -Raw) -replace "\`r\`n$",'';`,
  `$stderr = Get-Content $err -Raw;`,
  `Remove-Item $out,$err -Force -ErrorAction SilentlyContinue;`,
  `Write-Output "EXIT_CODE=$($p.ExitCode)";`,
  `Write-Output "STDOUT=$stdout";`,
  `Write-Output "STDERR=$stderr";`,
  `if ($p.ExitCode -ne 0) { exit $p.ExitCode }`
].join(' ');
const smokeOut = execFileSync('powershell.exe', ['-NoProfile', '-Command', smokePs], { encoding: 'utf8' });
console.log(smokeOut.trim());
if (!smokeOut.includes('SMOKE_TEST_OK')) {
  throw new Error('Portable smoke test did not emit SMOKE_TEST_OK');
}

console.log('[build-portable] Creating zip archive...');
const zipPs = `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${stageDir.replace(/'/g, "''")}', '${zipPath.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $true)`;
execFileSync('powershell.exe', ['-NoProfile', '-Command', zipPs], { stdio: 'inherit' });

const st = fs.statSync(zipPath);
console.log(`[build-portable] Created ${zipPath} (${(st.size / (1024 * 1024)).toFixed(2)} MB)`);
