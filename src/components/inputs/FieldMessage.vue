<script setup lang="ts">
/**
 * 欄位下方的訊息：為什麼還不能產生 QR Code。容器一直都在，內容後來才填，報讀器才會唸；
 * 用 polite，不打斷正在打字的人。欄位用 aria-describedby 指到它。
 */
withDefaults(defineProps<{
  id: string
  message: string | null
  /** error：填的內容有問題；todo：只是還沒填完 */
  tone?: 'error' | 'todo'
}>(), { tone: 'error' })
</script>
<template>
  <div :id="id" aria-live="polite">
    <p v-if="message" data-test="field-message" class="mt-1 text-sm font-700 break-words" :class="tone === 'error' ? 'text-rose-600' : 'text-ink'">
      <span v-if="tone === 'error'" class="i-lucide-circle-alert mr-1" aria-hidden="true" />{{ message }}
    </p>
  </div>
</template>
