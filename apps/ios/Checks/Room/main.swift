// The room, run without a phone (docs/IOS.md §1d, §4):
//   swiftc -O apps/ios/Afterclass/{Figure,Hall,Sky,World,RoomRules,RoomPlace,RoomFixed,RoomSheet,RoomPaint,RoomOutside,RoomAnswer,RoomCamera,RoomPlay,Art}.swift apps/ios/Checks/Room/*.swift -o /tmp/room-checks && /tmp/room-checks
// Run it from the root of the repository: it reads what the site worked out from there.
import Foundation

var failed = 0
func check(_ what: String, _ ok: Bool) {
    print(ok ? "ok    \(what)" : "FAIL  \(what)")
    if !ok { failed += 1 }
}

let told = Told.read("apps/ios/Checks/Room/room.json")
replay(told)

print(failed == 0 ? "all hold" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
