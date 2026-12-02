<script setup lang="ts">
// QR-kod som SVG (skarp i alla storlekar). Mörka rutor på ljus botten – så läser alla kameror den.
import { computed } from 'vue'
import qrcode from 'qrcode-generator'

const props = defineProps<{ text: string; size?: number }>()
const qr = computed(() => {
  const q = qrcode(0, 'M')
  q.addData(props.text)
  q.make()
  const n = q.getModuleCount()
  let d = ''
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`
  return { n, d }
})
</script>

<template>
  <svg class="qr" :width="size ?? 220" :height="size ?? 220" :viewBox="`-2 -2 ${qr.n + 4} ${qr.n + 4}`" role="img" shape-rendering="crispEdges">
    <rect x="-2" y="-2" :width="qr.n + 4" :height="qr.n + 4" fill="#fff" rx="1.5" />
    <path :d="qr.d" fill="#15112b" />
  </svg>
</template>

<style scoped>
.qr { display: block; margin: 0 auto; border-radius: 14px; }
</style>
