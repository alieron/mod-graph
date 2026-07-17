import { describe, expect, it } from "vitest"
import { catalogSelection, mergeHistoricalCatalog, searchCatalog, selectedCatalogModule, semesterLabel, type CatalogItem } from "./catalog"

const catalog: CatalogItem[] = [
  { moduleCode: "CS1101S", title: "Programming Methodology", semesters: [1, 2] },
  { moduleCode: "CS1231S", title: "Discrete Structures", semesters: [1, 2] },
]

describe("catalog keyboard selection", () => {
  it("uses the current query and skips modules already on the board", () => {
    expect(selectedCatalogModule(catalog, "CS1101S", "", new Set())?.moduleCode).toBe("CS1101S")
    expect(selectedCatalogModule(catalog, "CS", "", new Set(["CS1101S"]))?.moduleCode).toBe("CS1231S")
  })

  it("selects the first available module when results change", () => {
    expect(catalogSelection(searchCatalog(catalog, "CS1101"), "CS1231S", new Set())).toBe("CS1101S")
    expect(catalogSelection(catalog, "", new Set(["CS1101S"]))).toBe("CS1231S")
  })

  it("labels special terms correctly", () => {
    expect([1, 2, 3, 4].map(semesterLabel)).toEqual(["S1", "S2", "ST1", "ST2"])
  })

  it("keeps the latest occurrence when merging historical catalogs", () => {
    const merged = mergeHistoricalCatalog([
      { year: 2024, modules: [{ moduleCode: "OLD1000", title: "Old title", semesters: [1] }] },
      { year: 2025, modules: [{ moduleCode: "OLD1000", title: "New title", semesters: [2] }, catalog[0]] },
    ])
    expect(merged.find((module) => module.moduleCode === "OLD1000")).toEqual({
      moduleCode: "OLD1000",
      title: "New title",
      semesters: [2],
      lastOfferedYear: 2025,
    })
  })
})
