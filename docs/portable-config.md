# MediaBuds 可移植配置

本地备份文件使用 UTF-8 JSON，默认名为 `MediaBuds-preferences.json`。文件结构参照 GiBuds 的本地可移植配置。两款应用使用各自的产品标识、加密上下文和独立的版本号，不能互相导入。

## 加密封装

导入上限为 96 KiB。外层字段严格限定为下表内容。二进制字段采用不带填充的 Base64URL。

| 字段 | 约束 |
| --- | --- |
| format | `mediabuds.encrypted-preferences` |
| version | 整数 1 |
| method | `password` 或 `key` |
| salt | 每次导出随机生成的 16 字节盐 |
| nonce | 每次导出随机生成的 12 字节随机数 |
| tag | 16 字节 AES-GCM 认证标签 |
| ciphertext | gzip 压缩后的 AES-256-GCM 密文，编码后最多 88,000 字符 |

密码长度为 12 至 256 个 UTF-16 代码单元，不允许全空白。按 UTF-8 编码后用 scrypt 派生 32 字节密钥，N = 131072，r = 8，p = 1。密钥模式使用 32 字节随机密钥，经 HKDF-SHA256 派生，info 为 format 字符串。两种方式均使用上述 salt。附加认证数据为 `JSON.stringify([format, 1, "file", method])` 的 UTF-8 字节。

## 配置正文

解密并解压后最多 65,536 字节。正文包含 `appId`（`cn.allarge.mediabuds`）、`key`（`desktop.preferences`）、`schemaVersion`（3）、`supportedSchemaVersions`（`[1, 2, 3]`）、`descriptions`（字段说明）和 `config`。应用补丁版本独立于配置版本。

| config 字段 | 内容 |
| --- | --- |
| exportedWith | 导出时的 MediaBuds 版本 |
| theme | 14 套配色之一的内部标识，默认 `sky` |
| language | `zh-CN` 或 `en` |
| features.video.rate | 0.5、0.75、1、1.25、1.5、2 或 3 |
| features.video.remember | 是否自动记录播放器中的视频倍速变更 |
| features.video.multiWindow | Windows 上是否允许新开独立视频窗口，布尔值，默认开启。移动端保留此值供再次导出 |
| features.music.mode | `sequence` 顺序播放、`repeat` 列表循环、`one` 单曲循环、`shuffle` 随机播放 |
| features.music.bands | 5 个 -12 到 12 的整数，按 60 Hz、250 Hz、1 kHz、4 kHz、14 kHz 顺序记录增益，单位为 dB |
| features.defaultApps | 已选择的 Windows 扩展名数组，使用小写且不带点，不能重复。无 Windows 选择时为 null |

0.2.21 起导出的配置正文为第 3 版，外层加密封装仍为第 1 版。应用可导入第 1、2 和 3 版正文。导入前两版时保留本机视频多开选项，导入第 1 版时还保留本机音乐偏好。旧版应用不能读取第 3 版正文。

校验通过后显示预览，用户确认后才写入偏好。导入的 Windows 格式选择先保存为待确认项，只有在「默认应用」中点击「应用更改」才会调用系统设置。移动端可保留这份选择供再次导出。null 不覆盖已有文件关联。

备份不包含解密凭据、登录会话、媒体文件、路径、播放列表、收藏内容和临时播放状态。密码和密钥无法找回，请在应用外另行保管。
