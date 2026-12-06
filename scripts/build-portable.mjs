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

const installPs1 = [
  'Add-Type -AssemblyName System.Windows.Forms',
  '$dir = $PSScriptRoot',
  '$cfgPath = Join-Path $dir "config.json"',
  '$vbsPath = Join-Path $dir "launch.vbs"',
  '$desktop = [Environment]::GetFolderPath("Desktop")',
  '$lnkPath = Join-Path $desktop "Antigravity (启动动画版).lnk"',
  '',
  '$defaultExe = Join-Path $env:LOCALAPPDATA "Programs\\antigravity\\Antigravity.exe"',
  '$initDir = if (Test-Path $defaultExe) { Split-Path -Parent $defaultExe } else { [Environment]::GetFolderPath("Desktop") }',
  '',
  'Write-Host "请在弹出的窗口中选择你的 Antigravity.exe 程序..."',
  '$owner = New-Object System.Windows.Forms.Form',
  '$owner.TopMost = $true',
  '$owner.StartPosition = "Manual"',
  '$owner.Location = New-Object System.Drawing.Point(-32000, -32000)',
  '$owner.Size = New-Object System.Drawing.Size(1, 1)',
  '$owner.ShowInTaskbar = $false',
  '',
  '$dlg = New-Object System.Windows.Forms.OpenFileDialog',
  '$dlg.Title = "请选择 Antigravity.exe 的安装位置"',
  '$dlg.Filter = "Antigravity 主程序 (*.exe)|*.exe|所有文件 (*.*)|*.*"',
  '$dlg.InitialDirectory = $initDir',
  '$dlg.FileName = "Antigravity.exe"',
  '$dlg.CheckFileExists = $true',
  '',
  '$res = $dlg.ShowDialog($owner)',
  '$owner.Dispose()',
  'if ($res -ne [System.Windows.Forms.DialogResult]::OK -or [string]::IsNullOrWhiteSpace($dlg.FileName)) {',
  '  Write-Host "已取消安装，未修改配置或创建快捷方式。"',
  '  exit 0',
  '}',
  '',
  '$chosenExe = $dlg.FileName',
  'if (Test-Path $cfgPath) {',
  '  $rawCfg = (Get-Content $cfgPath -Raw -Encoding UTF8).TrimStart([char]0xFEFF)',
  '  $cfg = $rawCfg | ConvertFrom-Json',
  '} else {',
  '  $cfg = [PSCustomObject]@{',
  '    targetExe = ""',
  '    targetArgs = @("--remote-debugging-port=0")',
  '    targetProcess = "Antigravity"',
  '    windowStatePath = "%APPDATA%\\Antigravity\\window_state.json"',
  '    userName = "Starfarer"',
  '    introVolume = 0.5',
  '  }',
  '}',
  '$cfg.targetExe = $chosenExe',
  '$jsonOut = $cfg | ConvertTo-Json -Depth 5',
  '[System.IO.File]::WriteAllText($cfgPath, $jsonOut + "`r`n", (New-Object System.Text.UTF8Encoding($false)))',
  'Write-Host ("已保存 Antigravity 路径到 config.json: " + $chosenExe)',
  '',
  '$ws = New-Object -ComObject WScript.Shell',
  '$sc = $ws.CreateShortcut($lnkPath)',
  '$sc.TargetPath = "C:\\Windows\\System32\\wscript.exe"',
  '$sc.Arguments = "//nologo `"$vbsPath`""',
  '$sc.WorkingDirectory = $dir',
  '$sc.IconLocation = "$chosenExe,0"',
  '$sc.Description = "启动 Antigravity 并播放自定义星空开场动画"',
  '$sc.Save()',
  'Write-Host ("已成功在桌面创建快捷方式: " + $lnkPath)'
].join('\r\n');
fs.writeFileSync(path.join(stageDir, 'install-shortcut.ps1'), '\uFEFF' + installPs1 + '\r\n', 'utf8');

const installShortcutBat = [
  '@echo off',
  'chcp 65001 >nul',
  'cd /d "%~dp0"',
  'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-shortcut.ps1"',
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
