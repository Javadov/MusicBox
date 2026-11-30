<script setup lang="ts">
// Laddningsvy: pulserande Panoram-symbol. Helskärm (standard) eller liten i en sektion.
import { onBeforeUnmount, onMounted, ref } from 'vue'
import Logo from './Logo.vue'
import { t } from '../i18n'

const props = withDefaults(defineProps<{ text?: string; inline?: boolean; cancelAfter?: number }>(), { cancelAfter: 0 })
const emit = defineEmits<{ cancel: [] }>()
const slow = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  if (props.cancelAfter) timer = setTimeout(() => (slow.value = true), props.cancelAfter)
})
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="loader" :class="{ inline }" role="status">
    <div class="pulse"><Logo :size="inline ? 44 : 88" :wordmark="false" /></div>
    <p v-if="text" class="muted">{{ text }}</p>
    <button v-if="slow" class="cancel" @click="emit('cancel')">{{ t('common.cancel') }}</button>
  </div>
</template>

<style scoped>
.loader {
  position: fixed; inset: 0; z-index: 5; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px;
}
.loader.inline { position: static; inset: auto; z-index: auto; background: none; padding: 28px 0; gap: 12px; }
.pulse { animation: pulse 1.6s ease-in-out infinite; }
.cancel { background: none; border: 0; color: var(--muted); font: 700 15px Inter, sans-serif; cursor: pointer; padding: 10px; }
@keyframes pulse { 50% { transform: scale(1.08); opacity: .75; } }
@media (prefers-reduced-motion: reduce) { .pulse { animation: none; } }
</style>
