import { describe, expect, it } from "vitest"
import {
  academicYearLabel,
  boardWarnings,
  createBoard,
  currentAcademicYear,
  metadataAcademicYear,
  missingPrerequisites,
  needsModuleRefresh,
  normalizeBoard,
  prerequisiteCodes,
  prerequisiteEdges,
  relatedPrerequisites,
  type BoardState,
  type Semester,
} from "./board"

const tree = { and: ["A:D", { or: ["B:D", "C:D"] }] }

describe("prerequisite planning", () => {
  it("handles nested AND/OR requirements", () => {
    expect(missingPrerequisites(tree, new Set(["A", "C"]))).toEqual([])
    expect(missingPrerequisites(tree, new Set(["A"]))).toEqual(["B", "C"])
  })

  it("ignores non-course prerequisite metadata", () => {
    const cohortRule = { cohort: { rule: "MUST_BE_IN", years: ["S:2016"] } }
    expect(missingPrerequisites(cohortRule, new Set())).toEqual([])
    expect(prerequisiteCodes(cohortRule)).toEqual([])
  })

  it("requires modules to be in an earlier column and accepts exemptions", () => {
    const board: BoardState = {
      columns: [
        { id: "exemptions", title: "Exemptions", exemption: true, moduleCodes: ["A"] },
        { id: "one", title: "One", moduleCodes: ["B", "C"] },
        { id: "two", title: "Two", moduleCodes: ["D"] },
      ],
      modules: {
        A: { moduleCode: "A", title: "A", moduleCredit: "4", semesters: [] },
        B: { moduleCode: "B", title: "B", moduleCredit: "4", semesters: [] },
        C: { moduleCode: "C", title: "C", moduleCredit: "4", semesters: [], prereqTree: "B:D" },
        D: { moduleCode: "D", title: "D", moduleCredit: "4", semesters: [], prereqTree: tree },
      },
    }

    expect(boardWarnings(board)).toEqual({ C: ["B"] })
    expect(prerequisiteEdges(board)).toEqual([
      { source: "B", target: "C", valid: false },
      { source: "B", target: "D", valid: true },
      { source: "C", target: "D", valid: true },
    ])
  })

  it("highlights only immediate prerequisites", () => {
    const edges = [
      { source: "A", target: "B", valid: true },
      { source: "B", target: "C", valid: true },
    ]
    const highlighted = relatedPrerequisites("C", edges)
    expect([...highlighted.related]).toEqual(["C", "B"])
    expect([...highlighted.highlightedEdges]).toEqual(["B->C"])
  })

  it("assigns and migrates per-column academic years", () => {
    const year = currentAcademicYear()
    expect(createBoard().columns.slice(1).every((column) => column.academicYear === year)).toBe(true)
    expect(normalizeBoard({ columns: [
      { id: "exemptions", title: "Exemptions", moduleCodes: [], exemption: true },
      { id: "one", title: "One", moduleCodes: [] },
    ], modules: {} }).columns[1].academicYear).toBe(year)
    expect(normalizeBoard({ columns: [
      { id: "exemptions", title: "Exemptions", moduleCodes: [], exemption: true },
      { id: "future", title: "Future", moduleCodes: [], academicYear: null },
    ], modules: {} }).columns[1].academicYear).toBeNull()
    expect(metadataAcademicYear({ academicYear: null })).toBe(year)
    expect(academicYearLabel(2025)).toBe("2025/26")
  })

  it("refreshes metadata only when moving into a different academic year", () => {
    const column = (id: string, academicYear?: number | null, exemption = false): Semester => ({ id, title: id, moduleCodes: [], academicYear, exemption })
    expect(needsModuleRefresh(column("one", 2025), column("two", 2026))).toBe(true)
    expect(needsModuleRefresh(column("one", 2025), column("two", 2025))).toBe(false)
    expect(needsModuleRefresh(column("one", 2025), column("future", null))).toBe(true)
    expect(needsModuleRefresh(column("one", 2025), column("exemptions", undefined, true))).toBe(false)
  })
})
