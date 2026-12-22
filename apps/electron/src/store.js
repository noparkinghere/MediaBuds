const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { mediaKind, safeTitle } = require('@mediabuds/core');
const { replaceFileSync, retryRename } = require('./file-replace');

function discard(temporary) {
  try { fs.unlinkSync(temporary); } catch { /* Preserve the write error. */ }
}

function stageJson(file, value) {
  const temporary = file + '.' + crypto.randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, JSON.stringify(value), { encoding: 'utf8', flag: 'wx' });
    return temporary;
  } catch (error) {
    if (error.code !== 'EEXIST') discard(temporary);
    throw error;
  }
}

function writeJson(file, value) {
  const temporary = stageJson(file, value);
  try { replaceFileSync(temporary, file); }
  catch (error) { discard(temporary); throw error; }
}

class MediaStore {
  constructor(directory) {
    this.directory = directory;
    this.revision = 0;
    this.file = path.join(directory, 'library.json');
    this.playlistsFile = path.join(directory, 'playlists.json');
    fs.mkdirSync(directory, { recursive: true });
    this.items = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : [];
    if (!Array.isArray(this.items)) throw new Error('媒体库索引损坏');
  }
  list() { return this.items.map(({ id, name, kind, size, addedAt, folderPath }) => ({ id, name, kind, size, addedAt, folderPath: folderPath || '' })); }
  getPlaylists() {
    if (!fs.existsSync(this.playlistsFile)) return [];
    const value = JSON.parse(fs.readFileSync(this.playlistsFile, 'utf8'));
    return Array.isArray(value) ? value : [];
  }
  cleanPlaylists(value) {
    if (!Array.isArray(value) || value.length > 200) throw new Error('播放列表数据无效');
    const ids = new Set(this.items.map((item) => item.id));
    return value.map((list) => {
      const mediaIds = [...new Set((Array.isArray(list.mediaIds) ? list.mediaIds : []).filter((id) => ids.has(id)))];
      const paths = Object.fromEntries(mediaIds.map((id) => [id, String(list.paths?.[id] || '').slice(0, 1000)]));
      const names = Object.fromEntries(mediaIds.map((id) => [id, String(list.names?.[id] || '').slice(0, 240)]).filter(([, name]) => name));
      const folders = [...new Set((Array.isArray(list.folders) ? list.folders : []).filter((folder) => typeof folder === 'string').map((folder) => folder.slice(0, 1000)))];
      return { id: String(list.id).slice(0, 80), name: String(list.name).trim().slice(0, 60), mediaIds, paths, names, folders,
        treeVersion: list.treeVersion === 2 ? 2 : 1 };
    }).filter((list) => list.id && list.name);
  }
  async savePlaylistsAtRevision(value, revision) {
    if (revision !== this.revision) return null;
    const clean = this.cleanPlaylists(value);
    const temporary = stageJson(this.playlistsFile, clean);
    let committed = false;
    try {
      // Other windows can save while a locked file waits. Check and commit
      // in the same turn on every attempt, without regenerating the JSON.
      return await retryRename(() => {
        if (revision !== this.revision) return null;
        fs.renameSync(temporary, this.playlistsFile);
        committed = true;
        this.revision++;
        return clean;
      });
    } finally {
      if (!committed) discard(temporary);
    }
  }
  savePlaylists(value) {
    const clean = this.cleanPlaylists(value);
    writeJson(this.playlistsFile, clean);
    this.revision++;
    return clean;
  }
  save() {
    writeJson(this.file, this.items);
  }
  import(paths) {
    const added = [];
    for (const entry of paths) {
      const source = typeof entry === 'string' ? entry : entry.source;
      const folderPath = typeof entry === 'string' ? '' : String(entry.folderPath || '');
      let stat;
      try { stat = fs.statSync(source); } catch (_) { continue; }
      const kind = mediaKind(source);
      if (!kind || !stat.isFile()) continue;
      const existing = this.items.find((item) => item.source === source);
      if (existing) { added.push({ ...existing, folderPath }); continue; }
      const item = { id: crypto.randomUUID(), name: safeTitle(source), kind, size: stat.size, addedAt: new Date().toISOString(), source, folderPath };
      this.items.unshift(item);
      added.push(item);
    }
    if (added.length) this.save();
    return added.map(({ id, name, kind, size, addedAt, folderPath }) => ({ id, name, kind, size, addedAt, folderPath: folderPath || '' }));
  }
  importForPlayback(paths) {
    const added = this.import(paths);
    if (!added.length) return added;
    // Add Explorer requests to the latest playlist before returning to any
    // renderer. Two windows can receive consecutive requests as focus changes.
    const lists = this.getPlaylists();
    const list = lists.find(item => item.id === 'default');
    if (list) {
      const ids = new Set(list.mediaIds);
      for (const item of added) ids.add(item.id);
      if (ids.size !== list.mediaIds.length) {
        list.mediaIds = [...ids];
        this.savePlaylists(lists);
      }
    }
    return added;
  }
  remove(id) {
    const length = this.items.length;
    this.items = this.items.filter((item) => item.id !== id);
    if (length !== this.items.length) { this.save(); this.savePlaylists(this.getPlaylists()); }
    return length !== this.items.length;
  }
  pathFor(id) { return this.items.find((item) => item.id === id)?.source || null; }
}
module.exports = { MediaStore };
