import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import {
  AlertTriangle,
  ExternalLink,
  Github,
  GripVertical,
  LoaderCircle,
  Maximize2,
  Minus,
  Moon,
  Plus,
  Sun,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent,
} from "react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { Input } from "@/components/ui/input"
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import {
  STORAGE_KEY,
  academicYearLabel,
  boardWarnings,
  currentAcademicYear,
  loadBoard,
  metadataAcademicYear,
  needsModuleRefresh,
  prerequisiteEdges,
  relatedPrerequisites,
  type BoardState,
  type PlannedModule,
  type PrerequisiteEdge,
  type PrerequisiteTree,
  type Semester,
} from "@/lib/board"
import { sortableTransform } from "@/lib/canvas"
import { catalogSelection, mergeHistoricalCatalog, searchCatalog, selectedCatalogModule, semesterLabel, type CatalogItem } from "@/lib/catalog"
import { cn } from "@/lib/utils"

type ModuleDetail = {
  moduleCode: string
  title: string
  moduleCredit: string
  prerequisite?: string
  prereqTree?: PrerequisiteTree
  semesterData: { semester: number }[]
}
type Point = { x: number; y: number }
type DrawnEdge = PrerequisiteEdge & { path: string }
type Theme = "light" | "dark"

const MIN_SCALE = 0.35
const MAX_SCALE = 1.35
const THEME_KEY = "nus-module-theme"
const ACADEMIC_YEARS = Array.from({ length: currentAcademicYear() - 2017 }, (_, index) => currentAcademicYear() - index)
const FUTURE_CATALOG = "future"

const collisionDetection: CollisionDetection = (args) => {
  const direct = pointerWithin(args).filter((collision) => collision.id !== args.active.id)
  if (direct.length) {
    const module = direct.find((collision) =>
      args.droppableContainers.find((container) => container.id === collision.id)?.data.current?.type === "module"
    )
    return module ? [module] : [direct[0]]
  }
  return closestCorners(args).filter((collision) => collision.id !== args.active.id)
}

function preferredTheme(): Theme {
  try {
    const stored = localStorage.getItem(THEME_KEY)
    if (stored === "light" || stored === "dark") return stored
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
  } catch {
    return "light"
  }
}

function nusmodsUrl(module: PlannedModule) {
  const slug = module.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")
  return `https://nusmods.com/courses/${module.moduleCode}/${slug}`
}

function offeringLabel(module: PlannedModule) {
  return module.semesters.length ? module.semesters.map(semesterLabel).join(" / ") : "Not offered"
}

async function fetchModuleForYear(moduleCode: string, year: number) {
  const response = await fetch(`https://api.nusmods.com/v2/${year}-${year + 1}/modules/${encodeURIComponent(moduleCode)}.json`)
  if (response.status === 404) return null
  if (!response.ok) throw new Error("Module details unavailable")
  const detail = await response.json() as ModuleDetail
  return {
    moduleCode: detail.moduleCode,
    title: detail.title,
    moduleCredit: String(detail.moduleCredit),
    semesters: detail.semesterData.map((semester) => semester.semester),
    prerequisite: detail.prerequisite,
    prereqTree: detail.prereqTree,
  } satisfies PlannedModule
}

async function fetchCatalogForYear(year: number) {
  const response = await fetch(`https://api.nusmods.com/v2/${year}-${year + 1}/moduleList.json`)
  if (!response.ok) throw new Error("Catalogue unavailable")
  return response.json() as Promise<CatalogItem[]>
}

async function fetchHistoricalCatalog() {
  const catalogs = await Promise.all(ACADEMIC_YEARS.map(async (year) => ({ year, modules: await fetchCatalogForYear(year) })))
  return mergeHistoricalCatalog(catalogs)
}

function ScrollingModuleTitle({ title }: { title: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLSpanElement>(null)
  const overflowRef = useRef(0)
  const frameRef = useRef<number | null>(null)
  const hoveringRef = useRef(false)

  useLayoutEffect(() => {
    const container = containerRef.current
    const text = textRef.current
    if (!container || !text) return
    const update = () => {
      overflowRef.current = Math.max(0, text.scrollWidth - container.clientWidth)
      if (!overflowRef.current) container.scrollLeft = 0
    }
    const observer = new ResizeObserver(update)
    observer.observe(container)
    observer.observe(text)
    update()
    return () => {
      observer.disconnect()
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    }
  }, [title])

  function startScrolling() {
    const container = containerRef.current
    if (!container || !overflowRef.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    hoveringRef.current = true
    container.scrollLeft = 0
    let phase: "start" | "scroll" | "end" = "start"
    let phaseStarted = performance.now()

    const tick = (now: number) => {
      if (!hoveringRef.current) return
      const elapsed = now - phaseStarted
      if (phase === "start" && elapsed >= 1500) {
        phase = "scroll"
        phaseStarted = now
      } else if (phase === "scroll") {
        container.scrollLeft = Math.min(overflowRef.current, Math.round(elapsed * 0.03))
        if (container.scrollLeft >= overflowRef.current) {
          container.scrollLeft = overflowRef.current
          phase = "end"
          phaseStarted = now
        }
      } else if (phase === "end" && elapsed >= 1500) {
        container.scrollLeft = 0
        phase = "start"
        phaseStarted = now
      }
      frameRef.current = requestAnimationFrame(tick)
    }
    frameRef.current = requestAnimationFrame(tick)
  }

  function stopScrolling() {
    hoveringRef.current = false
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    frameRef.current = null
    if (containerRef.current) containerRef.current.scrollLeft = 0
  }

  return (
    <CardDescription className="col-span-2 col-start-2 row-start-2 min-w-0 overflow-hidden leading-snug">
      <div ref={containerRef} className="overflow-hidden whitespace-nowrap" onMouseEnter={startScrolling} onMouseLeave={stopScrolling}>
        <div className="w-max">
          <span ref={textRef} className="shrink-0">{title}</span>
        </div>
      </div>
    </CardDescription>
  )
}

function ModuleCard({
  module,
  columnId,
  warning,
  showSemesters,
  showLastOffered,
  boardScale,
  dimmed,
  highlighted,
  onHover,
  onRemove,
  register,
}: {
  module: PlannedModule
  columnId: string
  warning?: string[]
  showSemesters: boolean
  showLastOffered: boolean
  boardScale: number
  dimmed: boolean
  highlighted: boolean
  onHover: (code: string | null) => void
  onRemove: (code: string) => void
  register: (code: string, node: HTMLElement | null) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: module.moduleCode,
    data: { type: "module", columnId },
  })

  return (
    <Card
      ref={(node) => {
        setNodeRef(node)
        register(module.moduleCode, node)
      }}
      size="sm"
      data-pan-block
      style={{ transform: sortableTransform(transform, boardScale), transition }}
      className={cn(
        "relative gap-1 py-2.5 shadow-sm transition-[opacity,box-shadow] duration-150",
        warning && "ring-destructive/60",
        highlighted && "ring-2 ring-primary shadow-md",
        dimmed && "opacity-30",
        isDragging && "opacity-0",
      )}
      onMouseEnter={() => onHover(module.moduleCode)}
      onMouseLeave={() => onHover(null)}
    >
      <CardHeader className="grid grid-cols-[auto_1fr_auto] grid-rows-[auto_auto] gap-x-1 gap-y-0.5 px-3">
        <Button
          variant="ghost"
          size="icon-xs"
          className="col-start-1 row-span-2 row-start-1 touch-none cursor-grab self-start active:cursor-grabbing"
          aria-label={`Move ${module.moduleCode}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical />
        </Button>
        <div className="col-start-2 row-start-1 flex items-center gap-2">
          <CardTitle className="font-mono tracking-tight">{module.moduleCode}</CardTitle>
          <span className="text-xs text-muted-foreground">{module.moduleCredit} MC</span>
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          className="col-start-3 row-start-1"
          aria-label={`Remove ${module.moduleCode}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onRemove(module.moduleCode)}
        >
          <Trash2 />
        </Button>
        <ScrollingModuleTitle title={module.title} />
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-2 pt-1 pb-0 pl-10 pr-3">
        <a
          className="flex items-center gap-1 text-xs font-medium underline-offset-4 hover:underline"
          href={nusmodsUrl(module)}
          target="_blank"
          rel="noreferrer"
          onPointerDown={(event) => event.stopPropagation()}
        >
          NUSMods <ExternalLink className="size-3" />
        </a>
        <div className="flex items-center gap-1">
          {showSemesters && (
            <span className="whitespace-nowrap text-xs text-muted-foreground">
              {offeringLabel(module)}
            </span>
          )}
          {warning && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-xs" aria-label={`Unmet prerequisites for ${module.moduleCode}`}>
                  <AlertTriangle className="text-destructive" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">Missing: {warning.join(" or ")}</TooltipContent>
            </Tooltip>
          )}
        </div>
        {showLastOffered && module.lastOfferedYear && (
          <span className="basis-full text-right text-xs text-muted-foreground">Last offered AY {academicYearLabel(module.lastOfferedYear)}</span>
        )}
      </CardContent>
    </Card>
  )
}

function ModulePreview({ module, warning, showSemesters, showLastOffered }: { module: PlannedModule; warning?: string[]; showSemesters: boolean; showLastOffered: boolean }) {
  return (
    <Card size="sm" className="w-[296px] gap-1 py-2.5 shadow-lg ring-2 ring-primary">
      <CardHeader className="grid grid-cols-[auto_1fr_auto] grid-rows-[auto_auto] gap-x-2 gap-y-0.5 px-3">
        <Button variant="ghost" size="icon-xs" className="col-start-1 row-span-2 row-start-1 self-start" tabIndex={-1} aria-hidden="true"><GripVertical /></Button>
        <div className="col-start-2 row-start-1 flex items-center gap-2">
          <CardTitle className="font-mono tracking-tight">{module.moduleCode}</CardTitle>
          <span className="text-xs text-muted-foreground">{module.moduleCredit} MC</span>
        </div>
        <Button variant="ghost" size="icon-xs" className="col-start-3 row-start-1" tabIndex={-1} aria-hidden="true"><Trash2 /></Button>
        <CardDescription className="col-span-2 col-start-2 row-start-2 line-clamp-1 leading-snug">{module.title}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-2 py-0 pl-9 pr-3">
        <span className="flex items-center gap-1 text-xs font-medium">NUSMods <ExternalLink className="size-3" /></span>
        <div className="flex items-center gap-1" aria-hidden="true">
          {showSemesters && <span className="whitespace-nowrap text-xs text-muted-foreground">{offeringLabel(module)}</span>}
          {warning && <Button variant="ghost" size="icon-xs" tabIndex={-1}><AlertTriangle className="text-destructive" /></Button>}
        </div>
        {showLastOffered && module.lastOfferedYear && (
          <span className="basis-full text-right text-xs text-muted-foreground">Last offered AY {academicYearLabel(module.lastOfferedYear)}</span>
        )}
      </CardContent>
    </Card>
  )
}

function SemesterColumn({
  column,
  modules,
  warnings,
  related,
  hovering,
  boardScale,
  canDelete,
  onRename,
  onAdd,
  onRemoveModule,
  onRemoveColumn,
  onAcademicYearChange,
  onHover,
  register,
}: {
  column: Semester
  modules: Record<string, PlannedModule>
  warnings: Record<string, string[]>
  related: Set<string>
  hovering: boolean
  boardScale: number
  canDelete: boolean
  onRename: (title: string) => void
  onAdd: () => void
  onRemoveModule: (code: string) => void
  onRemoveColumn: () => void
  onAcademicYearChange: (year: number | null) => void
  onHover: (code: string | null) => void
  register: (code: string, node: HTMLElement | null) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: column.id,
    data: { type: "column" },
    disabled: column.exemption,
  })
  const units = column.moduleCodes.reduce((sum, code) => sum + Number(modules[code]?.moduleCredit || 0), 0)

  return (
    <section
      ref={setNodeRef}
      data-pan-block
      style={{ transform: sortableTransform(transform, boardScale), transition }}
      className={cn(
        "relative z-10 flex w-80 shrink-0 flex-col overflow-hidden rounded-xl border bg-muted shadow-sm",
        column.exemption && "border-dashed bg-accent",
        isDragging && "opacity-40",
      )}
      aria-label={column.title}
    >
      <header className="flex flex-col gap-2 border-b bg-card/75 p-2.5">
        <div className="flex items-center gap-1.5">
          {!column.exemption && (
            <Button variant="ghost" size="icon-sm" aria-label={`Move ${column.title}`} {...attributes} {...listeners}>
              <GripVertical />
            </Button>
          )}
          <Input
            aria-label="Semester name"
            value={column.title}
            onChange={(event) => onRename(event.target.value)}
            className="h-7 min-w-0 flex-1 select-text border-transparent bg-transparent px-1 font-medium shadow-none hover:border-input focus-visible:bg-background"
          />
          <Badge variant="outline" className="shrink-0 bg-background/60">
            {column.exemption ? column.moduleCodes.length : `${units} MC`}
          </Badge>
          {!column.exemption && (
            <Button variant="ghost" size="icon-sm" disabled={!canDelete} aria-label={`Delete ${column.title}`} onClick={onRemoveColumn}>
              <Trash2 />
            </Button>
          )}
        </div>
        {!column.exemption && (
          <NativeSelect
            size="sm"
            className="w-full"
            value={column.academicYear == null ? "" : String(column.academicYear)}
            onChange={(event) => onAcademicYearChange(event.target.value ? Number(event.target.value) : null)}
            aria-label={`Academic year for ${column.title}`}
          >
            <NativeSelectOption value="">Future / no AY</NativeSelectOption>
            {ACADEMIC_YEARS.map((year) => <NativeSelectOption key={year} value={String(year)}>AY {academicYearLabel(year)}</NativeSelectOption>)}
          </NativeSelect>
        )}
      </header>
      <SortableContext items={column.moduleCodes} strategy={verticalListSortingStrategy}>
        <div className="flex flex-col gap-2 p-3">
          {column.moduleCodes.map((code) => modules[code] && (
            <ModuleCard
              key={code}
              module={modules[code]}
              columnId={column.id}
              warning={column.exemption ? undefined : warnings[code]}
              showSemesters={!column.exemption}
              showLastOffered={!column.exemption && column.academicYear === null}
              boardScale={boardScale}
              dimmed={hovering && !related.has(code)}
              highlighted={hovering && related.has(code)}
              onHover={onHover}
              onRemove={onRemoveModule}
              register={register}
            />
          ))}
          {!column.moduleCodes.length && (
            <div className="h-20 shrink-0 rounded-lg border border-dashed" />
          )}
        </div>
      </SortableContext>
      <div className="p-3 pt-0">
        <Button variant="outline" className="w-full bg-background/70" onClick={onAdd}>
          <Plus data-icon="inline-start" /> Add module
        </Button>
      </div>
    </section>
  )
}

function ModulePicker({
  open,
  onOpenChange,
  catalog,
  loading,
  adding,
  existing,
  onSelect,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  catalog: CatalogItem[]
  loading: boolean
  adding: string | null
  existing: Set<string>
  onSelect: (module: CatalogItem) => void
}) {
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState("")
  const results = searchCatalog(catalog, query)
  const selectedValue = catalogSelection(results, selected, existing)

  function selectWithKeyboard() {
    const module = selectedCatalogModule(catalog, query, selectedValue, existing)
    if (module && !existing.has(module.moduleCode) && !adding) onSelect(module)
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) {
          setQuery("")
          setSelected("")
        }
      }}
      title="Add an NUS module"
      description="Search the current NUSMods catalogue by module code or title."
      className="sm:max-w-lg"
      showCloseButton
    >
      <Command
        shouldFilter={false}
        loop
        value={selectedValue}
        onValueChange={setSelected}
      >
        <CommandInput
          value={query}
          onValueChange={(value) => {
            setQuery(value)
            setSelected("")
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return
            event.preventDefault()
            event.stopPropagation()
            selectWithKeyboard()
          }}
          placeholder="Search code or title..."
          autoFocus
        />
        <CommandList className="max-h-96">
          <CommandEmpty>
            {loading ? "Loading the NUSMods catalogue..." : query.trim().length < 2 ? "Type at least two characters" : "No modules found"}
          </CommandEmpty>
          <CommandGroup heading={results.length ? `${results.length} results` : undefined}>
            {results.map((module) => {
              const alreadyAdded = existing.has(module.moduleCode)
              return (
                <CommandItem
                  key={module.moduleCode}
                  value={module.moduleCode}
                  disabled={alreadyAdded || Boolean(adding)}
                  onPointerDown={(event) => {
                    event.preventDefault()
                    onSelect(module)
                  }}
                  className="items-start py-2.5 data-[selected=false]:bg-transparent data-[selected=false]:text-foreground data-[selected=false]:ring-0 data-[selected=true]:bg-secondary data-[selected=true]:text-secondary-foreground data-[selected=true]:ring-2 data-[selected=true]:ring-ring"
                >
                  <span className="mt-0.5 w-20 shrink-0 font-mono text-xs font-semibold">{module.moduleCode}</span>
                  <span className="min-w-0 flex-1 truncate">{module.title}</span>
                  {adding === module.moduleCode ? <LoaderCircle className="animate-spin" /> : alreadyAdded ? <Badge variant="secondary">Added</Badge> : (
                    <span className="text-xs text-muted-foreground">
                      {module.semesters.map(semesterLabel).join(" / ")}
                      {module.lastOfferedYear ? ` / Last AY ${academicYearLabel(module.lastOfferedYear)}` : ""}
                    </span>
                  )}
                </CommandItem>
              )
            })}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}

function ArrowLayer({ edges, highlighted, foreground = false }: { edges: DrawnEdge[]; highlighted: Set<string>; foreground?: boolean }) {
  const visibleEdges = foreground ? edges.filter((edge) => highlighted.has(`${edge.source}->${edge.target}`)) : edges
  const suffix = foreground ? "front" : "back"
  return (
    <svg className={cn("pointer-events-none absolute inset-0 size-full overflow-visible", foreground ? "z-20" : "z-0")} aria-hidden="true">
      <defs>
        <marker id={`arrow-muted-${suffix}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" className="fill-muted-foreground" /></marker>
        <marker id={`arrow-primary-${suffix}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" className="fill-primary" /></marker>
        <marker id={`arrow-destructive-${suffix}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" className="fill-destructive" /></marker>
      </defs>
      {visibleEdges.map((edge) => {
        const color = edge.valid ? (foreground ? "stroke-primary" : "stroke-muted-foreground/45") : "stroke-destructive"
        const marker = edge.valid ? `url(#arrow-${foreground ? "primary" : "muted"}-${suffix})` : `url(#arrow-destructive-${suffix})`
        return <path key={`${edge.source}->${edge.target}`} d={edge.path} fill="none" markerEnd={marker} className={cn(color, foreground ? "stroke-[2.5]" : "stroke-[1.5]")} />
      })}
    </svg>
  )
}

export default function App() {
  const [board, setBoard] = useState<BoardState>(loadBoard)
  const [hovered, setHovered] = useState<string | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [pickerColumn, setPickerColumn] = useState<string | null>(null)
  const [catalogs, setCatalogs] = useState<Record<string, CatalogItem[]>>({})
  const [catalogLoadingKey, setCatalogLoadingKey] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState<Point>({ x: 24, y: 24 })
  const scaleRef = useRef(scale)
  const offsetRef = useRef(offset)
  const [panning, setPanning] = useState(false)
  const [theme, setTheme] = useState<Theme>(preferredTheme)
  const [drawnEdges, setDrawnEdges] = useState<DrawnEdge[]>([])
  const viewportRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const cardRefs = useRef(new Map<string, HTMLElement>())
  const historicalCatalogRef = useRef<Promise<CatalogItem[]> | null>(null)
  const pan = useRef<{ pointerId: number; start: Point; origin: Point } | null>(null)
  const edges = prerequisiteEdges(board)
  const warnings = boardWarnings(board)
  const { related, highlightedEdges } = relatedPrerequisites(hovered, edges)
  const activeModule = activeId ? board.modules[activeId] : undefined
  const activeColumn = activeId ? board.columns.find((column) => column.moduleCodes.includes(activeId)) : undefined
  const pickerColumnData = board.columns.find((column) => column.id === pickerColumn)
  const pickerYear = metadataAcademicYear(pickerColumnData)
  const pickerCatalogKey = pickerColumnData?.academicYear === null ? FUTURE_CATALOG : String(pickerYear)
  const pickerCatalog = catalogs[pickerCatalogKey]
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(board))
    } catch {
      // The board remains usable when storage is blocked or full.
    }
  }, [board])

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark")
    document.documentElement.style.colorScheme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#1b1b1b" : "#f9f8f4")
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      // Theme switching still works when browser storage is unavailable.
    }
  }, [theme])

  useEffect(() => {
    if (!pickerColumn || pickerCatalog) return
    let cancelled = false
    setCatalogLoadingKey(pickerCatalogKey)
    ;(async () => {
      try {
        const data = pickerCatalogKey === FUTURE_CATALOG
          ? await (historicalCatalogRef.current ??= fetchHistoricalCatalog())
          : await fetchCatalogForYear(pickerYear)
        if (!cancelled) {
          setCatalogs((current) => ({ ...current, [pickerCatalogKey]: data }))
          setCatalogError(null)
        }
      } catch {
        if (pickerCatalogKey === FUTURE_CATALOG) historicalCatalogRef.current = null
        if (!cancelled) setCatalogError(pickerCatalogKey === FUTURE_CATALOG
          ? "Could not load the historical NUSMods catalog."
          : `Could not load NUSMods data for AY ${academicYearLabel(pickerYear)}.`)
      }
    })().finally(() => { if (!cancelled) setCatalogLoadingKey(null) })
    return () => { cancelled = true }
  }, [pickerColumn, pickerYear, pickerCatalogKey, pickerCatalog])

  useLayoutEffect(() => {
    const content = contentRef.current
    if (!content) return
    const update = () => {
      const contentRect = content.getBoundingClientRect()
      setDrawnEdges(prerequisiteEdges(board).flatMap((edge) => {
        const sourceRect = cardRefs.current.get(edge.source)?.getBoundingClientRect()
        const targetRect = cardRefs.current.get(edge.target)?.getBoundingClientRect()
        if (!sourceRect || !targetRect) return []
        const forward = sourceRect.left < targetRect.left
        const x1 = ((forward ? sourceRect.right : sourceRect.left) - contentRect.left) / scale
        const x2 = ((forward ? targetRect.left : targetRect.right) - contentRect.left) / scale
        const y1 = (sourceRect.top + sourceRect.height / 2 - contentRect.top) / scale
        const y2 = (targetRect.top + targetRect.height / 2 - contentRect.top) / scale
        const bend = Math.max(54, Math.abs(x2 - x1) * 0.45) * (forward ? 1 : -1)
        return [{ ...edge, path: `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}` }]
      }))
    }
    const frame = requestAnimationFrame(update)
    const observer = new ResizeObserver(update)
    observer.observe(content)
    cardRefs.current.forEach((node) => observer.observe(node))
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [board, scale])

  function registerCard(code: string, node: HTMLElement | null) {
    if (node) cardRefs.current.set(code, node)
    else cardRefs.current.delete(code)
  }

  function updateColumn(id: string, change: (column: Semester) => Semester) {
    setBoard((current) => ({ ...current, columns: current.columns.map((column) => column.id === id ? change(column) : column) }))
  }

  function removeModule(code: string) {
    setBoard((current) => {
      const modules = { ...current.modules }
      delete modules[code]
      return { modules, columns: current.columns.map((column) => ({ ...column, moduleCodes: column.moduleCodes.filter((item) => item !== code) })) }
    })
  }

  function removeColumn(id: string) {
    const column = board.columns.find((item) => item.id === id)
    if (!column || (column.moduleCodes.length && !window.confirm(`Delete "${column.title}" and its ${column.moduleCodes.length} module(s)?`))) return
    setBoard((current) => {
      const modules = { ...current.modules }
      column.moduleCodes.forEach((code) => delete modules[code])
      return { modules, columns: current.columns.filter((item) => item.id !== id) }
    })
  }

  function addColumn() {
    setBoard((current) => {
      const academicYear = current.columns.at(-1)?.academicYear ?? currentAcademicYear()
      return {
        ...current,
        columns: [...current.columns, { id: crypto.randomUUID(), title: `Semester ${current.columns.length}`, moduleCodes: [], academicYear }],
      }
    })
  }

  async function refreshModuleForColumn(moduleCode: string, academicYear: number | null) {
    try {
      let dataYear = academicYear ?? currentAcademicYear()
      if (academicYear === null) {
        const catalog = catalogs[FUTURE_CATALOG] ?? await (historicalCatalogRef.current ??= fetchHistoricalCatalog())
        if (!catalogs[FUTURE_CATALOG]) setCatalogs((current) => ({ ...current, [FUTURE_CATALOG]: catalog }))
        dataYear = catalog.find((item) => item.moduleCode === moduleCode)?.lastOfferedYear ?? dataYear
      }
      const fetched = await fetchModuleForYear(moduleCode, dataYear)
      const module = fetched && academicYear === null ? { ...fetched, lastOfferedYear: dataYear } : fetched
      setBoard((current) => {
        const column = current.columns.find((item) => item.moduleCodes.includes(moduleCode))
        const stillCurrent = academicYear === null ? column?.academicYear === null : metadataAcademicYear(column) === academicYear
        if (!column || column.exemption || !stillCurrent) return current
        const existing = current.modules[moduleCode]
        if (!existing) return current
        return {
          ...current,
          modules: {
            ...current.modules,
            [moduleCode]: module ?? { ...existing, semesters: [], lastOfferedYear: undefined, prerequisite: undefined, prereqTree: undefined },
          },
        }
      })
    } catch {
      setCatalogError(academicYear === null
        ? `Could not find the latest NUSMods data for ${moduleCode}.`
        : `Could not refresh ${moduleCode} for AY ${academicYearLabel(academicYear)}.`)
    }
  }

  function changeColumnAcademicYear(columnId: string, academicYear: number | null) {
    const column = board.columns.find((item) => item.id === columnId)
    if (!column || column.academicYear === academicYear) return
    updateColumn(columnId, (current) => ({ ...current, academicYear }))
    column.moduleCodes.forEach((moduleCode) => void refreshModuleForColumn(moduleCode, academicYear))
  }

  async function addModule(item: CatalogItem) {
    const targetColumn = pickerColumn
    if (!targetColumn || board.modules[item.moduleCode]) return
    const column = board.columns.find((item) => item.id === targetColumn)
    const future = column?.academicYear === null
    const year = future ? item.lastOfferedYear : metadataAcademicYear(column)
    setPickerColumn(null)
    setAdding(item.moduleCode)
    try {
      if (!year) throw new Error("Module has no historical offering")
      const module = await fetchModuleForYear(item.moduleCode, year)
      if (!module) throw new Error("Module details unavailable")
      const plannedModule = future ? { ...module, lastOfferedYear: year } : module
      setBoard((current) => ({
        modules: { ...current.modules, [plannedModule.moduleCode]: plannedModule },
        columns: current.columns.map((item) => item.id === targetColumn ? { ...item, moduleCodes: [...item.moduleCodes, plannedModule.moduleCode] } : item),
      }))
    } catch {
      setCatalogError(`Could not load details for ${item.moduleCode}. Please try again.`)
    } finally {
      setAdding(null)
    }
  }

  function handleDragStart(event: DragStartEvent) {
    setHovered(null)
    setActiveId(String(event.active.id))
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveId(null)
    const { active, over } = event
    if (!over || active.id === over.id) return
    const type = active.data.current?.type
    const moduleCode = String(active.id)
    const sourceColumn = type === "module" ? board.columns.find((column) => column.moduleCodes.includes(moduleCode)) : undefined
    const targetColumnId = over.data.current?.type === "module" ? over.data.current.columnId : String(over.id)
    const targetColumn = type === "module" ? board.columns.find((column) => column.id === targetColumnId) : undefined
    const shouldRefresh = Boolean(sourceColumn && targetColumn && needsModuleRefresh(sourceColumn, targetColumn))
    const refreshAcademicYear = targetColumn?.academicYear === null ? null : metadataAcademicYear(targetColumn)
    setBoard((current) => {
      if (type === "column") {
        const regular = current.columns.slice(1)
        const oldIndex = regular.findIndex((column) => column.id === active.id)
        const overColumnId = over.data.current?.type === "module" ? over.data.current.columnId : String(over.id)
        const newIndex = Math.max(0, regular.findIndex((column) => column.id === overColumnId))
        return oldIndex < 0 || newIndex < 0 ? current : { ...current, columns: [current.columns[0], ...arrayMove(regular, oldIndex, newIndex)] }
      }

      const source = current.columns.find((column) => column.moduleCodes.includes(String(active.id)))
      const targetId = over.data.current?.type === "module" ? over.data.current.columnId : String(over.id)
      const target = current.columns.find((column) => column.id === targetId)
      if (!source || !target) return current
      const code = String(active.id)
      if (source.id === target.id) {
        if (over.data.current?.type !== "module") return current
        const oldIndex = source.moduleCodes.indexOf(code)
        const newIndex = source.moduleCodes.indexOf(String(over.id))
        return { ...current, columns: current.columns.map((column) => column.id === source.id ? { ...column, moduleCodes: arrayMove(column.moduleCodes, oldIndex, newIndex) } : column) }
      }
      const insertAt = over.data.current?.type === "module" ? target.moduleCodes.indexOf(String(over.id)) : target.moduleCodes.length
      return {
        ...current,
        columns: current.columns.map((column) => {
          if (column.id === source.id) return { ...column, moduleCodes: column.moduleCodes.filter((item) => item !== code) }
          if (column.id === target.id) {
            const moduleCodes = [...column.moduleCodes]
            moduleCodes.splice(Math.max(0, insertAt), 0, code)
            return { ...column, moduleCodes }
          }
          return column
        }),
      }
    })
    if (shouldRefresh) void refreshModuleForColumn(moduleCode, refreshAcademicYear)
  }

  function zoomTo(next: number, anchor?: Point) {
    const currentScale = scaleRef.current
    const currentOffset = offsetRef.current
    const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next))
    const point = anchor ?? { x: viewportRef.current?.clientWidth ? viewportRef.current.clientWidth / 2 : 0, y: viewportRef.current?.clientHeight ? viewportRef.current.clientHeight / 2 : 0 }
    const nextOffset = {
      x: point.x - ((point.x - currentOffset.x) / currentScale) * clamped,
      y: point.y - ((point.y - currentOffset.y) / currentScale) * clamped,
    }
    scaleRef.current = clamped
    offsetRef.current = nextOffset
    setOffset(nextOffset)
    setScale(clamped)
  }

  function fitBoard() {
    const viewport = viewportRef.current
    const content = contentRef.current
    if (!viewport || !content) return
    const width = board.columns.length * 320 + 240 + board.columns.length * 16 + 48
    const next = Math.max(MIN_SCALE, Math.min(1, (viewport.clientWidth - 48) / width, (viewport.clientHeight - 56) / content.scrollHeight))
    scaleRef.current = next
    offsetRef.current = { x: 24, y: 56 }
    setScale(next)
    setOffset({ x: 24, y: 56 })
  }

  function handleWheel(event: WheelEvent<HTMLDivElement>) {
    event.preventDefault()
    const rect = event.currentTarget.getBoundingClientRect()
    zoomTo(scaleRef.current * Math.exp(-event.deltaY * 0.002), { x: event.clientX - rect.left, y: event.clientY - rect.top })
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || (event.target as HTMLElement).closest("[data-pan-block]")) return
    event.preventDefault()
    pan.current = { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin: offsetRef.current }
    setPanning(true)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pan.current || pan.current.pointerId !== event.pointerId) return
    const nextOffset = { x: pan.current.origin.x + event.clientX - pan.current.start.x, y: pan.current.origin.y + event.clientY - pan.current.start.y }
    offsetRef.current = nextOffset
    setOffset(nextOffset)
  }

  const regularColumns = board.columns.length - 1
  const warningEntries = Object.entries(warnings)

  return (
    <TooltipProvider delayDuration={350}>
      <main
        ref={viewportRef}
        className={cn("board-grid relative h-dvh w-full overflow-hidden bg-background", panning && "cursor-grabbing")}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={() => { pan.current = null; setPanning(false) }}
        onPointerCancel={() => { pan.current = null; setPanning(false) }}
      >
        <Card size="sm" className="absolute right-4 top-4 z-40 gap-0 py-1 shadow-sm rounded-lg" data-pan-block>
          <CardContent className="px-1">
            <Button variant="ghost" size="sm" asChild>
              <a href="https://github.com/alieron/mod-graph" target="_blank" rel="noreferrer">
                <Github data-icon="inline-start" /> GitHub
              </a>
            </Button>
          </CardContent>
        </Card>

        {(warningEntries.length > 0 || catalogError) && (
          <Alert variant="destructive" className="absolute left-1/2 top-4 z-50 w-[min(32rem,calc(100%-2rem))] -translate-x-1/2 bg-background/95 shadow-md backdrop-blur-sm">
            <AlertTriangle />
            <AlertTitle>{catalogError ?? `${warningEntries.length} module${warningEntries.length === 1 ? " has" : "s have"} unmet prerequisites`}</AlertTitle>
            <AlertDescription>
              {catalogError ?? warningEntries.slice(0, 3).map(([code, missing]) => `${code}: ${missing.join(" or ")}`).join(" / ")}
            </AlertDescription>
            {catalogError && <Button variant="ghost" size="icon-xs" className="absolute right-2 top-2" aria-label="Dismiss error" onClick={() => setCatalogError(null)}><Minus /></Button>}
          </Alert>
        )}

        <DndContext sensors={sensors} collisionDetection={collisionDetection} onDragStart={handleDragStart} onDragEnd={handleDragEnd} onDragCancel={() => setActiveId(null)}>
          <div
            ref={contentRef}
            className="absolute left-0 top-0 flex min-h-full origin-top-left select-none items-start gap-4 p-6 will-change-transform"
            style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})` }}
          >
            <ArrowLayer edges={drawnEdges} highlighted={highlightedEdges} />
            <SortableContext items={board.columns.map((column) => column.id)} strategy={horizontalListSortingStrategy}>
              {board.columns.map((column) => (
                <SemesterColumn
                  key={column.id}
                  column={column}
                  modules={board.modules}
                  warnings={warnings}
                  related={related}
                  hovering={Boolean(hovered)}
                  boardScale={scale}
                  canDelete={regularColumns > 1}
                  onRename={(title) => updateColumn(column.id, (current) => ({ ...current, title }))}
                  onAdd={() => setPickerColumn(column.id)}
                  onRemoveModule={removeModule}
                  onRemoveColumn={() => removeColumn(column.id)}
                  onAcademicYearChange={(year) => changeColumnAcademicYear(column.id, year)}
                  onHover={setHovered}
                  register={registerCard}
                />
              ))}
            </SortableContext>
            <ArrowLayer edges={drawnEdges} highlighted={highlightedEdges} foreground />
            <Button variant="outline" className="h-28 w-56 shrink-0 border-dashed bg-background/70" onClick={addColumn} data-pan-block>
              <Plus data-icon="inline-start" /> Add column
            </Button>
          </div>
          <DragOverlay adjustScale={false} dropAnimation={null}>
            {activeModule ? (
              <div style={{ transform: `scale(${scale})`, transformOrigin: "top left" }}>
                <ModulePreview
                  module={activeModule}
                  warning={warnings[activeModule.moduleCode]}
                  showSemesters={!activeColumn?.exemption}
                  showLastOffered={!activeColumn?.exemption && activeColumn?.academicYear === null}
                />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>

        <Card size="sm" className="absolute bottom-4 left-4 z-40 gap-0 py-2 shadow-sm rounded-lg" data-pan-block>
          <CardContent className="px-3 text-xs text-muted-foreground">Data from NUSMods</CardContent>
        </Card>

        <div className="absolute bottom-4 right-4 z-40 flex items-center gap-1 rounded-lg border bg-background/90 p-1 shadow-sm backdrop-blur-sm" data-pan-block>
          <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" onClick={() => zoomTo(scaleRef.current - 0.1)} aria-label="Zoom out"><ZoomOut /></Button></TooltipTrigger><TooltipContent>Zoom out</TooltipContent></Tooltip>
          <Button variant="ghost" size="sm" className="w-14 font-mono text-xs" onClick={() => zoomTo(1)}>{Math.round(scale * 100)}%</Button>
          <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" onClick={() => zoomTo(scaleRef.current + 0.1)} aria-label="Zoom in"><ZoomIn /></Button></TooltipTrigger><TooltipContent>Zoom in</TooltipContent></Tooltip>
          <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" onClick={fitBoard} aria-label="Fit board"><Maximize2 /></Button></TooltipTrigger><TooltipContent>Fit board</TooltipContent></Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")} aria-label={`Use ${theme === "dark" ? "light" : "dark"} theme`}>
                {theme === "dark" ? <Sun /> : <Moon />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>Use {theme === "dark" ? "light" : "dark"} theme</TooltipContent>
          </Tooltip>
        </div>

        <ModulePicker
          key={`${pickerColumn ?? "closed"}-${pickerYear}`}
          open={Boolean(pickerColumn)}
          onOpenChange={(open) => { if (!open) setPickerColumn(null) }}
          catalog={pickerCatalog ?? []}
          loading={catalogLoadingKey === pickerCatalogKey}
          adding={adding}
          existing={new Set(Object.keys(board.modules))}
          onSelect={addModule}
        />
      </main>
    </TooltipProvider>
  )
}
