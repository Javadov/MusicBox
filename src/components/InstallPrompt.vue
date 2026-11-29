<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { t } from '../i18n'
import { track } from '../lib/analytics'
import { dismiss, installEvent, isInAppBrowser, isIOS, isStandalone, promptInstall, wasDismissed } from '../lib/install'

const hidden = ref(isStandalone() || wasDismissed())
/** Vad vi kan erbjuda på den här telefonen */
const mode = computed<'button' | 'ios' | 'inapp' | null>(() => {
  if (hidden.value) return null
  if (isInAppBrowser) return 'inapp'
  if (installEvent.value) return 'button'
  if (isIOS) return 'ios'
  return null
})

// statistik: hur många som ser rutan och hur många som installerar
watch(mode, (m) => m && track('install', { kind: `${m}_shown` }), { immediate: true })
async function install() {
  const ok = await promptInstall()
  track('install', { kind: ok ? 'accepted' : 'declined' })
  if (ok) hidden.value = true
}
function close() {
  track('install', { kind: 'dismissed' })
  dismiss()
  hidden.value = true
}
</script>

<template>
  <section v-if="mode" id="install" class="install" role="note">
    <img src="/icon-192.png" alt="" class="app-icon" width="44" height="44" />
    <div class="text">
      <strong>{{ t('install.title') }}</strong>
      <p v-if="mode === 'ios'" class="muted small">
        {{ t('install.iosBefore') }}
        <svg class="share" viewBox="0 0 24 24" aria-label="Dela" role="img">
          <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" />
          <path d="M8 10H6.5A1.5 1.5 0 0 0 5 11.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 17.5 10H16" />
        </svg>
        {{ t('install.iosAfter') }}
      </p>
      <p v-else-if="mode === 'inapp'" class="muted small">{{ t('install.inApp') }}</p>
      <p v-else class="muted small">{{ t('install.body') }}</p>
    </div>
    <button v-if="mode === 'button'" id="install-btn" class="btn small install-btn" @click="install">{{ t('install.button') }}</button>
    <button class="close" :aria-label="t('install.dismiss')" @click="close">✕</button>
  </section>
</template>

<style scoped>
.install {
  position: relative; display: flex; align-items: center; gap: 12px;
  padding: 12px 40px 12px 12px; border-radius: 18px; background: var(--card); border: 1.5px solid var(--line);
}
.app-icon { border-radius: 11px; flex: none; }
.text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.text p { margin: 0; line-height: 1.4; }
.share {
  display: inline-block; width: 17px; height: 17px; vertical-align: -3px; margin: 0 1px;
  fill: none; stroke: var(--gold); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;
}
.install-btn { flex: none; min-height: 38px; padding: 0 14px; }
.close {
  position: absolute; top: 6px; right: 6px; width: 30px; height: 30px; border: 0; border-radius: 50%;
  background: transparent; color: var(--muted); font-size: 14px; cursor: pointer;
}
</style>
