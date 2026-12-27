// Passing (docs/PASSING.md): this phone offers one Bluetooth service and looks for the same one on
// other phones. Each phone it finds is asked for one value, that phone's code of the moment, and the
// code and the time are kept until PassingLine.swift sends them to the server. The phone never learns
// whose a code is, and nothing here knows a place, a session or the server.
import Combine
import CoreBluetooth
import Foundation

/// All of it runs on the main queue, Bluetooth's callbacks included.
final class Passing: NSObject, ObservableObject {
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

    /// What a screen shows of the phone.
    @Published private(set) var phone = PassingPhone(on: false, bluetooth: Passing.bluetooth(nil))

    /// Whose codes these are, and what was heard while they played.
    var owner: String? { book?.owner }
    var heard: [PassingBook.Heard] { book?.heard ?? [] }

    /// Look again: Bluetooth may have been switched in iPhone Settings meanwhile.
    func refresh() {
        let now = PassingPhone(on: book != nil, bluetooth: Self.bluetooth(central))
        if now != phone { phone = now }
    }

    private static func bluetooth(_ central: CBCentralManager?) -> PassingPhone.Bluetooth {
        switch CBManager.authorization {
        case .notDetermined: .ask
        case .allowedAlways: central?.state == .poweredOff ? .off : .on
        default: .denied
        }
    }

    /// Begin, or carry on with fresh codes. The first time, iOS asks the player about Bluetooth here.
    func start(_ codes: [PassingBook.Code], for owner: String) {
        guard !codes.isEmpty else { return }
        book = PassingBook(owner: owner, codes: codes, heard: book?.owner == owner ? heard : [])
        save()
        open()
    }

    /// Off, or signed out: nothing is broadcast, looked for or kept.
    func stop() {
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
        refresh()
    }

    /// The server has these: anything heard since waits for the next time.
    func forget(_ codes: Set<String>) {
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
        refresh()
    }

    private func save() {
        guard let book, let data = try? JSONEncoder().encode(book) else { return }
        try? FileManager.default.createDirectory(at: Self.file.deletingLastPathComponent(), withIntermediateDirectories: true)
        // Readable while the phone is locked, once it has been unlocked since it was turned on.
        try? data.write(to: Self.file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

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
        refresh()
        if central.state == .poweredOn {
            look()
        } else {
            asking = [:]
            waiting = []
        }
    }

    func centralManager(_ central: CBCentralManager, didDiscover phone: CBPeripheral, advertisementData: [String: Any], rssi: NSNumber) {
        guard central === self.central else { return }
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
        guard asking[phone.identifier] === phone else { return }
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
        guard manager === peripheral else { return }
        offered = !((dict[CBPeripheralManagerRestoredStateServicesKey] as? [CBMutableService]) ?? []).isEmpty
    }

    func peripheralManagerDidUpdateState(_ manager: CBPeripheralManager) {
        guard manager === peripheral else { return }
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
        guard manager === peripheral, book != nil, error == nil else { return }
        offered = true
        advertise(manager)
    }

    private func advertise(_ manager: CBPeripheralManager) {
        guard !manager.isAdvertising else { return }
        // The service alone: no name, nothing about the player or the phone.
        manager.startAdvertising([CBAdvertisementDataServiceUUIDsKey: [Self.service]])
    }

    func peripheralManager(_ manager: CBPeripheralManager, didReceiveRead request: CBATTRequest) {
        guard manager === peripheral, request.characteristic.uuid == Self.characteristic, let code = book?.code(at: Date()).flatMap(PassingBook.bytes) else {
            return manager.respond(to: request, withResult: .attributeNotFound)
        }
        guard request.offset <= code.count else { return manager.respond(to: request, withResult: .invalidOffset) }
        request.value = code.subdata(in: request.offset..<code.count)
        manager.respond(to: request, withResult: .success)
    }
}
