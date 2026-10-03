#!/usr/bin/env python3
"""Cross-device sync of invisible (group calendar) events on two emulators.

Both devices log into the *same* user: device A with the raw nsec, device B
through the NIP-46 dev signer (bunker). Each starts with no app data, so B
can only learn about A's events through the relay (group index + group
events), which is exactly what multi-device sync needs.

Flow: A creates → B sees; B creates → A sees; A deletes B's → B loses it;
both survive a cold restart.

Usage:
  python3 e2e/android/cross_device.py --serial-a emulator-5554 --serial-b emulator-5556
  # keep relay + signer up afterwards (e.g. to check the desktop app):
  python3 e2e/android/cross_device.py ... --hold
  # later, with a holding run still alive, assert titles on both devices:
  python3 e2e/android/cross_device.py ... --check "Title one,Title two"
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import signer as sg  # noqa: E402
from device import Device  # noqa: E402
from run_e2e import (  # noqa: E402
    CAL_MARKER,
    DEFAULT_APK,
    RUN_ID,
    STAMP,
    Ctx,
    StepFailed,
    check,
    edit_texts,
    event_visible,
    go_calendar,
    login_bunker,
    open_event,
    plus_button,
    set_local_relays,
)


def login_nsec(ctx: Ctx, nsec: str) -> None:
    dev = ctx.dev
    check(dev.wait_for("Welcome Back", timeout=30), "login screen not shown")
    dev.tap_text("Private key", timeout=5)
    fields = edit_texts(dev)
    check(fields, "nsec input not found")
    dev.fill(fields[0], nsec)
    dev.hide_keyboard()
    check(dev.tap_text("Connect Identity", timeout=5), "no Connect Identity button")
    check(dev.wait_for(CAL_MARKER, timeout=60), "calendar not shown after nsec login")


def create_invisible(ctx: Ctx, title: str, wait: float = 120) -> None:
    dev = ctx.dev
    go_calendar(dev)
    dev.tap(*plus_button(dev), settle=2)
    check(dev.wait_for("Create Event", timeout=10), "create modal did not open")
    label = dev.find("Visible Event", exact=True)
    check(label, "invisible toggle not shown in the create modal")
    nodes = dev.nodes()
    sw = dev.find(
        pred=lambda n: ("Switch" in n.cls or "CheckBox" in n.cls or "Toggle" in n.cls)
        and abs(n.center[1] - label.center[1]) < 80,
        nodes=nodes,
    )
    x, y = sw.center if sw else (int(dev.width * 0.84), label.center[1])
    dev.tap(x, y)
    check(dev.wait_for("Invisible Event", timeout=5), "event did not switch to invisible")
    title_field = dev.find(pred=lambda n: "EditText" in n.cls and "Event name" in n.hint) or (
        edit_texts(dev)[0] if edit_texts(dev) else None
    )
    check(title_field, "title input not found")
    dev.fill(title_field, title)
    dev.hide_keyboard()
    check(dev.tap_text("Create", exact=True, timeout=5), "no Create button")
    check(dev.wait_gone("Create Event", timeout=wait), f"create modal still open after {wait}s")
    check(event_visible(ctx, title), f"'{title}' not shown on the creating device")


def delete_event(ctx: Ctx, title: str) -> None:
    dev = ctx.dev
    go_calendar(dev)
    if not dev.has(title):
        dev.tap_text("Day", exact=True)
    open_event(ctx, title)
    check(dev.tap_text("Delete", exact=True, timeout=5), "no Delete button")
    check(dev.wait_for("Delete Event", timeout=5), "delete confirmation not shown")
    dels = [n for n in dev.nodes() if n.text == "Delete" and n.clickable]
    check(dels, "confirm button missing")
    dev.tap_node(dels[-1], settle=2)
    check(dev.wait_gone("Delete Event", timeout=120), "delete dialog did not close")
    check(dev.wait_gone(title, timeout=60), "deleted event still visible")
    dev.tap_text("Month", exact=True)


def relaunch(ctx: Ctx) -> None:
    ctx.dev.force_stop()
    ctx.dev.launch()
    check(ctx.dev.wait_for(CAL_MARKER, timeout=60), "calendar not shown after relaunch")


def absent_after_sync(ctx: Ctx, title: str, settle: float = 20) -> bool:
    go_calendar(ctx.dev)
    ctx.dev.tap_text("Day", exact=True)
    time.sleep(settle)
    gone = not ctx.dev.has(title)
    ctx.dev.tap_text("Month", exact=True)
    return gone


def step(name: str, fn) -> bool:
    print(f"[....] {name}")
    t0 = time.time()
    try:
        fn()
    except StepFailed as e:
        print(f"[FAIL] {name} ({time.time() - t0:.1f}s) - {e}")
        return False
    print(f"[PASS] {name} ({time.time() - t0:.1f}s)")
    return True


def run_check(a: Ctx, b: Ctx, titles: list[str]) -> int:
    ok = True
    for ctx, label in ((a, "A"), (b, "B")):
        relaunch(ctx)
        for t in titles:
            ok &= step(f"{label} shows '{t}'", lambda c=ctx, t=t: check(event_visible(c, t, timeout=90), "missing"))
        ctx.dev.screenshot(f"check-{label}")
    return 0 if ok else 1


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apk", type=Path, default=DEFAULT_APK)
    ap.add_argument("--serial-a", default="emulator-5554")
    ap.add_argument("--serial-b", default="emulator-5556")
    ap.add_argument("--no-install", action="store_true")
    ap.add_argument("--hold", action="store_true", help="keep relay + signer running at the end")
    ap.add_argument("--check", default="", help="only assert these comma-separated titles on both devices")
    args = ap.parse_args()

    art = HERE / "artifacts" / f"cross-{STAMP}"
    a = Ctx(dev=Device(art / "A", args.serial_a), art=art)
    b = Ctx(dev=Device(art / "B", args.serial_b), art=art)
    print(f"artifacts: {art}")

    if args.check:
        return run_check(a, b, [t.strip() for t in args.check.split(",") if t.strip()])

    sg.build()
    relay = sg.Relay(art / "relay.log")
    signer = sg.Signer(art / "signer-state", art / "signer.log", "--reset")
    nsec = (art / "signer-state" / "user.nsec").read_text().strip()
    titles = {"a": f"E2E Inv A {RUN_ID}", "b": f"E2E Inv B {RUN_ID}"}
    results: list[bool] = []
    try:
        for ctx in (a, b):
            if not args.no_install:
                print("install:", ctx.dev.install(args.apk))
            ctx.dev.force_stop()
            ctx.dev.clear_app()
            ctx.dev.clear_logcat()
            ctx.dev.launch()

        def setup_a() -> None:
            login_nsec(a, nsec)
            set_local_relays(a)

        def setup_b() -> None:
            check(b.dev.wait_for("Welcome Back", timeout=30), "login screen not shown on B")
            outcome = login_bunker(b, signer.bunker_uri)
            check(outcome == CAL_MARKER, f"bunker login failed on B: {outcome!r}")
            set_local_relays(b)

        results.append(step("A: nsec login + local relay", setup_a))
        results.append(step("B: bunker login + local relay", setup_b))
        results.append(step("A: create invisible event", lambda: create_invisible(a, titles["a"])))

        def b_sees_a() -> None:
            relaunch(b)
            check(event_visible(b, titles["a"], timeout=90), "A's invisible event never reached B")

        results.append(step("B: sees A's event (fresh device, via relay)", b_sees_a))
        results.append(step("B: create invisible event (NIP-46)", lambda: create_invisible(b, titles["b"])))

        def a_sees_b() -> None:
            relaunch(a)
            check(event_visible(a, titles["b"], timeout=90), "B's invisible event never reached A")
            check(event_visible(a, titles["a"], timeout=30), "A lost its own event")

        results.append(step("A: sees B's event", a_sees_b))
        results.append(step("A: delete B's event", lambda: delete_event(a, titles["b"])))

        def b_loses_deleted() -> None:
            relaunch(b)
            check(event_visible(b, titles["a"], timeout=90), "B lost A's event")
            check(absent_after_sync(b, titles["b"]), "deleted event still shown on B")

        results.append(step("B: deletion propagated", b_loses_deleted))
        b.dev.screenshot("final-B")
        a.dev.screenshot("final-A")

        crashes = a.dev.crashes() + b.dev.crashes()
        results.append(step("no app crashes", lambda: check(not crashes, "\n".join(crashes))))
        report = {
            "passed": sum(results),
            "failed": len(results) - sum(results),
            "titles": titles,
            "signer_requests": signer.count(r"<- #\d+ (?:sign_event|nip44_)"),
            "user_npub": signer.user_npub,
        }
        (art / "report.json").write_text(json.dumps(report, indent=2))
        print(json.dumps(report, indent=2))

        if args.hold:
            (art / "nsec.txt").write_text(nsec)
            print(f"HOLDING relay {sg.HOST_RELAY}; nsec in {art / 'nsec.txt'}; touch {art / 'stop'} to end")
            while not (art / "stop").exists():
                time.sleep(2)
        return 0 if all(results) else 1
    finally:
        signer.stop()
        relay.stop()


if __name__ == "__main__":
    sys.exit(main())
