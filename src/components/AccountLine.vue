<script setup lang="ts">
// Raden under "Ditt namn": frivillig inloggning för gäster, eller vem man är inloggad som.
import { computed, ref } from 'vue'
import { accountsOn, auth, isGuest, pending } from '../lib/auth'
import { t } from '../i18n'
import AuthSheet from './AuthSheet.vue'

const emit = defineEmits<{ profile: [] }>()
const open = ref(false)
const who = computed(() => auth.user?.email ?? (auth.user?.user_metadata?.full_name as string | undefined) ?? '')
</script>

<template>
  <div v-if="accountsOn" class="acct">
    <template v-if="isGuest && pending.value">
      <span class="muted">✉️ {{ t('account.pendingLine') }}</span>
      <button type="button" class="link" @click="open = true">{{ t('account.enterCode') }} →</button>
    </template>
    <template v-else-if="isGuest">
      <span class="muted">☆ {{ t('account.saveLine') }}</span>
      <button type="button" class="link" @click="open = true">{{ t('account.login') }} →</button>
    </template>
    <template v-else>
      <span class="muted">✓ {{ t('account.loggedInAs', { name: who }) }}</span>
      <button type="button" class="link" @click="emit('profile')">{{ t('account.profile') }} →</button>
    </template>
    <AuthSheet v-if="open" @close="open = false" />
  </div>
</template>

<style scoped>
.acct { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 14px; flex-wrap: wrap; }
.acct span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.link { background: none; border: 0; padding: 6px 0; color: var(--gold); font: 800 14px Inter, sans-serif; cursor: pointer; white-space: nowrap; }
</style>
