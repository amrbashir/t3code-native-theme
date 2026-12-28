'use strict';

/**
 * Runs in Electron's main process, before T3 Code creates its first window.
 *
 * Wraps `BrowserWindow` so T3 Code's windows are transparent with macOS's sidebar material behind
 * them, and loads lens.js into each page. Every step is guarded: if one fails, T3 Code must still start.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const LENS_FILE = path.join(__dirname, 't3-hook-lens.cjs');
const TRANSPARENT = '#00000000';

const GLASS_WINDOW_OPTIONS = {
  transparent: true,
  backgroundColor: TRANSPARENT,
};

/** Runs `action`; logs an error instead of throwing it. */
function attempt(action) {
  try {
    return action();
  } catch (error) {
    logError(error);
  }
}

function logError(error) {
  console.error('[t3-hook]', error);
}

/** T3 Code's main window is the only one it creates with this title bar. */
function isMainWindow(options) {
  return options?.titleBarStyle === 'hiddenInset';
}

/** Keeps the window transparent when T3 Code later sets its own background color. */
function lockTransparentBackground(win) {
  const setBackgroundColor = win.setBackgroundColor.bind(win);
  win.setBackgroundColor = () => setBackgroundColor(TRANSPARENT);
  win.setBackgroundColor();
}

// ---------- sidebar material ----------

/*
 * What a macOS 27 sidebar is made of: a solid base with Apple's glass over it. Electron cannot
 * create either, so this uses the Objective-C bridge that T3 Code ships. The glass variant is
 * private to AppKit; if any of this is missing, the window keeps T3 Code's own opaque look.
 */
const BRIDGE_FOLDER = path.join(
  __dirname,
  'app.asar.unpacked/node_modules/objc-js/prebuilds',
  `darwin-${process.arch}`,
);
const APPKIT = '/System/Library/Frameworks/AppKit.framework/AppKit';
const SIDEBAR_VARIANT = 18; // private: what NSSplitViewController gives its sidebar
const FOLLOW_SYSTEM_APPEARANCE = 1; // private: likewise
const CONTENT_BACKGROUND = 18; // NSVisualEffectMaterialContentBackground
const RESIZE_WITH_WINDOW = 2 | 16; // NSViewWidthSizable | NSViewHeightSizable
const BELOW = -1; // NSWindowBelow

function addSidebarGlass(win) {
  const file = fs.readdirSync(BRIDGE_FOLDER).find(name => name.endsWith('.node'));
  const { LoadLibrary, GetClassObject, FromPointer } = require(path.join(BRIDGE_FOLDER, file));
  LoadLibrary(APPKIT);

  const [width, height] = win.getContentSize();
  const createView = (className, properties) => {
    const view = GetClassObject(className)
      .$msgSend('alloc')
      .$msgSend('initWithFrame:', { origin: { x: 0, y: 0 }, size: { width, height } });
    view.$msgSend('setAutoresizingMask:', RESIZE_WITH_WINDOW);
    for (const [setter, value] of Object.entries(properties)) view.$msgSend(setter, value);
    return view;
  };

  // create both before adding either, so a failure leaves the window as it was
  const glass = createView('NSGlassEffectView', {
    'setCornerRadius:': 0,
    'set_variant:': SIDEBAR_VARIANT,
    'set_adaptiveAppearance:': FOLLOW_SYSTEM_APPEARANCE,
  });
  const base = createView('NSVisualEffectView', { 'setMaterial:': CONTENT_BACKGROUND });

  const content = FromPointer(win.getNativeWindowHandle());
  for (const view of [glass, base]) {
    content.$msgSend('addSubview:positioned:relativeTo:', view, BELOW, null);
  }
}

/**
 * A crash in native code cannot be caught, and would stop T3 Code from starting. So each launch is
 * counted before the glass is first used and cleared once the app has survived it. After two
 * crashes in a row the glass stays off until macOS changes.
 */
const MAX_CRASHES = 2;
const SURVIVED_AFTER_MS = 3000;
let glassIsSafe;

function isGlassSafe(app) {
  glassIsSafe ??= Boolean(attempt(() => startCrashCount(app)));
  return glassIsSafe;
}

function startCrashCount(app) {
  const file = path.join(app.getPath('userData'), 't3-hook-glass.json');
  const release = os.release();
  let crashes = 0;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved.release === release) crashes = saved.crashes;
  } catch {
    // nothing is on record
  }
  if (crashes >= MAX_CRASHES) return false;

  fs.writeFileSync(file, JSON.stringify({ release, crashes: crashes + 1 }));
  const clear = () => attempt(() => fs.rmSync(file, { force: true }));
  setTimeout(clear, SURVIVED_AFTER_MS);
  app.once('before-quit', clear);
  return true;
}

function applySidebarMaterial(win, app) {
  return Boolean(
    attempt(() => {
      if (!isGlassSafe(app)) return false;
      addSidebarGlass(win);
      return true;
    }),
  );
}

// ---------- page ----------

function clearPageBackground(win) {
  win.webContents
    .insertCSS('html, body, #root { background: transparent !important; }')
    .catch(logError);
}

/**
 * Adds real-time refraction for the Liquid Glass theme. Harmless with other themes: it only sets
 * `--glass-lens`. Read from disk each time, so reloading the window picks up an edited lens.
 */
function runLens(win) {
  if (win.isDestroyed()) return;
  const source = fs.readFileSync(LENS_FILE, 'utf8');
  win.webContents
    .executeJavaScript(`(() => { const module = {};\n${source}\nmodule.exports(); })()`)
    .catch(logError);
}

/** Returns whether the window got the sidebar material. */
function applyGlass(win, app) {
  // without the material, a transparent window would show the desktop
  const hasMaterial = applySidebarMaterial(win, app);
  const preparePage = () => {
    if (hasMaterial) attempt(() => clearPageBackground(win));
    attempt(() => runLens(win));
  };

  if (hasMaterial) attempt(() => lockTransparentBackground(win));
  attempt(() => win.webContents.on('dom-ready', preparePage));
  preparePage();
  return hasMaterial;
}

function wrapBrowserWindow(electron) {
  const { BrowserWindow } = electron;
  const Wrapped = new Proxy(BrowserWindow, {
    construct(target, args, newTarget) {
      const create = windowArgs =>
        Reflect.construct(target, windowArgs, newTarget === Wrapped ? target : newTarget);

      const [options, ...rest] = args;
      if (!isMainWindow(options)) return create(args);

      let win;
      try {
        win = create([{ ...options, ...GLASS_WINDOW_OPTIONS }, ...rest]);
      } catch (error) {
        logError(error);
        win = create(args);
      }

      const hasMaterial = attempt(() => applyGlass(win, electron.app));
      if (!hasMaterial) attempt(() => win.setBackgroundColor(options.backgroundColor ?? '#fff'));
      attempt(() =>
        win.webContents.on('did-create-window', popout => attempt(() => applyGlass(popout, electron.app))),
      );
      return win;
    },
  });
  return Wrapped;
}

/** Returns a copy of the `electron` module with `BrowserWindow` replaced. */
module.exports = electron =>
  Object.defineProperties(
    {},
    {
      // descriptors, not values: Electron's exports are lazy getters
      ...Object.getOwnPropertyDescriptors(electron),
      BrowserWindow: { value: wrapBrowserWindow(electron), enumerable: true },
    },
  );
