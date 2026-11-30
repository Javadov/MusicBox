<script setup lang="ts">
import { computed } from 'vue'
import { avatarOf } from '../lib/avatar'
import { TEAM_HEX } from '../lib/teams'
import type { TeamColor } from '../lib/game'

const props = withDefaults(defineProps<{ id: string; avatar?: string | null; size?: number; team?: TeamColor | null }>(), { size: 36 })
const emoji = computed(() => avatarOf({ id: props.id, avatar: props.avatar }))
</script>

<template>
  <span
    class="av"
    :style="{ '--s': size + 'px', '--ring': team ? TEAM_HEX[team] : 'transparent' }"
    aria-hidden="true"
  >{{ emoji }}</span>
</template>

<style scoped>
.av {
  width: var(--s); height: var(--s); flex: none; border-radius: 50%;
  display: inline-grid; place-items: center;
  font-size: calc(var(--s) * .56); line-height: 1;
  background: var(--bg2); box-shadow: 0 0 0 2px var(--ring);
}
</style>
