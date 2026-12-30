// ==WindhawkMod==
// @id              t3code-mica
// @name            T3 Code Mica
// @description     Gives T3 Code's window a real Windows 11 Mica / Acrylic backdrop
// @version         1.1
// @author          amrbashir
// @include         T3 Code.exe
// @include         T3 Code (Beta).exe
// @architecture    x86-64
// ==/WindhawkMod==

// ==WindhawkModReadme==
/*
# T3 Code Mica

T3 Code creates its window with an opaque background (`#000000` / `#ffffff`)
and no `backgroundMaterial`, so Chromium paints a solid fill under the page and
no theme can show the Windows 11 backdrop through it.

This mod fixes that in T3 Code's main (browser) process, without touching any
file on disk:

T3 Code starts from `boot.cjs`, a tiny script inside `resources\app.asar` that
only loads the real one. The mod hooks `ReadFile` and, when that script is read,
swaps it in memory for one that first runs the mod's own JavaScript. That wraps
Electron's `BrowserWindow`, so the main window and thread popouts:
- are created with Electron's `backgroundMaterial`;
- keep a fully transparent background color.

Pair it with a T3 Code theme whose backgrounds are transparent or
semi-transparent, otherwise the page itself still covers the backdrop.

Changes apply when T3 Code starts, so restart T3 Code after enabling the mod or
changing the material. The backdrop follows normal Windows rules: it shows
while the window is active and turns solid when it loses focus.
*/
// ==/WindhawkModReadme==

// ==WindhawkModSettings==
/*
- backdrop: mica
  $name: Backdrop material
  $options:
  - mica: Mica
  - tabbed: Mica Alt (tabbed)
  - acrylic: Acrylic
*/
// ==/WindhawkModSettings==

#include <windows.h>

#include <algorithm>
#include <atomic>
#include <string>
#include <string_view>

const wchar_t* g_material;  // Electron backgroundMaterial value

std::atomic<bool> g_bootPatched{false};

// ---------------------------------------------------------------------------
// JavaScript that runs in T3 Code's main process before its own code

// A function expression; it is called with the material. Every step is guarded:
// if one fails, T3 Code must still start.
constexpr std::wstring_view kHookScript = LR"js((material) => {
  const TRANSPARENT = '#00000000';

  const attempt = action => {
    try {
      return action();
    } catch (error) {
      console.error('[t3code-mica]', error);
    }
  };

  // T3 Code gives this title bar only to its main window and thread popouts.
  const isAppWindow = options => options?.titleBarStyle === 'hidden';
  const withMaterial = options => ({
    ...options,
    backgroundColor: TRANSPARENT,
    backgroundMaterial: material,
  });

  // T3 Code sets its own background color on every appearance change.
  const lockTransparentBackground = win => {
    const setBackgroundColor = win.setBackgroundColor.bind(win);
    win.setBackgroundColor = () => setBackgroundColor(TRANSPARENT);
  };

  // Electron creates popouts itself, from the options this handler returns.
  const addMaterialToPopouts = contents => {
    const setWindowOpenHandler = contents.setWindowOpenHandler.bind(contents);
    contents.setWindowOpenHandler = handler =>
      setWindowOpenHandler(details => {
        const response = handler(details);
        const options = response?.overrideBrowserWindowOptions;
        if (!isAppWindow(options)) return response;
        return { ...response, overrideBrowserWindowOptions: withMaterial(options) };
      });
    contents.on('did-create-window', (popout, { options }) => {
      if (isAppWindow(options)) attempt(() => lockTransparentBackground(popout));
    });
  };

  attempt(() => {
    // Child processes would inherit it.
    delete process.env.T3CODE_MICA;

    const electron = require('electron');
    const BrowserWindow = new Proxy(electron.BrowserWindow, {
      construct(target, [options, ...rest], newTarget) {
        const isApp = isAppWindow(options);
        const win = Reflect.construct(
          target,
          [isApp ? withMaterial(options) : options, ...rest],
          newTarget === BrowserWindow ? target : newTarget,
        );
        if (isApp) {
          attempt(() => lockTransparentBackground(win));
          attempt(() => addMaterialToPopouts(win.webContents));
        }
        return win;
      },
    });

    const cached = require.cache[require.resolve('electron')];
    const patched = Object.defineProperties({}, {
      // Descriptors, not values: Electron's exports are lazy getters.
      ...Object.getOwnPropertyDescriptors(electron),
      BrowserWindow: { value: BrowserWindow, enumerable: true },
    });
    delete cached.exports;
    cached.exports = patched;
  });
})js";

// ---------------------------------------------------------------------------
// In-memory patch of T3 Code's entry script

// boot.cjs is about 100 bytes and its size in the archive is fixed, so the hook
// script itself travels in an environment variable.
constexpr std::string_view kBootMarker = R"(require("./main.cjs"))";
constexpr std::string_view kBootPrelude = "eval(process.env.T3CODE_MICA);\n";
constexpr size_t kMaxBootSize = 4096;

static bool IsBootScript(std::string_view script) {
    return script.size() <= kMaxBootSize &&
           script.find(kBootMarker) != std::string_view::npos;
}

// Returns the script with the prelude in front, at its original size, or an
// empty string if it does not fit. Comment lines are dropped to make room.
static std::string AddBootPrelude(std::string_view script) {
    std::string patched(kBootPrelude);
    for (size_t pos = 0; pos < script.size();) {
        size_t newline = script.find('\n', pos);
        size_t end =
            newline == std::string_view::npos ? script.size() : newline + 1;
        std::string_view line = script.substr(pos, end - pos);
        if (line.substr(0, 2) != "//") {
            patched += line;
        }
        pos = end;
    }
    if (patched.size() > script.size()) {
        return {};
    }
    patched.resize(script.size(), ' ');
    return patched;
}

static void PatchBootScript(char* buf, size_t len) {
    std::string patched = AddBootPrelude({buf, len});
    if (patched.empty()) {
        Wh_Log(L"boot script has no room for the hook, skipped");
        return;
    }

    std::wstring script(L"(");
    script += kHookScript;
    script += L")('";
    script += g_material;
    script += L"')";
    if (!SetEnvironmentVariableW(L"T3CODE_MICA", script.c_str())) {
        Wh_Log(L"SetEnvironmentVariable failed: %u", (unsigned)GetLastError());
        return;
    }

    memcpy(buf, patched.data(), len);
    g_bootPatched = true;
    Wh_Log(L"boot script patched");
}

static bool IsAppAsarHandle(HANDLE file) {
    wchar_t path[MAX_PATH * 2];
    DWORD n = GetFinalPathNameByHandleW(file, path, ARRAYSIZE(path),
                                        FILE_NAME_NORMALIZED);
    if (n == 0 || n >= ARRAYSIZE(path)) {
        return false;
    }
    constexpr std::wstring_view suffix = L"\\resources\\app.asar";
    std::wstring_view p(path, n);
    if (p.size() < suffix.size()) {
        return false;
    }
    auto tail = p.substr(p.size() - suffix.size());
    return std::equal(tail.begin(), tail.end(), suffix.begin(), suffix.end(),
                      [](wchar_t a, wchar_t b) {
                          return towlower(a) == towlower(b);
                      });
}

using ReadFile_t = decltype(&ReadFile);
ReadFile_t ReadFile_Original;

BOOL WINAPI ReadFile_Hook(HANDLE hFile,
                          LPVOID lpBuffer,
                          DWORD nNumberOfBytesToRead,
                          LPDWORD lpNumberOfBytesRead,
                          LPOVERLAPPED lpOverlapped) {
    BOOL ok = ReadFile_Original(hFile, lpBuffer, nNumberOfBytesToRead,
                                lpNumberOfBytesRead, lpOverlapped);

    if (ok && !g_bootPatched && lpBuffer && lpNumberOfBytesRead &&
        IsBootScript({(const char*)lpBuffer, *lpNumberOfBytesRead})) {
        DWORD err = GetLastError();
        if (IsAppAsarHandle(hFile)) {
            PatchBootScript((char*)lpBuffer, *lpNumberOfBytesRead);
        }
        SetLastError(err);
    }

    return ok;
}

// ---------------------------------------------------------------------------

static void LoadSettings() {
    PCWSTR backdrop = Wh_GetStringSetting(L"backdrop");
    if (wcscmp(backdrop, L"tabbed") == 0) {
        g_material = L"tabbed";
    } else if (wcscmp(backdrop, L"acrylic") == 0) {
        g_material = L"acrylic";
    } else {
        g_material = L"mica";
    }
    Wh_FreeStringSetting(backdrop);
}

static bool IsBrowserProcess() {
    // Chromium child processes carry --type=; T3 Code's backend runs the same
    // exe as plain Node via ELECTRON_RUN_AS_NODE.
    if (wcsstr(GetCommandLineW(), L"--type=")) {
        return false;
    }
    wchar_t v[8];
    if (GetEnvironmentVariableW(L"ELECTRON_RUN_AS_NODE", v, ARRAYSIZE(v))) {
        return false;
    }
    return true;
}

BOOL Wh_ModInit() {
    if (!IsBrowserProcess()) {
        return FALSE;
    }

    LoadSettings();
    Wh_Log(L"Init, material=%s", g_material);

    HMODULE kernelBase = GetModuleHandleW(L"kernelbase.dll");
    Wh_SetFunctionHook((void*)GetProcAddress(kernelBase, "ReadFile"),
                       (void*)ReadFile_Hook, (void**)&ReadFile_Original);

    return TRUE;
}

void Wh_ModUninit() {
    Wh_Log(L"Uninit");
}
