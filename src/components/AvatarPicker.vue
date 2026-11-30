<script setup lang="ts">
import { AVATARS } from '../lib/avatar'
import { t } from '../i18n'

defineProps<{ current?: string }>()
const emit = defineEmits<{ pick: [avatar: string]; close: [] }>()
</script>

<template>
  <div class="overlay" role="dialog" aria-modal="true" :aria-label="t('avatar.pick')" @click.self="emit('close')">
    <div class="sheet card stack">
      <h3>{{ t('avatar.pick') }}</h3>
      <div class="grid">
        <button v-for="a in AVATARS" :key="a" type="button" class="cell" :class="{ on: a === current }" :aria-label="a" @click="emit('pick', a)">{{ a }}</button>
      </div>
      <button type="button" class="btn ghost" @click="emit('close')">{{ t('account.later') }}</button>
    </div>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed; inset: 0; z-index: 40; display: flex; align-items: flex-end; justify-content: center;
  background: rgba(8, 6, 20, .6); backdrop-filter: blur(4px); padding: 12px; padding-bottom: max(12px, env(safe-area-inset-bottom));
}
.sheet { width: 100%; max-width: 480px; animation: up .25s ease; }
.grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; }
.cell {
  aspect-ratio: 1; border-radius: 14px; border: 2px solid transparent; background: var(--bg2);
  font-size: 28px; cursor: pointer; display: grid; place-items: center; padding: 0;
}
.cell.on { border-color: var(--gold); background: rgba(255, 181, 71, .14); }
@keyframes up { from { transform: translateY(30px); opacity: 0; } }
</style>
