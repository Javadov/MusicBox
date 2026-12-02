<script setup lang="ts">
// Vägskylten på startsidan: en skylt åt vänster (Skapa rum) och en åt höger (Gå med i rum).
// Tryck på en skylt – eller svep åt det hållet – så svänger skylten runt stolpen och sidan öppnas.
import { ref } from 'vue'
import { unlockAudio } from '../lib/audio'
import { t } from '../i18n'

const props = defineProps<{ disabled?: boolean }>()
const emit = defineEmits<{ pick: [way: 'host' | 'join'] }>()

const going = ref<'host' | 'join' | null>(null)
function pick(way: 'host' | 'join') {
  if (props.disabled || going.value) return
  if (way === 'host') unlockAudio() // i samma tryck, annars tillåter iOS inte ljud
  going.value = way
  setTimeout(() => {
    emit('pick', way)
    going.value = null
  }, 420)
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
</script>

<template>
  <div class="post-area" :class="{ disabled }" @pointerdown="down" @pointerup="up">
    <span class="post" aria-hidden="true" />
    <span class="ground" aria-hidden="true" />
    <span class="wrap left" :class="{ go: going === 'host' }">
      <button id="btn-host" class="board host" :disabled="disabled" @click="tap('host')">
        <span class="label">{{ t('home.host') }}</span>
      </button>
    </span>
    <span class="wrap right" :class="{ go: going === 'join' }">
      <button id="btn-join" class="board join" :disabled="disabled" @click="tap('join')">
        <span class="label">{{ t('home.join') }}</span>
      </button>
    </span>
    <slot />
  </div>
</template>

<style scoped>
.post-area { position: relative; height: 196px; flex: none; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
.disabled { opacity: .5; }

/* Stolpen och marken */
.post {
  position: absolute; left: 50%; top: 0; bottom: 14px; width: 16px; transform: translateX(-50%); border-radius: 4px 4px 2px 2px;
  background:
    repeating-linear-gradient(90deg, rgba(0, 0, 0, .18) 0 1px, transparent 1px 5px),
    linear-gradient(90deg, #6b4428, #8a5a34 45%, #5a3720);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, .25);
}
.ground {
  position: absolute; left: 50%; bottom: 6px; width: 120px; height: 16px; transform: translateX(-50%); border-radius: 50%;
  background: radial-gradient(closest-side, rgba(0, 0, 0, .45), transparent);
}

/* Skyltarna: skuggan ligger på omslaget (clip-path klipper annars bort den) */
.wrap {
  position: absolute; width: calc(50% + 18px); height: 66px;
  filter: drop-shadow(0 6px 0 rgba(0, 0, 0, .28)) drop-shadow(0 10px 18px rgba(0, 0, 0, .3));
  transition: transform .42s cubic-bezier(.5, 0, .75, 0), opacity .42s;
  animation: sway 5s ease-in-out infinite;
}
.left { right: calc(50% - 14px); top: 20px; transform-origin: 100% 50%; --tilt: -3deg; }
.right { left: calc(50% - 14px); top: 102px; transform-origin: 0 50%; --tilt: 2.5deg; animation-delay: -2.5s; }
.wrap { transform: rotate(var(--tilt)); }
/* Svänger runt stolpen åt sitt håll */
.left.go { animation: none; transform: perspective(700px) rotate(var(--tilt)) rotateY(-88deg); opacity: .2; }
.right.go { animation: none; transform: perspective(700px) rotate(var(--tilt)) rotateY(88deg); opacity: .2; }
@keyframes sway {
  0%, 100% { transform: rotate(var(--tilt)); }
  50% { transform: rotate(calc(var(--tilt) * -0.4)); }
}

.board {
  position: relative; width: 100%; height: 100%; border: 0; cursor: pointer; display: flex; align-items: center;
  font: 800 clamp(15px, 4.6vw, 19px)/1 Inter, sans-serif; letter-spacing: -.01em; transition: transform .12s;
}
.board:active { transform: scale(.97); }
.board:disabled { cursor: default; }
.host {
  clip-path: polygon(0 50%, 34px 0, 100% 0, 100% 100%, 34px 100%);
  padding: 0 26px 0 clamp(34px, 9vw, 44px); justify-content: center; color: #2a1606;
  background:
    repeating-linear-gradient(176deg, rgba(120, 60, 10, .16) 0 2px, transparent 2px 9px),
    linear-gradient(180deg, #ffc768, #ffb547 55%, #ec9a2c);
}
.join {
  clip-path: polygon(0 0, calc(100% - 34px) 0, 100% 50%, calc(100% - 34px) 100%, 0 100%);
  padding: 0 clamp(34px, 9vw, 44px) 0 26px; justify-content: center; color: #fff4e6;
  background:
    repeating-linear-gradient(184deg, rgba(0, 0, 0, .14) 0 2px, transparent 2px 10px),
    linear-gradient(180deg, #b0703c, #96592c 55%, #7c4622);
}
/* Spikar vid stolpen */
.host::after, .join::after {
  content: ''; position: absolute; top: 50%; width: 7px; height: 7px; border-radius: 50%; transform: translateY(-50%);
  background: radial-gradient(circle at 35% 35%, #d8d2e6, #6d6680);
}
.host::after { right: 18px; }
.join::after { left: 18px; }
.label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@media (prefers-reduced-motion: reduce) { .wrap { animation: none; } }
</style>
