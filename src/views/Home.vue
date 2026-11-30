<script setup lang="ts">
import { ref } from 'vue'
import Vinyl from '../components/Vinyl.vue'
import Logo from '../components/Logo.vue'
import LangSelect from '../components/LangSelect.vue'
import InstallPrompt from '../components/InstallPrompt.vue'
import { supabase } from '../lib/room'
import { unlockAudio } from '../lib/audio'
import { clearSession, loadSession, type Session } from '../lib/session'
import { t } from '../i18n'
import { isGuest } from '../lib/auth'
const emit = defineEmits<{ go: [view: 'local' | 'host' | 'join' | 'profile']; resume: [session: Session] }>()
const online = !!supabase
/** Lokalt läge (en mobil) – koden finns kvar, slå på igen här när det ska visas */
const SHOW_LOCAL = false

/** Ett onlinespel som inte avslutades (appen kraschade eller stängdes) */
const active = ref(online ? loadSession() : null)

function rejoin() {
  if (!active.value) return
  unlockAudio() // i samma tryck, annars tillåter iOS inte ljud
  emit('resume', active.value)
}
function forget() {
  clearSession()
  active.value = null
}
</script>

<template>
  <div class="lang-row">
    <button v-if="online" id="btn-profile" class="profile-btn" :aria-label="t('account.profile')" @click="$emit('go', 'profile')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg>
      <span>{{ isGuest ? t('account.login') : t('account.profile') }}</span>
    </button>
    <LangSelect />
  </div>
  <header class="stack center hero">
    <h1 class="brand"><Logo :size="46" /></h1>
    <p class="muted">{{ t('home.intro1') }}<br /></p>
  </header>

  <section v-if="active" id="active-game" class="card stack resume">
    <div>
      <strong>{{ t('home.activeGame') }}</strong>
      <p class="muted small">
        {{ t('online.room', { code: active.code }) }} · {{ active.name }}<template v-if="active.host"> · {{ t('online.host') }}</template>
      </p>
    </div>
    <div class="resume-actions">
      <button id="rejoin" class="btn" @click="rejoin">{{ t('home.rejoin') }}</button>
      <button id="forget" class="btn ghost" @click="forget">{{ t('home.leaveGame') }}</button>
    </div>
  </section>

  <InstallPrompt v-if="!active" />
  <Vinyl playing :progress="0.72" />
  <div class="spacer" />
  <div class="stack">
    <!-- "Spela på en mobil" är gömd tills vidare (fokus på multiplayer). Visas bara om online saknas. -->
    <button v-if="SHOW_LOCAL || !online" id="btn-local" class="btn" @click="$emit('go', 'local')">{{ t('home.local') }}</button>
    <button id="btn-host" class="btn" :class="{ pink: SHOW_LOCAL }" :disabled="!online" @click="$emit('go', 'host')">{{ t('home.host') }}</button>
    <button id="btn-join" class="btn ghost" :disabled="!online" @click="$emit('go', 'join')">{{ t('home.join') }}</button>
    <p v-if="!online" class="muted small center">{{ t('home.noOnline') }}</p>
  </div>
</template>

<style scoped>
.lang-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.lang-row > :last-child { margin-left: auto; }
.profile-btn {
  display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 14px 0 10px; border-radius: 999px;
  background: var(--bg2); border: 1.5px solid var(--line); color: var(--ink); font: 700 14px Inter, sans-serif; cursor: pointer;
}
.profile-btn svg { width: 20px; height: 20px; fill: none; stroke: var(--gold); stroke-width: 2; stroke-linecap: round; }
.hero { padding-top: 4px; gap: 12px; align-items: center; }
.brand { display: flex; justify-content: center; }
.brand :deep(.word) { font-size: clamp(30px, 9.5vw, 40px); }
.resume { border: 2px solid var(--gold); gap: 12px; }
/* Två knappar sida vid sida: "Gå tillbaka" lite bredare, texten bryts aldrig */
.resume-actions { display: grid; grid-template-columns: 3fr 2fr; gap: 10px; }
.resume .btn { min-height: 48px; padding: 0 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 16px; }
</style>
