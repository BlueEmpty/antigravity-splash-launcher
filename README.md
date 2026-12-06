# Antigravity Splash Launcher

> Windows 桌面端 **Antigravity 启动开场动画启动器** —— 为 Antigravity 桌面端提供无边框、窗口尺寸自适应的四阶段星空开场动画与语音欢迎体验，播放结束后音画柔和溶出并无缝切入主界面。

<p align="center">
  <img src="docs/preview.jpg" width="820" alt="Antigravity Splash Launcher Preview" />
</p>

## 核心特性

- **四阶段星空开场演绎**：
  1. **紫芒点亮**：暗夜虚空中亮起标准 Gemini 内凹四芒星核心。
  2. **三轮波纹扩星**：三道同心光波从中心向外扩散，逐步唤醒并向外推开 1,050 颗四色星辰；中央四芒星随每一道波纹顺滑旋转 `+90°` 并进行脉冲缩放，最终 1:1 精准锁定到角色胸前星徽位置与尺寸。
  3. **柔化描边扩散**：以胸前星徽为圆心，高精细香槟金角色线稿径向羽化浮现。
  4. **丝滑溶入与柔和退场**：线稿与片头视频自然融合；结束前音频低通缓降、画面微放大柔焦溶出，无缝切入背后的 Antigravity 主窗口。
- **窗口尺寸 1:1 贴合（非强制全屏）**：
  - 热启动自动探测运行中的 Antigravity 窗口位置与大小；冷启动自动读取 `window_state.json`，启动器窗口与目标窗口完全对齐。
- **独立双语字幕与语音**：
  - 高亮显示 `✦Gemini` 渐变字效，配合柔润美式女声与定制宇宙开场/收尾音效。
- **零侵入设计**：
  - 不修改 Antigravity 安装目录与原版快捷方式，仅通过独立启动器拉起目标程序（默认保留 `--remote-debugging-port=0` 参数）。

---

## 快速使用（绿色便携版，推荐）

**无需安装 Node.js 或任何运行环境：**

1. 前往本仓库右侧 [**Releases**](../../releases) 页面，下载最新版 `Antigravity-Splash-Portable-win-x64.zip`。
2. 将压缩包解压到任意固定文件夹（例如 `D:\Tools\Antigravity-Splash-Portable`）。
3. 双击运行目录内的 **`安装桌面快捷方式.bat`**，将在桌面生成 **`Antigravity (启动动画版)`** 快捷方式（原桌面快捷方式保持不变）。
4. 双击桌面快捷方式即可启动；播放期间按 **`ESC`** 或**双击画面**可随时跳过。

---

## 个性化配置（`config.json`）

用记事本打开便携目录根目录下的 `config.json`（源码开发版在项目根目录）：

```json
{
  "targetExe": "%LOCALAPPDATA%\\Programs\\antigravity\\Antigravity.exe",
  "targetArgs": ["--remote-debugging-port=0"],
  "targetProcess": "Antigravity",
  "windowStatePath": "%APPDATA%\\Antigravity\\window_state.json",
  "userName": "Starfarer",
  "introVolume": 0.5
}
```

| 配置项 | 说明 |
| :--- | :--- |
| `targetExe` | `Antigravity.exe` 路径，默认自动适配 `%LOCALAPPDATA%`，自定义安装路径可在此修改 |
| `targetArgs` | 透传给 Antigravity 的命令行参数（默认保留 `--remote-debugging-port=0`） |
| `windowStatePath` | Antigravity 窗口状态文件 `window_state.json` 路径 |
| `userName` | 片尾问候语称呼（如 `Good evening, Starfarer`） |
| `introVolume` | 启动动画、音效与语音总体音量（`0.0` ~ `1.0`） |

---

## 从源码运行与二次开发

环境要求：**Windows 10/11**、**Node.js 18+**。

```powershell
# 1. 安装依赖
npm.cmd install

# 2. 使用 Windows 自带 .NET 编译器编译窗口追踪器
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /optimize /out:native\win-tracker.exe native\win-tracker.cs

# 3. 复制并按需修改配置
copy config.example.json config.json

# 4. 启动测试
npm.cmd start
```

### 替换片头视频 / 重新生成语音与便携包

```powershell
# 替换片头视频（第 2 个参数为闭眼起始帧秒数，默认 0.36）
node scripts/prepare-assets.mjs "<你的视频路径.mp4>" 0.36

# 重新生成开场音效、收尾音效与英文语音
node scripts/generate-audio.mjs --force-voices

# 生成绿色便携版目录与 zip 发布包（输出至 release/）
node scripts/build-portable.mjs
```

---

## 注意事项

- 本项目仅作个人桌面美化与学习交流用途，请勿将第三方版权素材用于商业用途。
