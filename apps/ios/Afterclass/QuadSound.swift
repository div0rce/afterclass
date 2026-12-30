// The game's few sounds, made on the spot from the site's own notes (`QuadArt.notes`): no files. They keep to the
// phone's silent switch and never stop the player's music.
import AVFoundation

@MainActor
final class QuadSound: ObservableObject {
    enum Name: String { case place, earn, event }

    private static let key = "quad.sound.off"

    @Published var on = !UserDefaults.standard.bool(forKey: QuadSound.key) {
        didSet { UserDefaults.standard.set(!on, forKey: Self.key) }
    }

    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1)
    private var made: [String: AVAudioPCMBuffer] = [:]
    private var set = false

    /// From a press: the first sound is then ready when it is needed.
    func warm() {
        guard on, let format, !engine.isRunning else { return }
        if !set {
            set = true
            try? AVAudioSession.sharedInstance().setCategory(.ambient)
            engine.attach(player)
            engine.connect(player, to: engine.mainMixerNode, format: format)
        }
        // A call or a headset pulled out stops the engine; the next press starts it again.
        try? engine.start()
    }

    /// `after` milliseconds of silence first, for a sound that belongs to something still falling.
    func play(_ name: Name, after: Double = 0) {
        warm()
        guard on, engine.isRunning, let buffer = buffer(name, after) else { return }
        player.scheduleBuffer(buffer, at: nil, options: .interrupts)
        player.play()
    }

    func rest() { engine.pause() }

    private func buffer(_ name: Name, _ after: Double) -> AVAudioPCMBuffer? {
        let key = "\(name.rawValue) \(after)"
        if let known = made[key] { return known }
        guard let format, let notes = QuadArt.notes[name.rawValue] else { return nil }
        let wave = Quad.wave(notes, after: after / 1000, rate: format.sampleRate)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(wave.count)), let out = buffer.floatChannelData?[0] else { return nil }
        buffer.frameLength = buffer.frameCapacity
        for (i, level) in wave.enumerated() { out[i] = level }
        made[key] = buffer
        return buffer
    }
}
