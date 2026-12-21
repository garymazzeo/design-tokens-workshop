/*
 * Shared by the naming builder and the values page: saving and picking up the
 * other page's changes, project files, the save status and the toast. Each
 * page's inline script defines what these call back to:
 *   onProjectSynced({ names, values })  another page's changes were taken in
 *   importProject(data)                 a project file was chosen
 */

/* ── Helpers ───────────────────────────────────────── */
const id = (i) => document.getElementById(i);
const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function plural(n, word) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/* ── Saving ────────────────────────────────────────── */
const projectStore = createProjectStore({
  model: { serializeProject, loadProject },
  storage: () => localStorage,
});
let persistEnabled = false;
let autoSaveTimer = null;

// Keeps this page and the others on the same project. Browsers only tell a
// page about saves while it is running, so it also looks when it comes back.
// beforeLeave saves what isn't saved yet when the page is hidden or closed.
function initProjectSync(beforeLeave) {
  const sync = () => {
    if (persistEnabled) projectSynced(projectStore.sync());
  };
  window.addEventListener("storage", sync);
  window.addEventListener("pageshow", (e) => e.persisted && sync());
  window.addEventListener("focus", sync);
  window.addEventListener("pagehide", beforeLeave);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) beforeLeave();
    else sync();
  });
}

function projectSynced(changed) {
  renderSaveStatus();
  if (changed.names || changed.values) onProjectSynced(changed);
}

function saveToStorage() {
  if (!persistEnabled) return;
  clearTimeout(autoSaveTimer);
  autoSaveTimer = null;
  projectSynced(projectStore.save());
}

function scheduleAutoSave() {
  if (!persistEnabled) return;
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(saveToStorage, 300);
}

// Saves now if an edit is still waiting to be saved.
function flushAutoSave() {
  if (autoSaveTimer) saveToStorage();
}

function savedAgo(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return new Date(Date.now() - ms).toLocaleDateString();
}

function renderSaveStatus() {
  const { savedAt, failed } = projectStore.status();
  const el = id("save-status");
  el.classList.toggle("is-error", failed);
  el.classList.toggle("is-saved", !failed && !!savedAt);
  if (failed) el.textContent = "Not saved: this browser won't store it";
  else if (savedAt) el.textContent = `Auto-saved · ${savedAgo(Date.now() - savedAt)}`;
  else el.textContent = persistEnabled ? "Auto-save on" : "";
  el.title = savedAt ? `Saved in this browser at ${new Date(savedAt).toLocaleTimeString()}` : "";
}

/* ── Project files ─────────────────────────────────── */
function showPersistenceError(msg) {
  alert(msg);
}

// What to ask before opening a project file. One from before projects held
// both tiers replaces only its own tier.
function importQuestion(data) {
  const mode = projectFileTier(data);
  return mode
    ? `This file holds ${TIER_LABELS[mode]} only. Import it? Your current ${TIER_LABELS[mode]} will be replaced; ${TIER_LABELS[otherTier(mode)]} stays as it is.`
    : "Import this project? Your current work in both tiers will be replaced.";
}

function importedMessage(data) {
  const mode = projectFileTier(data);
  return mode ? `Imported into ${TIER_LABELS[mode]}.` : "Project imported.";
}

function projectTitleToFilename(title, ext) {
  const trimmed = (title || "").trim() || DEFAULT_PROJECT_TITLE;
  const base =
    trimmed
      .toLowerCase()
      .replace(/[/\\?%*:|"<>]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-+|-+$/g, "") || "design-tokens";
  const cleanExt = String(ext || "").replace(/^\./, "");
  return cleanExt ? `${base}.${cleanExt}` : base;
}

async function downloadFile({ blob, extension, description, title = projectTitle }) {
  const suggestedName = projectTitleToFilename(title, extension);
  const acceptExt =
    "." + String(extension || "bin").replace(/^\./, "").split(".").pop();

  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName,
        types: [
          {
            description,
            accept: { [blob.type]: [acceptExt] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return;
    } catch (e) {
      if (e.name === "AbortError") return;
    }
  }

  const entered = prompt("Save as:", suggestedName);
  if (entered === null) return;
  let base = entered.trim();
  const ext = String(extension || "").replace(/^\./, "");
  if (ext && base.toLowerCase().endsWith("." + ext.toLowerCase())) {
    base = base.slice(0, -(ext.length + 1));
  } else {
    base = base.replace(/\.[^.]+$/, "");
  }
  const filename = projectTitleToFilename(base, extension);
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), {
    href: url,
    download: filename,
  });
  a.click();
  URL.revokeObjectURL(url);
}

async function downloadProject() {
  const json = JSON.stringify(serializeProject(), null, 2);
  await downloadFile({
    blob: new Blob([json], { type: "application/json" }),
    extension: "project.json",
    description: "Design tokens project",
  });
}

function triggerImportProject() {
  id("import-project-input").click();
}

function handleImportProject(evt) {
  const file = evt.target.files && evt.target.files[0];
  evt.target.value = "";
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    let data;
    try {
      data = JSON.parse(reader.result);
    } catch (e) {
      return showPersistenceError("Could not read project file — invalid JSON.");
    }
    // A tokens.json export is the likely mix-up: it has names but no version.
    if (!isPlainObject(data) || !("version" in data))
      return showPersistenceError(
        "This isn't a project file, so nothing was imported. To get one, choose Export → Project file in the naming builder, or Export project on the values page.",
      );
    importProject(data);
  };
  reader.onerror = () =>
    showPersistenceError("Could not read project file.");
  reader.readAsText(file);
}

/* ── Toast ─────────────────────────────────────────── */
let toastTimer = null;
// The Undo button calls the page's undo(); a page without one passes false.
// link, { text, href }, ends the message.
function showToast(msg, withUndo = true, link = null) {
  const el = id("toast");
  const end = link ? ` <a href="${esc(link.href)}" data-fk="toast-link">${esc(link.text)}</a>.` : "";
  el.innerHTML = `<span>${esc(msg)}${end}</span>${withUndo ? `<button type="button" data-fk="toast-undo" onclick="hideToast(); undo()">Undo</button>` : ""}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 8000);
}
function hideToast() {
  clearTimeout(toastTimer);
  id("toast").hidden = true;
}
