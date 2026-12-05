import Foundation
import PDFKit

struct TextBox: Codable {
    let text: String
    let box: [Double]
}

struct Anchor: Codable {
    let label: String
    let box: [Double]
}

struct Page: Codable {
    let lines: [TextBox]
    let anchors: [Anchor]
}

struct Document: Codable {
    let path: String
    let pages: [Page]
    let error: String?
}

func rectangle(_ bounds: CGRect, _ page: CGRect) -> [Double]? {
    guard !bounds.isEmpty, !bounds.isNull, page.width > 0, page.height > 0 else { return nil }
    func normalized(_ amount: CGFloat) -> Double {
        (Double(min(max(amount, 0), 1)) * 1_000_000).rounded() / 1_000_000
    }
    return [
        normalized((bounds.minX - page.minX) / page.width),
        normalized((page.maxY - bounds.maxY) / page.height),
        normalized((bounds.maxX - page.minX) / page.width),
        normalized((page.maxY - bounds.minY) / page.height)
    ]
}

let markers = try NSRegularExpression(
    pattern: #"(?im)(?:^\h*(?:question\h+)?|(?<=\h))([1-9][0-9]{0,2})[.)](?![0-9])(?=\s|$)"#
)

func extract(_ page: PDFPage) -> Page {
    guard let raw = page.string, !raw.isEmpty else { return Page(lines: [], anchors: []) }
    let text = raw as NSString
    let wholePage = NSRange(location: 0, length: text.length)
    let bounds = page.bounds(for: .mediaBox)
    let lines = (page.selection(for: wholePage)?.selectionsByLine() ?? []).compactMap { line -> TextBox? in
        guard let text = line.string?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty,
              let box = rectangle(line.bounds(for: page), bounds) else { return nil }
        return TextBox(text: text, box: box)
    }
    let anchors = markers.matches(in: raw, range: wholePage).compactMap { match -> Anchor? in
        let start = match.range(at: 1)
        guard let markerBox = page.selection(for: NSRange(location: start.location, length: start.length + 1)),
              let box = rectangle(markerBox.bounds(for: page), bounds) else { return nil }
        return Anchor(label: text.substring(with: start), box: box)
    }
    return Page(lines: lines, anchors: anchors)
}

let all = CommandLine.arguments.dropFirst().map { path -> Document in
    guard let pdf = PDFDocument(url: URL(fileURLWithPath: path)), !pdf.isLocked, pdf.pageCount > 0 else {
        return Document(path: path, pages: [], error: "unreadable or locked PDF")
    }
    let pages = (0..<pdf.pageCount).map { index -> Page in
        guard let page = pdf.page(at: index) else { return Page(lines: [], anchors: []) }
        return extract(page)
    }
    return Document(path: path, pages: pages, error: nil)
}
print(String(decoding: try JSONEncoder().encode(all), as: UTF8.self))
