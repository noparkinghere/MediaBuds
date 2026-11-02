# MediaBuds

MediaBuds 是离线本地媒体伴侣，支持音频、视频和图片。Windows、Android 和 HarmonyOS 使用同一份 HTML/CSS/JavaScript 界面，系统文件选择、媒体存储和读取由各端原生外壳提供。界面根据宽高比在双栏和抽屉式单栏之间切换，窗口缩放和设备旋转使用相同规则。

## 功能

- 从本机导入音频、视频和图片，或递归导入整个文件夹；按名称搜索、按类型筛选。
- 在侧栏中创建、保存、删除播放列表；内置收藏列表。播放列表保存在各端本地存储中，重启后仍可使用。
- 关闭当前播放只停止并清空当前播放器，不从媒体库或播放列表删除条目。每次导入文件或文件夹会建立「当前播放列表」「当前播放列表 2」等新列表；导入文件夹时隐藏所选根目录，根目录文件排在子目录前，保留多级目录和空目录。右键或长按播放列表、目录、文件可重命名、导出或移除；列表底部可一键清空全部播放列表。重命名仅改变该播放列表中的显示名称，不更改原始文件。`.mbplaylist` 文件可重新导入，导入时会匹配当前媒体库中仍可访问的文件。
- 播放、暂停、上一项、下一项、进度跳转、音量、速度、视频全屏。
- 图片可适应窗口、按原始大小查看、缩放、旋转、全屏、左右切换及按 3/5/8/12 秒播放幻灯片。单击列表预览，双击播放；从系统文件直接打开时隐藏侧栏，关闭当前媒体后恢复侧栏。设计取舍见 [图片浏览调研](docs/image-viewer-research.md)。
- 媒体字节按 Range 请求分段读取，支持大文件拖动进度。
- 完全本地运行，无账号和服务器。Windows 和 Android 媒体库保存原文件引用；鸿蒙将导入文件复制到应用私有目录。移除媒体库项目不会删除 Windows 或 Android 原文件。
- 顶部主题菜单可选择跟随系统、浅色或深色；选择保存在当前设备上。媒体搜索、筛选、播放列表和导入功能位于侧边栏。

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

`packages/ui/src/` 是唯一的界面编辑位置；修改后运行 `npm run sync:ui`。`packages/core/` 保存可共用的媒体类型与 Range 规则；`apps/electron/`、`apps/android/`、`apps/harmony/` 是三个原生外壳。

`assets/app_icon.png` 是唯一的应用图标原图。修改原图后运行 `python scripts/generate-app-icon.py` 生成各端图标和界面图标，再运行 `npm run sync:ui` 同步界面资源。
