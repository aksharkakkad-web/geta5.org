'use client'

import Script from 'next/script'
import { useEffect, useRef, type ReactNode, type RefObject } from 'react'

type BreezeWindow = Window & { GetA5BambooBreeze?: { refresh: (host: Element | null) => void } }
const breeze = () => (window as BreezeWindow).GetA5BambooBreeze
const sceneAsset = '/v2-assets/screens/dashboard/'

/**
 * Locked dashboard/course scenery: three soft waves and two original bamboo edges whose
 * base stays fixed while the accepted renderer applies a finite scroll-driven bend.
 * The renderer only bends on wide viewports with motion allowed; otherwise the raster is static.
 */
export function V2SceneBackdrop({ variant }: { variant: 'dashboard' | 'material' }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    breeze()?.refresh(host.current)
    return () => breeze()?.refresh(null)
  }, [])
  return <>
    <div ref={host} className="v2-scene" data-variant={variant} aria-hidden="true" inert>
      <svg className="v2-scene-waves" viewBox="0 0 1440 900" preserveAspectRatio="none" focusable="false">
        <path className="v2-scene-wave--top" d="M0 125C220 145 290 20 470 58S740 135 920 30S1240-50 1440 70V0H0Z" />
        <path className="v2-scene-wave--middle" d="M0 435C140 350 220 590 480 550S800 540 1070 465S1310 300 1440 325V510C1250 540 1195 600 1010 595S560 610 375 595S135 430 0 520Z" />
        <path className="v2-scene-wave--bottom" d="M0 790C230 800 320 960 580 885S950 815 1120 855S1320 860 1440 790V900H0Z" />
      </svg>
      {(['upper', 'lower'] as const).map(edge => <div className={'dashboard-bamboo v2-scene-bamboo v2-scene-bamboo--' + edge} key={edge}>
        <span className="dashboard-bamboo-stem v2-scene-stem">
          <img src={sceneAsset + 'assets/bamboo-edge.png'} alt="" decoding="async" draggable={false} />
          <canvas hidden />
        </span>
      </div>)}
    </div>
    <Script src={sceneAsset + 'dashboard-breeze.js'} strategy="afterInteractive" onReady={() => breeze()?.refresh(host.current)} />
  </>
}

export function V2Reveal({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
  return <div className="v2-reveal" data-open={open} id={id} inert={!open}>
    <div className="v2-reveal-clip">{children}</div>
  </div>
}

export function V2ChangingCount({ value }: { value: number }) {
  const count = useRef<HTMLSpanElement>(null)
  const previous = useRef(value)
  useEffect(() => {
    if (value === previous.current) return
    previous.current = value
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const animation = count.current?.animate([
      { opacity: .65, transform: 'translateY(2px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 170, easing: 'ease-out' })
    return () => animation?.cancel()
  }, [value])
  return <span ref={count} className="v2-changing-count">{value}</span>
}

export function V2ConfirmedMark({ animate = true }: { animate?: boolean }) {
  return <svg className="v2-confirmed-mark" data-draw={animate} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="m5 12 4 4L19 6" pathLength="1" />
  </svg>
}

export function useV2RejectionShake(fieldRef: RefObject<HTMLInputElement | null>, rejection: object | null) {
  useEffect(() => {
    const field = fieldRef.current
    if (!field || !rejection) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    if (motion.matches) return
    const className = 'v2-invalid-shake'
    const stop = () => field.classList.remove(className)
    const onMotionChange = () => { if (motion.matches) stop() }
    stop()
    void field.offsetWidth
    field.classList.add(className)
    field.addEventListener('animationend', stop)
    motion.addEventListener('change', onMotionChange)
    return () => {
      stop()
      field.removeEventListener('animationend', stop)
      motion.removeEventListener('change', onMotionChange)
    }
  }, [fieldRef, rejection])
}

export function openV2Dialog(dialog: HTMLDialogElement | null, trigger: HTMLElement) {
  if (!dialog || dialog.open) return
  const bounds = trigger.getBoundingClientRect()
  const x = bounds.left + bounds.width / 2 - window.innerWidth / 2
  const y = bounds.top + bounds.height / 2 - window.innerHeight / 2
  dialog.style.setProperty('--v2-dialog-x', `${Math.max(-38, Math.min(38, x * .13))}px`)
  dialog.style.setProperty('--v2-dialog-y', `${Math.max(-24, Math.min(24, y * .13))}px`)
  dialog.showModal()
}
