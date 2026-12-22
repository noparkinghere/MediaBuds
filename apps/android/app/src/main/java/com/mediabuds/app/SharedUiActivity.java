package com.mediabuds.app;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.provider.DocumentsContract;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.io.FilterInputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Collections;
import java.util.Locale;
import java.util.UUID;

public final class SharedUiActivity extends Activity {
    private static final int PICK_MEDIA = 41;
    private static final int PICK_FOLDER = 42;
    private static final int EXPORT_PLAYLIST = 43;
    private static final int IMPORT_PLAYLIST = 44;
    private static final int EXPORT_OUTPUT = 45;
    private WebView webView;
    private boolean onlinePlayback;
    private FrameLayout content;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private JSONArray items;
    private JSONArray playlists;
    private int pendingImportId;
    private boolean pendingConfig;
    private boolean pendingLyrics;
    private int pendingPlaylistId;
    private String pendingPlaylistPayload;
    private Uri pendingExternalUri;
    private MediaOutput mediaOutput;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        MediaOutput.expirePictures(getCacheDir());
        try { items = new JSONArray(getPreferences(MODE_PRIVATE).getString("library", "[]")); }
        catch (Exception ignored) { items = new JSONArray(); }
        try { playlists = new JSONArray(getPreferences(MODE_PRIVATE).getString("playlists", "[]")); }
        catch (Exception ignored) { playlists = new JSONArray(); }
        acceptExternalIntent(getIntent());
        webView = new WebView(this);
        onlinePlayback = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public Bitmap getDefaultVideoPoster() {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
            }

            @Override public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullscreenView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                fullscreenView = view;
                fullscreenCallback = callback;
                content.addView(view, fullSize());
                webView.setVisibility(View.INVISIBLE);
                setFullscreenBars(true);
            }

            @Override public void onHideCustomView() {
                if (fullscreenView == null) return;
                content.removeView(fullscreenView);
                fullscreenView = null;
                fullscreenCallback = null;
                webView.setVisibility(View.VISIBLE);
                setFullscreenBars(false);
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (request.isForMainFrame()) return !"file:///android_asset/ui/index.html".equals(url.toString());
                return !onlinePlayback || !"https".equals(url.getScheme());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!"https".equals(url.getScheme()) || !"mediabuds.local".equals(url.getHost())) {
                    if (onlinePlayback || url.toString().startsWith("file:///android_asset/ui/")) return null;
                    return new WebResourceResponse("text/plain", "UTF-8", new ByteArrayInputStream(new byte[0]));
                }
                String range = null;
                for (java.util.Map.Entry<String, String> header : request.getRequestHeaders().entrySet()) {
                    if ("range".equalsIgnoreCase(header.getKey())) { range = header.getValue(); break; }
                }
                return serveMedia(url, range);
            }
        });
        Bridge bridge = new Bridge();
        if (onlinePlayback) {
            WebViewCompat.addWebMessageListener(webView, "MediaBudsNative", Collections.singleton("file://"),
                    (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                        if (isMainFrame && "file:///android_asset/ui/index.html".equals(view.getUrl()))
                            bridge.invoke(message.getData());
                    });
        } else webView.addJavascriptInterface(bridge, "MediaBudsNative");
        content = new FrameLayout(this);
        content.setBackgroundColor(0xff101318);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            content.setOnApplyWindowInsetsListener((view, insets) -> {
                int types = WindowInsets.Type.displayCutout();
                if (fullscreenView == null) types |= WindowInsets.Type.systemBars() | WindowInsets.Type.ime();
                android.graphics.Insets safeArea = insets.getInsets(types);
                view.setPadding(safeArea.left, safeArea.top, safeArea.right, safeArea.bottom);
                return insets;
            });
        }
        content.addView(webView, fullSize());
        setContentView(content);
        webView.loadUrl("file:///android_asset/ui/index.html");
    }

    private static FrameLayout.LayoutParams fullSize() {
        return new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
    }

    private void setFullscreenBars(boolean fullscreen) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = content.getWindowInsetsController();
            if (controller != null) {
                if (fullscreen) {
                    controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    controller.hide(WindowInsets.Type.systemBars());
                } else controller.show(WindowInsets.Type.systemBars());
            }
            content.requestApplyInsets();
        } else if (fullscreen) getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
    }

    private void acceptExternalIntent(Intent intent) {
        if (intent != null && Intent.ACTION_VIEW.equals(intent.getAction())) pendingExternalUri = intent.getData();
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        acceptExternalIntent(intent);
        if (webView != null) webView.evaluateJavascript("window.dispatchEvent(new Event('mediabuds-external-open'))", null);
    }

    private JSONObject find(String id) {
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item != null && id.equals(item.optString("id"))) return item;
        }
        return null;
    }
    private void save() { getPreferences(MODE_PRIVATE).edit().putString("library", items.toString()).apply(); }
    private void reply(int id, Object result, Exception error) {
        String value = result == null ? "null" : result instanceof String ? JSONObject.quote((String) result) : result.toString();
        String failure = error == null ? "null" : JSONObject.quote(error.getMessage() == null ? error.toString() : error.getMessage());
        webView.evaluateJavascript("window.__mediaBudsResolve(" + id + "," + value + "," + failure + ")", null);
    }
    private final class Bridge {
        @JavascriptInterface public void invoke(String message) {
            runOnUiThread(() -> {
                int id = 0;
                try {
                    JSONObject request = new JSONObject(message);
                    id = request.getInt("id");
                    JSONArray args = request.getJSONArray("args");
                    switch (request.getString("method")) {
                        case "onlinePlaybackAvailable": reply(id, onlinePlayback, null); break;
                        case "resolveBilibiliShortLink": {
                            String code = args.getString(0);
                            if (!onlinePlayback || !code.matches("[A-Za-z0-9]{1,40}"))
                                throw new IllegalArgumentException("B 站短链接无效");
                            resolveBilibiliShortLink(id, code);
                            break;
                        }
                        case "bilibiliDetails": {
                            if (!onlinePlayback) throw new IllegalStateException("当前 WebView 不支持在线播放");
                            readBilibiliDetails(id, args.getString(0));
                            break;
                        }
                        case "list": {
                            JSONArray publicItems = new JSONArray();
                            for (int i = 0; i < items.length(); i++) publicItems.put(publicItem(items.getJSONObject(i)));
                            reply(id, publicItems, null);
                            break;
                        }
                        case "takePendingOpen": {
                            JSONArray added = new JSONArray();
                            Uri uri = pendingExternalUri;
                            pendingExternalUri = null;
                            if (uri != null) { addUri(uri, added); if (added.length() > 0) save(); }
                            reply(id, added, null);
                            break;
                        }
                        case "importFiles": {
                            pendingImportId = id;
                            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                            intent.addCategory(Intent.CATEGORY_OPENABLE);
                            intent.setType("*/*");
                            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"audio/*", "video/*", "image/*", "application/ogg", "application/x-matroska"});
                            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                            startActivityForResult(intent, PICK_MEDIA);
                            break;
                        }
                        case "importFolder": {
                            pendingImportId = id;
                            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                            startActivityForResult(intent, PICK_FOLDER);
                            break;
                        }
                        case "getPlaylists": reply(id, playlists, null); break;
                        case "savePlaylists": {
                            JSONArray incoming = args.getJSONArray(0);
                            if (incoming.length() > 200) throw new IllegalArgumentException("播放列表过多");
                            JSONArray clean = new JSONArray();
                            for (int n = 0; n < incoming.length(); n++) {
                                JSONObject list = incoming.getJSONObject(n);
                                JSONArray ids = list.optJSONArray("mediaIds");
                                JSONArray valid = new JSONArray();
                                JSONObject incomingPaths = list.optJSONObject("paths");
                                JSONObject incomingNames = list.optJSONObject("names");
                                JSONObject paths = new JSONObject();
                                JSONObject names = new JSONObject();
                                if (ids != null) for (int m = 0; m < ids.length(); m++) {
                                    String mediaId = ids.optString(m);
                                    if (find(mediaId) != null) {
                                        valid.put(mediaId);
                                        if (incomingPaths != null) paths.put(mediaId, incomingPaths.optString(mediaId, "").substring(0,
                                                Math.min(1000, incomingPaths.optString(mediaId, "").length())));
                                        if (incomingNames != null && incomingNames.has(mediaId)) {
                                            String displayName = incomingNames.optString(mediaId, "");
                                            names.put(mediaId, displayName.substring(0, Math.min(240, displayName.length())));
                                        }
                                    }
                                }
                                JSONArray folders = new JSONArray();
                                JSONArray requestedFolders = list.optJSONArray("folders");
                                if (requestedFolders != null) for (int m = 0; m < requestedFolders.length(); m++) {
                                    String folder = requestedFolders.optString(m, "");
                                    if (!folder.isEmpty()) folders.put(folder.substring(0, Math.min(1000, folder.length())));
                                }
                                clean.put(new JSONObject().put("id", list.getString("id")).put("name", list.getString("name"))
                                        .put("mediaIds", valid).put("paths", paths).put("names", names).put("folders", folders)
                                        .put("treeVersion", list.optInt("treeVersion", 1)));
                            }
                            playlists = clean;
                            getPreferences(MODE_PRIVATE).edit().putString("playlists", playlists.toString()).apply();
                            reply(id, playlists, null); break;
                        }
                        case "remove": {
                            String key = args.getString(0);
                            JSONArray kept = new JSONArray();
                            boolean removed = false;
                            for (int i = 0; i < items.length(); i++) {
                                JSONObject item = items.getJSONObject(i);
                                if (key.equals(item.optString("id"))) removed = true; else kept.put(item);
                            }
                            items = kept; save(); cleanPlaylists(); reply(id, removed, null); break;
                        }
                        case "mediaUrl": {
                            String key = args.getString(0);
                            if (find(key) == null) throw new IllegalArgumentException("文件不存在");
                            reply(id, "https://mediabuds.local/media/" + key, null);
                            break;
                        }
                        case "copyText": {
                            String text = args.getString(0);
                            if (text.isEmpty() || text.length() > 1024 * 1024)
                                throw new IllegalArgumentException("文本为空或过长");
                            android.content.ClipboardManager manager =
                                    (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                            manager.setPrimaryClip(android.content.ClipData.newPlainText("MediaBuds", text));
                            reply(id, true, null);
                            break;
                        }
                        case "beginPicture":
                        case "beginSpeedExport": {
                            if (mediaOutput != null) throw new IllegalStateException("正在保存媒体文件");
                            JSONObject item = find(args.getString(0));
                            if (item == null) throw new IllegalArgumentException("文件不存在");
                            if ("beginPicture".equals(request.getString("method")))
                                mediaOutput = new MediaOutput(getCacheDir(), item.getString("name"), Uri.parse(item.getString("uri")),
                                        args.getString(1), args.getString(2));
                            else mediaOutput = new MediaOutput(getCacheDir(), item.getString("name"), Uri.parse(item.getString("uri")),
                                    item.getString("kind"), args.getDouble(1), args.getString(2));
                            reply(id, mediaOutput.token, null);
                            break;
                        }
                        case "appendOutput": {
                            if (mediaOutput == null || !mediaOutput.token.equals(args.optString(0)))
                                throw new IllegalArgumentException("导出数据无效");
                            mediaOutput.append(args.getString(1), args.optLong(2, -1));
                            reply(id, true, null);
                            break;
                        }
                        case "finishOutput": {
                            if (mediaOutput == null || !mediaOutput.token.equals(args.optString(0))) {
                                reply(id, false, null);
                                break;
                            }
                            if (!args.getBoolean(1)) {
                                mediaOutput.discard();
                                mediaOutput = null;
                                reply(id, false, null);
                                break;
                            }
                            if (mediaOutput.pendingId != 0) throw new IllegalStateException("正在保存媒体文件");
                            mediaOutput.close();
                            if (mediaOutput.clipboard) {
                                try {
                                    mediaOutput.copyPicture(SharedUiActivity.this);
                                    reply(id, true, null);
                                } finally { mediaOutput.discard(); mediaOutput = null; }
                                break;
                            }
                            mediaOutput.pendingId = id;
                            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                            intent.addCategory(Intent.CATEGORY_OPENABLE);
                            intent.setType(mediaOutput.mime);
                            intent.putExtra(Intent.EXTRA_TITLE, mediaOutput.name);
                            startActivityForResult(intent, EXPORT_OUTPUT);
                            break;
                        }
                        case "exportConfig":
                        case "exportPlaylistFile": {
                            boolean config = "exportConfig".equals(request.getString("method"));
                            JSONObject value = args.getJSONObject(0);
                            if (config) {
                                if (!"mediabuds.encrypted-preferences".equals(value.optString("format")) || value.toString().length() > 98304) throw new IllegalArgumentException("Invalid backup");
                            } else if (!"MediaBudsPlaylist".equals(value.optString("format")) || value.optInt("version") != 1 || value.toString().length() > 4 * 1024 * 1024) throw new IllegalArgumentException("播放列表数据无效");
                            pendingPlaylistId = id;
                            pendingPlaylistPayload = value.toString();
                            String name = value.optString("name", "播放列表").replaceAll("[\\\\/:*?\"<>|]", "_");
                            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                            intent.addCategory(Intent.CATEGORY_OPENABLE);
                            intent.setType("application/json");
                            intent.putExtra(Intent.EXTRA_TITLE, config ? "MediaBuds-preferences.json" : name + ".mbplaylist");
                            startActivityForResult(intent, EXPORT_PLAYLIST);
                            break;
                        }
                        case "importLyrics":
                        case "importConfig":
                        case "importPlaylistFile": {
                            pendingLyrics = "importLyrics".equals(request.getString("method"));
                            pendingConfig = "importConfig".equals(request.getString("method"));
                            pendingPlaylistId = id;
                            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                            intent.addCategory(Intent.CATEGORY_OPENABLE);
                            intent.setType("*/*");
                            startActivityForResult(intent, IMPORT_PLAYLIST);
                            break;
                        }
                        default: throw new IllegalArgumentException("未知接口");
                    }
                } catch (Exception error) { reply(id, null, error); }
            });
        }
    }

    private void readBilibiliDetails(int id, String video) {
        String endpoint;
        if (video.matches("BV[0-9A-Za-z]{10}")) endpoint = "/x/web-interface/view?bvid=" + video;
        else if (video.matches("av[1-9][0-9]{0,15}")) endpoint = "/x/web-interface/view?aid=" + video.substring(2);
        else if (video.matches("ep[1-9][0-9]{0,15}")) endpoint = "/pgc/view/web/season?ep_id=" + video.substring(2);
        else if (video.matches("ss[1-9][0-9]{0,15}")) endpoint = "/pgc/view/web/season?season_id=" + video.substring(2);
        else { reply(id, null, new IllegalArgumentException("B 站视频标识无效")); return; }
        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL("https://api.bilibili.com" + endpoint).openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(5000);
                connection.setReadTimeout(5000);
                connection.setRequestProperty("Referer", "https://www.bilibili.com/");
                if (connection.getResponseCode() != 200) throw new java.io.IOException("B 站未返回分集信息");
                try (InputStream input = connection.getInputStream(); java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream()) {
                    byte[] buffer = new byte[8192];
                    for (int length; (length = input.read(buffer)) != -1;) {
                        if (output.size() + length > 4 * 1024 * 1024) throw new java.io.IOException("B 站分集数据过大");
                        output.write(buffer, 0, length);
                    }
                    JSONObject result = new JSONObject(output.toString("UTF-8"));
                    runOnUiThread(() -> reply(id, result, null));
                }
            } catch (Exception error) { runOnUiThread(() -> reply(id, null, error)); }
            finally { if (connection != null) connection.disconnect(); }
        }, "MediaBuds-Bilibili").start();
    }

    private void resolveBilibiliShortLink(int id, String code) {
        new Thread(() -> {
            HttpURLConnection connection = null;
            String address = null;
            try {
                URL shortUrl = new URL("https://b23.tv/" + code);
                connection = (HttpURLConnection) shortUrl.openConnection();
                connection.setRequestMethod("HEAD");
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(5000);
                connection.setReadTimeout(5000);
                int status = connection.getResponseCode();
                String location = connection.getHeaderField("Location");
                if (status >= 300 && status < 400 && location != null && !location.isEmpty())
                    address = new URL(shortUrl, location).toString();
            } catch (java.io.IOException ignored) {
                // The user can retry with the full video link.
            } finally {
                if (connection != null) connection.disconnect();
            }
            String result = address;
            runOnUiThread(() -> {
                if (!isDestroyed()) reply(id, result, result == null
                        ? new java.io.IOException("无法解析 B 站短链接，请粘贴完整视频地址") : null);
            });
        }, "MediaBuds-short-link").start();
    }
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == EXPORT_OUTPUT) {
            saveMediaOutput(resultCode == RESULT_OK && data != null ? data.getData() : null);
            return;
        }
        if (requestCode == EXPORT_PLAYLIST || requestCode == IMPORT_PLAYLIST) {
            try {
                if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                    reply(pendingPlaylistId, requestCode == EXPORT_PLAYLIST ? false : null, null);
                } else if (requestCode == EXPORT_PLAYLIST) {
                    try (java.io.OutputStream output = getContentResolver().openOutputStream(data.getData(), "w")) {
                        if (output == null) throw new IllegalStateException("无法写入播放列表文件");
                        output.write(pendingPlaylistPayload.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                    }
                    reply(pendingPlaylistId, true, null);
                } else {
                    try (InputStream input = getContentResolver().openInputStream(data.getData())) {
                        if (input == null) throw new IllegalStateException("无法读取播放列表文件");
                        java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
                        byte[] chunk = new byte[8192];
                        int count;
                        while ((count = input.read(chunk)) >= 0) {
                            if (pendingLyrics && output.size() + count > 1024 * 1024) throw new IllegalArgumentException("歌词文件不能超过 1 MB");
                            if (output.size() + count > (pendingConfig ? 98304 : 4 * 1024 * 1024)) throw new IllegalArgumentException("播放列表文件过大");
                            output.write(chunk, 0, count);
                        }
                        reply(pendingPlaylistId, pendingLyrics ? output.toString("UTF-8") : new JSONObject(output.toString("UTF-8")), null);
                    }
                }
            } catch (Exception error) { reply(pendingPlaylistId, null, error); }
            finally { pendingPlaylistPayload = null; }
            return;
        }
        if (requestCode != PICK_MEDIA && requestCode != PICK_FOLDER) return;
        JSONArray added = new JSONArray();
        JSONArray folders = new JSONArray();
        try {
            if (resultCode == RESULT_OK && data != null) {
                if (requestCode == PICK_FOLDER && data.getData() != null) {
                    Uri tree = data.getData();
                    getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    String rootId = DocumentsContract.getTreeDocumentId(tree);
                    collectFolder(tree, rootId, "", added, folders);
                } else if (data.getClipData() != null) {
                    for (int i = 0; i < data.getClipData().getItemCount(); i++) addUri(data.getClipData().getItemAt(i).getUri(), added);
                } else if (data.getData() != null) addUri(data.getData(), added);
            }
            if (added.length() > 0) save();
            reply(pendingImportId, requestCode == PICK_FOLDER
                    ? new JSONObject().put("items", added).put("folders", folders)
                        .put("selected", resultCode == RESULT_OK && data != null && data.getData() != null) : added, null);
        } catch (Exception error) { reply(pendingImportId, null, error); }
    }
    private void saveMediaOutput(Uri destination) {
        MediaOutput current = mediaOutput;
        if (current == null) return;
        if (destination == null || current.source.equals(destination)) {
            current.discard();
            mediaOutput = null;
            reply(current.pendingId, false, destination == null ? null : new IllegalArgumentException("请选择其他文件名，保留当前原文件"));
            return;
        }
        new Thread(() -> {
            Exception failure = null;
            try (InputStream input = new java.io.FileInputStream(current.temporary);
                 java.io.OutputStream output = getContentResolver().openOutputStream(destination, "wt")) {
                if (output == null) throw new java.io.IOException(current.picture ? "无法保存图片" : "无法写入媒体文件");
                byte[] chunk = new byte[65536];
                for (int length; (length = input.read(chunk)) != -1;) output.write(chunk, 0, length);
            } catch (Exception error) { failure = error; }
            finally { current.discard(); }
            Exception result = failure;
            runOnUiThread(() -> {
                if (mediaOutput != current) return;
                mediaOutput = null;
                reply(current.pendingId, result == null, result);
            });
        }, "MediaBuds-MediaExport").start();
    }

    private void cleanPlaylists() throws Exception {
        JSONArray clean = new JSONArray();
        for (int i = 0; i < playlists.length(); i++) {
            JSONObject list = playlists.getJSONObject(i);
            JSONArray ids = list.optJSONArray("mediaIds");
            JSONArray valid = new JSONArray();
            JSONObject oldPaths = list.optJSONObject("paths");
            JSONObject oldNames = list.optJSONObject("names");
            JSONObject paths = new JSONObject();
            JSONObject names = new JSONObject();
            if (ids != null) for (int j = 0; j < ids.length(); j++) if (find(ids.optString(j)) != null) {
                String mediaId = ids.optString(j);
                valid.put(mediaId);
                if (oldPaths != null && oldPaths.has(mediaId)) paths.put(mediaId, oldPaths.optString(mediaId, ""));
                if (oldNames != null && oldNames.has(mediaId)) names.put(mediaId, oldNames.optString(mediaId, ""));
            }
            list.put("mediaIds", valid);
            list.put("paths", paths);
            list.put("names", names);
            clean.put(list);
        }
        playlists = clean;
        getPreferences(MODE_PRIVATE).edit().putString("playlists", playlists.toString()).apply();
    }
    private void collectFolder(Uri tree, String documentId, String folderPath, JSONArray added, JSONArray folders) throws Exception {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, documentId);
        try (Cursor cursor = getContentResolver().query(children,
                new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_MIME_TYPE,
                        DocumentsContract.Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            if (cursor == null) return;
            while (cursor.moveToNext()) {
                String childId = cursor.getString(0);
                String mime = cursor.getString(1);
                String childName = cursor.getString(2);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    String childPath = folderPath.isEmpty() ? childName : folderPath + "/" + childName;
                    folders.put(childPath);
                    collectFolder(tree, childId, childPath, added, folders);
                }
                else addUri(DocumentsContract.buildDocumentUriUsingTree(tree, childId), added, folderPath);
            }
        }
    }
    private void addUri(Uri uri, JSONArray added) throws Exception { addUri(uri, added, ""); }
    private void addUri(Uri uri, JSONArray added, String folderPath) throws Exception {
        String name = uri.getLastPathSegment();
        long size = 0;
        try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int nameColumn = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int sizeColumn = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (nameColumn >= 0) name = cursor.getString(nameColumn);
                if (sizeColumn >= 0 && !cursor.isNull(sizeColumn)) size = cursor.getLong(sizeColumn);
            }
        }
        String mime = getContentResolver().getType(uri);
        String kind = mediaKind(name, mime);
        if (kind == null) return;
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            if (uri.toString().equals(item.optString("uri"))) {
                JSONObject publicExisting = publicItem(item);
                publicExisting.put("folderPath", folderPath);
                added.put(publicExisting); return;
            }
        }
        try { getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); }
        catch (SecurityException ignored) { }
        JSONObject item = new JSONObject().put("id", UUID.randomUUID().toString()).put("name", name)
                .put("kind", kind).put("size", size).put("addedAt", System.currentTimeMillis()).put("uri", uri.toString())
                .put("folderPath", folderPath);
        items.put(item);
        added.put(publicItem(item));
    }
    private JSONObject publicItem(JSONObject item) throws Exception {
        return new JSONObject().put("id", item.getString("id")).put("name", item.getString("name"))
                .put("kind", item.getString("kind")).put("size", item.optLong("size"))
                .put("addedAt", item.optLong("addedAt")).put("folderPath", item.optString("folderPath", ""));
    }
    private String mediaKind(String name, String mime) {
        String lower = name == null ? "" : name.toLowerCase(Locale.ROOT);
        if (lower.matches(".*\\.(mp3|m4a|aac|wav|flac|ogg|opus|wma|aiff|weba)$") || (mime != null && mime.startsWith("audio/"))) return "audio";
        if (lower.matches(".*\\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|mpeg|mpg|3gp)$") || (mime != null && mime.startsWith("video/"))) return "video";
        if (lower.matches(".*\\.(jpg|jpeg|png|gif|webp|bmp|avif)$") || (mime != null && mime.matches("image/(jpeg|png|gif|webp|bmp|avif)"))) return "image";
        return null;
    }
    private WebResourceResponse serveMedia(Uri url, String rangeHeader) {
        try {
            if (!"media".equals(url.getPathSegments().get(0))) throw new IllegalArgumentException();
            JSONObject item = find(url.getLastPathSegment());
            if (item == null) throw new IllegalArgumentException();
            Uri source = Uri.parse(item.getString("uri"));
            long size = item.optLong("size", 0);
            if (size <= 0) {
                try (android.os.ParcelFileDescriptor descriptor = getContentResolver().openFileDescriptor(source, "r")) {
                    if (descriptor != null) size = descriptor.getStatSize();
                }
            }
            if (size <= 0) throw new IllegalArgumentException();
            long start = 0;
            long end = size - 1;
            boolean partial = false;
            String segment = url.getQueryParameter("segment");
            if (segment != null) rangeHeader = "bytes=" + segment;
            if (rangeHeader != null) {
                java.util.regex.Matcher matcher = java.util.regex.Pattern.compile("bytes=(\\d+)-(\\d*)").matcher(rangeHeader);
                if (!matcher.matches()) throw new IllegalArgumentException();
                start = Long.parseLong(matcher.group(1));
                if (!matcher.group(2).isEmpty()) end = Math.min(end, Long.parseLong(matcher.group(2)));
                if (start >= size || end < start) throw new IllegalArgumentException();
                if (segment != null && end - start >= 2 * 1024 * 1024) throw new IllegalArgumentException();
                partial = segment == null;
            }
            InputStream input = getContentResolver().openInputStream(source);
            if (input == null) throw new IllegalArgumentException();
            long skip = start;
            while (skip > 0) { long moved = input.skip(skip); if (moved <= 0) { if (input.read() < 0) break; moved = 1; } skip -= moved; }
            final long length = end - start + 1;
            InputStream bounded = new FilterInputStream(input) {
                long remaining = length;
                @Override public int read() throws java.io.IOException {
                    if (remaining <= 0) return -1;
                    int value = super.read();
                    if (value >= 0) remaining--;
                    return value;
                }
                @Override public int read(byte[] buffer, int offset, int count) throws java.io.IOException {
                    if (remaining <= 0) return -1;
                    int read = super.read(buffer, offset, (int) Math.min(count, remaining));
                    if (read > 0) remaining -= read;
                    return read;
                }
            };
            String name = item.getString("name").toLowerCase(Locale.ROOT);
            String mime = getContentResolver().getType(source);
            if (mime == null || mime.equals("application/octet-stream")) {
                String ext = name.substring(name.lastIndexOf('.') + 1);
                mime = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                if (mime == null) mime = "image".equals(item.getString("kind")) ? "image/jpeg" : "video".equals(item.getString("kind")) ? "video/mp4" : "audio/mpeg";
            }
            java.util.Map<String, String> headers = new java.util.HashMap<>();
            headers.put("Accept-Ranges", "bytes");
            headers.put("Content-Length", Long.toString(length));
            headers.put("Cache-Control", "no-store");
            headers.put("Access-Control-Allow-Origin", "null");
            if (partial) headers.put("Content-Range", "bytes " + start + "-" + end + "/" + size);
            return new WebResourceResponse(mime, null, partial ? 206 : 200, partial ? "Partial Content" : "OK", headers, bounded);
        } catch (Exception error) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
        }
    }
    @Override public void onConfigurationChanged(Configuration configuration) { super.onConfigurationChanged(configuration); }
    @Override public void onBackPressed() {
        if (fullscreenCallback != null) {
            fullscreenCallback.onCustomViewHidden();
            return;
        }
        webView.evaluateJavascript("""
                (() => {
                    const dialog = document.getElementById('dialog-backdrop');
                    if (dialog && !dialog.classList.contains('hidden')) {
                        document.getElementById('dialog-cancel').click();
                        return true;
                    }
                    const tools = document.querySelectorAll('dialog.media-tool[open]');
                    if (tools.length) {
                        tools[tools.length - 1].querySelector('.tool-close').click();
                        return true;
                    }
                    const services = document.getElementById('online-services');
                    if (services.open) { services.close(); return true; }
                    const exportDialog = document.getElementById('speed-export');
                    if (exportDialog.open) { document.getElementById('cancel-speed-export').click(); return true; }
                    if (document.body.classList.contains('media-focus')) {
                        document.getElementById(document.body.dataset.mediaKind === 'video' ? 'video-mode' : 'back-to-library').click();
                        return true;
                    }
                    if (document.body.classList.contains('library-open')) {
                        document.body.classList.remove('library-open');
                        return true;
                    }
                    return false;
                })()
                """, (handled) -> {
            if (!"true".equals(handled)) SharedUiActivity.super.onBackPressed();
        });
    }
    @Override protected void onDestroy() {
        if (mediaOutput != null) { mediaOutput.discard(); mediaOutput = null; }
        if (webView != null) webView.destroy();
        super.onDestroy();
    }
}
