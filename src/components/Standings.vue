<script setup lang="ts">
import { computed } from 'vue'
import { rank } from '../lib/game'
import { t } from '../i18n'

const props = defineProps<{
  players: { id: string; name: string }[]
  totals: Record<string, number>
  meId?: string
  final?: boolean
  /** dold ställning (tokens): bara egen rad och kikade platser syns */
  hidden?: boolean
  /** index i listan som spelaren kikat på */
  peeked?: number[]
  /** spelaren har tokens kvar att kika med */
  canPeek?: boolean
}>()
const emit = defineEmits<{ peek: [index: number] }>()
const rows = computed(() => rank(props.players, props.totals))
const worst = computed(() => Math.min(...rows.value.map((r) => r.total)))
const best = computed(() => Math.max(...rows.value.map((r) => r.total)))
const visible = (i: number, id: string) => !props.hidden || id === props.meId || props.peeked?.includes(i)
</script>

<template>
  <ol class="list">
    <li v-for="(r, i) in rows" :key="r.id" :class="{ me: r.id === meId, secret: !visible(i, r.id) }">
      <span class="place">{{ r.place }}</span>
      <template v-if="visible(i, r.id)">
        <strong>{{ r.name }}</strong>
        <span v-if="r.id === meId" class="tag mint">{{ t('common.you') }}</span>
        <template v-if="final && rows.length > 1">
          <span v-if="r.total === best" class="tag gold">{{ t('standings.winner') }}</span>
          <span v-else-if="r.total === worst" class="tag">{{ t('standings.loser') }}</span>
        </template>
        <span class="pts">{{ r.total }}<small class="muted"> {{ t('common.pointsShort') }}</small></span>
      </template>
      <template v-else>
        <span class="dots" aria-hidden="true">••••••</span>
        <button
          class="lock"
          :disabled="!canPeek"
          :aria-label="t('tokens.peekAria', { place: r.place })"
          @click="emit('peek', i)"
        >🔒</button>
      </template>
    </li>
  </ol>
</template>

<style scoped>
li.me { box-shadow: inset 0 0 0 2px var(--mint); border-radius: 12px; }
.dots { flex: 1; letter-spacing: .25em; color: var(--muted); filter: blur(.4px); }
.lock {
  margin-left: auto; width: 40px; height: 36px; border-radius: 999px; border: 0; cursor: pointer;
  background: var(--gold); font-size: 16px; box-shadow: 0 3px 0 #c99a10;
}
.lock:active { transform: translateY(2px); box-shadow: 0 1px 0 #c99a10; }
.lock:disabled { background: var(--bg2); box-shadow: none; opacity: .6; cursor: default; }
li:not(.secret) { animation: reveal .35s ease; }
@keyframes reveal { from { opacity: .3; transform: scale(.98); } }
</style>
