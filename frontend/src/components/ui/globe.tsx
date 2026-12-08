"use client"

import { useEffect, useRef } from "react"
import createGlobe, { type COBEOptions } from "cobe"
import { useMotionValue, useReducedMotion, useSpring } from "motion/react"

import { cn } from "@/lib/utils"

const MOVEMENT_DAMPING = 280
const TAU = Math.PI * 2

const GLOBE_CONFIG: COBEOptions = {
  width: 800,
  height: 800,
  onRender: () => {},
  devicePixelRatio: 2,
  phi: 0,
  theta: 0.3,
  dark: 0,
  diffuse: 0.4,
  mapSamples: 16000,
  mapBrightness: 1.2,
  baseColor: [1, 1, 1],
  markerColor: [251 / 255, 100 / 255, 21 / 255],
  glowColor: [1, 1, 1],
  markers: [],
}

/** The phi that turns a longitude to face the viewer (cobe's own convention). */
export const phiFacing = (longitude: number) => Math.PI - ((longitude * Math.PI) / 180 - Math.PI / 2)

/**
 * Where a [lat, lon] sits on screen for a globe turned by phi and tilted by theta, as fractions of the canvas
 * (0 to 1), plus `front` (above 0 when it faces the viewer). Mirrors cobe's shader rotation.
 */
export function projectLocation([lat, lon]: [number, number], phi: number, theta: number) {
  const la = (lat * Math.PI) / 180
  const lo = (lon * Math.PI) / 180 - Math.PI
  const c = Math.cos(la)
  const p = [-c * Math.cos(lo), Math.sin(la), c * Math.sin(lo)]
  const cx = Math.cos(theta), sx = Math.sin(theta), cy = Math.cos(phi), sy = Math.sin(phi)
  const x = cy * p[0] + sy * p[2]
  const y = sy * sx * p[0] + cx * p[1] - cy * sx * p[2]
  const z = -sy * cx * p[0] + sx * p[1] + cy * cx * p[2]
  return { x: 0.5 + x * 0.4, y: 0.5 - y * 0.4, front: z }
}

export function Globe({
  className,
  config = GLOBE_CONFIG,
  focus = null,
  onFrame,
}: {
  className?: string
  config?: COBEOptions
  /** A phi to turn to and hold; null lets it spin. */
  focus?: number | null
  /** Called every frame with the drawn phi and theta, to place labels over the markers. */
  onFrame?: (phi: number, theta: number) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const phiRef = useRef(0)
  const widthRef = useRef(0)
  const pointerInteracting = useRef<number | null>(null)
  const focusRef = useRef(focus)
  const frameRef = useRef(onFrame)
  focusRef.current = focus
  frameRef.current = onFrame

  const reduce = useReducedMotion()
  const r = useMotionValue(0)
  const rs = useSpring(r, { mass: 1, damping: 30, stiffness: 100 })

  const setDragging = (value: number | null) => {
    pointerInteracting.current = value
    if (canvasRef.current) canvasRef.current.style.cursor = value !== null ? "grabbing" : "grab"
  }

  useEffect(() => {
    const canvas = canvasRef.current!
    const onResize = () => {
      widthRef.current = canvas.offsetWidth
    }
    window.addEventListener("resize", onResize)
    onResize()

    const theta = config.theta
    const globe = createGlobe(canvas, {
      ...config,
      width: widthRef.current * 2,
      height: widthRef.current * 2,
      onRender: (state) => {
        const target = focusRef.current
        if (target !== null && pointerInteracting.current === null) {
          // Turn the short way round to the region, then hold it there.
          const now = phiRef.current + rs.get()
          const delta = ((((target - now) % TAU) + TAU * 1.5) % TAU) - Math.PI
          phiRef.current += reduce ? delta : delta * 0.08
        } else if (pointerInteracting.current === null && !reduce) {
          phiRef.current += 0.004
        }
        state.phi = phiRef.current + rs.get()
        state.width = widthRef.current * 2
        state.height = widthRef.current * 2
        frameRef.current?.(state.phi, theta)
      },
    })

    // Stop drawing while the globe is off screen.
    const seen = new IntersectionObserver(([entry]) => globe.toggle(entry.isIntersecting), { rootMargin: "100px" })
    seen.observe(canvas)
    const fade = window.setTimeout(() => (canvas.style.opacity = "1"), 0)
    return () => {
      window.clearTimeout(fade)
      seen.disconnect()
      globe.destroy()
      window.removeEventListener("resize", onResize)
    }
  }, [rs, config, reduce])

  return (
    <div className={cn("absolute inset-0 mx-auto aspect-square w-full max-w-150", className)}>
      <canvas
        className="size-full touch-pan-y opacity-0 transition-opacity duration-500 contain-[layout_paint_size]"
        ref={canvasRef}
        style={{ cursor: "grab" }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          setDragging(e.clientX)
        }}
        onPointerUp={() => setDragging(null)}
        onPointerCancel={() => setDragging(null)}
        onPointerMove={(e) => {
          if (pointerInteracting.current === null) return
          r.set(r.get() + (e.clientX - pointerInteracting.current) / MOVEMENT_DAMPING)
          pointerInteracting.current = e.clientX
        }}
      />
    </div>
  )
}
