const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

function fixture(t, materialAvailable = true) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 't3-native-hook-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const views = [];
  const bridge = {
    LoadLibrary() {},
    GetClassObject(name) {
      if (!materialAvailable) throw new Error('Native material unavailable');
      const view = { name, $msgSend() { return view; } };
      views.push(view);
      return view;
    },
    FromPointer() { return { $msgSend() {} }; },
  };
  class BrowserWindow {
    constructor(options) {
      this.options = options;
      this.colors = [];
      this.css = [];
      this.webContents = new EventEmitter();
      this.webContents.insertCSS = async css => this.css.push(css);
      this.webContents.executeJavaScript = () => assert.fail('The native hook must not inject JavaScript');
    }
    getContentSize() { return [1200, 900]; }
    getNativeWindowHandle() { return Buffer.alloc(8); }
    setBackgroundColor(color) { this.colors.push(color); }
  }
  const app = new EventEmitter();
  app.getPath = () => folder;
  const context = {
    module: { exports: {} }, __dirname: path.join(folder, 'Resources'), process,
    console: { error() {} }, setTimeout() {},
    require(name) {
      if (name === 'fs') return { ...fs, readdirSync: () => ['bridge.node'] };
      if (name.endsWith('bridge.node')) return bridge;
      return require(name);
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../hook.cjs'), 'utf8'), context);
  const electron = context.module.exports({ BrowserWindow, app });
  return { electron, views, app };
}

test('native material survives page reloads and popouts without renderer injection', t => {
  const { electron, views, app } = fixture(t);
  const window = new electron.BrowserWindow({ titleBarStyle: 'hiddenInset', backgroundColor: '#123456' });
  assert.deepEqual(views.map(view => view.name), ['NSGlassEffectView', 'NSVisualEffectView']);
  assert.equal(window.options.transparent, true);
  window.setBackgroundColor('#ffffff');
  assert(window.colors.every(color => color === '#00000000'));
  assert.equal(window.css.length, 1);
  window.webContents.emit('dom-ready');
  assert.equal(window.css.length, 2);
  const popout = new electron.BrowserWindow({});
  window.webContents.emit('did-create-window', popout);
  assert.equal(popout.css.length, 1);
  assert.equal(views.length, 4);
  app.emit('before-quit');
});

test('missing native material restores the app background and skips page injection', t => {
  const { electron } = fixture(t, false);
  const window = new electron.BrowserWindow({ titleBarStyle: 'hiddenInset', backgroundColor: '#123456' });
  assert.deepEqual(window.colors, ['#123456']);
  assert.equal(window.css.length, 0);
  assert.equal(window.webContents.listenerCount('dom-ready'), 0);
});

test('other windows retain their original options', t => {
  const { electron, views } = fixture(t);
  const options = { backgroundColor: '#123456' };
  const window = new electron.BrowserWindow(options);
  assert.equal(window.options, options);
  assert.equal(views.length, 0);
  assert.equal(window.css.length, 0);
});
