# MediaBuds

[English](README.md) | 简体中文

MediaBuds 支持本地音频、视频、图片和 B 站在线播放。Windows、Android 和 HarmonyOS 使用同一份 HTML/CSS/JavaScript 界面，系统文件选择、媒体存储和读取由各端原生外壳提供。界面根据宽高比在双栏和抽屉式单栏之间切换，窗口缩放和设备旋转使用相同规则。

## 功能

- 从本机导入音频、视频和图片，或递归导入整个文件夹；按名称搜索、按类型筛选。
- 在侧栏中创建、保存、删除播放列表；内置收藏列表。播放列表保存在各端本地存储中，重启后仍可使用。
- 导入文件会加入默认播放列表。导入文件夹会创建新的播放列表，根目录文件排在子目录前，并保留多级目录和空目录。右键或长按列表条目可管理显示名称、导出或移除条目。`.mbplaylist` 文件可重新导入，导入时会匹配媒体库中可访问的文件。
- 直接启动进入媒体库。列表单击预览，双击或从系统打开文件进入极简模式。右上角可切换「主窗口」和「极简模式」，保留播放进度和图片状态。
- Windows 图片小窗支持按住鼠标左键在窗口内拖动图片，拖动标题栏移动窗口。「适应窗口」可重新居中。深色背景的透明效果取决于系统设置。
- Windows 音乐小窗默认显示进度和切歌控件。点击「歌单 · 歌词」展开当前播放队列和同步歌词。歌词读取歌曲目录下同名的 UTF-8 LRC 文件，例如 song.mp3 对应 song.lrc。
- 极简模式按原比例放大视频并铺满窗口，窗口与视频比例不同时会裁切画面边缘。文件名与透明控件直接叠在画面上，打开视频或移动鼠标后显示 2 秒，暂停时也会自动隐藏。在触屏设备上轻点视频可恢复。切换到主窗口可查看完整画面。
- Windows 极简窗口可从视频画面拖动。鼠标左键单击画面或按空格切换播放和暂停，双击切换全屏。滚轮每格调整音量 10%，按住 Ctrl 滚轮可围绕鼠标所在位置缩放画面。按 H 或点击全屏旁的 ⓘ 查看快捷键，再按 H 或点击任意位置关闭。
- 本地视频快捷键包括空格播放或暂停，←／→ 快退或快进 5 秒（支持长按），↑／↓ 调音量 10%，Shift＋←／→ 切换上一集或下一集。F 或 Enter 切换全屏，Esc 退出全屏。<kbd>&lt;</kbd>／<kbd>&gt;</kbd> 调整倍速，数字 0／1／2 分别设为 0.5×／1×／2×，M 切换静音，E 加入收藏。R 恢复默认音量、倍速、缩放和窗口大小，保留当前进度。
- 音频和视频均支持 0.5× 至 3× 的可选倍速。支持捕获与编码的设备可以通过「保存倍速文件」将整首音频保存为 WEBA、将整段视频保存为 WebM。保存进度取决于原文件时长和所选倍速。
- 音频显示曲目名称、播放状态、同类队列与下一首，播放队列结束时停止。交互参考 [Amberol](https://apps.gnome.org/Amberol/)。
- 图片支持适应窗口、原始大小、滚轮或双指缩放、拖拽、旋转、全屏、左右切换和 3/5/8/12 秒幻灯片。交互参考 [Loupe](https://apps.gnome.org/Loupe/) 和 [图片浏览调研](docs/image-viewer-research.md)。
- 媒体字节按 Range 请求分段读取，支持大文件拖动进度。
- 点击「在线流媒体」并选择哔哩哔哩，粘贴视频、番剧、BV / AV 号或分享地址。播放器内可选择 B 站提供的分 P、合集和番剧分集。HarmonyOS API 23 以下请粘贴完整播放页地址。
- Windows 可以在播放器内打开 B 站官方登录页。登录会话独立保存在 MediaBuds 中。在 B 站提供下载权限和完整 MP4 文件时，可以保存当前分集。在线播放与下载受 B 站的视频可用性限制。
- 本地媒体库可离线使用。Windows 和 Android 媒体库保存原文件引用；鸿蒙将导入文件复制到应用私有目录。移除媒体库项目不会删除 Windows 或 Android 原文件。
- 右上角依次为设置、语言、主题三个图标，悬停可查看提示。点击地球图标可切换简体中文和英文，在「设置 → 主题与外观」可跟随系统，或选择包括原有薄荷晨光、松林夜色在内的 14 套配色。极简小窗保持中性背景，悬停和选中时使用主题色。语言和主题选择保存在当前设备上。媒体搜索、筛选、播放列表和导入功能位于侧边栏。

目前可识别并导入 MP3、M4A、AAC、WAV、FLAC、OGG、Opus、WMA、AIFF、MP4、M4V、MOV、WebM、MKV、AVI、WMV、FLV、MPEG、MPG、3GP。**可导入不等于保证能播放**：实际解码仍依赖 Electron、Android WebView 或鸿蒙 ArkWeb。Windows 已用 H.264/AAC MP4 实际验证；Android 模拟器已验证 WAV 和 MP4。AVI、WMV、FLV 等 PotPlayer 常见格式尚没有跨三端的完整解码能力。详细调研和实现路线见 [格式支持调研](docs/format-support.md)。

图片可导入 JPEG/JPG、PNG、GIF、WebP、BMP、AVIF；实际显示依赖三端 WebView 的解码能力，AVIF 在旧设备上可能失败。图片浏览行为与格式边界见 [图片浏览调研](docs/image-viewer-research.md)。

Windows 媒体读取已支持开放式 Range 请求，修复了一个 62 MB H.264/AAC MP4 文件“无法播放”的问题；Android 改为按需流式读取，避免把大文件整段装进内存。鸿蒙的音视频媒体响应仍是 2 MB 分块方案，大文件和目录导入需要真机验收。

## 开发与构建

需要 Node.js 22+。Windows 需 Electron 构建环境，Android 需 Android SDK 和 JDK 17+，鸿蒙需 DevEco Studio 与对应 SDK。

```powershell
npm install
npm run sync:ui
npm test
npm start
npm run dist:win
npm run build:android
npm run build:harmony
```

`npm run build:all` 顺序执行共享检查和三端构建。产物位于 `release/Windows/`、`release/Android/`、`release/HarmonyOS/`。Android 构建生成调试签名 APK；鸿蒙构建生成未签名 HAP，需要按目标设备要求签名后安装。

Windows 安装向导可选择「仅为当前用户安装」或「为所有用户安装」，并可更改安装目录。首次安装默认选中当前用户。选择所有用户时，Windows 会在需要时请求管理员权限。

Windows 安装版首次启动或点击右上角齿轮图标进入「设置」并选择「默认应用」时，会读取当前系统关联。只处理这次改动的格式。核对后点击「应用更改」，保持系统设置在前台，程序会通过 Windows 界面自动为新增格式选择 MediaBuds，然后复查实际结果。取消勾选时请在系统中指定替代应用。系统界面语言、版本或焦点变化可能中断自动选择，未完成的格式会保留在待处理列表中，可手动设置后重新检查。旧清单不会自动重放。

`packages/ui/src/` 是共享界面源码。媒体库和视图路由位于 `app.js`，`video-view.js`、`audio-view.js` 和 `image-view.js` 分别管理三种媒体的视图生命周期，音视频复用 `media-transport.js` 的播放控件。修改后运行 `npm run sync:ui` 同步三端资源。

`packages/core/` 保存共用的媒体类型与 Range 规则。`apps/electron/`、`apps/android/`、`apps/harmony/` 是原生外壳。

`assets/app_icon.png` 是唯一的应用图标原图。修改原图后运行 `python scripts/generate-app-icon.py` 生成各端图标和界面图标，再运行 `npm run sync:ui` 同步界面资源。
