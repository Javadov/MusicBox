<script setup lang="ts">
import { track } from '../lib/analytics'
import { ref } from 'vue'
import { cancelPending, pending, providers, signInWith, signInWithEmail, verifyCode } from '../lib/auth'
import { t } from '../i18n'

const emit = defineEmits<{ close: [] }>()
const email = ref(pending.value?.email ?? '')
const code = ref('')
const done = ref(false)
const busy = ref(false)
const error = ref(false)

async function oauth(p: 'google' | 'apple') {
  busy.value = true
  error.value = false
  try {
    await signInWith(p) // sidan lämnas för Google/Apple och kommer tillbaka inloggad
  } catch {
    error.value = true
    busy.value = false
  }
}
async function mail() {
  const e = email.value.trim()
  if (!/^\S+@\S+\.\S+$/.test(e)) return
  busy.value = true
  error.value = false
  try {
    await signInWithEmail(e)
  } catch {
    error.value = true
  } finally {
    busy.value = false
  }
}
async function verify() {
  if (code.value.replace(/\D/g, '').length < 6) return
  busy.value = true
  error.value = false
  try {
    await verifyCode(code.value)
    done.value = true
    setTimeout(() => emit('close'), 900)
  } catch {
    error.value = true
  } finally {
    busy.value = false
  }
}
function otherEmail() {
  cancelPending()
  code.value = ''
  error.value = false
}
</script>

<template>
  <div class="overlay" role="dialog" aria-modal="true" :aria-label="t('account.title')" @click.self="emit('close')">
    <div class="sheet card stack">
      <h2>{{ t('account.title') }}</h2>
      <p class="muted">{{ t('account.pitch') }}</p>
      <ul class="benefits">
        <li>📜 {{ t('account.benefit1') }}</li>
        <li>🏅 {{ t('account.benefit2') }}</li>
        <li>🏆 {{ t('account.benefit3') }}</li>
        <li>📱 {{ t('account.benefit4') }}</li>
      </ul>

      <p v-if="done" class="sent">✓ {{ t('account.verified') }}</p>
      <template v-else-if="pending.value">
        <p class="sent">✉️ {{ t('account.checkMail', { email: pending.value.email }) }}</p>
        <form class="stack mail" @submit.prevent="verify">
          <input id="otp" v-model="code" class="otp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10" :placeholder="t('account.codePlaceholder')" :aria-label="t('account.code')" />
          <button class="btn" :disabled="busy || code.replace(/\D/g, '').length < 6">{{ t('account.verify') }}</button>
        </form>
        <div class="row links">
          <button class="link" :disabled="busy" @click="mail">{{ t('account.resend') }}</button>
          <button class="link" @click="otherEmail">{{ t('account.otherEmail') }}</button>
        </div>
        <!-- Ny e-post (läggs till på gästkontot): man kan spela vidare och skriva in koden senare -->
        <template v-if="pending.value.type === 'email_change'">
          <p class="muted small">{{ t('account.playNow') }}</p>
          <button class="btn ghost" @click="track('keep_playing'); emit('close')">{{ t('account.keepPlaying') }}</button>
        </template>
      </template>
      <template v-else>
        <button v-for="p in providers" :key="p" class="btn provider" :class="p" :disabled="busy" @click="oauth(p)">
          <svg v-if="p === 'google'" viewBox="0 0 24 24" aria-hidden="true"><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"/></svg>
          <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.8 1.2 1.8 2.6 3.1 2.6 1.2-.1 1.7-.8 3.2-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.4.9-1.4 1.3-2.7 1.3-2.8 0 0-2.5-1-2.6-4.3zM13.9 5c.7-.8 1.1-1.9 1-3-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.8-1 2.9 1.1.1 2.2-.6 2.9-1.4z"/></svg>
          {{ t(p === 'google' ? 'account.google' : 'account.apple') }}
        </button>
        <p class="or muted small">{{ t('account.or') }}</p>
        <form class="stack mail" @submit.prevent="mail">
          <input v-model="email" type="email" autocomplete="email" inputmode="email" :placeholder="t('account.email')" :aria-label="t('account.email')" />
          <button class="btn ghost" :disabled="busy || !email.includes('@')">{{ t('account.sendLink') }}</button>
        </form>
      </template>
      <p v-if="error" class="error small">{{ t('account.error') }}</p>
      <button v-if="!(pending.value?.type === 'email_change' && !done)" class="btn ghost" @click="emit('close')">{{ t('account.later') }}</button>
    </div>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed; inset: 0; z-index: 40; display: flex; align-items: flex-end; justify-content: center;
  background: rgba(8, 6, 20, .6); backdrop-filter: blur(4px); padding: 12px; padding-bottom: max(12px, env(safe-area-inset-bottom));
}
.sheet { width: 100%; max-width: 480px; gap: 14px; animation: up .25s ease; }
.benefits { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; font-weight: 600; }
.provider { display: flex; align-items: center; justify-content: center; gap: 10px; background: var(--ink); color: #15112b; }
.provider svg { width: 20px; height: 20px; }
.provider.apple { background: #000; color: #fff; }
.or { text-align: center; margin: 2px 0 -4px; }
.mail { gap: 10px; }
.otp { text-align: center; letter-spacing: .4em; font: 800 26px Unbounded, sans-serif !important; }
.links { justify-content: space-between; }
.link { background: none; border: 0; padding: 6px 0; color: var(--gold); font: 700 14px Inter, sans-serif; cursor: pointer; }
input { min-height: 52px; }
.sent { background: rgba(94, 242, 194, .12); border: 1.5px solid var(--mint); border-radius: 14px; padding: 12px 14px; }
@keyframes up { from { transform: translateY(30px); opacity: 0; } }
</style>
