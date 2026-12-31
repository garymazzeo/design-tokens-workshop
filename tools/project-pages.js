/*
 * Shared by the naming builder and the values page: saving and picking up the
 * other page's changes, project files, the save status, the header's menus, the
 * settings window, the question before the whole project is replaced, the link to
 * the example and the toast. Each page's inline script defines what these call back to:
 *   onProjectSynced({ names, values })  another page's changes were taken in
 *   importProject(data)                 a project file was chosen
 *   undo()                              Undo was pressed in the toast
 * and passes initSettings what the settings window does on that page.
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
  showExampleOffer(); // the project is loaded by now
}

// Every change, undo and redo is saved, and every change from another page is
// synced, so this runs after each.
function projectChanged() {
  hideOutdatedUndo();
  showExampleOffer();
}

function projectSynced(changed) {
  renderSaveStatus();
  projectChanged();
  if (!changed.names && !changed.values) return;
  onProjectSynced(changed);
  showSettings();
}

function saveToStorage() {
  projectChanged();
  if (!persistEnabled) return;
  clearTimeout(autoSaveTimer);
  autoSaveTimer = null;
  projectSynced(projectStore.save());
}

function scheduleAutoSave() {
  projectChanged();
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

// Saves a file in the system's save window where a page can open one, and
// otherwise as a normal download, which goes where the browser is set to put
// them. Returns "saved", "downloaded" (which the browser may still ask about) or
// null when canceled. It is named after title, in lower case with dashes, or
// exactly filename if given.
async function downloadFile({ blob, extension, description, title = projectTitle, filename = null }) {
  const suggestedName = filename ?? projectTitleToFilename(title, extension);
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
      return "saved";
    } catch (e) {
      if (e.name === "AbortError") return null;
    }
  }

  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href: url, download: suggestedName }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000); // some browsers read it late
  return "downloaded";
}

async function downloadProject() {
  const json = JSON.stringify(serializeProject(), null, 2);
  return downloadFile({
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
// Import and Export are menu buttons: click or ArrowDown opens the menu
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

/* ── Settings window ───────────────────────────────── */
// The same window on both pages, opened by the gear in the header. It acts on
// the tier shown. actions says what it does on this page:
//   ready()              whether it can open now, once anything open is put away
//   change(typed)        changes the settings as one undo step; { errors } if refused
//   changed()            they changed: saves them and draws the page again
//   startOver()          clears the tier shown, as one undo step
//   clearProject()       clears everything in the project, as one undo step
//   openExample()        opens the example project, as one undo step
let settingsActions = null;

const SETTINGS_WINDOW = `
  <dialog class="dialog" id="settings-window" closedby="any" aria-labelledby="settings-title">
    <div class="settings-head">
      <h2 id="settings-title">Project settings</h2>
      <button type="button" class="hdr-icon" id="settings-close" aria-label="Close">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </button>
    </div>
    <div class="settings-body">
      <form id="settings-form" novalidate>
        <div class="settings-fields">
          ${settingHtml("projectVersion", "Project version", {
            attrs: 'autocapitalize="off" spellcheck="false"',
            hint: "Optional, such as 0.1.0. It is written into the files the values page exports, to show which belong together.",
          })}
        </div>
        <p>Calculations that use the screen size, or mix rem and px, have one static value for tools such as Figma. The sizes below say what it is worked out for. They change static values only, not the CSS.</p>
        <fieldset>
          <legend>Reference viewport</legend>
          <div class="settings-fields">
            ${settingHtml("viewportWidth", "Width, in px")}
            ${settingHtml("viewportHeight", "Height, in px")}
          </div>
        </fieldset>
        <div class="settings-fields">
          ${settingHtml("baseFontSize", "Base font size, in px")}
        </div>
        <button type="submit" class="hdr-btn is-primary">Save settings</button>
      </form>
      <section aria-labelledby="example-title">
        <h3 id="example-title">Example project</h3>
        <p id="example-about">Tidepool, a small made-up design system with 80 tokens. It has names, values and decision records in both tiers, with calculations, a color mix, shadows and text styles. One record is left unfinished, to show how that looks. It takes the place of the whole project.</p>
        <button type="button" class="hdr-btn" id="open-example-btn" aria-describedby="example-about">Open the example project</button>
      </section>
      <section aria-labelledby="start-over-title">
        <h3 id="start-over-title">Start over</h3>
        <p id="start-over-about"></p>
        <button type="button" class="hdr-btn is-danger" id="start-over-btn" aria-describedby="start-over-about"></button>
        <p id="clear-project-about">Clears the whole project: names, values and records in both tiers, unattached ones too, with the state meanings, title and settings.</p>
        <button type="button" class="hdr-btn is-danger-fill" id="clear-project-btn" aria-describedby="clear-project-about">Clear project</button>
      </section>
    </div>
  </dialog>
  <dialog class="dialog" id="replace-question" closedby="any" aria-labelledby="replace-title" aria-describedby="replace-about">
    <h2 id="replace-title"></h2>
    <p id="replace-about"></p>
    <div class="replace-actions">
      <button type="button" class="hdr-btn" id="replace-save">Save project file</button>
      <button type="button" class="hdr-btn" id="replace-go"></button>
      <button type="button" class="hdr-btn" id="replace-cancel">Cancel</button>
    </div>
    <p id="replace-status" role="status"></p>
  </dialog>`;

// Above the page's content while the project is empty, as newcomers won't look
// in the settings.
const EXAMPLE_OFFER = `<p class="example-offer" id="example-offer" hidden>New here? <button type="button" id="example-offer-btn">Open the example project</button> to see a small design system with its names, values and decisions filled in.</p>`;

function settingHtml(key, label, { attrs = 'inputmode="decimal"', hint = "" } = {}) {
  const described = `${hint && `setting-${key}-hint `}setting-${key}-error`;
  return `<div>
    <label for="setting-${key}">${label}</label>
    <input type="text" ${attrs} id="setting-${key}" data-setting="${key}" aria-describedby="${described}" autocomplete="off" />
    ${hint && `<p class="setting-hint" id="setting-${key}-hint">${hint}</p>`}
    <p class="field-error" id="setting-${key}-error" role="alert"></p>
  </div>`;
}

const settingFields = () => [...id("settings-form").querySelectorAll("[data-setting]")];

function initSettings(actions) {
  settingsActions = actions;
  document.body.insertAdjacentHTML("beforeend", SETTINGS_WINDOW);
  initOutsideClicks();
  const close = () => id("settings-window").close();
  id("settings-close").addEventListener("click", close);
  id("settings-form").addEventListener("submit", saveSettings);
  id("settings-form").addEventListener("input", keepTypedSettings);
  id("open-example-btn").addEventListener("click", () => replaceAfterAsking(OPEN_EXAMPLE));
  id("start-over-btn").addEventListener("click", () => {
    close();
    actions.startOver();
  });
  id("clear-project-btn").addEventListener("click", () => replaceAfterAsking(CLEAR_PROJECT));
  id("replace-save").addEventListener("click", saveBeforeReplacing);
  id("replace-go").addEventListener("click", () => {
    id("replace-question").close();
    replaceNow();
  });
  id("replace-cancel").addEventListener("click", () => id("replace-question").close());
  id("replace-question").addEventListener("close", keepFocus);
  document.querySelector("main").insertAdjacentHTML("beforebegin", EXAMPLE_OFFER);
  id("example-offer-btn").addEventListener("click", (e) => {
    if (!actions.ready()) return;
    e.target.focus(); // as in openSettings
    replaceAfterAsking(OPEN_EXAMPLE);
  });
}

/* Replacing the whole project */
const OPEN_EXAMPLE = {
  title: "Open the example project?",
  about: "It takes the place of your whole project: the names, values and records in both tiers, with the title and settings.",
  button: "Open the example",
  look: "is-primary",
  run: () => settingsActions.openExample(),
};
const CLEAR_PROJECT = {
  title: "Clear the whole project?",
  about: "This removes the names, values and records in both tiers, with the title and settings.",
  button: "Clear project",
  look: "is-danger-fill",
  run: () => settingsActions.clearProject(),
};
let replacing = null; // which of them is being asked about

// Asks first, unless the project is empty, with what another page saved taken
// in. Canceling goes back to where it was asked from and changes nothing.
function replaceAfterAsking(replacement) {
  replacing = replacement;
  projectSynced(projectStore.sync());
  if (isProjectEmpty()) return replaceNow();
  id("replace-title").textContent = replacing.title;
  id("replace-about").textContent =
    `${replacing.about} You can undo this until you leave the page. To keep a copy of your work, save the project file first.`;
  id("replace-go").textContent = replacing.button;
  id("replace-go").className = `hdr-btn ${replacing.look}`;
  id("replace-status").textContent = "";
  id("replace-question").showModal();
}

function replaceNow() {
  id("settings-window").close();
  replacing.run();
  keepFocus();
}

// The link it was asked from is hidden once the project isn't empty, and then
// can't have the focus back.
function keepFocus() {
  if (document.activeElement === document.body || !document.activeElement.checkVisibility())
    document.querySelector('#cat-tabs [aria-selected="true"]')?.focus();
}

async function saveBeforeReplacing() {
  id("replace-status").textContent = "";
  projectSynced(projectStore.sync());
  const done = await downloadProject();
  if (done) id("replace-status").textContent = done === "saved" ? "Project file saved." : "Project file sent to your browser’s downloads.";
}

function showExampleOffer() {
  id("example-offer").hidden = !isProjectEmpty();
}

// Takes in what another page saved first, so the window shows the project as
// it is now. The focus goes to the project version, as the export
// windows link to it.
function openSettings() {
  if (!settingsActions.ready()) return;
  projectSynced(projectStore.sync());
  const [tier, other] = [TIER_LABELS[tierMode], TIER_LABELS[otherTier(tierMode)]];
  id("start-over-about").textContent =
    `Removes every name in ${tier}. ${other} stays as it is, and values and records left without a name are kept as unattached.`;
  id("start-over-btn").textContent = `Clear ${tier}`;
  settingFields().forEach((field) => {
    field.value = field.defaultValue;
    showSettingError(field);
  });
  // The browser returns the focus to what had it, and Safari doesn't focus a
  // button that is clicked.
  id("settings-btn").focus();
  id("settings-window").showModal();
  showSettings();
  id("setting-projectVersion").select();
}

// Fills in the settings as they are now while the window is open, apart from
// what is typed and not saved yet.
function showSettings() {
  if (!settingsActions || !id("settings-window").open) return;
  const now = projectSettings();
  settingFields().forEach((field) => {
    const text = String(now[field.dataset.setting]);
    if (field.value === field.defaultValue) field.value = text;
    field.defaultValue = text;
  });
  keepTypedSettings();
}

const editedSettings = () => settingFields().filter((field) => field.value !== field.defaultValue);
const keepTypedSettings = () => closeOnOutsideClick(id("settings-window"), !editedSettings().length);

function showSettingError(field, message = "") {
  id(`${field.id}-error`).textContent = message;
  if (message) field.setAttribute("aria-invalid", "true");
  else field.removeAttribute("aria-invalid");
}

function saveSettings(e) {
  e.preventDefault();
  const edited = editedSettings();
  const before = projectSettings();
  const { errors = {} } = settingsActions.change(Object.fromEntries(edited.map((field) => [field.dataset.setting, field.value])));
  settingFields().forEach((field) => showSettingError(field, errors[field.dataset.setting]));
  const wrong = settingFields().find((field) => errors[field.dataset.setting]);
  if (wrong) return wrong.focus();
  id("settings-window").close();
  // Undo in the message would take back something else.
  if (sameJson(before, projectSettings())) return;
  settingsActions.changed();
  showToast("Project settings changed.");
}

/* ── Closing a window with a click outside it ──────── */
// closedby="any" on a dialog does this. One with something typed in it that
// would be lost turns it off until that is saved or gone; Escape and the
// window's own buttons still close it.
function closeOnOutsideClick(dialog, on) {
  dialog.setAttribute("closedby", on ? "any" : "closerequest");
}

// For browsers without closedby. The press has to start outside too, so
// selecting text and letting go outside doesn't close the window. A click on a
// dialog's own padding also has the dialog as its target, so where it is counts.
function initOutsideClicks() {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  const outsideOf = ({ target, clientX: x, clientY: y }) => {
    if (!(target instanceof HTMLDialogElement) || target.getAttribute("closedby") !== "any") return null;
    const box = target.getBoundingClientRect();
    return x < box.left || x > box.right || y < box.top || y > box.bottom ? target : null;
  };
  let pressedOutside = null;
  document.addEventListener("pointerdown", (e) => (pressedOutside = outsideOf(e)));
  document.addEventListener("click", (e) => {
    if (pressedOutside && outsideOf(e) === pressedOutside) pressedOutside.close();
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

// The Undo button calls the page's undo(); a page without one passes false.
// link, { text, href }, ends the message.
function showToast(msg, withUndo = true, link = null) {
  const el = id("toast");
  const end = link ? ` <a href="${esc(link.href)}" data-fk="toast-link">${esc(link.text)}</a>.` : "";
  el.innerHTML = `<span>${esc(msg)}${end}</span>${withUndo ? `<button type="button" data-fk="toast-undo" onclick="undoFromToast()">Undo</button>` : ""}`;
  el.hidden = false;
  undoableProject = withUndo ? projectContent() : null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 8000);
}
function hideToast() {
  clearTimeout(toastTimer);
  undoableProject = null;
  id("toast").hidden = true;
}

// Hides a message with Undo once anything else has changed.
function hideOutdatedUndo() {
  if (undoableProject !== null && projectContent() !== undoableProject) hideToast();
}

// Something typed but not saved yet is a change too, so it is saved first. The
// message goes then, with nothing undone.
function undoFromToast() {
  saveTyping();
  if (undoableProject !== null) undo();
}
