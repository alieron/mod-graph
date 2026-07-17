export type PrerequisiteTree =
  | string
  | { and: PrerequisiteTree[] }
  | { or: PrerequisiteTree[] }
  | { [key: string]: unknown }

export type PlannedModule = {
  moduleCode: string
  title: string
  moduleCredit: string
  semesters: number[]
  lastOfferedYear?: number
  prerequisite?: string
  prereqTree?: PrerequisiteTree
}

export type Semester = {
  id: string
  title: string
  moduleCodes: string[]
  exemption?: boolean
  academicYear?: number | null
}

export type BoardState = {
  columns: Semester[]
  modules: Record<string, PlannedModule>
}

export type PrerequisiteEdge = {
  source: string
  target: string
  valid: boolean
}

export const STORAGE_KEY = "nus-module-board-v1"

export function currentAcademicYear() {
  const now = new Date()
  return now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1
}

export function academicYearLabel(year: number) {
  return `${year}/${String(year + 1).slice(-2)}`
}

export function createBoard(): BoardState {
  const year = currentAcademicYear()
  return {
    columns: [
      { id: "exemptions", title: "Exemptions", moduleCodes: [], exemption: true },
      { id: "semester-1", title: "Year 1 / Semester 1", moduleCodes: [], academicYear: year },
      { id: "semester-2", title: "Year 1 / Semester 2", moduleCodes: [], academicYear: year },
      { id: "semester-3", title: "Year 2 / Semester 1", moduleCodes: [], academicYear: year },
      { id: "semester-4", title: "Year 2 / Semester 2", moduleCodes: [], academicYear: year },
    ],
    modules: {},
  }
}

export function normalizeBoard(board: BoardState): BoardState {
  const year = currentAcademicYear()
  return {
    ...board,
    columns: board.columns.map((column) => column.exemption || column.academicYear !== undefined
      ? column
      : { ...column, academicYear: year }),
  }
}

export function loadBoard(): BoardState {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as BoardState | null
    if (parsed?.columns?.[0]?.exemption && parsed.modules && parsed.columns.length > 1) return normalizeBoard(parsed)
  } catch {
    // Ignore damaged or unavailable browser storage and start with a clean board.
  }
  return createBoard()
}

export function needsModuleRefresh(source: Semester, target: Semester) {
  return !target.exemption && source.academicYear !== target.academicYear
}

export function metadataAcademicYear(column?: Pick<Semester, "academicYear">) {
  return column?.academicYear ?? currentAcademicYear()
}

export function prerequisiteCode(value: string) {
  return value.split(":", 1)[0].trim().toUpperCase()
}

export function prerequisiteCodes(tree?: PrerequisiteTree): string[] {
  if (!tree) return []
  if (typeof tree === "string") return [prerequisiteCode(tree)]
  const node = tree as Record<string, unknown>
  const children = Array.isArray(node.and) ? node.and : Array.isArray(node.or) ? node.or : []
  return [...new Set((children as PrerequisiteTree[]).flatMap(prerequisiteCodes))]
}

function evaluate(tree: PrerequisiteTree, available: Set<string>): { ok: boolean; missing: string[] } {
  if (typeof tree === "string") {
    const code = prerequisiteCode(tree)
    return { ok: available.has(code), missing: available.has(code) ? [] : [code] }
  }

  const node = tree as Record<string, unknown>
  if (Array.isArray(node.and)) {
    const results = (node.and as PrerequisiteTree[]).map((child) => evaluate(child, available))
    return {
      ok: results.every((result) => result.ok),
      missing: [...new Set(results.flatMap((result) => result.missing))],
    }
  }

  if (!Array.isArray(node.or)) return { ok: true, missing: [] }
  const results = (node.or as PrerequisiteTree[]).map((child) => evaluate(child, available))
  return results.some((result) => result.ok)
    ? { ok: true, missing: [] }
    : { ok: false, missing: [...new Set(results.flatMap((result) => result.missing))] }
}

export function missingPrerequisites(tree: PrerequisiteTree | undefined, available: Set<string>) {
  return tree ? evaluate(tree, available).missing : []
}

export function boardWarnings(board: BoardState) {
  const warnings: Record<string, string[]> = {}
  const available = new Set(board.columns[0].moduleCodes)

  for (const column of board.columns.slice(1)) {
    for (const code of column.moduleCodes) {
      const missing = missingPrerequisites(board.modules[code]?.prereqTree, available)
      if (missing.length) warnings[code] = missing
    }
    column.moduleCodes.forEach((code) => available.add(code))
  }

  return warnings
}

export function prerequisiteEdges(board: BoardState): PrerequisiteEdge[] {
  const positions = new Map<string, number>()
  const warnings = boardWarnings(board)
  board.columns.forEach((column, index) => {
    if (!column.exemption) column.moduleCodes.forEach((code) => positions.set(code, index))
  })

  return board.columns.slice(1).flatMap((column, targetIndex) =>
    column.moduleCodes.flatMap((target) =>
      prerequisiteCodes(board.modules[target]?.prereqTree)
        .filter((source) => positions.has(source))
        .map((source) => ({
          source,
          target,
          valid: positions.get(source)! < targetIndex + 1 || !warnings[target]?.includes(source),
        })),
    ),
  )
}

export function relatedPrerequisites(moduleCode: string | null, edges: PrerequisiteEdge[]) {
  const related = new Set<string>(moduleCode ? [moduleCode] : [])
  const highlightedEdges = new Set<string>()
  if (moduleCode) edges.filter((edge) => edge.target === moduleCode).forEach((edge) => {
    highlightedEdges.add(`${edge.source}->${edge.target}`)
    related.add(edge.source)
  })
  return { related, highlightedEdges }
}
