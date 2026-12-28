# Native themes for T3 Code

Themes that make [T3 Code](https://github.com/pingdotgg/t3code) look like a native app, with dark and light variants.

- [**WinUI**](#winui-windows-11) for Windows 11, with an optional Mica variant
- [**Liquid Glass**](#liquid-glass-macos-27) for macOS 27

Each folder stands on its own: the theme, its sources, its build script, and an optional add-on that shows the system's own window material behind the app.

## WinUI (Windows 11)

A WinUI 3 (Fluent) theme for T3 Code on web and desktop.

<table>
  <tr>
    <th>Variant</th>
    <th>Home</th>
    <th>Chat</th>
    <th>Diff</th>
    <th>Settings</th>
  </tr>
  <tr>
    <th>WinUI</th>
    <td><a href="windows/screenshots/home.png"><img src="windows/screenshots/home.png" alt="Home"></a></td>
    <td><a href="windows/screenshots/chat.png"><img src="windows/screenshots/chat.png" alt="Chat"></a></td>
    <td><a href="windows/screenshots/diff.png"><img src="windows/screenshots/diff.png" alt="Chat with the diff panel open"></a></td>
    <td><a href="windows/screenshots/settings.png"><img src="windows/screenshots/settings.png" alt="Settings"></a></td>
  </tr>
  <tr>
    <th><a href="#mica-variant">WinUI Mica</a></th>
    <td><a href="windows/screenshots/home-mica.png"><img src="windows/screenshots/home-mica.png" alt="Home, Mica variant"></a></td>
    <td><a href="windows/screenshots/chat-mica.png"><img src="windows/screenshots/chat-mica.png" alt="Chat, Mica variant"></a></td>
    <td><a href="windows/screenshots/diff-mica.png"><img src="windows/screenshots/diff-mica.png" alt="Chat with the diff panel open, Mica variant"></a></td>
    <td><a href="windows/screenshots/settings-mica.png"><img src="windows/screenshots/settings-mica.png" alt="Settings, Mica variant"></a></td>
  </tr>
</table>

[Install](#install) [`windows/winui.json`](windows/winui.json).

### Mica variant

[`winui-mica.json`](windows/winui-mica.json) drops the solid base color so the window's real Mica backdrop shows through the sidebar, title bar and chat, the way Windows apps look. Content panes keep WinUI's translucent layer; menus and dialogs stay solid.

T3 Code paints an opaque window background, so this variant needs the [`t3code-mica`](windows/windhawk/t3code-mica.wh.cpp) [Windhawk](https://windhawk.net) mod. The mod changes T3 Code's window setup in memory as it starts (transparent background color, Electron's `backgroundMaterial`), without touching any installed files. Without the mod, the variant shows black where Mica should be.

1. In Windhawk, choose **Create a new mod**, paste [`t3code-mica.wh.cpp`](windows/windhawk/t3code-mica.wh.cpp), then **Compile** and **Enable** it.
2. [Install](#install) [`windows/winui-mica.json`](windows/winui-mica.json).
3. Restart T3 Code.

## Liquid Glass (macOS 27)

A Liquid Glass theme for the T3 Code desktop app. Controls, sizes and colors were measured from a native SwiftUI app.

<table>
  <tr>
    <th>Home</th>
    <th>Chat</th>
    <th>Diff</th>
    <th>Settings</th>
  </tr>
  <tr>
    <td><a href="macos/screenshots/home.png"><img src="macos/screenshots/home.png" alt="Home"></a></td>
    <td><a href="macos/screenshots/chat.png"><img src="macos/screenshots/chat.png" alt="Chat"></a></td>
    <td><a href="macos/screenshots/diff.png"><img src="macos/screenshots/diff.png" alt="Chat with the diff panel open"></a></td>
    <td><a href="macos/screenshots/settings.png"><img src="macos/screenshots/settings.png" alt="Settings"></a></td>
  </tr>
</table>

[Install](#install) [`macos/liquidglass.json`](macos/liquidglass.json), then the window hook below. The theme's sidebar is transparent, so without the hook there is no window material behind it, and glass falls back to a plain blur.

### Window hook

T3 Code paints an opaque window background, and CSS alone cannot bend what is behind an element. The hook in [`macos/hook/`](macos/hook) runs in Electron's main process, puts Apple's own macOS 27 sidebar material behind the window, and loads [`lens.js`](macos/hook/lens.js), which sizes an SVG refraction filter to each glass element.

The sidebar material uses a private AppKit setting, reached through the Objective-C bridge that T3 Code ships. If it is unavailable, or crashes twice, the hook leaves T3 Code's own opaque window as it is.

[`installer.py`](macos/hook/installer.py) changes the `main` entry inside `app.asar` and adds a few files next to it. It does not modify or re-sign any binary, and it refuses to run while the app is open or if Electron's asar integrity check is enabled.

1. Open T3 Code once, then quit it.
2. Install the hook:

   ```bash
   python3 macos/hook/installer.py install "/Applications/T3 Code (Beta).app" --opened-once
   ```

3. Open T3 Code.

If macOS blocks the change, allow your terminal in **System Settings → Privacy & Security → App Management**. An app update replaces `app.asar`, so install the hook again afterwards.

To remove it, quit T3 Code and run the command below. It restores `app.asar` byte for byte.

```bash
python3 macos/hook/installer.py uninstall "/Applications/T3 Code (Beta).app"
```

## Install

1. Copy the contents of the theme's JSON file.
2. In T3 Code, open **Settings → Appearance** and choose **Add theme**.
3. Paste it under **Theme JSON** and choose **Add theme**.

Or, from a clone of this repo on the machine running T3 Code:

```bash
t3 theme set windows/winui.json
```

The themes use custom CSS, so they need a recent version of T3 Code. Parts of them rely on T3 Code internals and may need updating after a release.

## Development

In each folder, the styles are in `src/theme.css` and the name and colors in `src/theme.json`. The Mica overrides are in [`windows/src/mica.css`](windows/src/mica.css). The two themes share no CSS on purpose, so a change to one cannot break the other.

Build `winui.json` and `winui-mica.json`:

```powershell
./windows/build.ps1
```

Build `liquidglass.json`. Passing T3 Code's themes folder also applies it live, without a restart:

```bash
./macos/build.sh ~/.t3/userdata/themes
```

For the macOS theme:

- `src/theme.css` starts with an overview of how it is organised. Add new controls to an existing recipe where one fits.
- Follow T3 Code's [custom CSS guidelines](https://github.com/pingdotgg/t3code/blob/main/docs/user/appearance.md#custom-css): select by `data-` attributes, not class names. Button variants and sizes are the one exception, because T3 Code only exposes them as classes.
- [`hook/hook.cjs`](macos/hook/hook.cjs) sets up the window, and [`hook/lens.js`](macos/hook/lens.js) draws the refraction. A new glass surface needs its selector in both `lens.js` and the liquid glass recipe in `theme.css`.
- After changing the hook, quit T3 Code, run the install command above again and reopen the app.

## License

[MIT](LICENSE)
