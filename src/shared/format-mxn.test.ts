import { describe, expect, it } from "vitest";
import { formatMxn } from "./format-mxn";

describe("importe de muestra en USD", () => {
  it.each([
    [6000, "$60.00"],
    [5, "$0.05"],
    [0, "$0.00"],
  ])("formatea %i centavos como %s", (cents, expected) => {
    expect(formatMxn(cents)).toBe(expected);
  });
});
