export type CatalogItem = { moduleCode: string; title: string; semesters: number[]; lastOfferedYear?: number }

export function semesterLabel(semester: number) {
  return semester === 3 ? "ST1" : semester === 4 ? "ST2" : `S${semester}`
}

export function mergeHistoricalCatalog(catalogs: { year: number; modules: CatalogItem[] }[]) {
  const modules = new Map<string, CatalogItem>()
  catalogs.slice().sort((a, b) => b.year - a.year).forEach(({ year, modules: catalog }) => {
    catalog.forEach((module) => {
      if (!modules.has(module.moduleCode)) modules.set(module.moduleCode, { ...module, lastOfferedYear: year })
    })
  })
  return [...modules.values()].sort((a, b) => a.moduleCode.localeCompare(b.moduleCode))
}

export function searchCatalog(catalog: CatalogItem[], query: string) {
  const normalized = query.trim().toLowerCase()
  return normalized.length < 2
    ? []
    : catalog.filter((module) => `${module.moduleCode} ${module.title}`.toLowerCase().includes(normalized)).slice(0, 60)
}

export function catalogSelection(results: CatalogItem[], selected: string, existing: Set<string>) {
  return results.some((module) => module.moduleCode === selected && !existing.has(module.moduleCode))
    ? selected
    : results.find((module) => !existing.has(module.moduleCode))?.moduleCode ?? ""
}

export function selectedCatalogModule(catalog: CatalogItem[], query: string, selected: string, existing: Set<string>) {
  const results = searchCatalog(catalog, query)
  return results.find((module) => module.moduleCode.toLowerCase() === selected.toLowerCase() && !existing.has(module.moduleCode))
    ?? results.find((module) => !existing.has(module.moduleCode))
}
