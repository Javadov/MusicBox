<script setup lang="ts">
import { computed } from 'vue'
import { rankTeams, type Team } from '../lib/game'
import { TEAM_HEX } from '../lib/teams'
import { t, type MessageKey } from '../i18n'
import Avatar from './Avatar.vue'

const props = defineProps<{ teams: Team[]; totals: Record<string, number>; players: { id: string; name: string; avatar?: string }[]; meId?: string }>()
const rows = computed(() => rankTeams(props.teams, props.totals))
const player = (id: string) => props.players.find((p) => p.id === id)
</script>

<template>
  <ol class="list teams">
    <li v-for="r in rows" :key="r.id" :class="{ mine: !!meId && r.members.includes(meId) }" :style="{ '--c': TEAM_HEX[r.id] }">
      <span class="place">{{ r.place }}</span>
      <div class="grow">
        <strong class="tname">{{ t(`team.${r.id}` as MessageKey) }}</strong>
        <div class="who">
          <span v-for="id in r.members" :key="id" class="m">
            <Avatar :id="id" :avatar="player(id)?.avatar" :size="22" />
            <span class="small">{{ player(id)?.name ?? '?' }}</span>
          </span>
        </div>
      </div>
      <span class="pts">{{ r.total }}<small class="muted"> {{ t('common.pointsShort') }}</small></span>
    </li>
  </ol>
</template>

<style scoped>
.teams li { border-left: 5px solid var(--c); }
.teams li.mine { box-shadow: inset 0 0 0 2px var(--c); }
.tname { color: var(--c); }
.who { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-top: 4px; }
.m { display: inline-flex; align-items: center; gap: 5px; }
</style>
