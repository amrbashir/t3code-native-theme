import importlib.util
import json
from pathlib import Path
import struct
import tempfile
import unittest


spec = importlib.util.spec_from_file_location('installer', Path(__file__).parents[1] / 'installer.py')
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


class InstallerTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.app = installer.App(Path(self.folder.name) / 'T3 Code.app')
        self.app.archive.parent.mkdir(parents=True)
        package = json.dumps({'main': 'apps/desktop/dist-electron/boot.cjs'}).encode()
        header = json.dumps({'files': {'package.json': {'offset': '0', 'size': len(package)}}}).encode()
        self.original = struct.pack('<4I', 4, 8 + len(header), 4 + len(header), len(header)) + header + package
        self.app.archive.write_bytes(self.original)
        self.app.electron.parent.mkdir(parents=True)
        self.app.electron.write_bytes(installer.FUSE_SENTINEL + bytes([1, 8]) + b'11110111')

    def test_fresh_install_has_only_native_hook_and_restores_archive(self):
        installer.install(self.app)
        self.assertTrue(self.app.hook.exists())
        self.assertTrue(self.app.loader.exists())
        self.assertFalse(self.app.legacy_lens.exists())
        _, package = installer.find_package_json(self.app.archive.read_bytes())
        self.assertEqual(json.loads(package)['main'], installer.LOADER_ENTRY)
        self.assertEqual(len(self.original), self.app.archive.stat().st_size)
        installer.uninstall(self.app)
        self.assertEqual(self.original, self.app.archive.read_bytes())
        self.assertFalse(self.app.backup.exists())
        self.assertFalse(self.app.hook.exists())
        self.assertFalse(self.app.loader.exists())

    def test_upgrade_removes_legacy_lens_without_changing_archive_or_backup(self):
        installer.install(self.app)
        archive, backup = self.app.archive.read_bytes(), self.app.backup.read_bytes()
        self.app.legacy_lens.write_text('old renderer lens')
        self.app.hook.write_text('old hook with lens injection')
        installer.install(self.app)
        self.assertFalse(self.app.legacy_lens.exists())
        self.assertEqual(self.app.hook.read_bytes(), (installer.HERE / 'hook.cjs').read_bytes())
        self.assertEqual(archive, self.app.archive.read_bytes())
        self.assertEqual(backup, self.app.backup.read_bytes())

    def test_uninstall_also_cleans_up_legacy_lens(self):
        installer.install(self.app)
        self.app.legacy_lens.write_text('old renderer lens')
        installer.uninstall(self.app)
        self.assertFalse(self.app.legacy_lens.exists())
        self.assertEqual(self.original, self.app.archive.read_bytes())


if __name__ == '__main__':
    unittest.main()
