<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { MAIN_LISTS, getList, loadSongs, subLists, type ListId } from '../lib/songs'
import { listName, t } from '../i18n'

// Vanlig <select> för huvudlistorna: iOS visar sin egen hjulväljare, datorn en lista – skalar till hur många språk som helst.
// Har huvudlistan underkategorier (Internationell → Engelska, Film & TV) visas de som knappar under.
const model = defineModel<ListId>({ required: true })

/** huvudlistan som valet hör till */
const main = computed<ListId>({
  get: () => getList(model.value).parent ?? model.value,
  set: (id) => (model.value = id),
})
const subs = computed(() => subLists(main.value))

// Antal låtar i valet (listan laddas ändå när matchen startar)
const count = ref<number | null>(null)
watch(
  model,
  (id) => {
    count.value = null
    loadSongs(id).then(
      (songs) => model.value === id && (count.value = songs.length),
      () => {},
    )
  },
  { immediate: true },
)
</script>

<template>
  <div class="ls">
    <select id="song-list" v-model="main" :aria-label="t('common.songList')">
      <option v-for="l in MAIN_LISTS" :key="l.id" :value="l.id">{{ l.flag }}  {{ listName(l.id) }}</option>
    </select>
    <svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
  </div>
  <div v-if="subs.length" class="subs" role="group">
    <button type="button" class="chip" :class="{ on: model === main }" @click="model = main">{{ t('list.all') }}</button>
    <button v-for="l in subs" :key="l.id" type="button" class="chip" :class="{ on: model === l.id }" :data-list="l.id" @click="model = l.id">
      {{ l.flag }} {{ listName(l.id) }}
    </button>
  </div>
  <p id="list-count" class="muted small count">{{ count == null ? '…' : t('list.count', { n: count }) }}</p>
</template>

<style scoped>
.ls { position: relative; }
select {
  -webkit-appearance: none; appearance: none;
  width: 100%; min-height: 52px; padding: 0 44px 0 14px;
  border-radius: 14px; border: 2px solid var(--line);
  background: var(--bg2); color: var(--ink);
  font: 700 17px Manrope, sans-serif; cursor: pointer;
}
select:focus-visible { outline: none; border-color: var(--gold); }
option { background: var(--bg2); color: var(--ink); }
.chevron {
  position: absolute; right: 14px; top: 50%; width: 20px; height: 20px; transform: translateY(-50%);
  fill: none; stroke: var(--gold); stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round;
  pointer-events: none;
}
.subs { display: flex; flex-wrap: wrap; gap: 8px; }
.count { margin: -2px 0 0; }
</style>
