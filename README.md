# MediaBuds

<img src="packages/ui/src/app-icon.png" alt="MediaBuds" width="76" height="76">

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

The Windows installer selects **Create a desktop shortcut** by default. Clear the checkbox after choosing the installation folder to skip it. The installer defaults to the current user on first install. You can change the destination folder or install for all users, which may require administrator privileges.

On first launch, or when you open **Settings → Default apps**, MediaBuds reads the current Windows associations. Select the extensions you want to change and click **Apply changes**. Keep Windows Settings in the foreground while MediaBuds selects the app and checks the result. To remove an association, choose a replacement app in Windows. If a change remains pending, set it manually in Settings and check again.

## Video speed and portable settings

New installations start with **Sky Blue**. Existing color choices stay in place. The former system theme migrates to Sky Blue.

In **Settings → Video playback**, choose a default speed from 0.5× to 3×. Enable **Remember the last video speed** to carry player changes across local videos and restarts. With this option off, changing speed in the player affects only the current video. Audio and streaming use separate controls.

To move preferences to another installation, open **Settings → Backup & restore**. Choose a password (12–256 characters) or generate a key, save the credential separately, and export `MediaBuds-preferences.json`. On the destination device, choose the same method, enter the credential, import the file, and review the preview before restoring. Windows file associations require separate confirmation under **Default apps**.

The [backup format](docs/portable-config.md) covers language, theme, video speed and multi-window preferences, music playback order, equalizer levels, and default app selections. Transfer playlists separately as described below. No media, library history, or sign-in information is bundled.

## Organizing a library

- **Individual files** go into the default playlist. Use Favorites to keep frequently played items together.
- **Folders** become separate playlists. MediaBuds scans subfolders recursively, lists files at the root first, and preserves nested and empty folders.
- **Custom playlists** can be created, saved, and deleted in the sidebar. Right-click or long-press an entry to change its display name, export it, or remove it. Playlists persist locally across restarts.

To reuse a playlist, export it as a `.mbplaylist` file. On the destination device, import the media first, then import the playlist. MediaBuds matches entries against accessible files in the library. Keep the original media when transferring a playlist.

## Playback and viewing

### Video

The player shows the entire video frame at its original aspect ratio. In full screen or after a manual resize, you may see space beside or above the picture. The filename and controls fade after two seconds in compact mode, even when paused. Move the pointer or tap the video to bring them back.

On Windows, opening a local video in compact mode sizes the window to the video and the current display. Oversized clips scale down to fit above the taskbar. The player accounts for display scaling and keeps very small clips large enough to use the controls. Switching between portrait and landscape clips fits the new frame. Returning to the main window restores its previous size and position.

On Windows, drag the video to move the compact window. A single click toggles playback and a double-click toggles full screen. Scroll to change the volume by ten percentage points per step. Hold Ctrl while scrolling to zoom around the pointer.

#### Open several videos on Windows

Open a second video from File Explorer while the first is playing. Each video plays in its own window, with independent playback position, volume, zoom and full-screen controls. You can also select several videos in **Import files**. In the library or a playlist, Ctrl+click a video or choose **Open in new window** from its context menu. Regular clicks still browse in place.

**Settings → Video playback → Open videos in separate windows** starts enabled. Switch it off to reuse the most recently active player for new videos. Existing windows stay open, and the setting is saved across restarts. Image windows remain independent. For a large batch, MediaBuds starts up to eight additional windows per request and queues overflow videos in the last window.

#### Local video shortcuts

| Key | Action |
| --- | --- |
| Space | Play or pause |
| ← / → | Seek backward or forward five seconds. Hold to repeat. |
| Alt + ← / → | Pause and step back or forward one frame per press. |
| ↑ / ↓ | Raise or lower volume by ten percentage points |
| Shift + ← / → | Play the previous or next item |
| F or Enter | Toggle full screen |
| Esc | Leave full screen |
| <kbd>&lt;</kbd> / <kbd>&gt;</kbd> | Decrease or increase playback speed |
| 0 / 1 / 2 | Set speed to 0.5×, 1×, or 2× respectively |
| M | Toggle mute |
| E | Add to Favorites |
| R | Reset volume, speed and zoom, and fit the window to the video without losing your place |
| H | Show or dismiss shortcut help in the Windows compact player |

For precise review, right-click or long-press the video and select **Previous frame** or **Next frame**. Press Space to resume. Copying or saving a still uses the displayed frame. Frame stepping depends on the local file's timestamps and the device's decoding support. Embedded online players use their own controls.

### Music and lyrics

Select a track to preview it. Double-click to play it in compact mode. In the main window, the player reads embedded artwork, title, artist, album, year, and available format details. Click the cover to enlarge, copy, or save it. Open **More music tools** for song details, lyrics, and precise time navigation.

| Task | How to do it |
| --- | --- |
| Change playback order | Choose **Play in order**, **Repeat all**, **Repeat one**, or **Shuffle**. Play in order stops after the final song. The Next button still wraps. Shuffle keeps a history so Previous can retrace your steps. |
| Pick what plays next | Right-click or long-press another song in the current queue and choose **Play next** or **Add to Up Next**. The plus button also appends a song. Move a song to the top, remove it, or clear the temporary queue without editing the playlist. |
| Find a track | In queues of seven or more songs, search by display name or filename. Use the target button to return to the current song. Large queues display 80 entries per page. Searching here leaves playback order alone. |
| Follow lyrics | On Windows, place a UTF-8 LRC file beside the song, for example `song.mp3` and `song.lrc`. Embedded lyrics are used when no sidecar is found. **Load lyrics** accepts LRC or plain text files up to 1 MB for the current song. Click a timed line to seek and use − or + to adjust synchronization by half a second. Click the offset to reset it. |
| Practice a passage | Click **A–B loop** to mark the start, then click again at least 0.3 seconds later to mark the end. Click the displayed interval to clear it. **Go to time** accepts seconds or a timestamp such as `1:02.5`. |
| Adjust sound | The five-band equalizer includes Flat, Bass boost, Vocals, Rock, Classical, and Night. Each band allows ±12 dB of gain. Changes apply to local music playback and leave source and exported audio unchanged. |
| Stop automatically | Select **Sleep timer** and choose the end of the song, a preset interval, or 1–1440 minutes. A timed pause follows track changes. Closing music cancels it. |

The compact player keeps its original transport. Open **Queue · Lyrics** to expand it. Right-click or long-press for additional actions. **Settings → Music playback** shares the same playback mode and equalizer as the player. Changes persist locally and travel with preference backups. Up Next, A–B marks, sleep timers, and lyric timing adjustments are temporary.

### Save a video or convert its format

1. Open a local video and choose a playback speed from **0.5× to 3×**. Leave it at **1×** to change the format at normal speed.
2. Click the **down arrow over a tray** next to the speed selector. Hovering over it shows **Save video**.
3. Select an output format. **MP4** is the default when supported. **MOV**, **MKV** and **WebM** are also available when the device can produce them. Check the speed and estimated length. For example, a 30-second clip at 1.5× becomes about 20 seconds long.
4. Choose **Save video** and pick a new file. Windows asks for the location first. On mobile, the system file picker opens after processing. You can cancel during conversion.

MediaBuds processes the entire local video from the beginning, regardless of the current playhead or window zoom. It keeps the original file, reuses compatible video frames and adjusts the main audio track to match the selected speed while preserving pitch. The conversion uses the primary video and audio tracks. Separate subtitle tracks and additional audio tracks are omitted. Available formats depend on the source and the device's codecs. If direct conversion is unavailable, supported devices can record MP4 or WebM at the selected playback speed. This takes about as long as playing the video at that speed and may capture fewer frames.

For music, choose **Save audio** to write the entire track at the selected speed as WEBA on devices that support audio capture and encoding.

### Photos and slideshows

Choose fit-to-window or original size, zoom with the wheel or a pinch, and drag to pan. You can rotate images, enter full screen, browse adjacent images, or start a slideshow with a 3, 5, 8, or 12 second interval. In the Windows compact viewer, drag the title bar to move the window. Choose fit-to-window to recenter the image.

On Windows, open another picture from File Explorer to keep the first one in its own window. Each window has its own zoom, rotation and editor. In the library or a playlist, use **Ctrl+click** or **Open in new window**. Ctrl+click also works on thumbnails. A single click or the arrow keys still browse in the current viewer. One batch can open up to eight additional windows. For a larger selection, the last window shows thumbnails of the remaining images. On Android and HarmonyOS, use the previous and next controls or thumbnails to revisit images opened together in the same viewer.

Right-click the image, long-press on a touchscreen, or open **More image tools** in the main window. The menu pauses slideshow advances while you work. The pencil button opens the editor.

- **Copy image** (Ctrl+C) puts image pixels on the clipboard at their native resolution. Rotation, flips, and transparency are preserved. Dragging and zooming only change the view. **Save as PNG** (Ctrl+S) saves the same pixels.
- **Annotate image** (Ctrl+E) offers a pen, highlighter, arrows, lines, rectangles, ellipses, text and sequential numbers. Click to place text, then type in the text box. Use **Select** to drag a mark or change its color, size or fill. The arrow keys move a selected mark one pixel, Shift+arrow moves it ten pixels and Delete removes it.
- **Crop & adjust** lets you drag a selection, resize it from the lower right, or enter coordinates in pixels. Choose an aspect ratio, adjust brightness, contrast, and saturation, then set an output width or height. The other dimension follows automatically. Undo and redo stay inside the editor.
- **Save as another format** (Ctrl+Shift+S) opens the Export tab. Choose PNG, JPEG, WebP or BMP, depending on device support. JPEG and BMP use a white background for transparent pixels. JPEG and WebP offer a quality slider.
- In the editor, Ctrl+Z undoes an edit and Ctrl+Y redoes it. Ctrl+S saves a copy with the crop, color changes and annotations. Closing the editor with unsaved edits lets you keep editing, discard changes or save a copy. Pixel exports are still images without source metadata. On Windows, **Original file → Save original as…** retains the original bytes, including animation and metadata. Pick a new filename.
- Choose **Browse thumbnails** for a paged overview. **Compare side by side** lets you pick two images, zoom and pan them together, and open the second image. Windows can also import images from the current directory into a new playlist on request.
- **Image details** shows dimensions, a sampled RGB histogram, file size, and available camera and exposure data. Right-click a specific pixel to copy its hexadecimal color. Change the background to a checkerboard, white, or black to inspect transparency.
- Windows also offers **Print image** and commands for copying the original file or path and opening its folder. Clipboard image support in receiving apps varies by platform.
- A bitmap export supports up to 40 million pixels, a maximum side of 16,384 pixels, and a 64 MB encoded file. Crop or reduce large images before exporting.

Right-click a local video or long-press its picture to copy or save the current frame, jump to a timestamp, or view video details. Snapshots use the video's decoded resolution. Streaming pages have their own controls.

See the [feature research and platform notes](docs/media-tools.md) for design references, the logo source, and test coverage.

### Bilibili

Open **Streaming**, choose Bilibili, and paste a video or series URL, a BV or AV identifier, or a share link. On HarmonyOS below API 23, use the full playback page URL. Select a part, collection item, or episode when Bilibili provides one.

Windows users can sign in through the official Bilibili page inside MediaBuds. The app keeps a separate login session. Saving the current episode requires both download permission and a complete MP4 file from Bilibili.

## Formats and compatibility

| Media | Recognized formats |
| --- | --- |
| Audio | MP3, M4A, AAC, WAV, FLAC, OGG, Opus, WMA, AIFF, WEBA |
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

Run `npm run test:all` before releasing. It runs the core and Electron tests and checks all three copies of the shared UI (`npm test`), verifies desktop interactions (`npm run smoke`), then checks system file opening, compact controls, timed lyrics, snapshots, cropping, and image comparisons (`npm run smoke:file-open`). Each run uses its own temporary directory under `.local-archive/` and removes it on exit.

| Target | Additional tools | Build command | Output directory |
| --- | --- | --- | --- |
| Windows x64 | Windows with an Electron build environment | `npm run dist:win` | `release/Windows/` |
| Android | Android SDK and JDK 17 or later | `npm run build:android` | `release/Android/` |
| HarmonyOS | DevEco Studio, its SDK, and Java on the PATH | `npm run build:harmony` | `release/HarmonyOS/` |

Set `JAVA_HOME`, `ANDROID_HOME`, `DEVECO_HOME`, and `DEVECO_SDK_HOME` as needed for your installation. If HarmonyOS packaging fails with `spawn java ENOENT`, add the JDK bin directory to your PATH and verify that `java -version` works in the same terminal. With all toolchains installed, run `npm run build:all` to run the full test suite and then build each platform in sequence. A failed test stops packaging. The mobile build scripts use `--no-daemon` to release build processes after each run. Sign the unsigned HarmonyOS HAP for your device before installing it.

### Source layout

- [Shared interface](packages/ui/src/) contains the HTML, CSS, and JavaScript used by all three platforms. Start with `app.js` for the library and routing. The three view modules (`video-view.js`, `audio-view.js`, and `image-view.js`) manage their respective viewers. Audio and video share `media-transport.js`.
- [Core](packages/core/) defines media types and byte-range handling.
- The [Windows](apps/electron/), [Android](apps/android/), and [HarmonyOS](apps/harmony/) shells handle native file selection, storage, and reading.

Edit the shared UI in `packages/ui/src/`, then run `npm run sync:ui` and `npm test`. To update the app icon, edit [the source PNG](assets/app_icon.png), run `python scripts/generate-app-icon.py`, and sync the UI again.
