'use client'

import { useEffect } from 'react'

/**
 * Keeps `--vv-h` on the root element equal to the visible viewport height.
 * iOS Safari ignores `interactive-widget=resizes-content`, so without this the
 * on-screen keyboard covers the bottom of the Studio instead of shrinking it.
 */
export function useVisualViewport() {
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const root = document.documentElement
    let frame = 0
    const sync = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        root.style.setProperty('--vv-h', `${Math.round(viewport.height)}px`)
        // iOS scrolls the whole page up when the keyboard opens; pin it back.
        if (window.scrollY) window.scrollTo(0, 0)
      })
    }
    sync()
    viewport.addEventListener('resize', sync)
    viewport.addEventListener('scroll', sync)
    return () => {
      cancelAnimationFrame(frame)
      viewport.removeEventListener('resize', sync)
      viewport.removeEventListener('scroll', sync)
      root.style.removeProperty('--vv-h')
    }
  }, [])
}
