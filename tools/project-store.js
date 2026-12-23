/*
 * The project in browser storage, shared by every open page.
 *
 * The naming builder and the values page each hold a copy of the project and
 * save to the same place. So that no page overwrites work it hasn't seen,
 * saving first takes in whatever another page saved since this one last
 * looked: the title, each tier's names and each token's value come from
 * storage unless they were edited here, as does each decision record, state
 * meaning and setting. If both edited the same one, the page saving last wins.
 *
 * Loaded as a classic script by both pages, and as CommonJS by tests/.
 */

const PROJECT_STORAGE_KEY = "design-tokens-project";
// When the project was last saved, kept beside it so the header can say how
// long ago that was after a reload.
const PROJECT_SAVED_AT_KEY = "design-tokens-project:savedAt";
// Saved data this page couldn't open is moved here before it is saved over.
const PROJECT_UNREADABLE_KEY = "design-tokens-project:unreadable";
// Where builders before version 5 saved. Read when there is nothing newer, and
// left alone: an older copy of the builder can't open a version 5 project.
const OLD_PROJECT_STORAGE_KEYS = ["tier-naming-builder:v2", "tier1-axis-builder:v1"];

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Combines this page's project with the stored one, where base is what both
// started from. Values and decision records are taken one token or prefix at
// a time, state meanings and settings one at a time, and each tier's unattached
// list whole.
function mergeProjects(base, mine, theirs) {
  const pick = (get) => (sameJson(get(mine), get(base)) ? get(theirs) : get(mine));
  // Each key of the map get finds in a project. With byField, each field of
  // an entry is taken on its own, so a token's value and description edited
  // on different pages are both kept.
  const mergeMap = (get, byField = false) => {
    const out = {};
    const keys = new Set([...Object.keys(get(theirs) || {}), ...Object.keys(get(mine) || {})]);
    for (const key of keys) {
      const entry = byField ? mergeMap((p) => get(p)?.[key]) : pick((p) => get(p)?.[key]);
      if (entry !== undefined && (!byField || Object.keys(entry).length)) out[key] = entry;
    }
    return out;
  };
  const merged = { ...theirs, projectTitle: pick((p) => p.projectTitle), tiers: {}, values: {}, records: {} };
  for (const tier of Object.keys(mine.tiers)) {
    merged.tiers[tier] = pick((p) => p.tiers[tier]);
    merged.values[tier] = mergeMap((p) => p.values[tier], true);
    merged.records[tier] = mergeMap((p) => p.records?.[tier]);
  }
  merged.stateMeanings = mergeMap((p) => p.stateMeanings);
  merged.settings = mergeMap((p) => p.settings);
  if (!Object.keys(merged.settings).length) delete merged.settings;
  const empty = { values: [], records: [] };
  const unattached = {};
  for (const tier of Object.keys(mine.tiers)) unattached[tier] = pick((p) => p.unattached?.[tier] || empty);
  if (Object.values(unattached).some((t) => t.values.length || t.records.length)) merged.unattached = unattached;
  else delete merged.unattached;
  return merged;
}

// model is the naming model's serializeProject and loadProject. storage is a
// function returning localStorage, because a browser that blocks storage
// throws as soon as it is touched.
function createProjectStore({ model, storage }) {
  let base = model.serializeProject(); // the project as last read or saved here
  let seen = null; // the stored text base came from
  let unreadable = null; // stored text that couldn't be taken in
  let savedTier = base.tierMode;
  let savedAt = null;
  let failed = false;

  function read(key) {
    try {
      return storage().getItem(key);
    } catch (e) {
      return null;
    }
  }

  function readSavedAt(key = PROJECT_SAVED_AT_KEY) {
    const t = Number(read(key));
    savedAt = t > 0 ? t : null;
  }

  function settle(text) {
    base = model.serializeProject();
    seen = text;
  }

  // Loads the saved project into the model. found says whether there was one;
  // error is set when it couldn't be opened, and the model is left as it was.
  function load() {
    const key = [PROJECT_STORAGE_KEY, ...OLD_PROJECT_STORAGE_KEYS].find((k) => read(k));
    const text = key ? read(key) : null;
    let error = null;
    if (text) {
      try {
        error = model.loadProject(JSON.parse(text));
      } catch (e) {
        error = "The project saved in this browser can't be read.";
      }
      if (!error) readSavedAt(key === PROJECT_STORAGE_KEY ? undefined : `${key}:savedAt`);
    }
    settle(key === PROJECT_STORAGE_KEY && !error ? text : null);
    savedTier = base.tierMode;
    return { found: !!text, error };
  }

  // Takes in what another page saved. Edits made here and the tier shown here
  // stay. Says whether names or values changed on this page.
  function sync() {
    const unchanged = { names: false, values: false };
    const text = read(PROJECT_STORAGE_KEY);
    // The time is written just after the project, so it can arrive on its own.
    if (text) readSavedAt();
    if (!text || text === seen) return unchanged;
    const mine = model.serializeProject();
    let theirs, merged;
    unreadable = text;
    try {
      theirs = JSON.parse(text);
      if (theirs.version !== mine.version) return unchanged;
      merged = mergeProjects(base, mine, theirs);
    } catch (e) {
      return unchanged;
    }
    if (model.loadProject({ ...merged, tierMode: mine.tierMode })) return unchanged;
    unreadable = null;
    base = theirs;
    seen = text;
    const now = model.serializeProject();
    const changed = (part) => !sameJson(now[part], mine[part]);
    // Records, state meanings, the unattached list and settings count as
    // values: the values page keeps them.
    const values = ["values", "records", "stateMeanings", "unattached", "settings"].some(changed);
    return { names: changed("projectTitle") || changed("tiers"), values };
  }

  // The stored tier is the one last switched to on any page. It changes only
  // when this page switched, or two pages showing different tiers would keep
  // saving over each other.
  function write() {
    const project = model.serializeProject();
    const tier = project.tierMode;
    if (tier === savedTier && seen) project.tierMode = JSON.parse(seen).tierMode;
    const text = JSON.stringify(project);
    try {
      if (text !== seen) {
        if (unreadable) storage().setItem(PROJECT_UNREADABLE_KEY, unreadable);
        unreadable = null;
        storage().setItem(PROJECT_STORAGE_KEY, text);
        savedAt = Date.now();
        storage().setItem(PROJECT_SAVED_AT_KEY, String(savedAt));
      }
      failed = false;
      savedTier = tier;
      settle(text);
    } catch (e) {
      failed = true;
    }
  }

  // Saves this page's edits on top of what is stored. Says what changed here,
  // as sync does.
  function save() {
    const changed = sync();
    write();
    return changed;
  }

  // Opens a project file in place of the saved project, so nothing from
  // storage is mixed into it. Returns an error message or null.
  function open(data) {
    sync();
    const error = model.loadProject(data);
    if (!error) write();
    return error;
  }

  return { load, sync, save, open, status: () => ({ savedAt, failed }) };
}

if (typeof module === "object" && module.exports) {
  module.exports = { createProjectStore };
}
