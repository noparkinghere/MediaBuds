# FFmpeg 三端接入及本地音视频格式调研

日期：2026-10-19。目标平台：Windows x64、Android arm64-v8a / x86_64、HarmonyOS arm64。保留 MediaBuds 当前共享界面和播放列表交互，目标是让常见本地媒体的实际播放能力接近 PotPlayer。这里的格式清单是**待实现和验收目标**，并非 0.2.0 已支持清单。

## 已有实现与播放失败原因

| 平台 | 当前媒体路径 | 已验证 | 未实现 |
| --- | --- | --- | --- |
| Windows | Electron `mediabuds://` → Chromium `<video>/<audio>` | H.264/AAC MP4 的 Range 加载 | 应用层 FFmpeg 解封装、解码与原生输出 |
| Android | SAF `content://` → WebView 拦截请求 → `<video>/<audio>` | 模拟器 WAV、MP4 导入及 MP4 播放 | FFmpeg `.so`、JNI 播放器、Surface/音频输出 |
| HarmonyOS | 文件选择 → 私有目录 → ArkWeb `<video>/<audio>` | HAP 编译 | FFmpeg `.so`、NAPI 播放器、XComponent/音频输出及真机验证 |

`mp4`、`avi`、`mkv` 是容器或文件后缀。MP4 可装 H.264/AAC、HEVC/E-AC-3、AV1/Opus 等流；AVI 可装 Xvid、MJPEG 等。导入过滤器认可后缀、或服务器返回正确 MIME，均不等于内核具备对应解码器。Electron 随包的 `ffmpeg.dll` 是 Chromium 内部组件，并非 MediaBuds 可调用的 FFmpeg 公共库。本机 PATH 中的 `ffmpeg.exe` 位于另一个应用目录，不在 MediaBuds 发布包内。目前三端均没有应用层 FFmpeg 播放器，因此不能宣称 AVI、WMV、FLV 或任意 MP4 已可播放。

## 推荐架构

以官方 FFmpeg 的 LGPL 配置构建 `libavformat`、`libavcodec`、`libavutil`、`libswresample`，必要时增加 `libswscale`。共用 C/C++ 播放会话负责探测容器与流、解复用、软件解码、时间戳与音画同步、seek、轨道选择、错误诊断；视频表面、音频设备、文件访问和 UI 桥接由各端实现。先以软件解码覆盖格式，再针对 H.264/HEVC/AV1 加可选硬解，硬解失败回退软件解码。解码队列必须有内存上限，seek 必须冲刷队列和解码器。

| 部分 | Windows | Android | HarmonyOS |
| --- | --- | --- | --- |
| FFmpeg 库 | x64 DLL 随 Electron 应用打包 | arm64-v8a / x86_64 `.so` 按 ABI 打进 APK | 用目标 HarmonyOS SDK 构建 arm64 `.so` 并打进 HAP |
| 文件输入 | `MediaStore` 当前真实路径 | SAF URI 对应文件描述符；不可 seek 时有界缓存或复制 | 当前私有目录的实际路径 |
| 桥接 | Electron 主进程调用 C/C++ 插件或独立播放器进程，IPC 回传事件 | Java/JNI；生命周期跟随 Activity 和 Surface | ArkTS/NAPI；生命周期跟随页面及 XComponent |
| 视频 | Windows 原生子窗口/纹理表面，跟随网页舞台尺寸 | `Surface`/`ANativeWindow` | XComponent + `OH_NativeWindow` |
| 音频 | WASAPI | AudioTrack 或 AAudio | OHAudio `OH_AudioRenderer` |
| 风险 | 原生画面与 Electron 控件的层级、缩放、全屏 | ABI、SAF seek、音频焦点、后台恢复 | SDK API 对齐、Native 库装包、真机音画同步 |

保留现有 HTML/CSS 界面和横竖屏布局，但播放控制从 DOM 媒体元素抽象为 `open(id)`、`play()`、`pause()`、`seek(ms)`、`setVolume(0..1)`、`setSpeed(rate)`、`selectAudioTrack(index)`、`selectSubtitleTrack(index)`、`close()`。事件至少包括 `ready`、`time`、`duration`、`tracks`、`buffering`、`ended`、`error`。原生视频表面定位在现有舞台区域；纯音频继续显示当前封面。切换媒体时应停止旧会话、释放表面和音频设备。

### 为什么几个捷径不能满足目标

- 仅增加导入后缀或修改 MIME，不会给 WebView/ArkWeb 增加解码器。
- 先把整部电影转成 MP4，再交给 WebView 播放，会带来等待、额外磁盘占用、转码质量损失和多轨/字幕丢失；转码后的编码仍可能不受 Web 内核支持。
- Windows `ffmpeg.exe`、Electron 的 `ffmpeg.dll` 无法直接复制为 Android/HarmonyOS ABI 的播放器。
- `ffmpeg.wasm` 对大文件、移动端 CPU/内存/电量、seek 和实时音画同步不适合作为 PotPlayer 类目标的主路径。
- FFmpegKit 上游已停止维护，也没有现成的 HarmonyOS 发行物；第三方预编译库仍需逐一审计许可、构建配置和 ABI。

## 格式覆盖与验收矩阵

每个条目都须分别在三端测试**实际的容器 + 视频编码 + 音频编码组合**。FFmpeg 构建时未启用的解码器、损坏文件、DRM、设备性能或内存限制会影响结果；“所有格式”没有可检验边界。

| 阶段 | 容器 | 典型音视频流 | 验收重点 |
| --- | --- | --- | --- |
| 第一批音频 | MP3、M4A/AAC、WAV、FLAC、OGG/Opus | MP3、AAC、PCM、FLAC、Vorbis、Opus | 播放、暂停、拖动、时长、不同声道/采样率 |
| 第一批视频 | MP4/MOV/M4V、MKV、WebM | H.264、HEVC、AV1、VP8/VP9 + AAC、MP3、Opus、FLAC、AC-3 | 首帧、首声、同步、旋转元数据、多音轨、seek |
| 兼容性重点 | AVI、WMV/ASF、FLV | MPEG-4 Part 2/Xvid/DivX、MJPEG、H.264、WMV + MP3、PCM、WMA、AAC | 画面、声音、宽高比、可 seek、时长 |
| 其他常见视频 | MPEG/MPG、TS/MTS/M2TS、VOB、3GP | MPEG-2、H.264、HEVC、H.263 + MP2、AC-3、AAC、AMR | 无索引文件、时间戳跳变、音画同步 |
| 第二批 | APE、AIFF、ALAC、WavPack、AMR、DTS、MKA、OGV、RM/RMVB 等 | 按实际流及许可逐个确认 | 单独记录支持/失败原因，不能用后缀数替代解码验证 |

内嵌 SRT/ASS/SSA、外置字幕、章节、HDR 色彩映射、10-bit、4K/8K、无缝切换需独立验收。FFmpeg 能解析字幕流，并不等于界面已经能显示。DRM 文件不在 FFmpeg 通用播放范围。对失败文件应显示探测到的容器、具体编码和可理解的错误原因，不能把播放列表项误标为正在播放。

最小测试素材：每个主要组合至少一段短片和一段大于 1 GB 的文件，另有 VFR、损坏文件、无音轨、纯音频、多音轨、中文路径、文件删除/授权撤回样本。每端记录导入、首帧、首声、连续播放 5 分钟、暂停恢复、10%/50%/90% seek、倍速、横竖屏、锁屏/后台恢复、退出释放。用 `ffprobe -show_streams -show_format -of json <文件>` 固定真实流信息，报告同时记录应用版本、FFmpeg configure、设备与系统版本。Windows x64、Android arm64 和 HarmonyOS arm64 真机均需验收；模拟器结果不能代替真机。

## 本机工具链与可执行顺序

1. Windows：已有 Node/Electron；项目没有自己的 FFmpeg SDK。固定 FFmpeg 源码版本、构建器与 DLL 清单，将 DLL 自动纳入 Electron `extraResources`，在打包后的安装目录验证，不能依赖开发机 PATH。
2. Android：`%LOCALAPPDATA%\Android\Sdk` 具备现有 Gradle 构建条件，但没有 `ndk` 目录。先安装并锁定 NDK，再用 CMake/Clang 编译 arm64-v8a 与 x86_64，集成 `externalNativeBuild`/`jniLibs`，从 APK 核对 `.so`。
3. HarmonyOS：本机 `D:\Program Files\Huawei\DevEco Studio\sdk\default\openharmony\native` 有 `ohos.toolchain.cmake`、CMake/Ninja、arm64 Clang、XComponent/NativeWindow 与 OHAudio 头文件。项目目标是 HarmonyOS 5.0.0(12)。已使用 HMS `hmos.toolchain.cmake` + OpenHarmony Native SDK 成功编译一个最小共享库，`llvm-readelf` 显示 ELF64/AArch64；这只证明交叉编译工具链能产出 arm64 `.so`，尚未验证 FFmpeg 构建、NAPI 加载、HAP 打包或真机播放。下一步用相同工具链做最小 NAPI/HAP 加载试验，再接渲染及音频。
4. 先实现共用解码会话和诊断，在三端最小壳验证打开、解码、seek，再实现输出和共享 UI，最后打包和跑格式矩阵。某端只有编译通过、没有真实播放与发包验收时，该端不得标记“支持 FFmpeg”。

## 许可与发布

FFmpeg 官方说明基础代码一般按 LGPL 2.1 或更新版本提供；启用部分组件会使整体落入 GPL。正式构建从 LGPL 配置起步，禁用 `--enable-gpl`、`--enable-nonfree`，审计外部库和各平台实际 configure 输出。优先动态链接。发布包应附许可证、对应 FFmpeg 源码或可靠获取方式、构建脚本/配置、库版本和修改说明，并满足替换/重链接要求。H.264、HEVC、AC-3 等另有地区性专利及应用商店政策问题，发布前需核对。不能因为采用第三方预编译 FFmpeg 就跳过许可审计。

## 资料来源及证据限制

- [FFmpeg 官方格式/编解码能力](https://ffmpeg.org/general.html)、[解码 API](https://ffmpeg.org/doxygen/trunk/group__lavf__decoding.html)、[官方许可清单](https://ffmpeg.org/legal.html)。本次可访问 FFmpeg 官方站点。
- [FFmpegKit 仓库](https://github.com/arthenica/ffmpeg-kit)：GitHub API 显示 `archived: true`；项目列出的平台也不包括 HarmonyOS。
- [Android NDK 指南](https://developer.android.com/ndk/guides)、[MediaCodec](https://developer.android.com/reference/android/media/MediaCodec)、[AudioTrack](https://developer.android.com/reference/android/media/AudioTrack)。本机 Android SDK 无 NDK。
- HarmonyOS 依据本机 SDK 头文件 `ace/xcomponent/native_interface_xcomponent.h`、`native_window/external_window.h`、`ohaudio/native_audiostreambuilder.h` 及 `ohos.toolchain.cmake` 核查；华为开发者站点本次访问返回 403，API 可用性还需以对应 SDK 编译和真机结果确认。

**状态：调研完成；三端 FFmpeg 播放器尚未接入。**

## 2026-10-20 实施进度

- FFmpeg 8.0.1 的 Windows x64、Android arm64 和 HarmonyOS arm64 动态库已在开发机上构建；共用 C 解码接口位于 `native/player/`，能输出 RGBA 视频帧和 48 kHz 双声道 PCM 音频帧。
- Windows 解码探针已读取 H.264/AAC MP4、MPEG-4/MP3 AVI 和带非零起始时间的 MPEG-TS 的视频、音频帧，并验证定位到片长中点后返回不早于目标时间的帧。探针结果分别为 1500 ms、1542 ms、1533 ms。构建输出目前仅在开发机临时目录，未纳入仓库或发布包。
- 三端界面仍使用系统 Web 媒体元素。FFmpeg 解码帧尚未连接 Windows 视频/音频设备、Android Surface/AudioTrack 或 HarmonyOS XComponent/OHAudio；因此当前 APK、HAP 和 Windows 安装包不具备 FFmpeg 格式覆盖能力。用户报告的具体 MP4 仍需以原文件流信息和实机播放结果验证。
- 下一步是实现各端原生画面和声音输出、播放时钟与控制桥接，再处理动态库打包、许可证材料和格式矩阵验收。仅有解码探针成功不代表播放器已支持该格式。
