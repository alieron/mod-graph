import { describe, expect, it } from "vitest"
import { sortableTransform } from "./canvas"

describe("canvas sorting", () => {
  it("compensates viewport translations for canvas zoom", () => {
    expect(sortableTransform({ x: 160, y: 20 }, 0.5)).toBe("translate3d(320px, 40px, 0)")
    expect(sortableTransform(null, 0.5)).toBeUndefined()
  })

})
