import { describe, expect, it } from "vitest";
import { decodeUtf8Base64, encodeUtf8Base64 } from "../src/services/base64";

describe("UTF-8 Base64 codec", () => {
  it("round-trips ASCII strings", () => {
    const sample = '{"version":1,"updatedAt":null,"games":[]}\n';
    const encoded = encodeUtf8Base64(sample);
    expect(decodeUtf8Base64(encoded)).toBe(sample);
  });

  it("round-trips Chinese titles, punctuation, symbols, and surrogate pairs", () => {
    const sample = JSON.stringify(
      {
        version: 1,
        updatedAt: "2026-12-28T00:00:00.000Z",
        games: [
          {
            id: "test-1",
            title: "博德之门 3 · 空洞骑士：丝之歌（∞ 长期）",
            note: "卡在第二章 / DLC海葬 — 100% 完",
            platforms: ["PC · Steam", "SteamDeck"]
          }
        ]
      },
      null,
      2
    );

    const encoded = encodeUtf8Base64(sample);
    expect(decodeUtf8Base64(encoded)).toBe(sample);
  });

  it("decodes line-wrapped Base64 returned by GitHub Contents API", () => {
    const original = "游戏补不完计划：生化奇兵：无限 — DLC海葬 · 赛博朋克2077 · 艾尔登法环";
    const encoded = encodeUtf8Base64(original);
    const wrapped = encoded.replace(/(.{16})/g, "$1\n") + "\n";

    expect(decodeUtf8Base64(wrapped)).toBe(original);
  });

  it("handles empty strings", () => {
    expect(encodeUtf8Base64("")).toBe("");
    expect(decodeUtf8Base64("")).toBe("");
    expect(decodeUtf8Base64("  \n\t  ")).toBe("");
  });

  it("produces identical results via TextEncoder/btoa fallback when ES2025 base64 helpers are absent", () => {
    const uint8Proto = Uint8Array.prototype as Uint8Array & {
      toBase64?: () => string;
    };
    const uint8Ctor = Uint8Array as Uint8ArrayConstructor & {
      fromBase64?: (v: string) => Uint8Array;
    };
    const origTo = uint8Proto.toBase64;
    const origFrom = uint8Ctor.fromBase64;

    const sample = "黑神话：悟空 & 十三机兵防卫圈 · ∞";
    const expected = encodeUtf8Base64(sample);

    try {
      uint8Proto.toBase64 = undefined;
      uint8Ctor.fromBase64 = undefined;

      const fallbackEncoded = encodeUtf8Base64(sample);
      expect(fallbackEncoded).toBe(expected);
      expect(decodeUtf8Base64(fallbackEncoded)).toBe(sample);
    } finally {
      uint8Proto.toBase64 = origTo;
      uint8Ctor.fromBase64 = origFrom;
    }
  });
});
