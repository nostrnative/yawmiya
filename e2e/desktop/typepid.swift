import CoreGraphics
import Foundation
// usage: typepid <pid> <text>   — posts unicode key events to one process only
let pid = pid_t(CommandLine.arguments[1])!
let text = CommandLine.arguments[2]
let src = CGEventSource(stateID: .privateState)
for scalar in text.utf16 {
  var c = scalar
  for down in [true, false] {
    let ev = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: down)!
    ev.keyboardSetUnicodeString(stringLength: 1, unicodeString: &c)
    ev.postToPid(pid)
  }
  usleep(4000)
}
