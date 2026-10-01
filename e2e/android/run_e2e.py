#!/usr/bin/env python3
"""Android end-to-end suite for Yawmiya, driven over adb.

Exercises the real APK on an emulator against a local relay and a prototype
NIP-46 signer (nostrnative/examples/dev_signer.rs):

  bunker login, identity page, relay settings, public + private event
  create / edit / delete, all calendar views, app restart + session
  reconnect without the one-time secret, slow signer, offline signer with
  pending-event retry, signer denial, revoked client, QR (nostrconnect)
  pairing, local-key account, account switching and removal.

Usage:
  python3 e2e/android/run_e2e.py [--apk PATH] [--only NAME[,NAME]] [--keep]

Artifacts (screenshots, signer/relay logs, report.json) go to
e2e/android/artifacts/<timestamp>/.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import traceback
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import signer as sg  # noqa: E402
from device import Device, Node  # noqa: E402

ROOT = HERE.parents[1]
DEFAULT_APK = (
    ROOT
    / "src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-arm64-v8a-release.apk"
)
STAMP = time.strftime("%Y%m%d-%H%M%S")
RUN_ID = time.strftime("%H%M%S")


class StepFailed(AssertionError):
    pass


def check(cond: object, msg: str) -> None:
    if not cond:
        raise StepFailed(msg)


@dataclass
class Result:
    name: str
    ok: bool
    seconds: float
    detail: str = ""
    screenshot: str = ""


@dataclass
class Ctx:
    dev: Device
    art: Path
    relay: sg.Relay | None = None
    signer: sg.Signer | None = None
    signer_state: Path = field(default_factory=Path)
    titles: dict[str, str] = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)

    def note(self, msg: str) -> None:
        print(f"      note: {msg}")
        self.notes.append(msg)

    def start_signer(self, *extra: str, state: Path | None = None, relays: list[str] | None = None) -> sg.Signer:
        if self.signer:
            self.signer.stop()
        self.signer = sg.Signer(
            state or self.signer_state, self.art / "signer.log", *extra, relays=relays
        )
        return self.signer


# ---------------------------------------------------------------- UI helpers

CAL_MARKER = "All Events"


def on_calendar(dev: Device) -> bool:
    return dev.has(CAL_MARKER)


def go_calendar(dev: Device, tries: int = 5) -> None:
    for _ in range(tries):
        if on_calendar(dev):
            return
        dev.hide_keyboard()
        if dev.has("Cancel", exact=True):
            dev.tap_text("Cancel", exact=True)
            continue
        dev.back()
    check(on_calendar(dev), "could not return to the calendar view")


def open_settings(dev: Device) -> None:
    go_calendar(dev)
    dev.tap(int(dev.width * 0.916), int(dev.height * 0.091), settle=2)
    check(dev.wait_for("Identity & Keys", timeout=10), "settings did not open")


def edit_texts(dev: Device) -> list[Node]:
    return [n for n in dev.nodes() if "EditText" in n.cls]


def plus_button(dev: Device) -> tuple[int, int]:
    nodes = dev.nodes()
    cands = [
        n
        for n in nodes
        if n.clickable
        and not n.label
        and n.center[0] > dev.width * 0.88
        and dev.height * 0.12 < n.center[1] < dev.height * 0.2
    ]
    if cands:
        return cands[0].center
    return int(dev.width * 0.943), int(dev.height * 0.148)


def login_bunker(ctx: Ctx, uri: str, timeout: float = 90) -> str | None:
    dev = ctx.dev
    check(dev.tap_text("Bunker URL", timeout=15), "no Bunker URL tab")
    field_ = None
    for _ in range(5):
        fields = edit_texts(dev)
        if fields:
            field_ = fields[-1]
            break
        time.sleep(1)
    check(field_, "bunker input not found")
    dev.fill(field_, uri)
    dev.hide_keyboard()
    check(dev.tap_text("Connect to Signer", timeout=5), "no connect button")
    t0 = time.time()
    outcome = dev.wait_any([CAL_MARKER, "Timed out", "error", "Invalid", "unauthorized"], timeout=timeout)
    ctx.note(f"bunker handshake + first render took {time.time() - t0:.1f}s after tapping Connect")
    return outcome


def set_local_relays(ctx: Ctx) -> None:
    dev = ctx.dev
    open_settings(dev)
    check(dev.tap_text("Sync & Data", timeout=10), "no Sync & Data entry")
    check(dev.wait_for("Connected Relays", timeout=10), "relay page did not open")
    fields = [n for n in edit_texts(dev) if n.center[1] > dev.find("Connected Relays").center[1]]
    check(fields, "new relay input not found")
    dev.fill(fields[0], sg.DEVICE_RELAY)
    dev.hide_keyboard()
    check(dev.tap_text("Add", exact=True, timeout=5), "no Add button")
    for _ in range(10):
        nodes = dev.nodes()
        public = [n for n in nodes if n.text.startswith("wss://")]
        if not public:
            break
        row_y = public[0].center[1]
        trash = [
            n for n in nodes
            if n.clickable and not n.label and abs(n.center[1] - row_y) < 40 and n.center[0] > dev.width * 0.7
        ]
        x, y = trash[0].center if trash else (int(dev.width * 0.89), row_y)
        dev.tap(x, y)
    check(dev.wait_for("Connected Relays (1)", timeout=5), "relay list not reduced to the local relay")
    check(dev.has(sg.DEVICE_RELAY), "local relay not listed")
    go_calendar(dev)


def create_event(ctx: Ctx, title: str, private: bool = False, wait: float = 120) -> None:
    dev = ctx.dev
    go_calendar(dev)
    dev.tap(*plus_button(dev), settle=2)
    check(dev.wait_for("Create Event", timeout=10), "create modal did not open")
    if private:
        label = dev.find("Public Event")
        check(label, "visibility toggle not found")
        nodes = dev.nodes()
        sw = dev.find(
            pred=lambda n: ("Switch" in n.cls or "CheckBox" in n.cls or "Toggle" in n.cls)
            and abs(n.center[1] - label.center[1]) < 80,
            nodes=nodes,
        )
        x, y = sw.center if sw else (int(dev.width * 0.84), label.center[1])
        dev.tap(x, y)
        check(dev.wait_for("Private Event", timeout=5), "event did not switch to private")
    title_field = dev.find(pred=lambda n: "EditText" in n.cls and "Event name" in n.hint) or (
        edit_texts(dev)[0] if edit_texts(dev) else None
    )
    check(title_field, "title input not found")
    dev.fill(title_field, title)
    dev.hide_keyboard()
    check(dev.tap_text("Create", exact=True, timeout=5), "no Create button")
    check(dev.wait_gone("Create Event", timeout=wait), f"create modal still open after {wait}s")
    check(event_visible(ctx, title), f"'{title}' not shown on the calendar")


def event_visible(ctx: Ctx, title: str, timeout: float = 60) -> bool:
    """Month cells collapse extra events into "+N"; Day view lists them all."""
    dev = ctx.dev
    go_calendar(dev)
    if dev.wait_for(title, timeout=5):
        return True
    dev.tap_text("Day", exact=True)
    found = dev.wait_for(title, timeout=timeout) is not None
    dev.tap_text("Month", exact=True)
    return found


def open_event(ctx: Ctx, title: str) -> str:
    dev = ctx.dev
    check(dev.tap_text(title, timeout=30), f"event '{title}' not found")
    which = dev.wait_any(["Edit Event", "Event Invitation"], timeout=10)
    check(which, f"no modal opened for '{title}'")
    return which  # type: ignore[return-value]


# ---------------------------------------------------------------- scenarios


def s_bunker_login(ctx: Ctx) -> None:
    dev = ctx.dev
    dev.force_stop()
    dev.clear_app()
    dev.clear_logcat()
    dev.launch()
    check(dev.wait_for("Welcome Back", timeout=30), "login screen not shown")
    s = ctx.start_signer("--reset")
    outcome = login_bunker(ctx, s.bunker_uri)
    check(outcome == CAL_MARKER, f"bunker login failed: {outcome!r}")
    check(s.count(r"connect secret=yes") == 1, "signer did not see exactly one connect with the secret")
    check(s.count(r"ack \(client") == 1, "signer did not ack once")
    check(len(s.authorized_clients()) == 1, "client not authorized at the signer")


def s_identity_page(ctx: Ctx) -> None:
    dev = ctx.dev
    open_settings(dev)
    check(dev.tap_text("Identity & Keys"), "no identity entry")
    check(dev.wait_for("Remote signer (NIP-46)", timeout=10), "identity page does not show the remote signer")
    texts = " ".join(dev.texts())
    check("secret=" not in texts, "bunker secret is visible on the identity page")
    check("PRIVATE KEY (NSEC)" not in texts.upper(), "nsec field shown for a bunker account")
    check(ctx.signer and ctx.signer.user_npub[:12] in texts, "npub on the identity page does not match the signer user")
    go_calendar(dev)


def s_local_relays(ctx: Ctx) -> None:
    set_local_relays(ctx)


def s_create_public(ctx: Ctx) -> None:
    title = f"E2E Public {RUN_ID}"
    before = ctx.signer.count(r"sign_event kind=31923")
    create_event(ctx, title)
    ctx.titles["public"] = title
    time.sleep(3)
    check(ctx.signer.count(r"sign_event kind=31923") > before, "signer never signed the public event")


def s_create_private(ctx: Ctx) -> None:
    title = f"E2E Secret {RUN_ID}"
    enc_before = ctx.signer.count(r"nip44_encrypt")
    create_event(ctx, title, private=True)
    ctx.titles["private"] = title
    time.sleep(3)
    check(ctx.signer.count(r"nip44_encrypt") >= enc_before + 2, "title/description were not encrypted by the signer")


def s_views(ctx: Ctx) -> None:
    dev = ctx.dev
    go_calendar(dev)
    for view in ["Week", "Day", "Year", "Month"]:
        check(dev.tap_text(view, exact=True, timeout=5), f"no {view} tab")
        time.sleep(2)
        check(dev.app_running(), f"app died in {view} view")
        check(on_calendar(dev), f"{view} view lost the toolbar")
        if view in ("Week", "Day", "Month"):
            check(dev.wait_for(ctx.titles["public"], timeout=15), f"public event missing in {view} view")
            check(not dev.find("0", exact=True), f"stray '0' rendered in {view} view")


def s_restart_reconnect(ctx: Ctx) -> None:
    dev = ctx.dev
    connects_before = ctx.signer.count(r"connect secret=no")
    dev.force_stop()
    dev.launch()
    check(dev.wait_for(CAL_MARKER, timeout=30), "calendar not shown after restart")
    check(dev.wait_for(ctx.titles["public"], timeout=60), "public event missing after restart")
    t0 = time.time()
    check(dev.wait_for(ctx.titles["private"], timeout=90), "private event not decrypted after restart")
    ctx.note(f"private event decrypted {time.time() - t0:.1f}s after restart")
    check(ctx.signer.count(r"connect secret=no") > connects_before, "app did not reconnect without the secret")
    check(ctx.signer.count(r"nip44_decrypt") > 0, "signer was never asked to decrypt")
    settled = ctx.signer.count(r"nip44_decrypt")
    dev.tap_text("Week", exact=True)
    dev.tap_text("Month", exact=True)
    time.sleep(45)
    extra = ctx.signer.count(r"nip44_decrypt") - settled
    ctx.note(f"{extra} extra decrypt requests during 45s of navigation/refetch")
    check(extra <= 2, f"app re-decrypts already-decrypted events ({extra} extra requests)")


def s_cold_start_cycles(ctx: Ctx) -> None:
    """Repeated force-stop + launch: the path where the boot receiver used to crash."""
    dev = ctx.dev
    dev.adb("logcat", "-b", "crash", "-c")
    times = []
    for i in range(5):
        dev.force_stop()
        t0 = time.time()
        dev.launch()
        check(dev.wait_for(ctx.titles["public"], timeout=60), f"cycle {i + 1}: events not rendered")
        times.append(time.time() - t0)
        time.sleep(3)
        crashed = dev.crashes()
        check(not crashed, f"cycle {i + 1}: app crashed: {crashed[:1]}")
    ctx.note("cold start to first event: " + ", ".join(f"{t:.1f}s" for t in times))


def s_edit_event(ctx: Ctx) -> None:
    dev = ctx.dev
    go_calendar(dev)
    which = open_event(ctx, ctx.titles["public"])
    check(which == "Edit Event", f"own event opened as '{which}', expected edit modal")
    field_ = dev.find(pred=lambda n: "EditText" in n.cls and ctx.titles["public"] in n.text)
    check(field_, "title field not found in edit modal")
    new_title = ctx.titles["public"] + " v2"
    dev.fill(field_, new_title)
    dev.hide_keyboard()
    check(dev.tap_text("Update", exact=True, timeout=5), "no Update button")
    if dev.wait_for("Update Event", timeout=3):
        dev.tap_text("Save", exact=True)
    check(dev.wait_gone("Edit Event", timeout=120), "edit modal did not close")
    check(dev.wait_for(new_title, timeout=60), "edited title not shown")
    ctx.titles["public"] = new_title


def s_delete_event(ctx: Ctx) -> None:
    dev = ctx.dev
    go_calendar(dev)
    title = ctx.titles["private"]
    open_event(ctx, title)
    check(dev.tap_text("Delete", exact=True, timeout=5), "no Delete button")
    check(dev.wait_for("Delete Event", timeout=5), "delete confirmation not shown")
    nodes = dev.nodes()
    dels = [n for n in nodes if n.text == "Delete" and n.clickable]
    check(dels, "confirm button missing")
    dev.tap_node(dels[-1], settle=2)
    check(dev.wait_gone("Delete Event", timeout=120), "delete dialog did not close")
    check(dev.wait_gone(title, timeout=60), "deleted event still visible")
    dev.force_stop()
    dev.launch()
    check(dev.wait_for(ctx.titles["public"], timeout=60), "calendar did not reload")
    time.sleep(8)
    check(not dev.has(title), "deleted private event came back after restart")


def s_slow_signer(ctx: Ctx) -> None:
    s = ctx.start_signer("--delay-ms", "6000")
    title = f"E2E Slow {RUN_ID}"
    t0 = time.time()
    create_event(ctx, title, private=True, wait=180)
    ctx.titles["slow"] = title
    deadline = time.time() + 180
    while time.time() < deadline and s.count(r"-> #\d+ ok") < 4:
        time.sleep(2)
    signed = s.count(r"sign_event kind=31923")
    ctx.note(
        f"6s/request signer: UI updated optimistically, signer finished "
        f"{'' if signed else 'NOT '}{time.time() - t0:.0f}s after Create"
    )
    check(signed, "slow signer never signed the event")
    ctx.start_signer()


def s_offline_signer(ctx: Ctx) -> None:
    dev = ctx.dev
    ctx.signer.stop()
    title = f"E2E Offline {RUN_ID}"
    t0 = time.time()
    go_calendar(dev)
    dev.tap(*plus_button(dev), settle=2)
    check(dev.wait_for("Create Event", timeout=10), "create modal did not open")
    field_ = dev.find(pred=lambda n: "EditText" in n.cls and "Event name" in n.hint) or edit_texts(dev)[0]
    dev.fill(field_, title)
    dev.hide_keyboard()
    dev.tap_text("Create", exact=True)
    closed = dev.wait_gone("Create Event", timeout=150)
    ctx.note(f"with the signer offline the create modal {'closed' if closed else 'stayed open'} after {time.time() - t0:.0f}s")
    check(dev.app_running(), "app died while the signer was offline")
    banner = dev.wait_for("will be published when your signer is reachable", timeout=150)
    ctx.note("offline save " + ("showed" if banner else "did NOT show") + " the queued-for-retry notice")
    check(banner, "no feedback that the event was queued while the signer is offline")
    go_calendar(dev)
    check(dev.tap_text("Week", exact=True), "UI unresponsive while signer offline")
    dev.tap_text("Month", exact=True)
    dev.tap_text("Day", exact=True)
    shown = dev.wait_for(title, timeout=10)
    dev.tap_text("Month", exact=True)
    ctx.note(f"offline event {'is shown as pending' if shown else 'is NOT shown'} while the signer is down")
    s = ctx.start_signer()
    t1 = time.time()
    deadline = time.time() + 240
    while time.time() < deadline and s.count(r"sign_event kind=31923") == 0:
        time.sleep(3)
    published = s.count(r"sign_event kind=31923") > 0
    ctx.note(
        f"pending event {'was published' if published else 'was NOT published'} "
        f"{time.time() - t1:.0f}s after the signer came back"
    )
    check(published, "pending event never published after the signer came back")
    dev.force_stop()
    dev.launch()
    check(dev.wait_for(CAL_MARKER, timeout=30), "calendar not shown after restart")
    check(event_visible(ctx, title), "offline-created event missing after restart")


def s_signer_denies(ctx: Ctx) -> None:
    dev = ctx.dev
    s = ctx.start_signer("--deny", "kind:31923")
    title = f"E2E Denied {RUN_ID}"
    go_calendar(dev)
    dev.tap(*plus_button(dev), settle=2)
    check(dev.wait_for("Create Event", timeout=10), "create modal did not open")
    field_ = dev.find(pred=lambda n: "EditText" in n.cls and "Event name" in n.hint) or edit_texts(dev)[0]
    dev.fill(field_, title)
    dev.hide_keyboard()
    dev.tap_text("Create", exact=True)
    banner = dev.wait_for("your signer rejected the request", timeout=90)
    check(s.count("DENIED") > 0, "signer never received the sign request")
    check(banner, "no feedback that the signer rejected the event")
    check(dev.app_running(), "app died after a denied signature")
    dev.tap_text("Dismiss", timeout=5)
    check(dev.wait_gone("your signer rejected the request", timeout=10), "rejection notice cannot be dismissed")
    go_calendar(dev)
    ctx.note(
        "after a denial the event is "
        + ("still shown (pending retry)" if dev.wait_for(title, timeout=5) else "not shown")
    )
    ctx.titles["denied"] = title
    ctx.start_signer()


def s_revoked_client(ctx: Ctx) -> None:
    dev = ctx.dev
    clients = ctx.signer.authorized_clients()
    check(clients, "no authorized client to revoke")
    ctx.signer.stop()
    for c in clients:
        sg.revoke(ctx.signer_state, c)
    s = ctx.start_signer()
    dev.force_stop()
    dev.launch()
    check(dev.wait_for(CAL_MARKER, timeout=30), "calendar not shown")
    check(dev.wait_for(ctx.titles["public"], timeout=60), "public events must still load without the signer")
    deadline = time.time() + 60
    while time.time() < deadline and s.count("unauthorized") == 0:
        time.sleep(2)
    check(s.count("unauthorized") > 0, "signer never refused the revoked client")
    time.sleep(5)
    check(dev.app_running(), "app died after revocation")
    check(not dev.has(ctx.titles["slow"]), "private event decrypted although the client was revoked")
    ctx.note("revoked client: public events load, private events stay locked, no crash")


def _decode_qr(png: Path) -> str:
    import cv2  # type: ignore

    img = cv2.imread(str(png))
    det = cv2.QRCodeDetector()
    data, _, _ = det.detectAndDecode(img)
    if not data:
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        data, _, _ = det.detectAndDecode(cv2.threshold(gray, 128, 255, cv2.THRESH_BINARY)[1])
    return data


def s_qr_pairing(ctx: Ctx) -> None:
    dev = ctx.dev
    open_settings(dev)
    check(dev.tap_text("Switch Account"), "no account entry")
    check(dev.tap_text("Add New Account", timeout=10), "no add account button")
    check(dev.tap_text("Scan QR", timeout=10), "no Scan QR tab")
    check(dev.wait_for("Waiting for your signer", timeout=20), "pairing QR not shown")
    uri = _decode_qr(dev.screenshot("qr-code"))
    check(uri.startswith("nostrconnect://"), f"QR did not decode to a nostrconnect URI: {uri[:60]!r}")
    state2 = ctx.art / "signer2-state"
    relays = [r for r in __import__("urllib.parse").parse.parse_qs(uri.split("?", 1)[1]).get("relay", [])]
    s2 = sg.Signer(state2, ctx.art / "signer2.log", "--nostrconnect", uri, relays=relays)
    try:
        t0 = time.time()
        check(dev.wait_gone("Waiting for your signer", timeout=60), "app never noticed the pairing")
        ctx.note(f"QR pairing completed {time.time() - t0:.1f}s after the signer scanned")
        go_calendar(dev)
        open_settings(dev)
        check(dev.tap_text("Identity & Keys"), "no identity entry")
        check(dev.wait_for("Remote signer (NIP-46)", timeout=10), "paired account is not a remote-signer account")
        check(s2.user_npub[:12] in " ".join(dev.texts()), "paired account npub does not match the signer")
        go_calendar(dev)
        set_local_relays(ctx)
        title = f"E2E QR {RUN_ID}"
        create_event(ctx, title, private=True)
        ctx.titles["qr"] = title
        check(s2.count(r"sign_event kind=31923") > 0, "QR-paired signer never signed")
    finally:
        s2.stop()


def s_local_key_account(ctx: Ctx) -> None:
    dev = ctx.dev
    open_settings(dev)
    check(dev.tap_text("Switch Account"), "no account entry")
    check(dev.tap_text("Add New Account", timeout=10), "no add account button")
    check(dev.tap_text("Generate New Identity", timeout=10), "no generate button")
    check(dev.wait_gone("Generate New Identity", timeout=20), "identity was not created")
    go_calendar(dev)
    open_settings(dev)
    dev.tap_text("Identity & Keys")
    check(dev.wait_for("Private Key (nsec)", timeout=10) or dev.wait_for("PRIVATE KEY", timeout=2), "local account has no nsec field")
    go_calendar(dev)
    set_local_relays(ctx)
    title = f"E2E Local {RUN_ID}"
    create_event(ctx, title, private=True, wait=60)
    ctx.titles["local"] = title


def s_switch_accounts(ctx: Ctx) -> None:
    dev = ctx.dev
    open_settings(dev)
    check(dev.tap_text("Switch Account"), "no account entry")
    time.sleep(2)
    rows = [n for n in dev.nodes() if n.text.endswith("...")]
    ctx.note(f"{len(rows)} accounts listed")
    check(len(rows) >= 3, "expected three accounts (bunker, QR, local)")
    dev.tap_node(rows[0], settle=3)
    go_calendar(dev)
    found = dev.wait_any([ctx.titles["public"], ctx.titles.get("qr", "~"), ctx.titles["local"]], timeout=60)
    check(found, "no events after switching account")
    check(dev.app_running(), "app died while switching accounts")


def s_remove_accounts(ctx: Ctx) -> None:
    dev = ctx.dev
    open_settings(dev)
    check(dev.tap_text("Switch Account"), "no account entry")
    for _ in range(4):
        time.sleep(2)
        nodes = dev.nodes()
        rows = [n for n in nodes if n.text.endswith("...")]
        if not rows:
            break
        row_y = rows[-1].center[1]
        trash = [
            n for n in nodes
            if n.clickable and not n.label and abs(n.center[1] - row_y) < 80 and n.center[0] > dev.width * 0.75
        ]
        x, y = trash[0].center if trash else (int(dev.width * 0.88), row_y)
        dev.tap(x, y, settle=1.5)
        confirm = [n for n in dev.nodes() if n.clickable and n.text in ("Remove", "Delete", "Confirm")]
        check(confirm, "no confirmation for account removal")
        dev.tap_node(confirm[-1], settle=2)
        if dev.has("Welcome Back"):
            break
    check(dev.wait_for("Welcome Back", timeout=15), "login screen not shown after removing every account")
    dev.force_stop()
    dev.launch()
    check(dev.wait_for("Welcome Back", timeout=30), "accounts came back after restart")


SCENARIOS: list[tuple[str, Callable[[Ctx], None]]] = [
    ("bunker_login", s_bunker_login),
    ("identity_page", s_identity_page),
    ("local_relays", s_local_relays),
    ("create_public", s_create_public),
    ("create_private", s_create_private),
    ("views", s_views),
    ("restart_reconnect", s_restart_reconnect),
    ("cold_start_cycles", s_cold_start_cycles),
    ("edit_event", s_edit_event),
    ("delete_event", s_delete_event),
    ("slow_signer", s_slow_signer),
    ("offline_signer", s_offline_signer),
    ("signer_denies", s_signer_denies),
    ("revoked_client", s_revoked_client),
    ("qr_pairing", s_qr_pairing),
    ("local_key_account", s_local_key_account),
    ("switch_accounts", s_switch_accounts),
    ("remove_accounts", s_remove_accounts),
]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apk", type=Path, default=DEFAULT_APK)
    ap.add_argument("--only", default="")
    ap.add_argument("--no-install", action="store_true")
    ap.add_argument(
        "--serial",
        default=os.environ.get("ANDROID_SERIAL", "emulator-5554"),
        help="adb serial to drive when several devices are attached",
    )
    args = ap.parse_args()
    # adb honours ANDROID_SERIAL for every call, so the run stays on one device
    # even if another emulator is started meanwhile.
    os.environ["ANDROID_SERIAL"] = args.serial

    art = HERE / "artifacts" / STAMP
    dev = Device(art)
    ctx = Ctx(dev=dev, art=art, signer_state=art / "signer-state")
    print(f"artifacts: {art}")
    sg.build()
    if not args.no_install:
        print("install:", dev.install(args.apk))
    ctx.relay = sg.Relay(art / "relay.log")

    wanted = set(filter(None, args.only.split(",")))
    results: list[Result] = []
    try:
        for name, fn in SCENARIOS:
            if wanted and name not in wanted:
                continue
            print(f"[....] {name}")
            t0 = time.time()
            try:
                fn(ctx)
                res = Result(name, True, time.time() - t0)
            except Exception as e:  # noqa: BLE001
                try:
                    dev.dump_raw(f"FAIL-{name}")
                    shot = dev.screenshot(f"FAIL-{name}")
                except Exception:  # noqa: BLE001
                    shot = Path("")
                detail = f"{e}" if isinstance(e, StepFailed) else traceback.format_exc(limit=3)
                res = Result(name, False, time.time() - t0, detail, str(shot))
            results.append(res)
            print(f"[{'PASS' if res.ok else 'FAIL'}] {name} ({res.seconds:.1f}s){'' if res.ok else ' - ' + res.detail}")
            dev.screenshot(f"{len(results):02d}-{name}")
    finally:
        if ctx.signer:
            ctx.signer.stop()
        if ctx.relay:
            ctx.relay.stop()

    crashes = dev.crashes()
    report = {
        "passed": sum(r.ok for r in results),
        "failed": sum(not r.ok for r in results),
        "results": [r.__dict__ for r in results],
        "notes": ctx.notes,
        "crashes": crashes,
    }
    (art / "report.json").write_text(json.dumps(report, indent=2))
    print(f"\n{report['passed']} passed, {report['failed']} failed, {len(crashes)} crash lines")
    for n in ctx.notes:
        print(" -", n)
    return 0 if report["failed"] == 0 and not crashes else 1


if __name__ == "__main__":
    sys.exit(main())
