<script setup lang="ts">
// Panoram-symbolen (V2): ljudvågsstaplar över årtionden, den bärnstensgula markören är "ditt år".
withDefaults(defineProps<{ size?: number; wordmark?: boolean }>(), { size: 44, wordmark: true })
const bars: [number, number, number][] = [
  [20, 50, 62], [30, 44, 68], [40, 47, 65], [50, 40, 72], [70, 45, 67], [80, 51, 61],
]
</script>

<template>
  <div class="logo" :style="{ '--s': size + 'px' }">
    <svg class="mark" viewBox="14 20 72 64" aria-hidden="true">
      <g class="bars">
        <line v-for="([x, y1, y2], i) in bars" :key="x" :x1="x" :y1="y1" :x2="x" :y2="y2" :style="{ animationDelay: i * 90 + 'ms' }" />
      </g>
      <line class="marker" x1="60" y1="26" x2="60" y2="78" />
    </svg>
    <span v-if="wordmark" class="word">Panoram</span>
  </div>
</template>

<style scoped>
.logo { display: inline-flex; align-items: center; gap: calc(var(--s) * .28); }
.mark { width: var(--s); height: calc(var(--s) * 64 / 72); overflow: visible; }
.bars line { stroke: var(--ink); stroke-opacity: .9; stroke-width: 6; stroke-linecap: round; transform-box: fill-box; transform-origin: center; animation: breathe 2.4s ease-in-out infinite; }
.marker { stroke: var(--gold); stroke-width: 6; stroke-linecap: round; }
.word { font: 800 calc(var(--s) * .78) / 1 Unbounded, system-ui, sans-serif; letter-spacing: -.02em; color: var(--ink); }
@keyframes breathe { 50% { transform: scaleY(.7); } }
@media (prefers-reduced-motion: reduce) { .bars line { animation: none; } }
</style>
