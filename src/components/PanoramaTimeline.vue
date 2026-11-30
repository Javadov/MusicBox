<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t as tr, type MessageKey } from '../i18n'
import { MIN_YEAR, MAX_YEAR } from '../lib/songs'

/**
 * Panoram – tidspanorama.
 * Dra åt sidan (var som helst) för att resa i tiden; den glider vidare lite när man släpper.
 * Prylarna (förgrund) och decenniesiffrorna (bakgrund) rör sig i olika hastighet – djupkänsla (parallax).
 *
 * Användning:  <PanoramaTimeline v-model="year" />
 */
const props = withDefaults(defineProps<{ modelValue?: number; min?: number; max?: number; intro?: boolean; tilt?: boolean }>(), {
  modelValue: 1989, min: MIN_YEAR, max: MAX_YEAR, intro: false, tilt: false,
})
const emit = defineEmits<{ 'update:modelValue': [value: number] }>()

// Avstånd per decennium i px. Förgrunden rör sig snabbare än bakgrunden.
const FRONT = 240
const BACK = 170
const PX_PER_YEAR = FRONT / 10

const ERAS: { id: string; d: string }[] = [
  { id: '60', d: 'M3 10h18v9H3z M9 14.5a3 3 0 1 0 0 .01 M9 14.5h.01 M16 12v5 M14.5 17h3 M6 10l3-4 M9 6h7' },
  { id: '70', d: 'M3 7h18v11H3z M6 9.5h12v4H6z M8.5 11.5a1 1 0 1 0 0 .01 M15.5 11.5a1 1 0 1 0 0 .01 M7 18l1.5-2.5h7L17 18' },
  { id: '80', d: 'M3 9h18v11H3z M5.5 11h10v7h-10z M18.5 12.5v.01 M18.5 15v.01 M8 3l4 6 4-6' },
  { id: '90', d: 'M3 11h18v9H3z M3 11l1.5-5h17L20 11 M9.5 6L8 11 M15.5 6L14 11 M7 15h10' },
  { id: '00', d: 'M7 3h10v18H7z M9 5h6v6H9z M12 13.5a2.7 2.7 0 1 0 0 5.4a2.7 2.7 0 1 0 0-5.4z M12 16.2h.01' },
  { id: '10', d: 'M7 2h10v20H7z M7 5h10 M7 18h10 M11 20h2' },
  { id: '20', d: 'M4 17v-5a8 8 0 0 1 16 0v5 M4 15h3.5v6H4z M16.5 15H20v6h-3.5z' },
]

const clamp = (v: number) => Math.min(props.max, Math.max(props.min, v))
/** Exakt position (decimaltal) – mjuk rörelse medan man drar; v-model får hela år. */
const pos = ref(clamp(props.modelValue))
const year = computed(() => Math.round(pos.value))
watch(year, (y) => y !== props.modelValue && emit('update:modelValue', y))
watch(() => props.modelValue, (v) => { if (!dragging.value && !anim && v !== year.value) pos.value = clamp(v) })

// Position i decennier, mätt från mitten av 60-talet.
const tDec = computed(() => (pos.value - (props.min + 5)) / 10)
const activeIndex = computed(() => Math.min(ERAS.length - 1, Math.max(0, Math.floor((year.value - props.min) / 10))))
const frontShift = computed(() => -(tDec.value * FRONT + FRONT / 2))
const backShift = computed(() => -(tDec.value * BACK + BACK / 2))
const tickShift = computed(() => -(pos.value - props.min) * PX_PER_YEAR)
const tickWidth = computed(() => (props.max - props.min) * PX_PER_YEAR + 2)

const eras = computed(() =>
  ERAS.map((era, i) => {
    const dist = Math.abs((i - tDec.value) * FRONT)
    const k = Math.min(dist, 360) / 360
    const active = i === activeIndex.value
    return { ...era, active, opacity: active ? 1 : Math.max(0.15, 0.6 - k * 0.5), scale: 1 - k * 0.3 }
  }),
)
const eraLabel = computed(() => tr(`era.${ERAS[activeIndex.value].id}` as MessageKey))

// ---------- Dra (pekare: finger och mus) ----------
const dragging = ref(false)
/** drog man (då räknas det inte som ett tryck på en pryl) */
let moved = false
let startX = 0
let startPos = 0
let lastX = 0
let lastT = 0
let velocity = 0 // år per ms
let anim = 0

function stopAnim() {
  cancelAnimationFrame(anim)
  anim = 0
}
function down(e: PointerEvent) {
  stopAnim()
  dragging.value = true
  moved = false
  startX = lastX = e.clientX
  startPos = pos.value
  lastT = performance.now()
  velocity = 0
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (!dragging.value) return
  const now = performance.now()
  // dra åt vänster = framåt i tiden (som att bläddra i ett panorama)
  if (Math.abs(e.clientX - startX) > 6) moved = true
  pos.value = clamp(startPos - (e.clientX - startX) / PX_PER_YEAR)
  const dt = now - lastT
  // hastighet för glidet – med tak, så att ett ryckigt svep aldrig kastar iväg tidslinjen (max ~10 år glid)
  if (dt >= 4) {
    velocity = Math.max(-0.06, Math.min(0.06, 0.8 * velocity + 0.2 * (-(e.clientX - lastX) / PX_PER_YEAR / dt)))
    lastX = e.clientX
    lastT = now
  }
}
function up() {
  if (!dragging.value) return
  dragging.value = false
  glide()
}
/** Glider vidare och stannar mjukt på ett helt år */
function glide() {
  let v = Math.abs(velocity) < 0.002 ? 0 : velocity
  let prev = performance.now()
  const step = (now: number) => {
    const dt = Math.min(32, now - prev)
    prev = now
    if (Math.abs(v) > 0.0015) {
      pos.value = clamp(pos.value + v * dt)
      v *= Math.pow(0.994, dt)
      if (pos.value === props.min || pos.value === props.max) v = 0
    } else {
      const target = Math.round(pos.value)
      pos.value += (target - pos.value) * Math.min(1, dt / 90)
      if (Math.abs(target - pos.value) < 0.01) {
        pos.value = target
        anim = 0
        return
      }
    }
    anim = requestAnimationFrame(step)
  }
  anim = requestAnimationFrame(step)
}
/** Gå till ett år med en mjuk animation (tangentbord, tryck på en pryl, intro) */
function goTo(target: number, ms = 450) {
  stopAnim()
  const from = pos.value
  const to = clamp(target)
  const t0 = performance.now()
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / ms)
    pos.value = from + (to - from) * (1 - Math.pow(1 - p, 3))
    anim = p < 1 ? requestAnimationFrame(step) : 0
  }
  anim = requestAnimationFrame(step)
}
function key(e: KeyboardEvent) {
  const d = { ArrowLeft: -1, ArrowRight: 1, PageDown: 10, PageUp: -10 }[e.key]
  if (d) {
    e.preventDefault()
    goTo(year.value + d, 200)
  } else if (e.key === 'Home') goTo(props.min)
  else if (e.key === 'End') goTo(props.max)
}

const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
onMounted(() => {
  // en kort resa genom tiden visar att det går att dra
  if (props.intro && !reduced) {
    const target = pos.value
    pos.value = props.min
    setTimeout(() => goTo(target, 1400), 250)
  }
})
// ---------- Luta och skaka telefonen ----------
// Luta åt vänster → mot 1960, åt höger → mot nutid. Ju mer lutning, desto fortare. Skaka → panoramat skakar.
const shaking = ref(false)
let gamma: number | null = null
let neutral: number | null = null
let tiltLoop = 0
let lastShake = 0
function onOrientation(e: DeviceOrientationEvent) {
  if (e.gamma == null) return
  gamma = e.gamma
  if (neutral == null) neutral = e.gamma // hur man håller telefonen när lutningen slås på = rakt
}
function onMotion(e: DeviceMotionEvent) {
  const a = e.acceleration ?? e.accelerationIncludingGravity
  if (!a || a.x == null || a.y == null) return
  const force = Math.hypot(a.x ?? 0, a.y ?? 0, e.acceleration ? (a.z ?? 0) : 0)
  if (force > (e.acceleration ? 18 : 28) && performance.now() - lastShake > 900) {
    lastShake = performance.now()
    shaking.value = true
    setTimeout(() => (shaking.value = false), 600)
  }
}
function tiltStep() {
  let last = performance.now()
  const step = (now: number) => {
    const dt = Math.min(48, now - last)
    last = now
    if (gamma != null && neutral != null && !dragging.value && !anim) {
      const g = gamma - neutral
      const DEAD = 6
      if (Math.abs(g) > DEAD) {
        // år per sekund: 0 vid 6°, ~12 vid 20°, max 22
        const speed = Math.min(22, (Math.abs(g) - DEAD) * 0.85) * Math.sign(g)
        pos.value = clamp(pos.value + (speed * dt) / 1000)
      } else if (pos.value !== Math.round(pos.value)) {
        // rakt igen → stanna mjukt på ett helt år
        const target = Math.round(pos.value)
        pos.value += (target - pos.value) * Math.min(1, dt / 90)
        if (Math.abs(target - pos.value) < 0.01) pos.value = target
      }
    }
    tiltLoop = requestAnimationFrame(step)
  }
  tiltLoop = requestAnimationFrame(step)
}
function startTilt() {
  neutral = null
  gamma = null
  window.addEventListener('deviceorientation', onOrientation)
  window.addEventListener('devicemotion', onMotion)
  tiltStep()
}
function stopTilt() {
  window.removeEventListener('deviceorientation', onOrientation)
  window.removeEventListener('devicemotion', onMotion)
  cancelAnimationFrame(tiltLoop)
}
watch(() => props.tilt, (on) => (on ? startTilt() : stopTilt()))
onMounted(() => props.tilt && startTilt())
onBeforeUnmount(() => {
  stopAnim()
  stopTilt()
})
</script>

<template>
  <div
    class="panorama"
    :class="{ dragging, shaking }"
    role="slider"
    tabindex="0"
    :aria-label="tr('era.aria')"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :aria-valuenow="year"
    :aria-valuetext="`${year}, ${eraLabel}`"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
    @keydown="key"
  >
    <!-- Bakgrund: decenniesiffror (långsam) -->
    <div class="layer back" :style="{ transform: `translateX(${backShift}px)` }">
      <div v-for="e in ERAS" :key="e.id" class="decade">{{ e.id }}</div>
    </div>

    <!-- Förgrund: prylar (snabb) -->
    <div class="layer front" :style="{ transform: `translateX(${frontShift}px)` }">
      <div v-for="(era, i) in eras" :key="era.id" class="era" @click="!moved && goTo(min + i * 10 + 5)">
        <svg
          width="96" height="96" viewBox="0 0 24 24" fill="none" stroke-width="0.9"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
          :class="{ active: era.active }"
          :style="{ opacity: era.opacity, transform: `scale(${era.scale})` }"
        >
          <path :d="era.d" />
        </svg>
      </div>
    </div>

    <!-- Horisont + linjal (ett streck per år, längre per decennium) -->
    <div class="horizon" />
    <div class="ticks" :style="{ width: `${tickWidth}px`, transform: `translateX(${tickShift}px)` }" />
    <div class="marker" />
    <div class="readout">
      <span class="year">{{ year }}</span>
      <span class="label">{{ eraLabel }}</span>
    </div>
  </div>
</template>

<style scoped>
.panorama {
  position: relative;
  height: 300px;
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
  cursor: grab;
  touch-action: pan-y; /* vågrätt = dra i tiden, lodrätt = skrolla sidan */
  outline: none;
  /* tona ut kanterna */
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent);
  mask-image: linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent);
}
.panorama.dragging { cursor: grabbing; }
.shaking .layer.front { animation: shake .6s ease-in-out; }
.shaking .marker { animation: shake .6s ease-in-out; }
@keyframes shake {
  10%, 50%, 90% { translate: -9px 0; rotate: -2deg; }
  30%, 70% { translate: 9px 0; rotate: 2deg; }
}
.panorama:focus-visible .marker { box-shadow: 0 0 0 4px rgba(255, 181, 71, .35); }
.layer {
  position: absolute;
  left: 50%;
  display: flex;
  will-change: transform;
  pointer-events: auto;
}
.back { top: 18px; }
.front { top: 96px; }
.decade {
  width: 170px;
  flex-shrink: 0;
  text-align: center;
  font: 700 112px/1 Unbounded, sans-serif;
  letter-spacing: -0.04em;
  color: rgba(243, 241, 250, 0.05);
}
.era {
  width: 240px;
  height: 104px;
  flex-shrink: 0;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}
.era svg {
  stroke: var(--ink);
  transform-origin: 50% 100%;
  transition: stroke 0.3s ease-out;
}
.era svg.active { stroke: var(--gold); }
.horizon {
  position: absolute;
  left: 0;
  right: 0;
  top: 200px;
  height: 1px;
  background: rgba(243, 241, 250, 0.3);
}
.ticks {
  position: absolute;
  left: 50%;
  top: 201px;
  height: 22px;
  background-image:
    linear-gradient(90deg, rgba(243, 241, 250, 0.5) 0 2px, transparent 2px),
    linear-gradient(90deg, rgba(243, 241, 250, 0.22) 0 1px, transparent 1px);
  background-size: 240px 22px, 24px 9px;
  background-repeat: repeat-x;
  will-change: transform;
}
.marker {
  position: absolute;
  left: calc(50% - 2px);
  top: 186px;
  width: 4px;
  height: 50px;
  border-radius: 2px;
  background: var(--gold);
}
.readout {
  position: absolute;
  left: 0;
  right: 0;
  top: 244px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  pointer-events: none;
}
.year { font: 800 26px/1 Unbounded, sans-serif; color: var(--gold); font-variant-numeric: tabular-nums; }
.label { font-size: 14px; color: var(--muted); }
</style>
