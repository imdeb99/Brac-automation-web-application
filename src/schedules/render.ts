import { Row, MappedCell, HeaderFields } from "../render/template.js";
import { toBengaliDigits } from "../utils/bengaliDigits.js";
import { ScheduleWithRows } from "./repo.js";

const RED_RGB = { r: 255, g: 0, b: 0 };
const DEFAULT_TEXT = { r: 0, g: 0, b: 0 };
const DEFAULT_BG = { r: 255, g: 255, b: 255 };

function makeCell(value: string, redFlag: boolean = false): MappedCell {
  return {
    value: toBengaliDigits(value || ""),
    textColor: redFlag ? RED_RGB : DEFAULT_TEXT,
    bgColor: DEFAULT_BG,
    bold: false,
    runs: undefined,
  };
}

export function toRenderRows(schedule: ScheduleWithRows): Row[] {
  return schedule.rows.map((r, idx) => {
    const redFlags: Record<string, boolean> = {};
    try {
      const parsed = JSON.parse(r.red);
      if (parsed && typeof parsed === "object") {
        Object.assign(redFlags, parsed);
      }
    } catch {
      // ignore invalid JSON
    }
    // Accept both camelCase (current) and snake_case (legacy) red-flag keys.
    const isRed = (...keys: string[]) => keys.some(k => redFlags[k] === true);
    return {
      serial: idx + 1,
      name: makeCell(r.name, isRed("name")),
      memberNo: makeCell(r.member_no, isRed("memberNo", "member_no")),
      prevDate: makeCell(r.prev_date, isRed("prevDate", "prev_date")),
      installmentNo: makeCell(r.kisti_no, isRed("kistiNo", "kisti_no")),
      scheduledDate: makeCell(r.scheduled_date, isRed("scheduledDate", "scheduled_date")),
      amount: makeCell(r.amount, isRed("amount")),
      actualDate: makeCell(r.actual_date, isRed("actualDate", "actual_date")),
      actualAmount: makeCell(r.actual_amount, isRed("actualAmount", "actual_amount")),
      savings: makeCell(r.savings, isRed("savings")),
      comment: makeCell(r.comment, isRed("comment")),
      sheetRow: r.position,
    };
  });
}

export function scheduleToHeaderFields(schedule: ScheduleWithRows): HeaderFields {
  return {
    month: schedule.month || "",
    officer: schedule.officer || "",
    branch: schedule.branch || "",
    area: schedule.area || "",
    region: schedule.region || "",
  };
}