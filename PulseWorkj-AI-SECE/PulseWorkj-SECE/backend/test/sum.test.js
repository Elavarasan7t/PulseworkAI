
import sum from "../src/sum.js";
import { expect, test } from "@jest/globals";

test("adds 1 + 2 to equal 3", () => {
    expect(sum(1, 2)).toBe(3);
    expect(sum(0, 1)).toBe(1);
    expect(sum(1, 1)).toBe(2);
});
