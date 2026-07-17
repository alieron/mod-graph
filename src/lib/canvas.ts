export function sortableTransform(transform: { x: number; y: number } | null, scale: number) {
  return transform ? `translate3d(${transform.x / scale}px, ${transform.y / scale}px, 0)` : undefined
}
