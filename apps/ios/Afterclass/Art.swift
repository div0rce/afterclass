// Written from the site's own pixel icons and rooms by apps/web/src/platform/native-shell.test.ts. Do not
// edit: change pixels.tsx or rooms.ts, then run that test with `-u`.

enum Art {
    struct Room {
        let label: String
        let icon: String
        let color: UInt32
        let ink: UInt32
    }

    /// Nine rows of nine cells; "#" is drawn.
    static let sprites: [String: [String]] = [
        "pad": ["...###...", "...#.#...", "...#.#...", "####.####", "#.......#", "####.####", "...#.#...", "...#.#...", "...###..."],
        "ticket": [".........", "#########", "#########", ".###.###.", ".##...##.", ".###.###.", "#########", "#########", "........."],
        "chest": [".#######.", "#########", "#.......#", "#########", "#...#...#", "#..###..#", "#...#...#", "#.......#", "#########"],
        "trophy": [".#######.", "##.###.##", "#..###..#", "##.###.##", ".#.###.#.", "...###...", "....#....", "...###...", "..#####.."],
        "heart": [".........", ".##...##.", "####.####", "#########", "#########", ".#######.", "..#####..", "...###...", "....#...."],
        "banner": ["#########", "#.......#", "#..###..#", "#..###..#", "#.......#", "#.......#", "#...#...#", "#..#.#..#", "###...###"],
        "flag": ["##.......", "#######..", "#########", "#########", "#######..", "##.......", "##.......", "##.......", "##......."],
        "star": ["....#....", "....#....", "...###...", "#########", ".#######.", "..#####..", "..##.##..", ".##...##.", ".#.....#."],
        "mail": [".........", "#########", "##.....##", "#.#...#.#", "#..#.#..#", "#...#...#", "#.......#", "#########", "........."],
        "pencil": ["......##.", ".....####", "....####.", "...####..", "..####...", ".####....", "##.#.....", "###......", "##......."],
        "bell": ["....#....", "...###...", "..#####..", "..#####..", "..#####..", ".#######.", "#########", ".........", "...###..."],
        "gear": ["...###...", ".#.###.#.", ".#######.", "###...###", "###...###", "###...###", ".#######.", ".#.###.#.", "...###..."],
        "shield": ["#########", "#########", "##.###.##", "##.###.##", "#########", ".#######.", ".#######.", "..#####..", "....#...."],
        "person": ["...###...", "..#####..", "..#####..", "...###...", ".........", ".#######.", "#########", "#########", "#########"],
        "crown": [".........", "#...#...#", "#...#...#", "##.###.##", "#########", "#########", "#########", ".........", "#########"],
        "check": [".........", "........#", ".......##", "......##.", "#....##..", "##..##...", ".####....", "..##.....", "........."],
        "plus": [".........", "...###...", "...###...", ".#######.", ".#######.", ".#######.", "...###...", "...###...", "........."],
        "cross": [".........", ".##...##.", ".###.###.", "..#####..", "...###...", "..#####..", ".###.###.", ".##...##.", "........."],
        "lock": ["..#####..", ".##...##.", ".#.....#.", ".#.....#.", "#########", "####.####", "###...###", "####.####", "#########"],
        "clock": ["..#####..", ".#.....#.", "#...#...#", "#...#...#", "#...###.#", "#.......#", "#.......#", ".#.....#.", "..#####.."],
        "bolt": [".....###.", "....###..", "...###...", "..######.", ".######..", "...###...", "..###....", ".###.....", ".##......"],
        "eye": [".........", "..#####..", ".#.....#.", "#..###..#", "#..###..#", "#..###..#", ".#.....#.", "..#####..", "........."],
        "eraser": [".....###.", "....#####", "...######", "..######.", ".#.####..", "#...##...", "#...#....", ".#.#.....", "..#......"],
        "bucket": ["...###...", "..#...#..", ".#.....#.", "#########", "#########", ".#######.", ".#######.", "..#####..", "........."],
        "undo": [".........", "..#......", ".##......", "#######..", ".##....#.", "..#.....#", "........#", ".......#.", "...####.."],
        "redo": [".........", "......#..", "......##.", "..#######", ".#....##.", "#.....#..", "#........", ".#.......", "..####..."],
        "mirror": ["....#....", ".#..#..#.", "##..#..##", "###.#.###", "###.#.###", "###.#.###", "##..#..##", ".#..#..#.", "....#...."],
        "flame": ["....#....", "...##....", "...###...", "..####.#.", ".#######.", ".###.###.", "###...###", ".##...##.", "..#####.."],
        "snow": ["....#....", ".#..#..#.", "..#.#.#..", "...###...", "#########", "...###...", "..#.#.#..", ".#..#..#.", "....#...."],
        "corner": ["######...", "######...", "###......", "####.....", "##.###...", "##..###..", ".....###.", "......###", ".......##"],
        "bed": [".........", "##.......", "##.......", "##.###...", "#########", "#########", "#########", "##.....##", "##.....##"],
        "dice": [".#######.", "#########", "##.###.##", "#########", "####.####", "#########", "##.###.##", "#########", ".#######."],
        "bracket": ["###......", "..#......", "..####...", "..#..#...", "###..####", "..#..#...", "..####...", "..#......", "###......"],
    ]

    static let rooms: [String: Room] = [
        "games": Room(label: "Arcade", icon: "pad", color: 0xF7F4EA, ink: 0x0B0D1C),
        "shop": Room(label: "Shop", icon: "ticket", color: 0xFFD635, ink: 0x0B0D1C),
        "locker": Room(label: "Locker", icon: "chest", color: 0x51E9F4, ink: 0x0B0D1C),
        "character": Room(label: "Character", icon: "person", color: 0xFFB3CF, ink: 0x0B0D1C),
        "scores": Room(label: "Scores", icon: "trophy", color: 0x2743FF, ink: 0xFFFFFF),
        "friends": Room(label: "Friends", icon: "heart", color: 0xFF4D8F, ink: 0x0B0D1C),
        "guilds": Room(label: "Crews", icon: "banner", color: 0x0FA697, ink: 0x0B0D1C),
        "events": Room(label: "Events", icon: "flag", color: 0xFF7A1A, ink: 0x0B0D1C),
        "drop": Room(label: "Drop", icon: "flag", color: 0xFF9D4D, ink: 0x0B0D1C),
        "hunt": Room(label: "The Hunt", icon: "flag", color: 0x19C2A0, ink: 0x0B0D1C),
        "daily": Room(label: "Daily", icon: "clock", color: 0x7CF29A, ink: 0x0B0D1C),
        "room": Room(label: "Room", icon: "bed", color: 0xFF8F6B, ink: 0x0B0D1C),
        "feed": Room(label: "Feed", icon: "bolt", color: 0xF7F4EA, ink: 0x0B0D1C),
        "wrapped": Room(label: "Wrapped", icon: "star", color: 0xFFD635, ink: 0x0B0D1C),
        "rps": Room(label: "RPS", icon: "bracket", color: 0xFF5C5C, ink: 0x0B0D1C),
        "bracket": Room(label: "Bracket", icon: "bracket", color: 0xFFD635, ink: 0x0B0D1C),
        "valentine": Room(label: "Valentine", icon: "heart", color: 0xFF8FB1, ink: 0x0B0D1C),
        "achievements": Room(label: "Achievements", icon: "star", color: 0xC77DFF, ink: 0x0B0D1C),
        "invite": Room(label: "Invite", icon: "mail", color: 0xB6F03C, ink: 0x0B0D1C),
        "ambassadors": Room(label: "Ambassadors", icon: "crown", color: 0x3DDC84, ink: 0x0B0D1C),
        "plus": Room(label: "Afterclass+", icon: "plus", color: 0xA98BFF, ink: 0x0B0D1C),
        "store": Room(label: "Store", icon: "ticket", color: 0xFFB35C, ink: 0x0B0D1C),
        "workshop": Room(label: "Workshop", icon: "pencil", color: 0xFF99AA, ink: 0x0B0D1C),
        "market": Room(label: "Market", icon: "chest", color: 0xFFB36B, ink: 0x0B0D1C),
        "schools": Room(label: "Schools", icon: "crown", color: 0x8FA8FF, ink: 0x0B0D1C),
        "notifications": Room(label: "Notifications", icon: "bell", color: 0xF7F4EA, ink: 0x0B0D1C),
        "settings": Room(label: "Settings", icon: "gear", color: 0xF7F4EA, ink: 0x0B0D1C),
        "you": Room(label: "You", icon: "person", color: 0xFFD635, ink: 0x0B0D1C),
        "terms": Room(label: "Terms", icon: "check", color: 0xF7F4EA, ink: 0x0B0D1C),
        "privacy": Room(label: "Privacy", icon: "lock", color: 0xF7F4EA, ink: 0x0B0D1C),
        "policy": Room(label: "Content policy", icon: "shield", color: 0xF7F4EA, ink: 0x0B0D1C),
        "partners": Room(label: "Partners", icon: "flag", color: 0xFFB7A1, ink: 0x0B0D1C),
        "admin": Room(label: "Staff desk", icon: "shield", color: 0xF7F4EA, ink: 0x0B0D1C),
        "account": Room(label: "Sign in", icon: "person", color: 0xFFD635, ink: 0x0B0D1C),
    ]
}
