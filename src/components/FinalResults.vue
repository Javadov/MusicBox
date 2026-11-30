<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { rank, rankTeams, type Team } from '../lib/game'
import { TEAM_HEX } from '../lib/teams'
import Avatar from './Avatar.vue'
import Standings from './Standings.vue'
import type { MessageKey } from '../i18n'
import { t } from '../i18n'
import { playFanfare } from '../lib/audio'

const props = defineProps<{
  players: { id: string; name: string; avatar?: string }[]
  totals: Record<string, number>
  /** lagläge: pallen visar lagen, spelarna listas under */
  teams?: Team[]
  meId?: string
  /** spela fanfaren (online: bara på telefoner som har ljud på) */
  sound?: boolean
}>()

interface Entry { id: string; name: string; total: number; place: number; members: { id: string; avatar?: string }[]; color?: string }
const player = (id: string) => props.players.find((p) => p.id === id)
/** Det som står på pallen: lagen i lagläge, annars spelarna */
const rows = computed<Entry[]>(() =>
  props.teams?.length
    ? rankTeams(props.teams, props.totals).map((tm) => ({
        id: tm.id, name: t(`team.${tm.id}` as MessageKey), total: tm.total, place: tm.place,
        members: tm.members.map((id) => ({ id, avatar: player(id)?.avatar })), color: TEAM_HEX[tm.id],
      }))
    : rank(props.players, props.totals).map((r) => ({ ...r, members: [{ id: r.id, avatar: r.avatar }] })),
)
const teamMode = computed(() => !!props.teams?.length)
/** Mitt lag (lagläge) eller jag */
const mine = (e: Entry) => !!props.meId && e.members.some((m) => m.id === props.meId)
const solo = computed(() => rows.value.length === 1)
const me = computed(() => rows.value.find(mine))
const winners = computed(() => rows.value.filter((r) => r.place === 1))

/** Pallen: 2:an till vänster, 1:an i mitten, 3:an till höger. */
const podium = computed(() => {
  const top = rows.value.slice(0, 3)
  const order = top.length === 3 ? [1, 0, 2] : top.length === 2 ? [1, 0] : [0]
  return order.map((i) => ({ ...top[i], slot: i }))
})
const rest = computed(() => rows.value.slice(3))

const headline = computed(() => {
  if (solo.value) return t('final.soloScore', { n: rows.value[0].total })
  if (teamMode.value) {
    if (me.value?.place === 1) return winners.value.length > 1 ? t('final.teamShare') : t('final.teamWon')
    if (winners.value.length > 1) return t('final.tie')
    return t('final.teamWinnerIs', { name: winners.value[0]?.name ?? '' })
  }
  if (me.value?.place === 1) return winners.value.length > 1 ? t('final.youShare') : t('final.youWon')
  if (me.value) return t('final.youPlace', { n: me.value.place })
  return winners.value.length > 1 ? t('final.tie') : t('final.winnerIs', { name: winners.value[0]?.name ?? '' })
})

// ---------- Animation ----------
const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
/** I vilken ordning pallen reser sig (ms): 3:an, 2:an, sist 1:an – spänning! */
const RISE_AT = [1500, 800, 200] // index = plats på pallen (0 = etta)
const risen = ref<boolean[]>(reduced ? [true, true, true] : [false, false, false])
const shown = ref<Record<string, number>>({}) // poäng som räknas upp
const restIn = ref(reduced)
const timers: ReturnType<typeof setTimeout>[] = []
let raf = 0

function countUp(id: string, total: number, ms = 1100) {
  const start = performance.now()
  const step = (now: number) => {
    const p = Math.min(1, (now - start) / ms)
    shown.value = { ...shown.value, [id]: Math.round(total * (1 - Math.pow(1 - p, 3))) }
    if (p < 1) raf = requestAnimationFrame(step)
  }
  raf = requestAnimationFrame(step)
}

const points = (e: Entry) => (reduced ? e.total : (shown.value[e.id] ?? 0))

// ---------- Konfetti ----------
const canvas = ref<HTMLCanvasElement | null>(null)
function confetti() {
  const c = canvas.value
  const ctx = c?.getContext('2d')
  if (!c || !ctx) return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  c.width = c.clientWidth * dpr
  c.height = c.clientHeight * dpr
  ctx.scale(dpr, dpr)
  const W = c.clientWidth
  const H = c.clientHeight
  const colors = ['#ffb547', '#ff5c8a', '#5ef2c2', '#f3f1fa', '#9b7bff']
  const parts = Array.from({ length: 160 }, () => ({
    x: W / 2 + (Math.random() - 0.5) * 60,
    y: H * 0.35,
    vx: (Math.random() - 0.5) * 9,
    vy: -Math.random() * 11 - 4,
    w: 6 + Math.random() * 6,
    h: 3 + Math.random() * 4,
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    color: colors[Math.floor(Math.random() * colors.length)],
  }))
  const start = performance.now()
  const frame = (now: number) => {
    const age = now - start
    ctx.clearRect(0, 0, W, H)
    ctx.globalAlpha = Math.max(0, 1 - Math.max(0, age - 2600) / 900)
    for (const p of parts) {
      p.vy += 0.28
      p.vx *= 0.99
      p.x += p.vx
      p.y += p.vy
      p.rot += p.vr
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rot)
      ctx.fillStyle = p.color
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, Math.cos(p.rot * 2) * p.h) // "vänder sig" i luften
      ctx.restore()
    }
    if (age < 3500) raf = requestAnimationFrame(frame)
    else ctx.clearRect(0, 0, W, H)
  }
  raf = requestAnimationFrame(frame)
}

onMounted(() => {
  if (reduced) {
    if (props.sound) playFanfare()
    return
  }
  const top = rows.value.slice(0, 3)
  top.forEach((r, i) => {
    timers.push(
      setTimeout(() => {
        risen.value = risen.value.map((v, j) => (j === i ? true : v))
        countUp(r.id, r.total)
        if (i === 0) {
          setTimeout(confetti, 450)
          if (props.sound) playFanfare()
        }
      }, solo.value ? 200 : RISE_AT[i]),
    )
  })
  timers.push(setTimeout(() => (restIn.value = true), 2300))
})
onBeforeUnmount(() => {
  timers.forEach(clearTimeout)
  cancelAnimationFrame(raf)
})
</script>

<template>
  <section class="final" :class="{ reduced }">
    <canvas ref="canvas" class="confetti" aria-hidden="true" />
    <h2 class="headline" :class="{ win: me?.place === 1 }">{{ headline }}</h2>

    <div class="podium" :class="{ solo }">
      <div
        v-for="p in podium"
        :key="p.id"
        class="spot"
        :class="[`place-${p.slot + 1}`, { up: risen[p.slot], me: mine(p) }]"
        :style="p.color ? { '--tc': p.color } : undefined"
      >
        <div class="who">
          <span v-if="p.place === 1" class="crown" aria-hidden="true">👑</span>
          <span class="avatar" :class="{ team: p.members.length > 1 }">
            <Avatar v-for="m in p.members.slice(0, 3)" :key="m.id" :id="m.id" :avatar="m.avatar" :size="p.members.length > 1 ? 30 : p.slot === 0 ? 58 : 46" />
          </span>
          <strong class="name" :class="{ tname: !!p.color }">{{ p.name }}</strong>
          <span class="score">{{ points(p) }} <small>{{ t('common.pointsShort') }}</small></span>
        </div>
        <div class="block"><span>{{ ['🥇', '🥈', '🥉'][p.place - 1] ?? p.place }}</span></div>
      </div>
    </div>

    <ol v-if="rest.length" class="list rest" :class="{ in: restIn }">
      <li v-for="(r, i) in rest" :key="r.id" :style="{ transitionDelay: i * 80 + 'ms' }" :class="{ me: mine(r) }">
        <span class="place">{{ r.place }}</span>
        <Avatar v-for="m in r.members.slice(0, 3)" :key="m.id" :id="m.id" :avatar="m.avatar" :size="28" />
        <strong :style="r.color ? { color: r.color } : undefined">{{ r.name }}</strong>
        <span v-if="mine(r) && !teamMode" class="tag mint">{{ t('common.you') }}</span>
        <span class="pts">{{ r.total }}<small class="muted"> {{ t('common.pointsShort') }}</small></span>
      </li>
    </ol>

    <!-- lagläge: alla spelare under lagen -->
    <section v-if="teamMode" class="players-after" :class="{ in: restIn }">
      <h3>{{ t('final.players') }}</h3>
      <Standings :players="players" :totals="totals" :me-id="meId" />
    </section>
  </section>
</template>

<style scoped>
.final { position: relative; display: flex; flex-direction: column; gap: 18px; }
.confetti { position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 30; }
.headline {
  text-align: center; font-size: clamp(26px, 8vw, 36px); margin: 4px 0 0;
  animation: pop .6s cubic-bezier(.2, 1.6, .4, 1) both;
}
.headline.win { color: var(--gold); text-shadow: 0 0 24px rgba(255, 181, 71, .45); }

.podium { display: flex; align-items: flex-end; justify-content: center; gap: 8px; min-height: 250px; padding-top: 10px; }
.spot { flex: 1; max-width: 120px; display: flex; flex-direction: column; align-items: center; gap: 8px; min-width: 0; }
.podium.solo .spot { max-width: 180px; }
.who {
  display: flex; flex-direction: column; align-items: center; gap: 3px; min-width: 0; width: 100%;
  opacity: 0; transform: translateY(14px) scale(.9); transition: opacity .4s ease .25s, transform .5s cubic-bezier(.2, 1.5, .4, 1) .25s;
}
.spot.up .who { opacity: 1; transform: none; }
.avatar { display: flex; justify-content: center; border-radius: 999px; padding: 3px; border: 3px solid var(--line); }
.avatar.team { gap: 0; }
.avatar.team > * + * { margin-left: -8px; }
.place-1 .avatar { border-color: var(--gold); box-shadow: 0 0 22px rgba(255, 181, 71, .5); }
.place-2 .avatar { border-color: #cfd6e6; }
.place-3 .avatar { border-color: #e0995e; }
.spot.me .avatar { outline: 3px solid var(--mint); outline-offset: 3px; }
.tname { color: var(--tc); }
.players-after { display: flex; flex-direction: column; gap: 10px; opacity: 0; transition: opacity .5s ease .3s; }
.players-after.in { opacity: 1; }
.crown { font-size: 30px; line-height: 1; margin-bottom: -6px; animation: bounce 1.2s ease-in-out infinite; }
.name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; }
.score { font: 800 20px Unbounded, sans-serif; color: var(--gold); font-variant-numeric: tabular-nums; }
.score small { font: 700 12px Inter, sans-serif; color: var(--muted); }

.block {
  width: 100%; height: 0; border-radius: 14px 14px 4px 4px; display: grid; place-items: start center; padding-top: 10px;
  font-size: 26px; overflow: hidden; transition: height .7s cubic-bezier(.2, 1.2, .4, 1);
  background: linear-gradient(180deg, rgba(255, 255, 255, .16), rgba(255, 255, 255, .04)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .2);
}
.place-1 .block { background: linear-gradient(180deg, #ffb547, #e8930c); }
.place-2 .block { background: linear-gradient(180deg, #e3e8f2, #9aa3b8); }
.place-3 .block { background: linear-gradient(180deg, #f0ad74, #b0683a); }
.spot.up.place-1 .block { height: 130px; }
.spot.up.place-2 .block { height: 95px; }
.spot.up.place-3 .block { height: 70px; }
.podium.solo .spot.up .block { height: 110px; }

.rest li { opacity: 0; transform: translateY(10px); transition: opacity .4s ease, transform .4s ease; }
.rest.in li { opacity: 1; transform: none; }
.rest li.me { box-shadow: inset 0 0 0 2px var(--mint); border-radius: 12px; }

.reduced *, .reduced { animation: none !important; transition: none !important; }

@keyframes pop { from { opacity: 0; transform: scale(.6); } }
@keyframes bounce { 50% { transform: translateY(-6px) rotate(-6deg); } }
</style>
