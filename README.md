# Native themes for T3 Code

Themes that make [T3 Code](https://github.com/pingdotgg/t3code) look like a native app, with dark and light variants.

| Theme | System | Needs |
| --- | --- | --- |
| [WinUI](windows/winui.json) | Windows 11 | Nothing else |
| [WinUI Mica](windows/winui-mica.json) | Windows 11 | [Windhawk mod](#winui-mica) |
| [Liquid Glass](macos/liquidglass.json) | macOS 27 | Nothing else |
| [Liquid Glass Translucent](macos/liquidglass-translucent.json) | macOS 27 | [App patch](#liquid-glass-translucent) |

WinUI Mica and Liquid Glass Translucent show the system's own window material behind the app. T3 Code paints an opaque window background, so they need an add-on to make it see-through.

## Screenshots

<table>
  <tr>
    <th>Theme</th>
    <th>Home</th>
    <th>Chat</th>
    <th>Diff</th>
    <th>Settings</th>
  </tr>
  <tr>
    <th>WinUI</th>
    <td><a href="windows/screenshots/home.png"><img src="windows/screenshots/home.png" alt="Home, WinUI"></a></td>
    <td><a href="windows/screenshots/chat.png"><img src="windows/screenshots/chat.png" alt="Chat, WinUI"></a></td>
    <td><a href="windows/screenshots/diff.png"><img src="windows/screenshots/diff.png" alt="Diff panel, WinUI"></a></td>
    <td><a href="windows/screenshots/settings.png"><img src="windows/screenshots/settings.png" alt="Settings, WinUI"></a></td>
  </tr>
  <tr>
    <th>WinUI Mica</th>
    <td><a href="windows/screenshots/home-mica.png"><img src="windows/screenshots/home-mica.png" alt="Home, WinUI Mica"></a></td>
    <td><a href="windows/screenshots/chat-mica.png"><img src="windows/screenshots/chat-mica.png" alt="Chat, WinUI Mica"></a></td>
    <td><a href="windows/screenshots/diff-mica.png"><img src="windows/screenshots/diff-mica.png" alt="Diff panel, WinUI Mica"></a></td>
    <td><a href="windows/screenshots/settings-mica.png"><img src="windows/screenshots/settings-mica.png" alt="Settings, WinUI Mica"></a></td>
  </tr>
  <tr>
    <th>Liquid Glass</th>
    <td><a href="macos/screenshots/home.png"><img src="macos/screenshots/home.png" alt="Home, Liquid Glass"></a></td>
    <td><a href="macos/screenshots/chat.png"><img src="macos/screenshots/chat.png" alt="Chat, Liquid Glass"></a></td>
    <td><a href="macos/screenshots/diff.png"><img src="macos/screenshots/diff.png" alt="Diff panel, Liquid Glass"></a></td>
    <td><a href="macos/screenshots/settings.png"><img src="macos/screenshots/settings.png" alt="Settings, Liquid Glass"></a></td>
  </tr>
  <tr>
    <th>Liquid Glass Translucent</th>
    <td><a href="macos/screenshots/home-translucent.png"><img src="macos/screenshots/home-translucent.png" alt="Home, Liquid Glass Translucent"></a></td>
    <td><a href="macos/screenshots/chat-translucent.png"><img src="macos/screenshots/chat-translucent.png" alt="Chat, Liquid Glass Translucent"></a></td>
    <td><a href="macos/screenshots/diff-translucent.png"><img src="macos/screenshots/diff-translucent.png" alt="Diff panel, Liquid Glass Translucent"></a></td>
    <td><a href="macos/screenshots/settings-translucent.png"><img src="macos/screenshots/settings-translucent.png" alt="Settings, Liquid Glass Translucent"></a></td>
  </tr>
</table>

## Install

1. For WinUI Mica or Liquid Glass Translucent, set up its [add-on](#add-ons) first.
2. Copy the contents of the theme's JSON file, linked above.
3. In T3 Code, open **Settings → Appearance** and choose **Add theme**.
4. Paste it under **Theme JSON** and choose **Add theme**.

Or, from a clone of this repo on the machine running T3 Code:

```bash
t3 theme set windows/winui.json
```

The themes use custom CSS, so they need a recent version of T3 Code. Parts of them rely on T3 Code internals and may need updating after a release.

## Add-ons

### WinUI Mica

The [`t3code-mica`](windows/windhawk/t3code-mica.wh.cpp) [Windhawk](https://windhawk.net) mod changes T3 Code's window in memory as it starts, without touching any installed files. Without it, the theme shows black where Mica should be.

1. In Windhawk, choose **Create a new mod**, paste [`t3code-mica.wh.cpp`](windows/windhawk/t3code-mica.wh.cpp), then **Compile** and **Enable** it.
2. Restart T3 Code.

### Liquid Glass Translucent

The [app patch](macos/hook) changes T3 Code's startup code to put Apple's native sidebar material behind the window. Without it, the translucent sidebar has no material. Both Liquid Glass themes use CSS for blur, tint, highlights, and shadows on other surfaces.

The [installer](macos/hook/installer.py) changes the `main` entry inside `app.asar` and adds a few files next to it. It does not modify or re-sign any binary, and it refuses to run while the app is open or if Electron's asar integrity check is enabled.

1. Open T3 Code once, then quit it.
2. From a clone of this repo, install the patch:

   ```bash
   python3 macos/hook/installer.py install "/Applications/T3 Code (Beta).app" --opened-once
   ```

3. Open T3 Code.

The patch invalidates the app's code signature. If macOS says T3 Code is damaged, clear its quarantine flag:

```bash
xattr -dr com.apple.quarantine "/Applications/T3 Code (Beta).app"
```

To remove the patch, quit T3 Code and run the command below. It restores `app.asar` byte for byte.

```bash
python3 macos/hook/installer.py uninstall "/Applications/T3 Code (Beta).app"
```

The material uses a private AppKit setting. If it is unavailable, or crashes twice, the patch leaves T3 Code's own opaque window as it is.

## License

[MIT](LICENSE)
