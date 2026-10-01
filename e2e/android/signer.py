"""Process manager for the dev relay and the prototype NIP-46 signer.

Both come from `nostrnative/examples/dev_signer.rs`:
- one long-lived process hosts the relay (`--relay-only`), so events survive
  signer restarts;
- the signer process is started / stopped per scenario with different
  behaviours (latency, denials, auth_url, revocation).
"""

from __future__ import annotations

import os
import re
import subprocess
import time
from pathlib import Path

NOSTRNATIVE = Path(
    os.environ.get("NOSTRNATIVE_DIR", Path(__file__).resolve().parents[3] / "nostrnative")
)
RELAY_PORT = int(os.environ.get("E2E_RELAY_PORT", "7777"))
HOST_RELAY = f"ws://127.0.0.1:{RELAY_PORT}"
# 10.0.2.2 is the host loopback as seen from the Android emulator.
DEVICE_RELAY = os.environ.get("E2E_DEVICE_RELAY", f"ws://10.0.2.2:{RELAY_PORT}")


def build() -> None:
    subprocess.run(
        ["cargo", "build", "--example", "dev_signer"],
        cwd=NOSTRNATIVE,
        check=True,
        capture_output=True,
    )


def _binary() -> Path:
    return NOSTRNATIVE / "target/debug/examples/dev_signer"


class Proc:
    def __init__(self, args: list[str], log: Path):
        self.log_path = log
        self._log = open(log, "a", buffering=1)
        self._log.write(f"\n===== start {' '.join(args)} =====\n")
        self.p = subprocess.Popen(
            [str(_binary()), *args],
            stdout=self._log,
            stderr=subprocess.STDOUT,
            cwd=NOSTRNATIVE,
        )
        self._start_offset = log.stat().st_size

    def output(self) -> str:
        return self.log_path.read_text()[self._start_offset - 1 :]

    def wait_ready(self, timeout: float = 20) -> None:
        deadline = time.time() + timeout
        while time.time() < deadline:
            if "READY" in self.output():
                return
            if self.p.poll() is not None:
                raise RuntimeError(f"process exited early:\n{self.output()}")
            time.sleep(0.2)
        raise TimeoutError(f"not ready after {timeout}s:\n{self.output()}")

    def stop(self) -> None:
        if self.p.poll() is None:
            self.p.terminate()
            try:
                self.p.wait(5)
            except subprocess.TimeoutExpired:
                self.p.kill()
        self._log.flush()


class Relay(Proc):
    def __init__(self, log: Path):
        super().__init__(["--relay-only", "--local-relay", str(RELAY_PORT)], log)
        self.wait_ready()


class Signer(Proc):
    def __init__(self, state: Path, log: Path, *extra: str, relays: list[str] | None = None):
        args = ["--state", str(state)]
        for r in relays or [HOST_RELAY]:
            args += ["--relay", r]
        args += ["--advertise", DEVICE_RELAY, *extra]
        super().__init__(args, log)
        self.wait_ready()
        self.state = state

    @property
    def bunker_uri(self) -> str:
        m = re.search(r"BUNKER_URI=(\S+)", self.output())
        if not m:
            raise RuntimeError("signer did not print a bunker URI")
        return m.group(1)

    @property
    def user_npub(self) -> str:
        m = re.search(r"user\s+npub\s*:\s*(\S+)", self.output())
        return m.group(1) if m else ""

    def count(self, pattern: str) -> int:
        return len(re.findall(pattern, self.output()))

    def authorized_clients(self) -> list[str]:
        f = self.state / "authorized.txt"
        return [l for l in f.read_text().splitlines() if l.strip()] if f.exists() else []


def revoke(state: Path, client_hex: str) -> str:
    out = subprocess.run(
        [str(_binary()), "--state", str(state), "--revoke", client_hex],
        capture_output=True,
        text=True,
        cwd=NOSTRNATIVE,
    )
    return out.stdout.strip()
