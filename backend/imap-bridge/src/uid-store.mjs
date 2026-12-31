import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Persists stable IMAP UIDVALIDITY and strictly-increasing UID assignments
 * per folder so mail clients do not re-download mailboxes across restarts.
 */
export class UidStore {
  constructor(dataDir) {
    this.filePath = join(dataDir, "uid-map.json");
    mkdirSync(dataDir, { recursive: true });
    this.state = this.#load();
  }

  #load() {
    if (!existsSync(this.filePath)) {
      return { folders: {} };
    }
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8"));
      return parsed && typeof parsed === "object" && parsed.folders ? parsed : { folders: {} };
    } catch {
      return { folders: {} };
    }
  }

  #save() {
    writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), "utf8");
  }

  #ensureFolder(folderName) {
    if (!this.state.folders[folderName]) {
      this.state.folders[folderName] = {
        uidValidity: Math.floor(Date.now() / 1000),
        nextUid: 1,
        map: {}
      };
      this.#save();
    }
    return this.state.folders[folderName];
  }

  getUidValidity(folderName) {
    return this.#ensureFolder(folderName).uidValidity;
  }

  getNextUid(folderName) {
    return this.#ensureFolder(folderName).nextUid;
  }

  /**
   * Return the stable UID for messageId in folderName, allocating a new one if needed.
   */
  getOrAssignUid(folderName, messageId) {
    const folder = this.#ensureFolder(folderName);
    if (folder.map[messageId]) return folder.map[messageId];
    const uid = folder.nextUid++;
    folder.map[messageId] = uid;
    this.#save();
    return uid;
  }

  assignBatch(folderName, messageIds) {
    const folder = this.#ensureFolder(folderName);
    let changed = false;
    const result = new Map();
    for (const messageId of messageIds) {
      if (!folder.map[messageId]) {
        folder.map[messageId] = folder.nextUid++;
        changed = true;
      }
      result.set(messageId, folder.map[messageId]);
    }
    if (changed) this.#save();
    return result;
  }
}
