/*
 * Shared by the naming builder and the values page: saving and picking up the
 * other page's changes, project files, the save status, the header's menus and
 * the toast. Each page's inline script defines what these call back to:
 *   onProjectSynced({ names, values })  another page's changes were taken in
 *   importProject(data)                 a project file was chosen
 *   undo()                              Undo was pressed in the toast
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
let saveTyping = () => {}; // saves what is typed but not saved yet

// Keeps this page and the others on the same project. Browsers only tell a
// page about saves while it is running, so it also looks when it comes back.
// beforeLeave saves what isn't saved yet when the page is hidden or closed.
function initProjectSync(beforeLeave) {
  saveTyping = beforeLeave;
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
  hideOutdatedUndo();
  if (changed.names || changed.values) onProjectSynced(changed);
}

function saveToStorage() {
  hideOutdatedUndo();
  if (!persistEnabled) return;
  clearTimeout(autoSaveTimer);
  autoSaveTimer = null;
  projectSynced(projectStore.save());
}

function scheduleAutoSave() {
  hideOutdatedUndo();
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
  else if (savedAt) el.innerHTML = `Auto-saved<span class="ago"> · ${savedAgo(Date.now() - savedAt)}</span>`;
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
        "This isn't a project file, so nothing was imported. To get one, choose Export → Project file. To fill in values from a tokens.json file, choose Import → Design tokens on the values page.",
      );
    importProject(data);
  };
  reader.onerror = () =>
    showPersistenceError("Could not read project file.");
  reader.readAsText(file);
}

/* ── Header menus ──────────────────────────────────── */
// Import, Export and ⋯ are menu buttons: click or ArrowDown opens the menu
// with focus on its first item; arrows, Home and End move; Escape closes and
// returns focus; clicking outside or tabbing away closes it. A menu of choices
// opens on the current one.
let openMenuBtn = null;

function menuItems(menu) {
  return [...menu.querySelectorAll('[role^="menuitem"]:not(:disabled)')];
}

function openMenu(btn, focusLast) {
  if (openMenuBtn && openMenuBtn !== btn) closeMenu(false);
  const menu = id(btn.getAttribute("aria-controls"));
  menu.hidden = false;
  // A menu lines up with its button's right edge, which on a narrow screen can
  // put its start off the page.
  menu.style.translate = "";
  const off = 8 - menu.getBoundingClientRect().left;
  if (off > 0) menu.style.translate = `${off}px`;
  btn.setAttribute("aria-expanded", "true");
  openMenuBtn = btn;
  const items = menuItems(menu);
  const chosen = items.find((item) => item.getAttribute("aria-checked") === "true");
  (chosen || (focusLast ? items[items.length - 1] : items[0]))?.focus();
}

function closeMenu(returnFocus) {
  if (!openMenuBtn) return;
  const btn = openMenuBtn;
  openMenuBtn = null;
  id(btn.getAttribute("aria-controls")).hidden = true;
  btn.setAttribute("aria-expanded", "false");
  if (returnFocus) btn.focus();
}

function menuButtonKey(e, btn) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  openMenu(btn, e.key === "ArrowUp");
}

function menuKey(e, menu) {
  const items = menuItems(menu);
  const i = items.indexOf(document.activeElement);
  let j = null;
  if (e.key === "ArrowDown") j = (i + 1) % items.length;
  else if (e.key === "ArrowUp") j = (i - 1 + items.length) % items.length;
  else if (e.key === "Home") j = 0;
  else if (e.key === "End") j = items.length - 1;
  else if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    return closeMenu(true);
  } else if (e.key === "Tab") return closeMenu(false);
  if (j === null) return;
  e.preventDefault();
  items[j].focus();
}

// actions has what each item does, by its data-menu-act.
function initMenus(btnIds, actions) {
  btnIds.forEach((btnId) => {
    const btn = id(btnId);
    const menu = id(btn.getAttribute("aria-controls"));
    btn.addEventListener("click", () =>
      openMenuBtn === btn ? closeMenu(false) : openMenu(btn),
    );
    btn.addEventListener("keydown", (e) => menuButtonKey(e, btn));
    menu.addEventListener("click", (e) => {
      const item = e.target.closest("[data-menu-act]");
      if (!item || item.disabled) return;
      closeMenu(true);
      actions[item.dataset.menuAct]();
    });
    menu.addEventListener("keydown", (e) => menuKey(e, menu));
  });
  document.addEventListener("mousedown", (e) => {
    if (openMenuBtn && !e.target.closest(".menu-wrap")) closeMenu(false);
  });
}

/* ── Copying ───────────────────────────────────────── */
let copiedTimer = null;
// Copies text, and shows on the button for a moment that it did. status says
// how it went to screen readers.
async function copyText(text, button, status) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch (e) {}
  clearTimeout(copiedTimer);
  status.textContent = ok ? "Copied" : "Copy failed";
  button.classList.toggle("is-done", ok);
  copiedTimer = setTimeout(() => {
    status.textContent = "";
    button.classList.remove("is-done");
  }, 1600);
}

/* ── Toast ─────────────────────────────────────────── */
let toastTimer = null;
// The project as it was when a message with Undo was shown, or null without
// one. Undo there reverses the latest change, so the message goes as soon as
// the project is no longer like this.
let undoableProject = null;

// The project as text, whichever tier is shown.
function projectText() {
  const { tierMode: _shown, ...content } = serializeProject();
  return JSON.stringify(content);
}

// The Undo button calls the page's undo(); a page without one passes false.
// link, { text, href }, ends the message.
function showToast(msg, withUndo = true, link = null) {
  const el = id("toast");
  const end = link ? ` <a href="${esc(link.href)}" data-fk="toast-link">${esc(link.text)}</a>.` : "";
  el.innerHTML = `<span>${esc(msg)}${end}</span>${withUndo ? `<button type="button" data-fk="toast-undo" onclick="undoFromToast()">Undo</button>` : ""}`;
  el.hidden = false;
  undoableProject = withUndo ? projectText() : null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 8000);
}
function hideToast() {
  clearTimeout(toastTimer);
  undoableProject = null;
  id("toast").hidden = true;
}

// Hides a message with Undo once anything else has changed. Every change, undo
// and redo is saved, and every change from another page is synced, so it runs
// then.
function hideOutdatedUndo() {
  if (undoableProject !== null && projectText() !== undoableProject) hideToast();
}

// Something typed but not saved yet is a change too, so it is saved first. The
// message goes then, with nothing undone.
function undoFromToast() {
  saveTyping();
  if (undoableProject !== null) undo();
}
