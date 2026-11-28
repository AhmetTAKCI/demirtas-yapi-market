import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { istanbulToday, parseTcmbXml } from "./tcmb";

// TCMB'nin 27.11.2026 tarihli gerçek today.xml yanıtı.
const xml = readFileSync(path.join(__dirname, "__fixtures__/tcmb-27112026.xml"), "utf8");

describe("parseTcmbXml", () => {
  it("kur tarihini ve EUR döviz alış/satış kurunu okur", () => {
    expect(parseTcmbXml(xml)).toEqual({
      date: new Date(Date.UTC(2026, 10, 27)),
      buying: "55.5058",
      selling: "55.6058",
    });
  });

  it("USD bloğunu EUR ile karıştırmaz", () => {
    expect(parseTcmbXml(xml, "USD")?.buying).toBe("50.6044");
  });

  it("bozuk/boş yanıtta null döner", () => {
    expect(parseTcmbXml("<html>bakım</html>")).toBeNull();
  });
});

describe("istanbulToday", () => {
  it("UTC'de gece 22:30 olsa da İstanbul'da ertesi günü verir", () => {
    // 28.11.2026 22:30 UTC = 29.11.2026 01:30 TSİ
    expect(istanbulToday(new Date("2026-11-28T22:30:00Z"))).toEqual(new Date(Date.UTC(2026, 10, 29)));
  });
});
