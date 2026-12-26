// Start a character from a photo (docs/CHARACTER.md §4a): a yes, the photo behind an oval, and a few people
// to pick from. The photo is opened, read (SelfieRead.swift) and dropped right here on the phone: this file
// sends nothing and keeps nothing, and native-maker.test.ts holds both files to that.
import AVFoundation
import ImageIO
import PhotosUI
import SwiftUI
import UIKit

struct Selfie: View {
    /// The longest side a photo is kept at while it is on the screen: plenty for a frame this size.
    fileprivate static let kept = 1200

    let who: Figure
    let onPick: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var photo: UIImage?
    @State private var offered: [String]?
    @State private var problem: String?

    private var title: String { offered != nil ? "Who is closest?" : photo != nil ? "Fit your face in the oval" : "Start from a photo" }

    var body: some View {
        GeometryReader { space in
            VStack(spacing: 20) {
                Text(title)
                    .font(Look.display(20))
                    .foregroundStyle(Look.ink)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)
                if let offered {
                    pick(offered, space.size)
                } else if let photo {
                    Fit(photo: photo, space: space.size, onUse: use)
                } else {
                    Ask(who: who, space: space.size, problem: $problem, onPhoto: opened)
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 12)
            .padding(.bottom, 60)
            .frame(width: space.size.width, height: space.size.height)
        }
        .overlay(alignment: .bottomLeading) {
            Cross(label: "Close") { dismiss() }.padding(12)
        }
        .background(Color(hex: who.tile).ignoresSafeArea())
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .statusBarHidden()
        .onChange(of: title) { AccessibilityNotification.ScreenChanged().post() }
        #if DEBUG
        .onAppear(perform: rehearse)
        #endif
    }

    /// A photo that would not open leaves the player where they were, with the reason.
    private func opened(_ next: UIImage?) {
        problem = next == nil ? "That photo will not open here. Try another." : nil
        photo = next
    }

    private func use(_ fit: PhotoFit) {
        if let photo, let pixels = Self.pixels(of: photo, fit) {
            offered = SelfieReading(pixels, art: Cast.art).people(like: who, Making.rules)
        }
        photo = nil
    }

    private func pick(_ offered: [String], _ space: CGSize) -> some View {
        VStack(spacing: 20) {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible())], spacing: 12) {
                ForEach(offered.indices, id: \.self) { i in
                    Button { onPick(offered[i]) } label: { Portrait(look: offered[i], back: who.tile, ring: 3) }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Person \(i + 1)")
                }
            }
            .frame(width: min(space.width - 40, 320, max(200, (space.height - 200) * 0.66)))
            Button("Another photo") { self.offered = nil }
                .buttonStyle(Knob(word: true, face: Look.paper, ink: Look.ink))
        }
    }

    // MARK: The photo itself

    /// What the oval frames, as plain numbers: four bytes to a pixel, red first, from the top left.
    private static func pixels(of photo: UIImage, _ fit: PhotoFit) -> [UInt8]? {
        let (width, height) = (PhotoFrame.width, PhotoFrame.height)
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        let drawn = bytes.withUnsafeMutableBytes { memory in
            guard let image = photo.cgImage,
                  let space = CGColorSpace(name: CGColorSpace.sRGB),
                  let pen = CGContext(
                      data: memory.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                      space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
                  )
            else { return false }
            pen.interpolationQuality = .medium
            // Core Graphics counts up from the bottom.
            let tall = fit.height * fit.scale
            pen.draw(image, in: CGRect(x: fit.x, y: Double(height) - fit.y - tall, width: fit.width * fit.scale, height: tall))
            return true
        }
        return drawn ? bytes : nil
    }

    #if DEBUG
    /// For a picture of each step in the simulator, which has no camera: the player's own character sits for it.
    private func rehearse() {
        guard let step = Rehearsal.part, ["fit", "pick"].contains(step) else { return }
        let someone = Self.nobody()
        photo = someone
        if step == "pick" { use(PhotoFit(width: someone.size.width, height: someone.size.height)) }
    }

    /// A picture of nobody, painted flat like the suites' own (scripts/painted-photo.mjs), in points of the 180 by 240 frame.
    private static func nobody() -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: 900, height: 1200), format: format).image { pen in
            let page = pen.cgContext
            page.scaleBy(x: 5, y: 5)
            func block(_ color: String, _ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat, round: Bool = false) {
                page.setFillColor(UIColor(Color(hex: Paint.hex(color))).cgColor)
                let place = CGRect(x: x, y: y, width: width, height: height)
                if round { page.fillEllipse(in: place) } else { page.fill(place) }
            }
            block("#cdd2ce", 0, 0, 180, 240)
            block("#2d5fb8", 4, 193, 172, 47)
            let hair = CGMutablePath()
            hair.addEllipse(in: CGRect(x: 27, y: 32, width: 126, height: 160))
            hair.addRect(CGRect(x: 27, y: 112, width: 126, height: 106))
            page.saveGState()
            page.addPath(hair)
            page.clip()
            block("#2e211a", 0, 0, 180, 240)
            for strand in stride(from: CGFloat(0), to: 180, by: 3) { block("#3a2d26", strand, 0, 1, 240) }
            page.restoreGState()
            block("#a96b45", 69, 112, 42, 90)
            block("#c3855f", 48, 56, 84, 112, round: true)
            for side: CGFloat in [0, 34] {
                block("#2e211a", 66 + side, 91, 14, 3)
                block("#181212", 69 + side, 100, 8, 10, round: true)
            }
            block("#964e46", 80, 139, 20, 4)
        }
    }
    #endif
}

// MARK: - The yes

private struct Ask: View {
    let who: Figure
    let space: CGSize
    @Binding var problem: String?
    let onPhoto: (UIImage?) -> Void

    @Environment(\.openURL) private var openURL
    @State private var item: PhotosPickerItem?
    @State private var shooting = false
    /// A photo that is still in iCloud takes a moment.
    @State private var opening = false
    /// The player said no to the camera before; only Settings can change that.
    @State private var refused = Ask.said(no: AVCaptureDevice.authorizationStatus(for: .video))

    private static func said(no status: AVAuthorizationStatus) -> Bool { status == .denied || status == .restricted }

    var body: some View {
        let side = min(space.width - 40, 240, max(120, space.height - 320))
        VStack(spacing: 20) {
            // The player as they are, sitting for it: their face where a face goes.
            Look.paper
                .overlay(alignment: .top) {
                    Image(uiImage: Cast.image(who, .icon, key: who.look))
                        .interpolation(.none)
                        .resizable()
                        .frame(width: side * 0.72, height: side * 0.72)
                        .padding(.top, side * 0.14)
                        .opacity(opening ? 0.35 : 1)
                }
                .overlay { Corners().fill(Look.ink) }
                .overlay { if opening { ProgressView().controlSize(.large).tint(Look.ink) } }
                .clipShape(RoundedRectangle(cornerRadius: 24))
                .frame(width: side, height: side)
                .accessibilityHidden(true)
            if let problem { Notice(text: problem, tone: .bad) }
            Text(refused ? "The camera is off for Afterclass. You can turn it on in Settings." : "Your photo stays on this device. We read its colors and don't keep it.")
                .font(Look.text())
                .foregroundStyle(Look.ink)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: 320)
            HStack(spacing: 12) {
                if refused {
                    Button("Settings") { if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) } }
                        .buttonStyle(Knob(word: true))
                } else if UIImagePickerController.isSourceTypeAvailable(.camera) {
                    Button("Take a photo") { Task { await shoot() } }
                        .buttonStyle(Knob(word: true))
                }
                PhotosPicker(selection: $item, matching: .images) { Text("Choose one") }
                    .buttonStyle(Knob(word: true, face: Look.paper, ink: Look.ink))
            }
            .disabled(opening)
        }
        .onChange(of: item) { _, chosen in
            guard let chosen else { return }
            opening = true
            Task {
                let data = try? await chosen.loadTransferable(type: Data.self)
                item = nil
                opening = false
                onPhoto(data.flatMap(Self.open))
            }
        }
        .fullScreenCover(isPresented: $shooting) {
            Camera { taken in
                shooting = false
                // Nothing taken: back to where they were.
                if let taken { onPhoto(Self.upright(taken)) }
            }
            .ignoresSafeArea()
        }
    }

    private func shoot() async {
        problem = nil
        // iOS asks once, with the words in Info.plist.
        if await AVCaptureDevice.requestAccess(for: .video) { shooting = true } else { refused = true }
    }

    /// The chosen file, turned the right way up and no bigger than it needs to be.
    private static func open(_ data: Data) -> UIImage? {
        let how: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: Selfie.kept,
        ]
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, how as CFDictionary)
        else { return nil }
        return UIImage(cgImage: image)
    }

    private static func upright(_ photo: UIImage) -> UIImage {
        let by = min(1, CGFloat(Selfie.kept) / max(photo.size.width, photo.size.height, 1))
        let size = CGSize(width: (photo.size.width * by).rounded(), height: (photo.size.height * by).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in photo.draw(in: CGRect(origin: .zero, size: size)) }
    }

    /// The four corners of a camera's frame, on the art's own 40 cells.
    private struct Corners: Shape {
        func path(in rect: CGRect) -> Path {
            let cell = rect.width / 40
            var path = Path()
            for (x, y, w, h) in [(3, 3, 7, 2), (3, 5, 2, 5), (30, 3, 7, 2), (35, 5, 2, 5), (3, 30, 2, 5), (3, 35, 7, 2), (35, 30, 2, 5), (30, 35, 7, 2)] {
                path.addRect(CGRect(x: CGFloat(x) * cell, y: CGFloat(y) * cell, width: CGFloat(w) * cell, height: CGFloat(h) * cell))
            }
            return path
        }
    }
}

/// iOS's own camera, facing the player. It saves nothing to the photo library by itself.
private struct Camera: UIViewControllerRepresentable {
    let onDone: (UIImage?) -> Void

    func makeCoordinator() -> Hand { Hand(onDone: onDone) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let camera = UIImagePickerController()
        camera.sourceType = .camera
        if UIImagePickerController.isCameraDeviceAvailable(.front) { camera.cameraDevice = .front }
        camera.delegate = context.coordinator
        return camera
    }

    func updateUIViewController(_ camera: UIImagePickerController, context: Context) {}

    final class Hand: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        private let onDone: (UIImage?) -> Void

        init(onDone: @escaping (UIImage?) -> Void) { self.onDone = onDone }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            onDone(info[.originalImage] as? UIImage)
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { onDone(nil) }
    }
}

// MARK: - The oval

private struct Fit: View {
    private struct Pinch: Equatable {
        var by: CGFloat
        var at: CGPoint
    }

    let photo: UIImage
    let space: CGSize
    let onUse: (PhotoFit) -> Void

    @Environment(\.scenePhase) private var phase
    @State private var fit: PhotoFit
    @GestureState private var drag: CGSize?
    @GestureState private var pinch: Pinch?

    init(photo: UIImage, space: CGSize, onUse: @escaping (PhotoFit) -> Void) {
        self.photo = photo
        self.space = space
        self.onUse = onUse
        _fit = State(initialValue: PhotoFit(width: photo.size.width, height: photo.size.height))
    }

    var body: some View {
        let width = min(space.width - 40, 360, max(180, (space.height - 260) * 0.75))
        // Points of the screen to one of the frame.
        let sharp = width / CGFloat(PhotoFrame.width)
        VStack(spacing: 20) {
            Look.ink
                .overlay(alignment: .topLeading) {
                    Image(uiImage: photo)
                        .resizable()
                        .frame(width: fit.width * fit.scale * sharp, height: fit.height * fit.scale * sharp)
                        .offset(x: fit.x * sharp, y: fit.y * sharp)
                        // iOS keeps a picture of the screen when the app is put away. The photo is not in it.
                        .opacity(phase == .active ? 1 : 0)
                }
                .overlay {
                    Oval(around: true).fill(Look.ink.opacity(0.55), style: FillStyle(eoFill: true))
                    Oval(around: false).stroke(Look.paper, lineWidth: 2 * sharp)
                }
                .clipShape(RoundedRectangle(cornerRadius: 24))
                .frame(width: width, height: width * 4 / 3)
                .contentShape(Rectangle())
                .gesture(fingers)
                .onChange(of: drag) { was, now in
                    guard let now else { return }
                    let from = was ?? .zero
                    fit = fit.moved((now.width - from.width) / sharp, (now.height - from.height) / sharp)
                }
                .onChange(of: pinch) { was, now in
                    guard let now else { return }
                    fit = fit.zoomed(to: fit.scale * now.by / (was?.by ?? 1), around: (now.at.x / sharp, now.at.y / sharp))
                }
                .accessibilityElement()
                .accessibilityLabel("Your photo")
                .accessibilityAction(named: "Move left") { fit = fit.moved(-4, 0) }
                .accessibilityAction(named: "Move right") { fit = fit.moved(4, 0) }
                .accessibilityAction(named: "Move up") { fit = fit.moved(0, -4) }
                .accessibilityAction(named: "Move down") { fit = fit.moved(0, 4) }
            HStack(spacing: 12) {
                Pixels("minus", size: 16)
                Slider(value: Binding(get: { fit.scale / fit.widest }, set: { fit = fit.zoomed(to: $0 * fit.widest) }), in: 1 ... PhotoFit.closest)
                    .tint(Look.ink)
                    // iOS draws the track for a dark screen, which cannot be seen on a light backdrop.
                    .background { Capsule().fill(Look.ink.opacity(0.25)).frame(height: 6) }
                    .accessibilityLabel("Zoom")
                Pixels("plus", size: 16)
            }
            .foregroundStyle(Look.ink)
            .frame(maxWidth: 320, minHeight: 44)
            Button("Use this") { onUse(fit) }
                .buttonStyle(Knob(word: true))
        }
    }

    /// One finger moves it, two bring it closer. Both let go by themselves, however the touch ends.
    private var fingers: some Gesture {
        DragGesture(minimumDistance: 0)
            .updating($drag) { value, state, _ in state = value.translation }
            .simultaneously(with: MagnifyGesture().updating($pinch) { value, state, _ in state = Pinch(by: value.magnification, at: value.startLocation) })
    }

    /// The oval to look through, alone or with all that is around it.
    private struct Oval: Shape {
        let around: Bool

        func path(in rect: CGRect) -> Path {
            let sharp = rect.width / CGFloat(PhotoFrame.width)
            var path = Path()
            if around { path.addRect(rect) }
            path.addEllipse(in: CGRect(
                x: (PhotoFrame.x - PhotoFrame.rx) * sharp, y: (PhotoFrame.y - PhotoFrame.ry) * sharp,
                width: PhotoFrame.rx * 2 * sharp, height: PhotoFrame.ry * 2 * sharp
            ))
            return path
        }
    }
}
