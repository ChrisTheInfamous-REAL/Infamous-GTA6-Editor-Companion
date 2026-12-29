"""Verify GarlicTransfer v0.4.33 safety hotfix in poc/dt_source.py."""
import io
import socket
import struct
import sys
import types
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

# Allow offline test execution on hosts without cryptography installed.
try:
    import cryptography  # noqa: F401
except ModuleNotFoundError:
    stub = types.ModuleType("poc.dt_psk_client")
    stub.command_header = lambda *a, **k: b""
    stub.derive_keys = lambda *a, **k: (b"", b"", b"", b"")
    stub.recv_exact = lambda sock, n: sock.recv(n)
    stub.recv_record = lambda *a, **k: b""
    stub.send_record = lambda *a, **k: None
    sys.modules["poc.dt_psk_client"] = stub

from poc import dt_source


class GlobalRegistryHotfixTests(unittest.TestCase):
    def test_global_registry_stops_both_channels_before_reading_body(self):
        for serve in (dt_source.serve_command, dt_source.serve_data):
            with self.subTest(channel=serve.__name__):
                session = dt_source.UploadSession()
                header = struct.pack("<BBHIQ", 0xB4, 2, 0x140, 0, 16)
                client, server = socket.socketpair()
                peer, other = socket.socketpair()
                with client, server, peer, other, session.connection(other), \
                     patch.object(dt_source, "derive_session", return_value=(None,) * 4), \
                     patch.object(dt_source, "recv_record", side_effect=[b"", header]) as read, \
                     patch.object(dt_source, "send_record") as send, \
                     patch.object(dt_source, "COMMAND_STATE", {}), \
                     patch.object(dt_source, "POWER_EVENT"), redirect_stdout(io.StringIO()) as output:
                    client.settimeout(1)
                    peer.settimeout(1)
                    client.sendall(bytes(64))
                    with self.assertRaises(dt_source.GlobalRegistryRequested), session.connection(server):
                        serve(server, "unused", 0)
                    self.assertEqual(read.call_count, 2)
                    send.assert_not_called()
                    self.assertEqual(len(client.recv(64)), 64)
                    self.assertEqual(client.recv(1), b"")
                    self.assertEqual(peer.recv(1), b"")
                    self.assertIn("Copy Console Settings", output.getvalue())
                    with self.assertRaises(dt_source.GlobalRegistryRequested), session.connection(server):
                        self.fail("Upload accepted a retry")


if __name__ == "__main__":
    unittest.main()
