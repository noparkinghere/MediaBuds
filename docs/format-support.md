# 本地格式支持调研

## 结论

PotPlayer 式格式覆盖不能靠文件扩展名过滤或网页 `<video>/<audio>` 实现。一个 `.mp4` 文件可以包含 H.264、H.265、AV1 等不同视频编码；`.avi` 也可能包含 Xvid、DivX、MJPEG 等。当前共享界面可以继续保留，但三端需要各自接入同一能力目标的原生解封装、解码和渲染内核。

推荐以 **FFmpeg 的 LGPL 配置**作为公共解封装与软件解码基础，按平台编译原生库。Windows 使用原生视频窗口或纹理渲染与 WASAPI；Android 使用 Surface/MediaCodec 与 AudioTrack 或 AAudio；HarmonyOS 使用 XComponent/NativeWindow 与 AudioRenderer，并在有硬件解码能力时优先调用平台解码器。播放、暂停、定位、音轨、字幕和错误状态仍通过现有共享 UI 桥接。鸿蒙的原生库构建、图像渲染和设备兼容是主要工作量，不能把 Windows 或 Android 的二进制直接复制到 HAP。

需要用固定测试素材矩阵来定义“支持”：每个容器至少覆盖常见视频编码、音频编码、字幕，以及大文件定位。声称“所有格式”不具备可验证边界；部分专有编码、DRM 文件、损坏文件和平台专利授权也不能由扩展名承诺。

## 目标素材矩阵

| 容器或文件 | 首批需覆盖的典型编码 | 当前状态 |
| --- | --- | --- |
| MP3、M4A/AAC、WAV | MP3、AAC、PCM | Windows H.264/AAC MP4 和 Android WAV/MP4 已验；其余需逐项实测 |
| FLAC、OGG/Opus、WMA、AIFF、APE | FLAC、Vorbis、Opus、WMA、PCM、Monkey's Audio | 已有部分扩展名导入；解码无三端保证 |
| MP4、MOV、M4V、3GP | H.264/H.265/AV1、AAC/MP3/PCM | H.264/AAC MP4 已在 Windows 与 Android 验证；其他组合待原生内核 |
| MKV、WebM | H.264/H.265/VP8/VP9/AV1、AAC/Opus/FLAC | 可导入；设备 WebView 能力不一致 |
| AVI、WMV/ASF、FLV | Xvid/DivX/MJPEG/H.264、MP3/PCM/WMA/AAC | 可导入；尚不能保证播放 |
| MPEG/MPG、TS/MTS/M2TS、VOB | MPEG-2/H.264/H.265、MP2/AC-3/AAC | 部分可导入；TS/MTS/M2TS/VOB 尚未列入导入扩展名 |

## 当前实现与下一阶段

当前 HTML 媒体元素只负责设备原生 Web 内核支持的编码。Windows 的本地协议已修复开放式 Range 请求被截断后 MP4 解封装失败的问题；Android 使用内容提供者 URI 和流式 Range 响应；鸿蒙将导入文件复制到应用私有目录，再由 ArkWeb 读取。以上修复提升了现有格式的可靠性，**没有引入 FFmpeg 或 PotPlayer 级解码器**。

下一阶段应先建立覆盖 Windows x64、Android arm64/x86_64、HarmonyOS arm64 的 LGPL FFmpeg 构建与产物清单，再实现统一播放控制接口和三端原生渲染。之后逐项跑素材矩阵并记录“可导入、能出画面、音频正常、定位正常、字幕正常”。发布时应附上 FFmpeg 许可、源码或重链接材料，并核对各地编码专利与应用商店要求。原生库会显著增加安装包体积，需要按 ABI 拆包或按平台裁剪。

## 设备验收

- Windows：已用 62 MB、H.264 High/yuv420p + AAC-LC 的 MP4 验证元数据加载，`readyState=4`。
- Android 模拟器：已验证通过系统目录选择导入 WAV、MP4，并播放 MP4；目录 URI 授权及播放列表在本地持久化。
- HarmonyOS：HAP 编译通过，尚无连接的鸿蒙设备；文件夹 URI 的递归读取和大文件 Range 行为必须真机检查。
