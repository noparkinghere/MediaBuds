package com.mediabuds.app;

import android.net.Uri;
import android.util.Base64;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.UUID;

final class SpeedOutput {
    final String token = UUID.randomUUID().toString();
    final String name;
    final String mime;
    final File temporary;
    final Uri source;
    int pendingId;
    private final FileOutputStream output;

    SpeedOutput(File cache, String title, Uri source, String kind, double rate, String extension) throws IOException {
        if (!("audio".equals(kind) && "weba".equals(extension) || "video".equals(kind) && "webm".equals(extension)) ||
                !java.util.Arrays.asList(.5, .75, 1.0, 1.25, 1.5, 1.75, 2.0, 3.0).contains(rate))
            throw new IllegalArgumentException("无法保存此媒体的倍速文件");
        String base = title.replaceFirst("\\.[^.]*$", "").replaceAll("[\\\\/:*?\"<>|]", "_");
        name = base.substring(0, Math.min(120, base.length())) + " " + rate + "x." + extension;
        mime = "audio".equals(kind) ? "audio/webm" : "video/webm";
        this.source = source;
        temporary = new File(cache, "speed-" + token + ".partial");
        output = new FileOutputStream(temporary);
    }

    void append(String data) throws IOException {
        if (pendingId != 0 || data.length() > 350000) throw new IllegalArgumentException("导出数据无效");
        output.write(Base64.decode(data, Base64.NO_WRAP));
    }

    void close() throws IOException { output.close(); }

    void discard() {
        try { output.close(); } catch (IOException ignored) { }
        temporary.delete();
    }
}
