# MediaBuds 图片与音乐工具设计记录

[English user guide](../README.md) · [中文版使用说明](../README.zh-CN.md) · [原有看图操作](image-viewer-research.md)

## 2026 年 12 月的功能核对

本次对照了同类产品公开的使用说明。选取的操作面向本地文件浏览、整理、听歌和片段练习。表中记录的是 MediaBuds 实际实现的范围。

| 使用场景 | 参考资料 | MediaBuds 的处理 |
| --- | --- | --- |
| 把图片粘贴到聊天或文档 | [ImageGlass 功能](https://imageglass.org/docs/features)及[剪贴板操作](https://imageglass.org/docs/app-apis) | 右击或长按图片，第一项复制像素。Windows 另提供原文件、文件名和路径复制。 |
| 选片、校准和导出 | [FastStone Image Viewer](https://www.faststone.org/FSViewerDetail.htm?newwindow=true) | 缩略图、两图同步缩放、采样直方图、取色、旋转与翻转、裁剪、尺寸及明暗和颜色调整。 |
| 快速浏览及打印 | [IrfanView](https://www.irfanview.com/main_what_is_engl.htm) | 保留切图和幻灯片操作，按需导入同目录图片。Windows 打印仅包含当前方向的图片。 |
| 决定下一首歌曲 | [Apple Music 待播队列](https://support.apple.com/guide/music/queue-your-songs-musb1e6d1c76/mac)及[随机与循环播放](https://support.apple.com/en-mide/guide/music/mus2989/mac) | 当前队列中可插入下一首、追加、置顶和移除。临时队列优先于循环。默认播到末尾停止。 |
| 练习和回听片段 | [mpv A–B 复读](https://mpv.io/manual/stable/#options-ab-loop-a) | 设定 A、B 两点重复播放，可按时间定位或点击歌词跳转。 |
| 保留视频画面 | [VLC 截图说明](https://docs.videolan.me/vlc-user/en/support/faq/vlcmediaplayer.html) | 在本地视频上右击或长按，可以复制画面或保存一张 PNG。 |

## 使用边界

- 现有主窗口与极简模式沿用同一播放器。图片和音乐小窗的原有控件、尺寸切换、拖动与快捷键继续使用。新增控件放在主窗口、上下文菜单和按需打开的面板里。
- [Electron 剪贴板](https://www.electronjs.org/docs/latest/api/clipboard-item)使用 PNG 传递像素，并在 Windows 上用文件 URI 传递原文件。Android 通过[系统剪贴板](https://developer.android.com/develop/ui/compose/touch-input/copy-and-paste)共享临时 PNG 的只读内容 URI。HarmonyOS 通过[系统剪贴板](https://developer.huawei.com/consumer/en/doc/harmonyos-references/js-apis-pasteboard/)写入 PixelMap。
- Windows 使用同一个媒体库，图片可分别在独立窗口中打开。各窗口的缩放、方向、选区、撤销记录和保存对话框互相独立。批量打开时每次最多新增 8 个窗口，超出部分在最后一个窗口里按原顺序显示缩略图。移动端在同一查看器内保留连续打开的图片。
- 标注位置按旋转和翻转后的图片像素记录。调色作用于底图，导出时按裁剪区域和输出尺寸统一缩放标注，选框、辅助线和选择状态不写入文件。编辑器保留最近 80 步历史，关闭前可另存副本。PNG 和 WebP 可以保留透明像素，JPEG 和 24 位 BMP 使用白底。
- 复制与导出按图片本身的像素计算。预览缩放、平移和棋盘格背景不写入结果。裁剪按当前方向的像素坐标进行。导出受设备画布内存、格式编码能力和应用尺寸上限约束。打印及像素导出均使用静态图。
- 封面、歌曲标签和内嵌歌词由 [music-metadata](https://github.com/Borewit/music-metadata) 在本机读取。同时识别部分编码器写入 MP3 自定义文本帧和 WebA 音轨标签的歌词。每首歌按 128 KiB 分段，累计最多读取 8 MiB，切歌会取消未完成的读取。超过 6 MiB 的封面会跳过。图片信息使用 [exifr](https://github.com/MikeKovarik/exifr) 读取开头最多 2 MiB 的常用拍摄字段，不展示定位信息。标签缺失或格式不支持时，仍可用文件名浏览和播放。
- 复读、定时以及歌词时间校准属于当前会话。播放顺序和五段均衡器属于可迁移的用户偏好，格式细节见[配置说明](portable-config.md)。

## 视频窗口与逐帧查看

- Windows 极简窗口使用播放器读出的显示宽高，按当前显示器的缩放比例换算窗口尺寸，再将两边同时限制在可用区域内。窗口与画面的比例不同时，视频和逐帧查看的静态画面都完整居中显示。用户仍可以按住 Ctrl 滚动滚轮放大局部。
- 运行 `node scripts/smoke-file-open.js --fit-only` 可生成带四色边框的横竖视频，检查实际边缘像素、缩放、全屏切换和主窗口恢复。运行 `node scripts/smoke-file-open.js --fit-pair "portrait.mp4" "landscape.mp4"` 可用已有样片做同样检查，路径顺序为竖屏、横屏。可附加 `--force-device-scale-factor=1.5` 模拟 150% 显示缩放。

- Windows 使用同一媒体库和多个独立播放器。设置中的视频多开开关控制后续文件打开请求，各窗口共享此偏好。关闭开关不清空其他窗口的播放状态。图片多开继续独立工作。
- 仅在请求逐帧查看时加载 [Mediabunny](https://mediabunny.dev/guide/media-sinks) 和视频索引。使用分段读取和显示时间戳查找相邻帧，逐帧查看与播放倍速相互独立。MP4、MOV、WebM 和 Matroska 优先读取容器时间表。设备返回了不同画面时，再解码目标帧供显示、复制及保存。其他可播放格式尝试从播放器读取画面时间戳。
- [VideoFrame](https://www.w3.org/TR/webcodecs/#videoframe-interface) 提供实际解码画面时间。连续按键按次序处理，恢复播放、切换视频或手动定位会取消未完成的操作。片头和片尾停止在当前视频内。
- 专项测试命令为 `node scripts/smoke-file-open.js --videos-only`。测试片段 `apps/electron/test/fixtures/steps.mp4` 是合成的无声灰阶视频。每 200 毫秒依次出现四种亮度，对应 60 Hz 时间基准上的第 0、2、3、10 帧。测试核对实际像素和保存的 PNG，还检查多窗口的独立播放、开关同步与最小化状态。

## 验证方法

1. 在项目根目录运行 `npm run sync:ui` 和 `npm test`，检查播放顺序、歌词、标签分段、文件写入保护、配置兼容性及三端资源一致性。
2. 运行 `npm run smoke`，检查布局、列表、默认应用和设置恢复。
3. 运行 `npm run smoke:file-open`，检查系统文件打开、迷你窗口、歌词定位、封面、均衡器、复读、定时、图片菜单、多窗口打开和关闭、标注绘制和移动、裁剪和四种格式另存、未保存提示、双图对比、旋转像素坐标、打印布局、视频快捷键和倍速导出。测试使用临时资料库和单页 PDF，不提交打印任务。
4. Windows 真实剪贴板验证可在受控环境设置 `MEDIABUDS_SMOKE_CLIPBOARD=1` 后运行上述文件打开测试。测试会暂时写入样例图片，读取 PNG 检查尺寸和像素，并在内容仍为该样例时恢复剪贴板。普通测试默认跳过此步骤。
5. 移动端需在实际安装后核对系统分享、长按菜单、打开媒体和播放进度。模拟器验证无法覆盖所有真机的解码器、图片内存限制和第三方应用粘贴支持。

## 图标

![MediaBuds](../packages/ui/src/app-icon.png)

播放三角形呼应 Media，蓝色花瓣和两片新芽呼应 Buds。透明底的[源图](../assets/app_icon.png)来自内置 ImageGen。运行 `python scripts/generate-app-icon.py` 生成 Windows ICO 和各平台 PNG，再运行 `npm run sync:ui` 更新各端界面资源。

<details>
<summary>ImageGen prompt</summary>

Design the single final app icon for MediaBuds, a music, photos and video player. Original brand mark only. Square canvas, genuine transparent background. A bold friendly right-pointing play triangle with very rounded corners, its body formed by two overlapping curved petals in vivid sky blue (#00AEEC) and deep cobalt blue (#2450DB), with a solid white, perfectly clear right-pointing play triangle inset in the center. Two unmistakable small sprouting leaves emerge directly from the upper contour as a charming pair of buds, one bright teal and one fresh mint, an integrated silhouette. A clever simple visual pun between media play and plant buds. Slight smooth gradients only within the flat shapes. Precise vector-like geometry, great contrast, thick and simple enough for 16px. Optical balance, centered, square proportions, fills 90 percent of canvas with equal clear margin. Straight-on finished graphic. No square tile, no presentation, no shadows, no lettering, no watermark, no extra detail, no stroke or border. One unified icon.

</details>
