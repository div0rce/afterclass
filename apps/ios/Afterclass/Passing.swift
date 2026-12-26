// Passing (docs/PASSING.md): this phone offers one Bluetooth service and looks for the same one on
// other phones. Each phone it finds is asked for one value, that phone's code of the moment, and the
// code and the time are kept until the page sends them to the server. The phone never learns whose a
// code is, and nothing here knows a place.
//
// The page starts and stops it and does all the talking to the server: this file holds no session.
import CoreBluetooth
import Foundation

/// What the phone keeps between launches: the codes it broadcasts and the codes it heard.
struct PassingBook: Codable, Equatable {
    struct Code: Codable, Equatable {
        let code: String
        let from: Date
        let until: Date
    }
    struct Heard: Codable, Equatable {
        let code: String
        let at: Date
    }

    /// The server refuses older reports, so older ones are dropped here too.
    static let keep: TimeInterval = 24 * 60 * 60
    /// The server reads this many to a report.
    static let most = 200

    var codes: [Code] = []
    var heard: [Heard] = []

    /// The code to broadcast at `now`, or nil when the codes have run out.
    func code(at now: Date) -> String? {
        codes.first { $0.from <= now && now < $0.until }?.code
    }

    /// Note a code. A code already noted, or one of our own, adds nothing.
    mutating func note(_ code: String, at now: Date) {
        heard.removeAll { now.timeIntervalSince($0.at) > Self.keep }
        guard !heard.contains(where: { $0.code == code }), !codes.contains(where: { $0.code == code }) else { return }
        heard.append(Heard(code: code, at: now))
        if heard.count > Self.most { heard.removeFirst(heard.count - Self.most) }
    }

    /// A code is 16 bytes: 32 hex characters to the server, raw bytes over the air.
    static func bytes(_ code: String) -> Data? {
        let hex = Array(code.utf8)
        guard hex.count == 32 else { return nil }
        var out = Data(capacity: 16)
        for i in stride(from: 0, to: 32, by: 2) {
            guard let byte = UInt8(String(decoding: hex[i...i + 1], as: UTF8.self), radix: 16) else { return nil }
            out.append(byte)
        }
        return out
    }

    static func hex(_ data: Data) -> String? {
        data.count == 16 ? data.map { String(format: "%02x", $0) }.joined() : nil
    }
}

/// All of it runs on the main queue, Bluetooth's callbacks included.
final class Passing: NSObject {
    static let shared = Passing()

    // The same two ids as SERVICE_UUID and CODE_UUID in packages/core/src/passing (a unit test compares them).
    static let service = CBUUID(string: "a7c1a550-9e0d-4c3b-8f5e-0a17e2c1a550")
    static let characteristic = CBUUID(string: "a7c1a551-9e0d-4c3b-8f5e-0a17e2c1a550")

    /// A phone read less than this long ago is not asked again.
    private static let again: TimeInterval = 15 * 60
    /// One that could not be read is asked again after this long.
    private static let retry: TimeInterval = 60
    /// A phone that has not answered in this long is let go.
    private static let patience: TimeInterval = 10
    /// Phones being asked at once; the rest wait their turn.
    private static let atOnce = 4

    private var book: PassingBook?
    private var central: CBCentralManager?
    private var peripheral: CBPeripheralManager?
    private var asking: [UUID: CBPeripheral] = [:]
    private var waiting: [CBPeripheral] = []
    private var asked: [UUID: Date] = [:]
    private var offered = false

    private static let file: URL = {
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return folder.appendingPathComponent("passing.json")
    }()

    /// The app was launched, by the player or by Bluetooth: carry on if passing was on.
    func resume() {
        guard book == nil, let data = try? Data(contentsOf: Self.file), let saved = try? JSONDecoder().decode(PassingBook.self, from: data) else { return }
        book = saved
        open()
    }

    /// One question from the page. The reply is what the bridge hands back.
    func answer(_ ask: String, _ body: [String: Any]) -> [String: Any] {
        switch ask {
        case "pass.start": start(body["codes"] as? [[String: Any]] ?? [])
        case "pass.stop": stop()
        case "pass.heard": return ["heard": (book?.heard ?? []).map { ["code": $0.code, "at": Self.iso.string(from: $0.at)] }]
        case "pass.sent": sent(Set(body["codes"] as? [String] ?? []))
        default: break
        }
        return state
    }

    /// `bluetooth`: `ask` (iOS has not asked yet), `on`, `off` (switched off on the phone) or `denied`.
    private var state: [String: Any] {
        let bluetooth: String
        switch CBManager.authorization {
        case .notDetermined: bluetooth = "ask"
        case .allowedAlways: bluetooth = central?.state == .poweredOff ? "off" : "on"
        default: bluetooth = "denied"
        }
        return ["on": book != nil, "bluetooth": bluetooth]
    }

    /// Begin, or carry on with fresh codes. The first time, iOS asks the player about Bluetooth here.
    private func start(_ raw: [[String: Any]]) {
        let codes = raw.compactMap { item -> PassingBook.Code? in
            guard let code = item["code"] as? String, PassingBook.bytes(code) != nil,
                  let from = (item["from"] as? String).flatMap(Self.iso.date),
                  let until = (item["until"] as? String).flatMap(Self.iso.date) else { return nil }
            return PassingBook.Code(code: code, from: from, until: until)
        }
        guard !codes.isEmpty else { return }
        book = PassingBook(codes: codes, heard: book?.heard ?? [])
        save()
        open()
    }

    /// Off, or signed out: nothing is broadcast, looked for or kept.
    private func stop() {
        central?.stopScan()
        asking.values.forEach { central?.cancelPeripheralConnection($0) }
        peripheral?.stopAdvertising()
        peripheral?.removeAllServices()
        central = nil
        peripheral = nil
        book = nil
        asking = [:]
        waiting = []
        asked = [:]
        offered = false
        try? FileManager.default.removeItem(at: Self.file)
    }

    private func sent(_ codes: Set<String>) {
        book?.heard.removeAll { codes.contains($0.code) }
        save()
    }

    private func open() {
        // Named, so iOS can end the app to free memory and start it again when a phone comes near.
        if central == nil {
            central = CBCentralManager(delegate: self, queue: .main, options: [CBCentralManagerOptionRestoreIdentifierKey: "passing.central", CBCentralManagerOptionShowPowerAlertKey: false])
        }
        if peripheral == nil {
            peripheral = CBPeripheralManager(delegate: self, queue: .main, options: [CBPeripheralManagerOptionRestoreIdentifierKey: "passing.peripheral", CBPeripheralManagerOptionShowPowerAlertKey: false])
        }
        look()
    }

    private func save() {
        guard let book, let data = try? JSONEncoder().encode(book) else { return }
        try? FileManager.default.createDirectory(at: Self.file.deletingLastPathComponent(), withIntermediateDirectories: true)
        // Readable while the phone is locked, once it has been unlocked since it was turned on.
        try? data.write(to: Self.file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    private static let iso: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    // MARK: asking a phone for its code

    private func look() {
        guard book != nil, let central, central.state == .poweredOn else { return }
        central.scanForPeripherals(withServices: [Self.service])
    }

    private func meet(_ phone: CBPeripheral) {
        let now = Date()
        asked = asked.filter { now.timeIntervalSince($0.value) < Self.again }
        guard asked[phone.identifier] == nil, asking[phone.identifier] == nil, !waiting.contains(phone) else { return }
        waiting.append(phone)
        next()
    }

    private func next() {
        guard let central, central.state == .poweredOn else { return }
        while asking.count < Self.atOnce, !waiting.isEmpty {
            let phone = waiting.removeFirst()
            asking[phone.identifier] = phone
            phone.delegate = self
            central.connect(phone)
            DispatchQueue.main.asyncAfter(deadline: .now() + Self.patience) { [weak self, weak phone] in
                guard let self, let phone, self.asking[phone.identifier] === phone else { return }
                self.finish(phone)
            }
        }
    }

    private func finish(_ phone: CBPeripheral) {
        guard asking.removeValue(forKey: phone.identifier) != nil else { return }
        // Not read: wait a minute, so a phone that keeps failing cannot keep this one busy.
        if asked[phone.identifier] == nil { asked[phone.identifier] = Date().addingTimeInterval(Self.retry - Self.again) }
        central?.cancelPeripheralConnection(phone)
        next()
        // A scan names each phone once. Starting it again lets one we could not read be found again.
        if asking.isEmpty { look() }
    }
}

extension Passing: CBCentralManagerDelegate {
    func centralManager(_ central: CBCentralManager, willRestoreState dict: [String: Any]) {
        // Links left from before the restart are not picked up again: let go, and look afresh.
        (dict[CBCentralManagerRestoredStatePeripheralsKey] as? [CBPeripheral])?.forEach { central.cancelPeripheralConnection($0) }
    }

    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        if central.state == .poweredOn {
            look()
        } else {
            asking = [:]
            waiting = []
        }
    }

    func centralManager(_ central: CBCentralManager, didDiscover phone: CBPeripheral, advertisementData: [String: Any], rssi: NSNumber) {
        meet(phone)
    }

    func centralManager(_ central: CBCentralManager, didConnect phone: CBPeripheral) {
        phone.discoverServices([Self.service])
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect phone: CBPeripheral, error: Error?) {
        finish(phone)
    }

    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral phone: CBPeripheral, error: Error?) {
        finish(phone)
    }
}

extension Passing: CBPeripheralDelegate {
    func peripheral(_ phone: CBPeripheral, didDiscoverServices error: Error?) {
        guard let service = phone.services?.first(where: { $0.uuid == Self.service }) else { return finish(phone) }
        phone.discoverCharacteristics([Self.characteristic], for: service)
    }

    func peripheral(_ phone: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard let code = service.characteristics?.first(where: { $0.uuid == Self.characteristic }) else { return finish(phone) }
        phone.readValue(for: code)
    }

    func peripheral(_ phone: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        if error == nil, let code = characteristic.value.flatMap(PassingBook.hex) {
            asked[phone.identifier] = Date()
            book?.note(code, at: Date())
            save()
        }
        finish(phone)
    }
}

extension Passing: CBPeripheralManagerDelegate {
    func peripheralManager(_ manager: CBPeripheralManager, willRestoreState dict: [String: Any]) {
        offered = !((dict[CBPeripheralManagerRestoredStateServicesKey] as? [CBMutableService]) ?? []).isEmpty
    }

    func peripheralManagerDidUpdateState(_ manager: CBPeripheralManager) {
        guard manager.state == .poweredOn, book != nil else {
            if manager.state == .poweredOff { offered = false }
            return
        }
        if offered { return advertise(manager) }
        let service = CBMutableService(type: Self.service, primary: true)
        // No stored value: every read asks us, so a read always gets the code of the moment.
        service.characteristics = [CBMutableCharacteristic(type: Self.characteristic, properties: .read, value: nil, permissions: .readable)]
        manager.add(service)
    }

    func peripheralManager(_ manager: CBPeripheralManager, didAdd service: CBService, error: Error?) {
        guard error == nil else { return }
        offered = true
        advertise(manager)
    }

    private func advertise(_ manager: CBPeripheralManager) {
        guard !manager.isAdvertising else { return }
        // The service alone: no name, nothing about the player or the phone.
        manager.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [Self.service]])
    }

    func peripheralManager(_ manager: CBPeripheralManager, didReceiveRead request: CBATTRequest) {
        guard request.characteristic.uuid == Self.characteristic, let code = book?.code(at: Date()).flatMap(PassingBook.bytes) else {
            return manager.respond(to: request, withResult: .attributeNotFound)
        }
        guard request.offset <= code.count else { return manager.respond(to: request, withResult: .invalidOffset) }
        request.value = code.subdata(in: request.offset..<code.count)
        manager.respond(to: request, withResult: .success)
    }
}
