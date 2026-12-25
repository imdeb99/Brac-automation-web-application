import { readFileSync } from "fs";
import { join } from "path";

const FONT_DIR = join(process.cwd(), "assets", "fonts");

/**
 * The printed form uses the SemiCondensed cut: at normal width a full date ("০৫/০১/২০২৭") is
 * wider than its column and loses its last digit. Embedded, so PDFs look the same on every machine.
 */
export function fontFaceCss(): string {
  return [[400, "SemiCondensed"], [700, "SemiCondensedBold"]].map(([weight, cut]) => {
    const data = readFileSync(join(FONT_DIR, `NotoSansBengali-${cut}.ttf`)).toString("base64");
    return `@font-face { font-family: 'Noto Sans Bengali'; font-style: normal; font-weight: ${weight}; font-display: block; src: url(data:font/ttf;base64,${data}) format('truetype'); }`;
  }).join("\n");
}
