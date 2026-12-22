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
    int pendingId;
    private final FileOutputStream output;

    MediaOutput(File cache, String title, Uri source, String kind, double rate, String extension) throws IOException {
        if (!("audio".equals(kind) && "weba".equals(extension) || "video".equals(kind) && "webm".equals(extension)) ||
                !java.util.Arrays.asList(.5, .75, 1.0, 1.25, 1.5, 1.75, 2.0, 3.0).contains(rate))
            throw new IllegalArgumentException("无法保存此媒体的倍速文件");
        String base = title.replaceFirst("\\.[^.]*$", "").replaceAll("[\\\\/:*?\"<>|]", "_");
        name = base.substring(0, Math.min(120, base.length())) + " " + rate + "x." + extension;
        mime = "audio".equals(kind) ? "audio/webm" : "video/webm";
        picture = clipboard = false;
        this.source = source;
        temporary = new File(cache, "speed-" + token + ".partial");
        output = new FileOutputStream(temporary);
    }

    MediaOutput(File cache, String title, Uri source, String action, String extension) throws IOException {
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

    void append(String data) throws IOException {
        if (pendingId != 0 || data.length() > 350000) throw new IllegalArgumentException("导出数据无效");
        byte[] bytes = Base64.decode(data, Base64.NO_WRAP);
        if (picture && temporary.length() + bytes.length > 64L * 1024 * 1024)
            throw new IllegalArgumentException("图片内容无效或超过 64 MB");
        output.write(bytes);
    }

    void close() throws IOException { output.close(); }

    void discard() {
        try { output.close(); } catch (IOException ignored) { }
        temporary.delete();
    }
}
