import { isNumeric, parseAmount, toBengaliDigits } from "../utils/bengaliDigits.js";

/** Rows per printed page in the Google Sheet flow (saved schedules use their own rows_per_page). */
export const SHEET_ROWS_PER_PAGE = 34;

export interface ValidationReport {
  errors: string[];
  warnings: string[];
  rowCount: number;
  sumAmount: number;
  pageCount: number;
  redCellCount: number;
  redRows: number[];
  redCols: number[];
}

const REQUIRED: Record<string, string> = { name: "উদ্যোক্তার নাম", memberNo: "সদস্য নং", amount: "পরিমাণ", installmentNo: "কিস্তি নং" };

/** The sheet's own total line ends the data. */
export const isTotalRow = (name: string): boolean => ["মোট", "Total"].includes(name.trim());

/** `firstRow` is the sheet row number of rows[0], so messages point at the row the user sees in Google Sheets. */
export function validate(mapping: Record<string, number | null>, rows: any[][], redInfo: { count: number; rows: number[]; cols: number[] }, firstRow = 1): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const [key, label] of Object.entries(REQUIRED)) {
    if (mapping[key] === null || mapping[key] === undefined) errors.push(`“${label}” কলামটি বাছা হয়নি`);
  }
  const at = (idx: number) => `সারি ${toBengaliDigits(firstRow + idx)}`;
  const numeric = (v: string) => isNumeric(String(v).replace(/[০-৯]/g, d => String("০১২৩৪৫৬৭৮৯".indexOf(d))).replace(/,/g, ""));
  const memberNos = new Map<string, number>();
  let sum = 0;
  let count = 0;
  for (const [idx, row] of rows.entries()) {
    const name = mapping.name != null ? row[mapping.name]?.value : "";
    const memberNo = mapping.memberNo != null ? row[mapping.memberNo]?.value : "";
    const amount = mapping.amount != null ? row[mapping.amount]?.value : "";
    const instNo = mapping.installmentNo != null ? row[mapping.installmentNo]?.value : "";
    const empty = !name && !memberNo && !amount && !instNo && row.every((c: any) => !c?.value);
    if (empty || !name) continue;
    if (isTotalRow(name)) break;
    count++;
    if (name && (!memberNo || !amount || !instNo)) {
      const missing = [!memberNo && REQUIRED.memberNo, !amount && REQUIRED.amount, !instNo && REQUIRED.installmentNo].filter(Boolean);
      warnings.push(`${at(idx)}: ${missing.join(", ")} নেই`);
    }
    if (amount && !numeric(amount)) errors.push(`${at(idx)}: পরিমাণ “${amount}” সংখ্যা নয়`);
    if (instNo && !numeric(instNo)) errors.push(`${at(idx)}: কিস্তি নং “${instNo}” সংখ্যা নয়`);
    if (memberNo) {
      if (memberNos.has(memberNo)) warnings.push(`${at(idx)}: সদস্য নং ${memberNo} আগেও এসেছে`);
      memberNos.set(memberNo, idx);
    }
    sum += parseAmount(amount);
  }
  const pages = Math.max(1, Math.ceil(count / SHEET_ROWS_PER_PAGE));
  return {
    errors, warnings, rowCount: count, sumAmount: sum, pageCount: pages,
    redCellCount: redInfo.count, redRows: redInfo.rows, redCols: redInfo.cols
  };
}
