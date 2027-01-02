// Written from the site's own shop (shopfront.tsx) by apps/web/src/platform/native-shop.test.ts. Do not edit:
// change it there, then run that test with `-u`.

struct Aisle: Identifiable, Equatable {
    let key: String
    let label: String
    let icon: String
    var id: String { key }

    /// From left to right.
    static let all: [Aisle] = [
        Aisle(key: "window", label: "Window", icon: "star"),
        Aisle(key: "room", label: "Furniture", icon: "chair"),
        Aisle(key: "paint", label: "Paint", icon: "bucket"),
        Aisle(key: "frames", label: "Frames", icon: "person"),
        Aisle(key: "banners", label: "Banners", icon: "banner"),
        Aisle(key: "titles", label: "Titles", icon: "crown"),
        Aisle(key: "quad", label: "Quad", icon: "corner"),
        Aisle(key: "crews", label: "Crews", icon: "flag"),
        Aisle(key: "finds", label: "Finds", icon: "trophy"),
        Aisle(key: "students", label: "Students", icon: "pencil"),
        Aisle(key: "yours", label: "Owned", icon: "check"),
    ]

    /// Where a kind of thing stands.
    static let of: [String: String] = [
        "avatar": "frames",
        "frame": "frames",
        "banner": "banners",
        "title": "titles",
        "collectible": "finds",
        "emblem": "crews",
        "reticle": "quad",
        "furniture": "room",
        "wall": "room",
        "floor": "paint",
        "wallpaper": "paint",
    ]

    /// "Epic frame" is a rank and a kind.
    static let ranks: [String: String] = [
        "common": "Common",
        "uncommon": "Uncommon",
        "rare": "Rare",
        "epic": "Epic",
        "legendary": "Legendary",
    ]
    static let kinds: [String: String] = [
        "avatar": "avatar",
        "frame": "frame",
        "banner": "banner",
        "title": "title",
        "collectible": "collectible",
        "emblem": "crew emblem",
        "reticle": "Quad reticle",
        "furniture": "furniture",
        "wall": "wall piece",
        "floor": "floor",
        "wallpaper": "wallpaper",
    ]
}
