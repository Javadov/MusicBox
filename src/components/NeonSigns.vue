<script setup lang="ts">
// Neonskyltarna på startsidan – som skyltar på väggen i en studio.
// Vänster pil = Skapa rum, höger pil = Gå med. Tryck på en skylt – eller svep åt det hållet –
// så vänder hela sidan som en kub åt det hållet (App.vue).
import { ref } from 'vue'
import { unlockAudio } from '../lib/audio'
import { t } from '../i18n'

const props = defineProps<{ disabled?: boolean }>()
const emit = defineEmits<{ pick: [way: 'host' | 'join'] }>()

const going = ref<'host' | 'join' | null>(null)
function pick(way: 'host' | 'join') {
  if (props.disabled || going.value) return
  if (way === 'host') unlockAudio() // i samma tryck, annars tillåter iOS inte ljud
  going.value = way // skylten lyser upp en kort stund, sedan vänder sidan
  setTimeout(() => emit('pick', way), 160)
}

// Svep: vänster → Skapa rum, höger → Gå med
let startX = 0
let startY = 0
let swiped = false
function down(e: PointerEvent) {
  startX = e.clientX
  startY = e.clientY
  swiped = false
}
function up(e: PointerEvent) {
  const dx = e.clientX - startX
  const dy = e.clientY - startY
  if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) {
    swiped = true
    pick(dx < 0 ? 'host' : 'join')
  }
}
function tap(way: 'host' | 'join') {
  if (swiped) return
  pick(way)
}

/** Pilarna (ritas med "rör" – samma form, spegelvänd för höger) */
const ARROW = 'M6 40 L40 6 L40 20 L194 20 Q198 20 198 24 L198 56 Q198 60 194 60 L40 60 L40 74 Z'
</script>

<template>
  <div class="wall" :class="{ disabled }" @pointerdown="down" @pointerup="up">
    <button id="btn-host" class="neon host" :class="{ lit: going === 'host' }" :disabled="disabled" @click="tap('host')">
      <svg class="tube" viewBox="0 0 204 80" aria-hidden="true">
        <path class="acrylic" :d="ARROW" />
        <path class="glow" :d="ARROW" />
        <path class="core" :d="ARROW" />
      </svg>
      <span class="label">{{ t('home.host') }}</span>
    </button>
    <button id="btn-join" class="neon join" :class="{ lit: going === 'join' }" :disabled="disabled" @click="tap('join')">
      <svg class="tube" viewBox="0 0 204 80" aria-hidden="true">
        <g transform="translate(204 0) scale(-1 1)">
          <path class="acrylic" :d="ARROW" />
          <path class="glow" :d="ARROW" />
          <path class="core" :d="ARROW" />
        </g>
      </svg>
      <span class="label">{{ t('home.join') }}</span>
    </button>
    <slot />
  </div>
</template>

<style scoped>
/* Väggen: mörka paneler som får färg av neonljuset */
.wall {
  position: relative; flex: none; height: 252px; margin: 0 -18px; padding: 0 18px;
  touch-action: pan-y; user-select: none; -webkit-user-select: none;
}
.wall::before {
  content: ''; position: absolute; inset: -30px 0 0; pointer-events: none; z-index: 0;
  background:
    radial-gradient(46% 34% at 30% 26%, rgba(255, 181, 71, .16), transparent 70%),
    radial-gradient(46% 34% at 70% 62%, rgba(79, 195, 255, .14), transparent 70%),
    repeating-linear-gradient(180deg, rgba(255, 255, 255, .028) 0 1px, transparent 1px 26px),
    repeating-linear-gradient(90deg, rgba(0, 0, 0, .10) 0 1px, transparent 1px 88px);
  -webkit-mask-image: radial-gradient(80% 70% at 50% 45%, #000 40%, transparent 100%);
  mask-image: radial-gradient(80% 70% at 50% 45%, #000 40%, transparent 100%);
}
.disabled { opacity: .5; }

.neon {
  position: absolute; z-index: 1; width: min(74%, 290px); aspect-ratio: 204 / 80; padding: 0; border: 0; background: none;
  cursor: pointer; -webkit-tap-highlight-color: transparent;
  --c: #ffb547; --txt: #ff5c8a;
}
.neon:disabled { cursor: default; }
.host { left: 18px; top: 4px; animation: on 1.6s .2s both; }
.join { right: 18px; top: 104px; --c: #4fc3ff; --txt: #ff5fd2; animation: on 1.6s .55s both; }

.tube { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.tube path { fill: none; stroke-linejoin: round; stroke-linecap: round; }
/* genomskinlig akrylskiva bakom röret */
.acrylic { stroke: rgba(255, 255, 255, .07); stroke-width: 14; fill: rgba(255, 255, 255, .025) !important; }
/* färgat sken + vit-varm kärna = neonrör */
.glow { stroke: var(--c); stroke-width: 6; filter: drop-shadow(0 0 4px var(--c)) drop-shadow(0 0 12px var(--c)); opacity: .9; }
.core { stroke: #fff6ea; stroke-width: 1.8; }

.label {
  position: absolute; top: 25%; bottom: 25%; display: grid; place-items: center; white-space: nowrap;
  font: 600 clamp(17px, 5vw, 21px)/1 Inter, sans-serif; letter-spacing: .02em; color: #fff0f6;
  text-shadow: 0 0 2px #fff, 0 0 6px var(--txt), 0 0 14px var(--txt), 0 0 28px var(--txt);
}
.host .label { left: 21%; right: 4%; }
.join .label { left: 4%; right: 21%; }

/* tryck: skylten lyser starkare */
.neon:active .glow, .lit .glow { filter: drop-shadow(0 0 6px var(--c)) drop-shadow(0 0 22px var(--c)) drop-shadow(0 0 40px var(--c)); }
.neon:active, .lit { transform: scale(.98); }
.neon { transition: transform .12s; }

/* Tänds som en riktig neonskylt – flimrar till och blir sedan stadig. Ibland blinkar ett rör lite. */
@keyframes on {
  0% { opacity: 0; } 8% { opacity: .9; } 11% { opacity: .15; } 16% { opacity: 1; } 20% { opacity: .3; }
  26%, 100% { opacity: 1; }
}
.join .glow { animation: buzz 9s 4s infinite; }
@keyframes buzz { 0%, 92%, 95%, 100% { opacity: .9; } 93% { opacity: .35; } 96% { opacity: .55; } }
@media (prefers-reduced-motion: reduce) { .host, .join, .join .glow { animation: none; } }
</style>
