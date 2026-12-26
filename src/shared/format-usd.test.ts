import { describe, expect, it } from "vitest";
import { formatUsd } from "./format-usd";

describe("importe de muestra en USD", () => {
  it.each([
    [6000, "$60.00"],
    [5, "$0.05"],
    [0, "$0.00"],
  ])("formatea %i centavos como %s", (cents, expected) => {
    expect(formatUsd(cents)).toBe(expected);
  });
});
