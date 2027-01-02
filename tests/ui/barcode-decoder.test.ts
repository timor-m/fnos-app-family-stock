import { expect, it } from "vitest";
import { decodePixels } from "../../packages/ui/src/utils/barcodeDecoder";

it("reads a real EAN-13 pattern with a valid check digit and ignores a blank frame", () => {
  // 4006381333931, left parity LGLLGG.
  const bits = [
    "00000000000",
    "101",
    "0001101",
    "0100111",
    "0101111",
    "0111101",
    "0001001",
    "0110011",
    "01010",
    "1000010",
    "1000010",
    "1000010",
    "1110100",
    "1000010",
    "1100110",
    "101",
    "00000000000",
  ].join("");
  const width = bits.length * 3,
    height = 120;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const image = { data, width, height } as ImageData;
  expect(decodePixels(image)).toBe("");
  for (let i = 0; i < width * height; i++) {
    if (bits[Math.floor((i % width) / 3)] === "1") data.fill(0, i * 4, i * 4 + 3);
  }
  expect(decodePixels(image)).toBe("4006381333931");
  expect(decodePixels(image, true, true)).toBe("4006381333931");
});
