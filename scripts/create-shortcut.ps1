$desktop = [Environment]::GetFolderPath('Desktop')
$lnkPath = Join-Path $desktop 'Antigravity (启动动画版).lnk'
$projectDir = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $projectDir 'launch.vbs'))) {
  $projectDir = $PSScriptRoot
}
$vbsPath = Join-Path $projectDir 'launch.vbs'
$antigravityExe = Join-Path $env:LOCALAPPDATA 'Programs\antigravity\Antigravity.exe'
$portableExe = Join-Path $projectDir 'AntigravitySplash.exe'
if (Test-Path $antigravityExe) {
  $iconPath = "$antigravityExe,0"
} elseif (Test-Path $portableExe) {
  $iconPath = "$portableExe,0"
} else {
  $iconPath = 'C:\Windows\System32\shell32.dll,220'
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($lnkPath)
$shortcut.TargetPath = 'C:\Windows\System32\wscript.exe'
$shortcut.Arguments = "//nologo `"$vbsPath`""
$shortcut.WorkingDirectory = $projectDir
$shortcut.IconLocation = $iconPath
$shortcut.Description = '启动 Antigravity 并播放自定义星空开场动画'
$shortcut.Save()

Write-Output "SHORTCUT_CREATED: $lnkPath"
