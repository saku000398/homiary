import SwiftUI
import Foundation

#if os(iOS)
import PhotosUI
import UIKit
#endif

@main
struct KurashikoApp: App {
    var body: some Scene {
        WindowGroup { ReceiptJournal() }
    }
}

struct Receipt: Identifiable, Codable, Sendable {
    var id: UUID
    var storeName: String
    var purchaseDate: String
    var currency: ReceiptCurrency
    var originalTotalAmount: Decimal
    var text: String

    init(
        id: UUID = UUID(),
        storeName: String,
        purchaseDate: String,
        currency: ReceiptCurrency = .jpy,
        originalTotalAmount: Decimal,
        text: String
    ) {
        self.id = id
        self.storeName = storeName
        self.purchaseDate = purchaseDate
        self.currency = currency
        self.originalTotalAmount = originalTotalAmount
        self.text = text
    }

    private enum CodingKeys: String, CodingKey {
        case id, storeName, purchaseDate, currency, originalTotalAmount, text
        case store, date, total
    }

    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        id = try fields.decode(UUID.self, forKey: .id)
        storeName = try fields.decodeIfPresent(String.self, forKey: .storeName)
            ?? fields.decode(String.self, forKey: .store)
        purchaseDate = try fields.decodeIfPresent(String.self, forKey: .purchaseDate)
            ?? fields.decode(String.self, forKey: .date)
        currency = try fields.decodeIfPresent(ReceiptCurrency.self, forKey: .currency) ?? .jpy
        originalTotalAmount = try fields.decodeIfPresent(Decimal.self, forKey: .originalTotalAmount)
            ?? Decimal(fields.decode(Int.self, forKey: .total))
        text = try fields.decode(String.self, forKey: .text)
    }

    func encode(to encoder: Encoder) throws {
        var fields = encoder.container(keyedBy: CodingKeys.self)
        try fields.encode(id, forKey: .id)
        try fields.encode(storeName, forKey: .storeName)
        try fields.encode(purchaseDate, forKey: .purchaseDate)
        try fields.encode(currency, forKey: .currency)
        try fields.encode(originalTotalAmount, forKey: .originalTotalAmount)
        try fields.encode(text, forKey: .text)
    }

    static var sample: Receipt {
        Receipt(
            storeName: "みどりマート",
            purchaseDate: today,
            originalTotalAmount: 1280,
            text: "みどりマート\n\(today)\n牛乳　¥258\n食パン　¥220\nりんご　¥302\n卵　¥500\n合計　¥1,280"
        )
    }

    static var today: String { dateString(Date()) }

    static func dateString(_ date: Date) -> String {
        dateFormatter().string(from: date)
    }

    static func parseDate(_ value: String) -> Date? {
        let formatter = dateFormatter()
        guard let date = formatter.date(from: value),
              formatter.string(from: date) == value else { return nil }
        return date
    }

    private static func dateFormatter() -> DateFormatter {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"
        formatter.isLenient = false
        return formatter
    }
}

struct ReceiptJournal: View {
    private enum Screen { case journal, importReceipt, review, detail }

    @State private var screen: Screen = .journal
    @State private var receipts: [Receipt] = ReceiptStore.load()
    @State private var selected: Receipt?
    @State private var store = ""
    @State private var date = ""
    @State private var total = ""
    @State private var currency: ReceiptCurrency = .jpy
    @State private var ledgerMonth = Date()
    @State private var recognizedText = ""
    @State private var errorMessage = ""
    @State private var isReading = false

    #if os(iOS)
    @State private var photo: PhotosPickerItem?
    @State private var cameraPresented = false
    @State private var deletePresented = false
    #endif

    private let paper = Color(red: 0.97, green: 0.98, blue: 0.99)
    private let ink = Color(red: 0.09, green: 0.18, blue: 0.16)
    private let green = Color(red: 0.06, green: 0.46, blue: 0.43)
    private let lime = Color(red: 0.80, green: 0.98, blue: 0.93)
    private let muted = Color(red: 0.32, green: 0.39, blue: 0.35)

    private var monthlyReceipts: [Receipt] {
        let month = Receipt.dateString(ledgerMonth).prefix(7)
        return receipts.filter { $0.purchaseDate.hasPrefix(month) }
    }

    private var monthlyTotals: [ReceiptCurrency: Decimal] {
        monthlyReceipts.reduce(into: [:]) { totals, receipt in
            totals[receipt.currency, default: 0] += receipt.originalTotalAmount
        }
    }

    private var monthLabel: String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "ja_JP")
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.dateFormat = "yyyy年M月"
        return formatter.string(from: ledgerMonth)
    }

    private var enteredDate: Date? {
        Receipt.parseDate(date.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    private var enteredTotal: Decimal? {
        let normalized = total.precomposedStringWithCompatibilityMapping
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let parts = normalized.split(separator: ".", omittingEmptySubsequences: false)
        guard (1...2).contains(parts.count),
              let whole = parts.first, !whole.isEmpty,
              String(whole).range(of: #"^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$"#, options: .regularExpression) != nil else {
            return nil
        }
        if parts.count == 2 {
            let fraction = parts[1]
            guard !fraction.isEmpty, fraction.count <= currency.fractionDigits,
                  String(fraction).range(of: #"^[0-9]+$"#, options: .regularExpression) != nil else {
                return nil
            }
        }
        let cleaned = normalized.replacingOccurrences(of: ",", with: "")
        guard let value = Decimal(string: cleaned, locale: Locale(identifier: "en_US_POSIX")),
              value >= 0, value <= 999_999_999 else { return nil }
        return value
    }

    var body: some View {
        ZStack {
            paper.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    header
                    switch screen {
                    case .journal: journal
                    case .importReceipt: importOptions
                    case .review: review
                    case .detail: detail
                    }
                }
                .frame(maxWidth: 500, alignment: .leading)
                .padding(22)
                .frame(maxWidth: .infinity)
            }
        }
        .foregroundColor(ink)
        #if os(iOS)
        .onChange(of: photo) {
            guard let photo else { return }
            readPhoto(photo)
        }
        .sheet(isPresented: $cameraPresented) {
            ReceiptCamera { data in
                cameraPresented = false
                if let data { readImage(data) }
            }
            .ignoresSafeArea()
        }
        .confirmationDialog("このレシートを削除しますか？", isPresented: $deletePresented) {
            Button("削除する", role: .destructive) { deleteReceipt() }
            Button("キャンセル", role: .cancel) {}
        }
        #endif
    }

    private var header: some View {
        HStack(spacing: 12) {
            if screen == .journal {
                Text("暮")
                    .font(.headline)
                    .frame(width: 36, height: 36)
                    .background(lime)
                    .cornerRadius(11)
                Text("Kurashiko").font(.headline)
            } else {
                Button("‹  戻る") {
                    errorMessage = ""
                    if screen == .review { screen = .importReceipt } else { screen = .journal }
                }
                .font(.headline)
                .frame(minHeight: 44)
                .disabled(isReading)
                Spacer()
                Text("Kurashiko").font(.subheadline).foregroundColor(muted)
            }
        }
    }

    private var journal: some View {
        let totals = monthlyTotals
        return VStack(alignment: .leading, spacing: 24) {
            VStack(alignment: .leading, spacing: 8) {
                Text("レシート帳").font(.largeTitle).bold()
                Text("買いものの記録を、ひとまとめに。")
                    .font(.subheadline)
                    .foregroundColor(muted)
            }
            HStack {
                Button("‹ 前月") { changeMonth(-1) }.frame(minHeight: 44)
                Spacer()
                Text(monthLabel).font(.headline)
                Spacer()
                Button("翌月 ›") { changeMonth(1) }.frame(minHeight: 44)
            }
            .foregroundColor(green)

            VStack(alignment: .leading, spacing: 12) {
                Text("月間合計（取引通貨別）")
                    .font(.subheadline)
                    .foregroundColor(lime)
                if totals.isEmpty {
                    Text(money(0, currency: .jpy)).font(.largeTitle).bold().foregroundColor(.white)
                }
                ForEach(ReceiptCurrency.allCases, id: \.self) { code in
                    if let amount = totals[code] {
                        HStack {
                            Text(code.rawValue).foregroundColor(lime)
                            Spacer()
                            Text(money(amount, currency: code))
                                .font(.title2).bold().foregroundColor(.white)
                        }
                    }
                }
                Text("\(monthlyReceipts.count) 件のレシート")
                    .font(.subheadline)
                    .foregroundColor(lime)
            }
            .padding(24)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(green)
            .cornerRadius(24)

            action("＋ レシートを追加") {
                screen = .importReceipt
            }

            VStack(alignment: .leading, spacing: 12) {
                Text("保存されたレシート").font(.title2).bold()
                if monthlyReceipts.isEmpty {
                    Text("レシートを保存すると、ここに表示されます。")
                        .font(.subheadline)
                        .foregroundColor(muted)
                        .padding(18)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.white)
                        .cornerRadius(16)
                }
                ForEach(monthlyReceipts) { receipt in
                    Button {
                        selected = receipt
                        screen = .detail
                    } label: {
                        HStack(spacing: 12) {
                            VStack(alignment: .leading, spacing: 5) {
                                Text(receipt.storeName).font(.headline)
                                Text(receipt.purchaseDate).font(.subheadline).foregroundColor(muted)
                            }
                            Spacer()
                            Text(money(receipt.originalTotalAmount, currency: receipt.currency)).font(.headline).multilineTextAlignment(.trailing)
                            Text("›").foregroundColor(muted).accessibilityHidden(true)
                        }
                        .padding(16)
                        .background(Color.white)
                        .cornerRadius(16)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private var importOptions: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("レシートを追加").font(.largeTitle).bold()
            #if os(iOS)
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                action("カメラで撮影") { cameraPresented = true }
                    .disabled(isReading)
            }
            PhotosPicker(selection: $photo, matching: .images) {
                optionLabel("写真から選ぶ")
            }
            .buttonStyle(.plain)
            .disabled(isReading)
            #endif
            Button {
                openDraft(Receipt(storeName: "", purchaseDate: Receipt.today, originalTotalAmount: 0, text: ""))
                total = ""
            } label: {
                optionLabel("手入力")
            }
            .buttonStyle(.plain)
            .disabled(isReading)
            Button {
                openDraft(.sample)
            } label: {
                optionLabel("サンプルで試す")
            }
            .buttonStyle(.plain)
            .disabled(isReading)
            if isReading {
                Text("レシートを読み取り中…").foregroundColor(muted)
            }
            if !errorMessage.isEmpty {
                Text(errorMessage).foregroundColor(.red)
            }
        }
    }

    private var review: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("内容を確認").font(.largeTitle).bold()
            field("店舗名", text: $store)
            field("購入日", text: $date)
            if !date.isEmpty && enteredDate == nil {
                Text("購入日は YYYY-MM-DD 形式で入力してください。")
                    .font(.caption).foregroundColor(muted)
            }
            Picker("取引通貨", selection: $currency) {
                ForEach(ReceiptCurrency.allCases, id: \.self) { code in
                    Text(code.rawValue).tag(code)
                }
            }
            .pickerStyle(.menu)
            field("合計金額（\(currency.rawValue)）", text: $total)
            if !total.isEmpty && enteredTotal == nil {
                Text("小数点以下は \(currency.fractionDigits) 桁まで入力できます。")
                    .font(.caption).foregroundColor(muted)
            }
            if !recognizedText.isEmpty {
                textCard(title: "読み取った文字", text: recognizedText)
            }
            action("レシートを保存") { saveReceipt() }
                .disabled(store.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    || enteredDate == nil
                    || enteredTotal == nil)
        }
    }

    private var detail: some View {
        VStack(alignment: .leading, spacing: 18) {
            if let selected {
                Text(selected.storeName).font(.largeTitle).bold()
                Text(selected.purchaseDate).foregroundColor(muted)
                Text(money(selected.originalTotalAmount, currency: selected.currency)).font(.title).bold().foregroundColor(green)
                if !selected.text.isEmpty {
                    textCard(title: "読み取った文字", text: selected.text)
                }
                Button("レシートを削除") {
                    #if os(iOS)
                    deletePresented = true
                    #else
                    deleteReceipt()
                    #endif
                }
                .foregroundColor(.red)
                .frame(minHeight: 44)
            }
        }
    }

    private func action(_ title: String, perform: @escaping () -> Void) -> some View {
        Button(action: perform) {
            Text(title)
                .font(.headline)
                .padding(16)
                .frame(maxWidth: .infinity)
                .foregroundColor(.white)
                .background(green)
                .cornerRadius(16)
        }
        .buttonStyle(.plain)
    }

    private func optionLabel(_ title: String) -> some View {
        HStack {
            Text(title).font(.headline)
            Spacer()
            Text("›").foregroundColor(muted).accessibilityHidden(true)
        }
        .padding(17)
        .background(Color.white)
        .cornerRadius(16)
    }

    private func field(_ title: String, text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.subheadline).bold()
            TextField(title, text: text)
                .padding(14)
                .background(Color.white)
                .cornerRadius(12)
        }
    }

    private func textCard(title: String, text: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.subheadline).bold()
            Text(text).font(.subheadline).foregroundColor(muted)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.white)
        .cornerRadius(16)
    }

    private func money(_ value: Decimal, currency: ReceiptCurrency) -> String {
        let formatter = NumberFormatter()
        formatter.locale = Locale(identifier: "ja_JP")
        formatter.numberStyle = .currency
        formatter.currencyCode = currency.rawValue
        formatter.minimumFractionDigits = currency.fractionDigits
        formatter.maximumFractionDigits = currency.fractionDigits
        let amount = NSDecimalNumber(decimal: value)
        return formatter.string(from: amount) ?? "\(currency.rawValue) \(amount.stringValue)"
    }

    private func changeMonth(_ offset: Int) {
        if let date = Calendar(identifier: .gregorian).date(byAdding: .month, value: offset, to: ledgerMonth) {
            ledgerMonth = date
        }
    }

    private func openDraft(_ receipt: Receipt) {
        store = receipt.storeName
        date = receipt.purchaseDate
        currency = receipt.currency
        total = NSDecimalNumber(decimal: receipt.originalTotalAmount).stringValue
        recognizedText = receipt.text
        screen = .review
    }

    private func saveReceipt() {
        guard let amount = enteredTotal, let purchaseDate = enteredDate else { return }
        let name = store.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        receipts.insert(
            Receipt(
                storeName: name,
                purchaseDate: Receipt.dateString(purchaseDate),
                currency: currency,
                originalTotalAmount: amount,
                text: recognizedText
            ),
            at: 0
        )
        ReceiptStore.save(receipts)
        ledgerMonth = purchaseDate
        screen = .journal
    }

    private func deleteReceipt() {
        guard let selected else { return }
        receipts.removeAll { $0.id == selected.id }
        ReceiptStore.save(receipts)
        self.selected = nil
        screen = .journal
    }

    #if os(iOS)
    private func readPhoto(_ item: PhotosPickerItem) {
        isReading = true
        errorMessage = ""
        Task { @MainActor in
            defer { photo = nil }
            do {
                guard let data = try await item.loadTransferable(type: Data.self) else {
                    isReading = false
                    errorMessage = "写真を開けませんでした。別の写真を選んでください。"
                    return
                }
                readImage(data)
            } catch {
                isReading = false
                errorMessage = "写真を開けませんでした。別の写真を選んでください。"
            }
        }
    }

    private func readImage(_ data: Data) {
        isReading = true
        errorMessage = ""
        Task { @MainActor in
            defer { isReading = false }
            do {
                let reading = try await Task.detached(priority: .userInitiated) {
                    try ReceiptOCR.recognize(data)
                }.value
                guard !reading.receipt.text.isEmpty else {
                    errorMessage = "文字が見つかりませんでした。撮り直すか、手入力してください。"
                    return
                }
                openDraft(reading.receipt)
                if !reading.foundTotal { total = "" }
            } catch {
                errorMessage = "画像を読み取れませんでした。撮り直すか、手入力してください。"
            }
        }
    }
    #endif
}

enum ReceiptStore {
    static func load() -> [Receipt] {
        #if os(iOS)
        if let data = UserDefaults.standard.data(forKey: "kurashiko.receipts"),
           let receipts = try? JSONDecoder().decode([Receipt].self, from: data) {
            return receipts
        }
        #endif
        return []
    }

    static func save(_ receipts: [Receipt]) {
        #if os(iOS)
        if let data = try? JSONEncoder().encode(receipts) {
            UserDefaults.standard.set(data, forKey: "kurashiko.receipts")
        }
        #endif
    }
}

#if os(iOS)
#Preview("レシート帳") {
    ReceiptJournal()
}
#endif
