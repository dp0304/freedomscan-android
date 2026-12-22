/**
 * On-device text recognition (§8.3 step 2). The real engines are native:
 * TODO(native): Apple Vision (VNRecognizeTextRequest, iOS) and ML Kit Text Recognition v2
 * (Latin + Chinese + Japanese + Korean scripts, Android) behind this interface, as an Expo module.
 *
 * Until then:
 * - MockOcrEngine returns no text (honest default: classification falls back to the capture mode).
 * - SampleOcrEngine returns canned text per mode so the classify → fields → name → reminders path
 *   can be exercised on a device (Settings › Developer › "Use sample text instead of OCR").
 */
import type { Box, CaptureMode } from "@freedomscan/schema";
import type { OcrLine, OcrPage } from "@freedomscan/core";
import type { RgbaImage } from "@freedomscan/imaging";

export interface OcrInput {
  /** 1-based page number. */
  page: number;
  mode: CaptureMode;
  image?: RgbaImage;
  uri?: string;
  width: number;
  height: number;
  /** BCP-47 hints, e.g. ["zh-Hant", "en"]. */
  languages?: string[];
}

export interface OcrEngine {
  readonly id: string;
  /** Text never leaves the device (§8.2.1 privacy). */
  readonly onDevice: true;
  recognize(input: OcrInput): Promise<OcrPage>;
}

export class MockOcrEngine implements OcrEngine {
  readonly id = "mock";
  readonly onDevice = true as const;
  async recognize(input: OcrInput): Promise<OcrPage> {
    return { page: input.page, text: "", lines: [] };
  }
}

/** Lay text lines out top-to-bottom with synthetic normalized boxes (for the PDF text layer too). */
export function textToOcrPage(page: number, text: string, languages?: string[]): OcrPage {
  const rows = text.split("\n");
  const n = Math.max(rows.length, 1);
  const lineHeight = Math.min(0.05, 0.9 / n);
  const lines: OcrLine[] = rows.map((row, i) => {
    const y0 = 0.05 + i * lineHeight;
    const box: Box = [0.06, y0, 0.94, y0 + lineHeight * 0.8];
    const tokens = row.split(/\s+/).filter(Boolean);
    const width = 0.88 / Math.max(tokens.length, 1);
    return {
      text: row,
      box,
      words: tokens.map((t, j) => ({
        text: t,
        box: [0.06 + j * width, y0, 0.06 + (j + 1) * width * 0.95, y0 + lineHeight * 0.8] as Box,
        confidence: 0.9,
      })),
    };
  });
  return languages ? { page, text, lines, languages } : { page, text, lines };
}

const SAMPLE_TEXT: Partial<Record<CaptureMode, string>> = {
  receipt: [
    "COSTCO WHOLESALE",
    "#1029 Mountain View CA",
    "03/14/2026 18:22",
    "KIRKLAND PAPER TOWELS 19.99",
    "ORGANIC EGGS 24CT 7.49",
    "ROTISSERIE CHICKEN 4.99",
    "SUBTOTAL 77.10",
    "TAX 6.10",
    "TOTAL 83.20",
    "VISA ************4821",
    "THANK YOU",
  ].join("\n"),
  passport: [
    "PASSPORT",
    "Surname ERIKSSON",
    "Given names ANNA MARIA",
    "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
    "L898902C36UTO7408122F1204159ZE184226B<<<<<10",
  ].join("\n"),
  id_card: [
    "NATIONAL IDENTITY CARD",
    "Name WANG XIAOMING",
    "ID No. A123456789",
    "Date of birth 1990-01-01",
    "Sex M",
    "Date of expiry 2030-05-01",
    "Issued by Ministry of the Interior",
  ].join("\n"),
  invoice: [
    "INVOICE",
    "Invoice No. INV-2026-0042",
    "Acme Design LLC",
    "Bill to: Emma Carter",
    "Issue date 2026-12-01",
    "Due date 2026-12-31",
    "Amount due USD 1,250.00",
  ].join("\n"),
  bill: [
    "PG&E Energy Statement",
    "Account No. 1234567890-1",
    "Statement period 11/01/2026 - 11/30/2026",
    "Amount due $142.37",
    "Due date 12/22/2026",
  ].join("\n"),
  exam_paper: ["Mathematics Mid-term Exam", "Date 2026-12-18", "Score 92", "1. Solve the equation 2x + 3 = 11", "2. Factorise x^2 - 9"].join("\n"),
  document: ["City of Mountain View", "Notice of street maintenance", "Date 2026-12-10", "Dear resident,", "Work will begin on January 5."].join("\n"),
  warranty: ["WARRANTY CARD", "Product Dishwasher DW80", "Brand Bosch", "Serial No. FD9812345", "Purchase date 2026-02-10", "Warranty valid until 2028-02-10"].join("\n"),
  insurance_card: ["Blue Shield of California", "Member ID XYZ123456789", "Member ANNA LEE", "Valid until 2027-12-31"].join("\n"),
};

export class SampleOcrEngine implements OcrEngine {
  readonly id = "sample";
  readonly onDevice = true as const;
  async recognize(input: OcrInput): Promise<OcrPage> {
    if (input.page !== 1) return { page: input.page, text: "", lines: [] };
    const text = SAMPLE_TEXT[input.mode] ?? SAMPLE_TEXT.document ?? "";
    return textToOcrPage(input.page, text, input.languages);
  }
}

/** Words for the PDF's invisible text layer (App. C boxes are normalized 0..1). */
export function textLayerWords(page: OcrPage): { text: string; box: Box }[] {
  return page.lines.flatMap((l) => (l.words.length > 0 ? l.words.map((w) => ({ text: w.text, box: w.box })) : [{ text: l.text, box: l.box }]));
}
