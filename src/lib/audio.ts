// En enda delad <audio> som "låses upp" vid första trycket.
// iOS tillåter bara ljud efter en användargest – därefter kan samma element spelas från kod.
export const CLIP_SECONDS = 10

const SILENT =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='

let el: HTMLAudioElement | null = null
let stopTimer: ReturnType<typeof setTimeout> | undefined
let startTimer: ReturnType<typeof setTimeout> | undefined

function player(): HTMLAudioElement {
  if (!el) {
    el = new Audio()
    el.preload = 'auto'
    el.setAttribute('playsinline', '')
  }
  return el
}

// ---------- Effektljud (Web Audio) ----------
// Ett delat AudioContext som låses upp i samma tryck som klippen (krävs av iOS).
let ctx: AudioContext | null = null
function audioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AC) return null
  ctx ??= new AC()
  return ctx
}

/**
 * Kort fanfar (ca 2 s) som syntetiseras direkt – inga ljudfiler.
 * Tre stigande stötar och ett avslutande ackord, med mjuk "mässings"-klang.
 */
export function playFanfare(volume = 0.5) {
  const ac = audioCtx()
  if (!ac) return
  if (ac.state === 'suspended') ac.resume().catch(() => {})
  const out = ac.createGain()
  out.gain.value = volume
  const filter = ac.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 2600
  filter.connect(out).connect(ac.destination)

  const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12)
  // [startsekund, längd, noter (MIDI)]
  const notes: [number, number, number[]][] = [
    [0, 0.14, [67]], // G4
    [0.16, 0.14, [67]],
    [0.32, 0.14, [67]],
    [0.5, 0.42, [72, 76]], // C5 + E5
    [0.95, 0.16, [74, 77]], // D5 + F5
    [1.13, 1.0, [72, 76, 79, 84]], // C-dur-ackord, håll ut
  ]
  const t0 = ac.currentTime + 0.03
  for (const [at, len, midis] of notes) {
    for (const m of midis) {
      for (const [type, detune, gain] of [['sawtooth', -6, 0.5], ['square', 7, 0.25]] as const) {
        const osc = ac.createOscillator()
        const g = ac.createGain()
        osc.type = type
        osc.frequency.value = hz(m)
        osc.detune.value = detune
        const start = t0 + at
        const end = start + len
        g.gain.setValueAtTime(0, start)
        g.gain.linearRampToValueAtTime(gain / midis.length, start + 0.025) // snabb attack
        g.gain.setValueAtTime(gain / midis.length, end - 0.06)
        g.gain.exponentialRampToValueAtTime(0.0001, end + (len > 0.5 ? 0.6 : 0.05)) // sista ackordet klingar ut
        osc.connect(g).connect(filter)
        osc.start(start)
        osc.stop(end + 0.7)
      }
    }
  }
}

export async function unlockAudio(): Promise<void> {
  const p = player()
  // Web Audio måste också startas i användarens tryck
  const ac = audioCtx()
  if (ac?.state === 'suspended') ac.resume().catch(() => {})
  try {
    p.src = SILENT
    // Safari kan låta play()-löftet hänga för evigt – vänta aldrig mer än 500 ms.
    // play() måste anropas synkront i användargesten, så det sker här direkt.
    await Promise.race([p.play(), new Promise((r) => setTimeout(r, 500))])
    p.pause()
  } catch {
    /* ignoreras – vi försöker igen vid uppspelning */
  }
}

export function preload(url: string): Promise<void> {
  const p = player()
  return new Promise((resolve) => {
    if (p.src === url && p.readyState >= 3) return resolve()
    const done = () => {
      p.removeEventListener('canplaythrough', done)
      p.removeEventListener('error', done)
      resolve()
    }
    p.addEventListener('canplaythrough', done)
    p.addEventListener('error', done)
    p.src = url
    p.load()
    setTimeout(done, 6000)
  })
}

export function stopClip() {
  clearTimeout(stopTimer)
  clearTimeout(startTimer)
  el?.pause()
}

/** iTunes-klippen är ~30 s långa, så längre speltid än så går inte. */
export const MAX_CLIP_SECONDS = 30

/** Spelar klippet i `seconds` sekunder, med start vid `startAt` (Date.now()-tid). */
export async function playClip(
  url: string,
  startAt = Date.now(),
  onEnd?: () => void,
  seconds = CLIP_SECONDS,
): Promise<boolean> {
  stopClip()
  await preload(url)
  const p = player()
  return new Promise((resolve) => {
    const go = async () => {
      // Om vi är sena (t.ex. långsam laddning) hoppar vi fram så att alla hör samma ställe
      const lateSec = Math.max(0, (Date.now() - startAt) / 1000)
      const remaining = Math.min(seconds, MAX_CLIP_SECONDS) - lateSec
      if (remaining <= 0.5) {
        onEnd?.()
        return resolve(false)
      }
      try {
        p.currentTime = lateSec
        // Safari kan lämna play() hängande i stället för att avvisa – räkna det som blockerat
        await Promise.race([
          p.play(),
          new Promise<void>((_, reject) => setTimeout(() => (p.paused ? reject(new Error('play timeout')) : undefined), 1500)),
        ])
        stopTimer = setTimeout(() => {
          p.pause()
          onEnd?.()
        }, remaining * 1000)
        resolve(true)
      } catch {
        resolve(false) // blockerat – UI visar "Tryck för att spela"
      }
    }
    const wait = startAt - Date.now()
    if (wait > 0) startTimer = setTimeout(go, wait)
    else go()
  })
}
