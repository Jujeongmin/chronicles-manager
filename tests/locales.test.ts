import { describe, expect, it } from "vitest";
import { EXTRA, getLang, langOf, say, setLang, SOURCE, type ExtraLang } from "../src/game/i18n";
// Screens that file their own texts (register) on import.
import "../src/ui/HelpPanel";
import "../src/ui/LoadingScreen";
import "../src/ui/Tutorial";

const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("languages", () => {
  it("picks the language from the browser", () => {
    expect(langOf("ko-KR")).toBe("ko");
    expect(langOf("ja")).toBe("ja");
    expect(langOf("zh-TW")).toBe("zh-Hant");
    expect(langOf("zh-HK")).toBe("zh-Hant");
    expect(langOf("zh-Hant-TW")).toBe("zh-Hant");
    expect(langOf("zh-CN")).toBe("zh-Hans");
    expect(langOf("zh")).toBe("zh-Hans");
    expect(langOf("fr-FR")).toBe("en");
  });

  it("knows a good number of texts", () => {
    expect(Object.keys(SOURCE).length).toBeGreaterThan(450);
  });

  for (const lang of Object.keys(EXTRA) as ExtraLang[]) {
    describe(lang, () => {
      const table = EXTRA[lang];
      it("translates every text and nothing else", () => {
        const missing = Object.keys(SOURCE).filter((k) => typeof table[k] !== "string" || table[k].trim() === "");
        const extra = Object.keys(table).filter((k) => !(k in SOURCE));
        expect({ missing, extra }).toEqual({ missing: [], extra: [] });
      });
      it("keeps every {placeholder}", () => {
        const wrong = Object.keys(SOURCE).filter((k) => table[k] !== undefined && holes(table[k]).join() !== holes(SOURCE[k][1]).join());
        expect(wrong).toEqual([]);
      });
      it("is not left in Korean", () => {
        expect(Object.keys(table).filter((k) => /[가-힣]/.test(table[k]))).toEqual([]);
      });
    });
  }

  it("fills placeholders in the chosen language", () => {
    const before = getLang();
    setLang("en");
    expect(say("text.setN", { n: 2 })).toBe("Set 2");
    setLang("ko");
    expect(say("text.setN", { n: 2 })).toBe("2세트");
    setLang(before);
  });
});
