package com.mediabuds.app;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.net.Uri;
import androidx.core.content.FileProvider;
import android.util.Base64;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.UUID;

final class MediaOutput {
    final String token = UUID.randomUUID().toString();
    final String name;
    final String mime;
    final File temporary;
    final Uri source;
    final boolean clipboard;
    final boolean picture;
    private final boolean video;
    int pendingId;
    private final FileOutputStream output;

    MediaOutput(File cache, String title, Uri source, String kind, double rate, String extension) throws IOException {
        video = "video".equals(kind);
        if (!("audio".equals(kind) && "weba".equals(extension) ||
                video && java.util.Arrays.asList("mp4", "mov", "mkv", "webm").contains(extension)) ||
                !java.util.Arrays.asList(.5, .75, 1.0, 1.25, 1.5, 1.75, 2.0, 3.0).contains(rate))
            throw new IllegalArgumentException("不支持所选的保存格式或播放速度");
        String base = title.replaceFirst("\\.[^.]*$", "").replaceAll("[\\\\/:*?\"<>|]", "_");
        name = base.substring(0, Math.min(120, base.length())) + " " + rate + "x." + extension;
        switch (extension) {
            case "mp4": mime = "video/mp4"; break;
            case "mov": mime = "video/quicktime"; break;
            case "mkv": mime = "video/x-matroska"; break;
            case "webm": mime = "video/webm"; break;
            default: mime = "audio/webm";
        }
        picture = clipboard = false;
        this.source = source;
        temporary = new File(cache, "speed-" + token + ".partial");
        output = new FileOutputStream(temporary);
    }

    MediaOutput(File cache, String title, Uri source, String action, String extension) throws IOException {
        video = false;
        picture = true;
        clipboard = "copy".equals(action);
        if (!(clipboard && "png".equals(extension) || "save".equals(action) &&
                java.util.Arrays.asList("png", "jpg", "webp", "bmp").contains(extension)))
            throw new IllegalArgumentException("图片格式不匹配");
        this.source = source;
        String base = title.replaceFirst("\\.[^.]*$", "").replaceAll("[\\\\/:*?\"<>|]", "_");
        name = base.substring(0, Math.min(120, base.length())) + " - MediaBuds." + extension;
        mime = "jpg".equals(extension) ? "image/jpeg" : "image/" + extension;
        temporary = new File(cache, "image-" + token + ".partial");
        output = new FileOutputStream(temporary);
    }

    static void expirePictures(File cache) {
        File[] files = new File(cache, "shared-pictures").listFiles();
        if (files == null) return;
        java.util.Arrays.sort(files, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
        long cutoff = System.currentTimeMillis() - 86400000L;
        long total = 0;
        for (File file : files) {
            if (!file.isFile() || !file.getName().endsWith(".png")) continue;
            total += file.length();
            if (file.lastModified() < cutoff || total > 64L * 1024 * 1024) file.delete();
        }
    }

    void copyPicture(Context context) throws IOException {
        File folder = new File(context.getCacheDir(), "shared-pictures");
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("无法复制图片");
        expirePictures(context.getCacheDir());
        File image = new File(folder, token + ".png");
        if (!temporary.renameTo(image)) throw new IOException("无法复制图片");
        Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".pictures", image);
        ClipboardManager manager = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
        manager.setPrimaryClip(ClipData.newUri(context.getContentResolver(), "MediaBuds", uri));
    }

    void append(String data, long position) throws IOException {
        if (pendingId != 0 || data.length() > 350000) throw new IllegalArgumentException("导出数据无效");
        byte[] bytes = Base64.decode(data, Base64.NO_WRAP);
        if (picture && temporary.length() + bytes.length > 64L * 1024 * 1024)
            throw new IllegalArgumentException("图片内容无效或超过 64 MB");
        if (position != -1) {
            if (!video || position < 0 || position > temporary.length() + 16 * 1024 * 1024)
                throw new IllegalArgumentException("导出数据无效");
            output.getChannel().position(position);
        }
        output.write(bytes);
    }

    void close() throws IOException { output.close(); }

    void discard() {
        try { output.close(); } catch (IOException ignored) { }
        temporary.delete();
    }
}
