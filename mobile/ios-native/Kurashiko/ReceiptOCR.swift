#if os(iOS)
import Foundation
import Vision
import SwiftUI
import UIKit

enum ReceiptOCR {
    struct Reading: Sendable {
        let receipt: Receipt
        let foundTotal: Bool
    }

    static func recognize(_ data: Data) throws -> Reading {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["ja-JP", "en-US"]
        request.usesLanguageCorrection = true
        try VNImageRequestHandler(data: data).perform([request])
        let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
        return parse(lines)
    }

    static func parse(_ lines: [String]) -> Reading {
        let normalized = lines.map {
            $0.precomposedStringWithCompatibilityMapping
                .trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let datePattern = #/(?<!\d)(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?!\d)/#
        let totalPattern = #/^(?:総合計|お買上(?:げ)?合?計|合\s*計|お支払(?:い)?(?:金額|額)|ご請求額)\s*(?:\(税込\))?\s*[:：]?\s*[¥\\]?\s*(\d{1,3}(?:,\s*\d{3})+|\d+)(?:\s*円)?\s*$/#
        var date = ""
        var sum: Int?

        for line in normalized {
            if date.isEmpty, let match = line.firstMatch(of: datePattern),
               let year = Int(match.1), let month = Int(match.2), let day = Int(match.3),
               (1...12).contains(month), (1...31).contains(day) {
                date = String(format: "%04d-%02d-%02d", year, month, day)
            }
            if sum == nil, let match = line.firstMatch(of: totalPattern) {
                sum = Int(match.1.filter { $0.isNumber })
            }
        }

        let store = normalized.prefix(5).first {
            !$0.isEmpty &&
            $0.contains(where: { $0.isLetter }) &&
            !$0.contains("領収") && !$0.contains("レシート") &&
            $0.firstMatch(of: datePattern) == nil &&
            !$0.hasPrefix("〒") && !$0.contains("電話") && !$0.contains("登録番号")
        } ?? ""
        return Reading(
            receipt: Receipt(storeName: store, purchaseDate: date, originalTotalAmount: Decimal(sum ?? 0), text: lines.joined(separator: "\n")),
            foundTotal: sum != nil
        )
    }
}

struct ReceiptCamera: UIViewControllerRepresentable {
    var onFinish: (Data?) -> Void

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(onFinish: onFinish) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let onFinish: (Data?) -> Void

        init(onFinish: @escaping (Data?) -> Void) {
            self.onFinish = onFinish
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            onFinish(nil)
        }

        func imagePickerController(
            _ picker: UIImagePickerController,
            didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            let image = info[.originalImage] as? UIImage
            onFinish(image?.jpegData(compressionQuality: 0.9))
        }
    }
}
#endif
