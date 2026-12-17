"""Run a Node reference client and the real daemon as sibling processes.
Only the socket creation is replaced with a pre-connected AF_UNIX pair.
"""
import pathlib
import socket
import subprocess
import tempfile
import signal

with tempfile.TemporaryDirectory(prefix="judgebox-node-pair-") as directory:
    server, client = socket.socketpair()
    daemon = subprocess.Popen(
        ["build/test_socketpair_daemon", str(server.fileno()), str(pathlib.Path(directory) / "workspaces")],
        pass_fds=(server.fileno(),),
    )
    server.close()
    try:
        subprocess.run(
            ["node", "tests/test_backend_core_integration.js", "--fd", str(client.fileno())],
            pass_fds=(client.fileno(),), check=True, timeout=45,
        )
    finally:
        client.close()
        if daemon.poll() is None:
            daemon.send_signal(signal.SIGTERM)
        try:
            status = daemon.wait(timeout=30)
        except subprocess.TimeoutExpired:
            daemon.kill()
            daemon.wait()
            raise
        if status != 0:
            raise RuntimeError(f"Daemon shutdown failed: {status}")
    assert not any((pathlib.Path(directory) / "workspaces").iterdir()), "Workspace cleanup"
