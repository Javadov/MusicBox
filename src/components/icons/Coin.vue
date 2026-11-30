<script setup lang="ts">
defineProps<{ size?: number }>()
</script>
<template>
  <svg :width="size ?? 16" :height="size ?? 16" viewBox="0 0 16 16" aria-hidden="true" class="coin">
    <circle cx="8" cy="8" r="7.5" fill="#e8930c" />
    <circle cx="8" cy="7.4" r="6.6" fill="#ffb547" />
    <circle cx="8" cy="7.4" r="4.2" fill="none" stroke="#e8930c" stroke-width="1.2" />
  </svg>
</template>
<style scoped>
.coin { display: inline-block; vertical-align: -2px; flex: none; }
</style>
