# MediaBuds

English | [简体中文使用与构建指南](README.zh-CN.md)

MediaBuds is a local media player and image viewer for Windows, Android, and HarmonyOS. You can browse a folder of photos, play an album with synchronized lyrics, or watch a video in a compact window. Your local library works offline. Bilibili playback requires an internet connection.

## Getting started

1. Install the package for your platform. See [Building from source](#building-from-source) for the tools and commands to produce each package.
2. Launch MediaBuds to open the library. Use the sidebar to import individual files or a folder. On narrow screens, open the sidebar drawer to reach the same controls.
3. Search by name or filter by media type. Click an item once to preview it. Double-click it or open a file from the operating system to start in compact mode.
4. Use the upper-right switch to return to the main window. MediaBuds keeps your playback position or image view when you switch modes.

The layout adapts when you resize the window or rotate your device. The three icons at the top right open **Settings** (gear), **Language** (globe), and **Theme** (half-filled circle). Hover over an icon to see its name. Choose Simplified Chinese or English in **Settings → General**. In **Appearance**, preview 14 palettes, including the original Mint Dawn and Pine Night. Compact players keep neutral backgrounds and use theme colors for hover and selection. Both preferences are saved on the device.

### Installation and storage

| Platform | Package | What happens when you import a file |
| --- | --- | --- |
| Windows x64 | NSIS installer (.exe) | The library references the original file. |
| Android | Debug-signed APK | The library keeps a reference to the selected media. |
| HarmonyOS | HAP requiring signing for the target device | MediaBuds copies the file into private app storage. Allow room for the copy. |

On Windows and Android, removing a library entry leaves the original file in place. If you move a file or revoke access, import it again from an accessible location. On Windows, right-click a file in the file list or a playlist and choose **Show in File Explorer** to select the original in File Explorer, even if you renamed the entry in MediaBuds.

### Windows file associations

The installer defaults to the current user on first install. You can change the destination folder or install for all users, which may require administrator privileges.

On first launch, or when you open **Settings → Default apps**, MediaBuds reads the current Windows associations. Select the extensions you want to change and click **Apply changes**. Keep Windows Settings in the foreground while MediaBuds selects the app and checks the result. To remove an association, choose a replacement app in Windows. If a change remains pending, set it manually in Settings and check again.

## Video speed and portable settings

New installations start with **Sky Blue**. Existing color choices stay in place. The former system theme migrates to Sky Blue.

In **Settings → Video playback**, choose a default speed from 0.5× to 3×. Enable **Remember the last video speed** to carry player changes across local videos and restarts. With this option off, changing speed in the player affects only the current video. Audio and streaming use separate controls.

To move preferences to another installation, open **Settings → Backup & restore**. Choose a password (12–256 characters) or generate a key, save the credential separately, and export `MediaBuds-preferences.json`. On the destination device, choose the same method, enter the credential, import the file, and review the preview before restoring. Windows file associations require separate confirmation under **Default apps**.

The [backup format](docs/portable-config.md) covers language, theme, video preferences, and default app selections. Transfer playlists separately as described below. No media, library history, or sign-in information is bundled.

## Organizing a library

- **Individual files** go into the default playlist. Use Favorites to keep frequently played items together.
- **Folders** become separate playlists. MediaBuds scans subfolders recursively, lists files at the root first, and preserves nested and empty folders.
- **Custom playlists** can be created, saved, and deleted in the sidebar. Right-click or long-press an entry to change its display name, export it, or remove it. Playlists persist locally across restarts.

To reuse a playlist, export it as a `.mbplaylist` file. On the destination device, import the media first, then import the playlist. MediaBuds matches entries against accessible files in the library. Keep the original media when transferring a playlist.

## Playback and viewing

### Video

Compact mode fills the window while preserving the video aspect ratio. If the window and video have different proportions, the edges may be cropped. Switch to the main window to see the entire frame. The filename and controls fade after two seconds, even when paused. Move the pointer or tap the video to bring them back.

On Windows, drag the video to move the compact window. A single click toggles playback and a double-click toggles full screen. Scroll to change the volume by ten percentage points per step. Hold Ctrl while scrolling to zoom around the pointer.

#### Local video shortcuts

| Key | Action |
| --- | --- |
| Space | Play or pause |
| ← / → | Seek backward or forward five seconds. Hold to repeat. |
| ↑ / ↓ | Raise or lower volume by ten percentage points |
| Shift + ← / → | Play the previous or next item |
| F or Enter | Toggle full screen |
| Esc | Leave full screen |
| <kbd>&lt;</kbd> / <kbd>&gt;</kbd> | Decrease or increase playback speed |
| 0 / 1 / 2 | Set speed to 0.5×, 1×, or 2× respectively |
| M | Toggle mute |
| E | Add to Favorites |
| R | Reset volume, speed, zoom, and window size while keeping the current position |
| H | Show or dismiss shortcut help in the Windows compact player |

### Music and lyrics

The audio view shows the current track, playback state, queue, and upcoming track. Playback stops at the end of the queue. In the Windows compact player, open **Queue · Lyrics** to see the queue and synchronized lyrics. Put a UTF-8 LRC file beside the song with the same base name, for example `song.mp3` and `song.lrc`.

### Saving audio or video at a different speed

Select a speed from 0.5× to 3×. On devices that support capture and encoding, choose **Save at speed** to save the entire track as WEBA or the entire video as WebM. Export time depends on the recording length and selected speed.

### Photos and slideshows

Choose fit-to-window or original size, zoom with the wheel or a pinch, and drag to pan. You can rotate images, enter full screen, browse adjacent images, or start a slideshow with a 3, 5, 8, or 12 second interval. In the Windows compact viewer, drag the title bar to move the window. Choose fit-to-window to recenter the image.

### Bilibili

Open **Streaming**, choose Bilibili, and paste a video or series URL, a BV or AV identifier, or a share link. On HarmonyOS below API 23, use the full playback page URL. Select a part, collection item, or episode when Bilibili provides one.

Windows users can sign in through the official Bilibili page inside MediaBuds. The app keeps a separate login session. Saving the current episode requires both download permission and a complete MP4 file from Bilibili.

## Formats and compatibility

| Media | Recognized formats |
| --- | --- |
| Audio | MP3, M4A, AAC, WAV, FLAC, OGG, Opus, WMA, AIFF |
| Video | MP4, M4V, MOV, WebM, MKV, AVI, WMV, FLV, MPEG, MPG, 3GP |
| Images | JPEG, JPG, PNG, GIF, WebP, BMP, AVIF |

A file can appear in the library even if its codec is unavailable. Playback depends on Electron, Android WebView, or HarmonyOS ArkWeb. H.264/AAC MP4 has been tested on Windows, and WAV and MP4 have been tested on the Android emulator. AVI, WMV, and FLV playback varies across platforms. Older devices may lack AVIF support.

MediaBuds reads byte ranges so you can seek in large files. Windows supports open-ended ranges and Android streams data on demand. HarmonyOS uses 2 MB chunks for audio and video. Large files and directory imports still need testing on physical HarmonyOS devices.

See the Chinese research notes on [media formats](docs/format-support.md) and [image viewing](docs/image-viewer-research.md). The audio and image interfaces draw on [Amberol](https://apps.gnome.org/Amberol/) and [Loupe](https://apps.gnome.org/Loupe/).

## Building from source

Use Node.js 22 or later and npm. Run the following commands in PowerShell from the repository root. The desktop development app runs through Electron.

```powershell
npm install
npm run sync:ui
npm test
npm start
```

The test command runs the core and Electron tests and checks that the platform copies of the shared UI are current. Run `npm run smoke` for the Electron smoke tests.

| Target | Additional tools | Build command | Output directory |
| --- | --- | --- | --- |
| Windows x64 | Windows with an Electron build environment | `npm run dist:win` | `release/Windows/` |
| Android | Android SDK and JDK 17 or later | `npm run build:android` | `release/Android/` |
| HarmonyOS | DevEco Studio, its SDK, and Java on the PATH | `npm run build:harmony` | `release/HarmonyOS/` |

Set `JAVA_HOME`, `ANDROID_HOME`, `DEVECO_HOME`, and `DEVECO_SDK_HOME` as needed for your installation. If HarmonyOS packaging fails with `spawn java ENOENT`, add the JDK bin directory to your PATH and verify that `java -version` works in the same terminal. If a running Hvigor daemon still uses the old environment, retry the Hvigor command with `--no-daemon`. With all toolchains installed, run `npm run build:all` to test and build each platform in sequence. Sign the unsigned HarmonyOS HAP for your device before installing it.

### Source layout

- [Shared interface](packages/ui/src/) contains the HTML, CSS, and JavaScript used by all three platforms. Start with `app.js` for the library and routing. The three view modules (`video-view.js`, `audio-view.js`, and `image-view.js`) manage their respective viewers. Audio and video share `media-transport.js`.
- [Core](packages/core/) defines media types and byte-range handling.
- The [Windows](apps/electron/), [Android](apps/android/), and [HarmonyOS](apps/harmony/) shells handle native file selection, storage, and reading.

Edit the shared UI in `packages/ui/src/`, then run `npm run sync:ui` and `npm test`. To update the app icon, edit [the source PNG](assets/app_icon.png), run `python scripts/generate-app-icon.py`, and sync the UI again.
