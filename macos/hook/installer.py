#!/usr/bin/env python3
"""Adds the Liquid Glass hook to a closed copy of T3 Code, or removes it.

How it works: `package.json` inside `app.asar` names the script Electron starts with. The installer
points that entry at `t3-hook.cjs`, which it places next to the archive; that loader applies
`hook.cjs` and then starts T3 Code's own script. The new entry is padded to the old length, so
nothing else in the archive moves, and no binary is modified or re-signed.

The original bytes and the archive's hash are kept in `t3-hook-backup.json`, so uninstalling
restores `app.asar` byte for byte.
"""

import argparse
import hashlib
import json
import os
import re
import struct
import subprocess
import sys
from pathlib import Path, PurePosixPath

HERE = Path(__file__).resolve().parent

# Path of the loader as seen from inside app.asar.
LOADER_ENTRY = '../t3-hook.cjs'

LOADER_TEMPLATE = """\
'use strict';
const path = require('path');

try {
  const electron = require('electron');
  const patched = require('./t3-hook-feature.cjs')(electron);
  const cached = require.cache[require.resolve('electron')];
  delete cached.exports;
  cached.exports = patched;
} catch (error) {
  console.error('[t3-hook] not applied', error);
}

require(path.join(__dirname, 'app.asar', __MAIN__));
"""

# Electron marks its fuses with this string. After it come a version byte, the number of fuses, and
# one character per fuse: '0' is off. The fifth fuse checks app.asar's integrity.
FUSE_SENTINEL = b'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'
FUSE_VERSION = 1
ASAR_INTEGRITY_FUSE = 4


class InstallError(Exception):
    """A reason to stop that the user can act on."""


class App:
    """Paths inside a T3 Code app bundle."""

    def __init__(self, bundle):
        self.bundle = bundle.resolve()
        self.executables = self.bundle / 'Contents/MacOS'
        self.electron = (
            self.bundle / 'Contents/Frameworks/Electron Framework.framework/Electron Framework'
        )
        resources = self.bundle / 'Contents/Resources'
        self.archive = resources / 'app.asar'
        self.backup = resources / 't3-hook-backup.json'
        self.loader = resources / 't3-hook.cjs'
        self.hook = resources / 't3-hook-feature.cjs'
        # Older installations included a renderer lens; remove it on upgrade or uninstall.
        self.legacy_lens = resources / 't3-hook-lens.cjs'


# ---------- files ----------


def write_atomically(path, data):
    temporary = path.with_name(path.name + '.tmp')
    temporary.write_bytes(data)
    os.replace(temporary, path)


def overwrite_bytes(path, offset, data):
    with path.open('r+b') as file:
        file.seek(offset)
        file.write(data)
        file.flush()
        os.fsync(file.fileno())


def replace_at(data, offset, replacement):
    return data[:offset] + replacement + data[offset + len(replacement) :]


def sha256(data):
    return hashlib.sha256(data).hexdigest()


# ---------- checks ----------


def require_app_closed(app):
    processes = subprocess.check_output(['ps', '-axo', 'command='], text=True)
    if f'{app.executables}/' in processes:
        raise InstallError('Close this app before continuing')


def require_integrity_check_disabled(app):
    """With this fuse on, Electron refuses to start from a changed app.asar."""
    binary = app.electron.read_bytes()
    fuse_wires = [match.end() for match in re.finditer(FUSE_SENTINEL, binary)]

    def is_disabled(wire):
        version, count = binary[wire], binary[wire + 1]
        return (
            version == FUSE_VERSION
            and count > ASAR_INTEGRITY_FUSE
            and binary[wire + 2 + ASAR_INTEGRITY_FUSE] == ord('0')
        )

    if not fuse_wires or not all(is_disabled(wire) for wire in fuse_wires):
        raise InstallError('Integrity fuse enabled or unreadable')


# ---------- app.asar ----------


def find_package_json(archive):
    """Returns the offset and raw bytes of the app's package.json inside the archive."""
    header_size = struct.unpack_from('<I', archive, 4)[0]
    json_size = struct.unpack_from('<I', archive, 12)[0]
    header = json.loads(archive[16 : 16 + json_size])

    entry = header['files']['package.json']
    offset = 8 + header_size + int(entry['offset'])
    return offset, archive[offset : offset + entry['size']]


def point_main_at_loader(package_json, main):
    """Replaces the value of "main" in package.json without changing its length."""
    matches = list(re.finditer(rb'"main"\s*:\s*("(?:[^"\\]|\\.)*")', package_json))
    if len(matches) != 1 or json.loads(matches[0][1]) != main:
        raise InstallError('Ambiguous main')

    start, end = matches[0].span(1)
    replacement = json.dumps(LOADER_ENTRY).encode()
    if len(replacement) > end - start:
        raise InstallError('Main too short')

    patched = replace_at(package_json, start, replacement.ljust(end - start))
    json.loads(patched)  # must still be valid
    return patched


def require_safe_main(main):
    path = PurePosixPath(main)
    if path.is_absolute() or '..' in path.parts:
        raise InstallError('Unsafe main')


# ---------- commands ----------


def patch_archive(app, archive, offset, package_json, main):
    """Points the archive at the loader. The backup and loader must exist before this runs."""
    patched = point_main_at_loader(package_json, main)
    backup = {
        'main': main,
        'offset': offset,
        'bytes': package_json.hex(),
        'patched': patched.hex(),
        'sha256': sha256(archive),
    }
    write_atomically(app.backup, json.dumps(backup).encode())
    write_hook_files(app, main)
    overwrite_bytes(app.archive, offset, patched)


def write_hook_files(app, main):
    loader = LOADER_TEMPLATE.replace('__MAIN__', json.dumps(main))
    write_atomically(app.hook, (HERE / 'hook.cjs').read_bytes())
    write_atomically(app.loader, loader.encode())
    app.legacy_lens.unlink(missing_ok=True)


def install(app):
    """Installs the hook, or updates its files when it is already installed."""
    require_integrity_check_disabled(app)
    archive = app.archive.read_bytes()
    offset, package_json = find_package_json(archive)
    main = json.loads(package_json)['main']

    if main == LOADER_ENTRY:
        backup = json.loads(app.backup.read_text())
        original = replace_at(archive, backup['offset'], bytes.fromhex(backup['bytes']))
        if sha256(original) != backup['sha256']:
            raise InstallError('Backup mismatch')
        write_hook_files(app, backup['main'])
    else:
        if any(path.exists() for path in (app.backup, app.loader, app.hook)):
            raise InstallError('Hook file collision')
        require_safe_main(main)
        patch_archive(app, archive, offset, package_json, main)

    print('Installed', app.bundle)


def uninstall(app):
    """Restores the original app.asar and removes the hook's files."""
    if not app.backup.exists():
        raise InstallError('The hook is not installed')

    backup = json.loads(app.backup.read_text())
    offset = backup['offset']
    original = bytes.fromhex(backup['bytes'])
    patched = bytes.fromhex(backup['patched'])

    archive = app.archive.read_bytes()
    if archive[offset : offset + len(original)] not in (original, patched):
        raise InstallError('Archive changed; refusing restoration')
    if sha256(replace_at(archive, offset, original)) != backup['sha256']:
        raise InstallError('Archive differs from backup; refusing restoration')

    overwrite_bytes(app.archive, offset, original)
    for path in (app.loader, app.hook, app.legacy_lens):
        path.unlink(missing_ok=True)
    app.backup.unlink()  # last, so an interrupted uninstall can be run again
    print('Restored original archive SHA256', backup['sha256'])


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('action', choices=['install', 'uninstall'])
    parser.add_argument('app', type=Path, help='path to the T3 Code app')
    parser.add_argument(
        '--opened-once',
        action='store_true',
        help='confirm the app has been opened since it was installed or updated',
    )
    options = parser.parse_args()
    app = App(options.app)

    try:
        require_app_closed(app)
        if options.action == 'uninstall':
            uninstall(app)
        elif not options.opened_once:
            raise InstallError('Open the fresh app once first, then pass --opened-once')
        else:
            install(app)
    except PermissionError:
        sys.exit('Allow your terminal in System Settings > Privacy & Security > App Management.')
    except Exception as error:  # unexpected archive contents should read as a message, too
        sys.exit(str(error) or repr(error))


if __name__ == '__main__':
    main()
