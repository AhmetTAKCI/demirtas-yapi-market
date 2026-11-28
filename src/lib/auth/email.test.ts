import { describe, expect, it } from "vitest";
import { normalizeEmail } from "./email";

describe("normalizeEmail", () => {
  it("büyük harfleri küçültür ve boşlukları kırpar", () => {
    expect(normalizeEmail("  Patron@Demirtas.LOCAL ")).toBe("patron@demirtas.local");
  });

  it("Türkçe büyük İ'yi düz i'ye çevirir (noktalı i oluşturmaz)", () => {
    expect(normalizeEmail("PATRON@DEMİRTAS.LOCAL")).toBe("patron@demirtas.local");
  });

  it("noktasız ı'yı i'ye çevirir", () => {
    expect(normalizeEmail("patron@demırtas.local")).toBe("patron@demirtas.local");
  });
});
