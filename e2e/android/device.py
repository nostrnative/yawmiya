"""Thin adb + uiautomator wrapper used by the Android E2E suite.

Everything goes through `adb`; no Appium. The app is a Tauri WebView, whose
DOM is exposed to uiautomator as accessibility nodes, so we can find buttons
and inputs by their visible text / hint.
"""

from __future__ import annotations

import os
import re
import shlex
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Iterable

ADB = os.environ.get(
    "ADB", str(Path.home() / "Library/Android/sdk/platform-tools/adb")
)
PKG = "com.hath.yawmiya"
ACTIVITY = f"{PKG}/.MainActivity"


@dataclass(frozen=True)
class Node:
    text: str
    desc: str
    hint: str
    cls: str
    clickable: bool
    bounds: tuple[int, int, int, int]

    @property
    def center(self) -> tuple[int, int]:
        x1, y1, x2, y2 = self.bounds
        return (x1 + x2) // 2, (y1 + y2) // 2

    @property
    def label(self) -> str:
        return " ".join(p for p in (self.text, self.desc, self.hint) if p)


_NODE_RE = re.compile(r"<node [^>]*>")
# uiautomator quotes attribute values with ' when the value contains ".
_ATTR_RE = re.compile(r"""([a-z-]+)=(?:"([^"]*)"|'([^']*)')""")


def _unescape(s: str) -> str:
    return (
        s.replace("&quot;", '"')
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
    )


class Device:
    def __init__(self, artifacts: Path, serial: str | None = None):
        # Explicit serial for multi-device runs; otherwise adb uses ANDROID_SERIAL.
        self.serial = serial
        self.artifacts = artifacts
        artifacts.mkdir(parents=True, exist_ok=True)
        out = self.adb("shell", "wm", "size").stdout
        m = re.search(r"(\d+)x(\d+)", out)
        self.width, self.height = (int(m.group(1)), int(m.group(2))) if m else (1080, 2424)

    # ---------- low level ----------

    def adb(
        self, *args: str, timeout: float = 60, check: bool = False, retries: int = 3
    ) -> subprocess.CompletedProcess:
        """Run adb, retrying when the emulator stalls (host under load)."""
        last: Exception | None = None
        for attempt in range(retries):
            try:
                target = ["-s", self.serial] if self.serial else []
                return subprocess.run(
                    [ADB, *target, *args],
                    capture_output=True,
                    text=True,
                    timeout=timeout,
                    check=check,
                )
            except subprocess.TimeoutExpired as e:
                last = e
                time.sleep(5 * (attempt + 1))
        raise TimeoutError(f"adb {' '.join(args)} timed out {retries}x") from last

    def shell(self, cmd: str, timeout: float = 60) -> str:
        return self.adb("shell", cmd, timeout=timeout).stdout

    def nodes(self) -> list[Node]:
        for _ in range(3):
            self.adb("shell", "uiautomator dump /sdcard/ui.xml >/dev/null 2>&1", timeout=90)
            xml = self.shell("cat /sdcard/ui.xml")
            if "<hierarchy" in xml:
                break
            time.sleep(0.5)
        out: list[Node] = []
        for m in _NODE_RE.finditer(xml):
            a = {k: (v1 or v2) for k, v1, v2 in _ATTR_RE.findall(m.group(0))}
            b = re.findall(r"\d+", a.get("bounds", "[0,0][0,0]"))
            out.append(
                Node(
                    text=_unescape(a.get("text", "")),
                    desc=_unescape(a.get("content-desc", "")),
                    hint=_unescape(a.get("hint", "")),
                    cls=a.get("class", ""),
                    clickable=a.get("clickable") == "true",
                    bounds=tuple(int(x) for x in b[:4]),  # type: ignore[arg-type]
                )
            )
        return out

    def dump_raw(self, name: str) -> Path:
        self.adb("shell", "uiautomator dump /sdcard/ui.xml >/dev/null 2>&1", timeout=90)
        path = self.artifacts / f"{name}.xml"
        path.write_text(self.shell("cat /sdcard/ui.xml"))
        return path

    def texts(self) -> list[str]:
        return [n.label for n in self.nodes() if n.label]

    def screenshot(self, name: str) -> Path:
        path = self.artifacts / f"{name}.png"
        try:
            with open(path, "wb") as f:
                subprocess.run([ADB, *(["-s", self.serial] if self.serial else []), "exec-out", "screencap", "-p"], stdout=f, timeout=60)
        except subprocess.TimeoutExpired:
            pass
        return path

    # ---------- queries ----------

    def find(
        self,
        needle: str | None = None,
        *,
        exact: bool = False,
        cls: str | None = None,
        pred: Callable[[Node], bool] | None = None,
        nodes: Iterable[Node] | None = None,
    ) -> Node | None:
        for n in nodes if nodes is not None else self.nodes():
            if cls and cls not in n.cls:
                continue
            if needle is not None:
                hay = [n.text, n.desc, n.hint]
                if exact:
                    if needle not in hay:
                        continue
                elif not any(needle.lower() in h.lower() for h in hay):
                    continue
            if pred and not pred(n):
                continue
            if n.bounds[2] - n.bounds[0] <= 0 or n.bounds[3] - n.bounds[1] <= 0:
                continue
            return n
        return None

    def has(self, needle: str, **kw) -> bool:
        return self.find(needle, **kw) is not None

    def wait_for(
        self, needle: str, timeout: float = 30, interval: float = 1.0, **kw
    ) -> Node | None:
        deadline = time.time() + timeout
        while time.time() < deadline:
            n = self.find(needle, **kw)
            if n:
                return n
            time.sleep(interval)
        return None

    def wait_gone(self, needle: str, timeout: float = 30, **kw) -> bool:
        deadline = time.time() + timeout
        while time.time() < deadline:
            if not self.find(needle, **kw):
                return True
            time.sleep(1)
        return False

    def wait_any(self, needles: list[str], timeout: float = 30) -> str | None:
        deadline = time.time() + timeout
        while time.time() < deadline:
            nodes = self.nodes()
            for needle in needles:
                if self.find(needle, nodes=nodes):
                    return needle
            time.sleep(1)
        return None

    # ---------- actions ----------

    def tap(self, x: int, y: int, settle: float = 0.8) -> None:
        self.shell(f"input tap {x} {y}")
        time.sleep(settle)

    def tap_node(self, n: Node, settle: float = 0.8) -> None:
        self.tap(*n.center, settle=settle)

    def tap_text(self, needle: str, timeout: float = 10, settle: float = 1.0, **kw) -> bool:
        n = self.wait_for(needle, timeout=timeout, **kw)
        if not n:
            return False
        self.tap_node(n, settle=settle)
        return True

    def keyboard_shown(self) -> bool:
        return "mInputShown=true" in self.shell("dumpsys input_method | grep mInputShown")

    def hide_keyboard(self) -> None:
        # BACK is consumed by the IME when it is visible, so it never navigates.
        # (ESCAPE would reach the WebView and close Radix dialogs.)
        if self.keyboard_shown():
            self.shell("input keyevent 4")
            time.sleep(0.7)

    def type_text(self, text: str) -> None:
        # `input text` treats %s as space; spaces must be encoded that way.
        encoded = text.replace(" ", "%s")
        self.shell(f"input text {shlex.quote(encoded)}")
        time.sleep(0.5)

    def clear_focused(self) -> None:
        self.shell("input keycombination 113 29")  # ctrl+a
        self.shell("input keyevent 67")  # del
        time.sleep(0.3)

    def fill(self, field: Node, text: str, clear: bool = True) -> None:
        """Type into an input and verify the value; retry once (IME can drop keys under load)."""
        for _ in range(2):
            self.tap_node(field, settle=0.6)
            if clear:
                self.clear_focused()
            self.type_text(text)
            time.sleep(0.5)
            same = self.find(
                pred=lambda n: "EditText" in n.cls and abs(n.center[1] - field.center[1]) < 30
            )
            if same is None or same.text == text:
                return
        raise AssertionError(f"typed text did not stick: expected {text!r}")

    def back(self) -> None:
        self.shell("input keyevent 4")
        time.sleep(1)

    # ---------- app lifecycle ----------

    def install(self, apk: Path) -> str:
        return self.adb("install", "-r", str(apk), timeout=300).stdout.strip()

    def clear_app(self) -> None:
        self.shell(f"pm clear {PKG}")

    def launch(self) -> None:
        self.shell(f"am start -n {ACTIVITY}")
        time.sleep(3)

    def force_stop(self) -> None:
        self.shell(f"am force-stop {PKG}")
        time.sleep(1)

    def app_running(self) -> bool:
        return bool(self.shell(f"pidof {PKG}").strip())

    def clear_logcat(self) -> None:
        self.adb("logcat", "-c")

    def crashes(self) -> list[str]:
        """Crashes of the app process only (uiautomator itself can time out under load)."""
        out: list[str] = []
        crash_buf = self.adb("logcat", "-d", "-b", "crash", timeout=60).stdout.splitlines()
        for i, line in enumerate(crash_buf):
            if "FATAL EXCEPTION" in line:
                block = "\n".join(crash_buf[i : i + 4])
                if f"Process: {PKG}" in block:
                    out.append(block)
        main = self.adb("logcat", "-d", timeout=60).stdout
        pat = re.compile(r"ANR in " + re.escape(PKG) + r"|Fatal signal .*" + re.escape(PKG))
        out += [l for l in main.splitlines() if pat.search(l)]
        pids = self.shell(f"pidof {PKG}").split()
        out += [l for l in main.splitlines() if "panicked at" in l and any(f" {p} " in l for p in pids)]
        return out
