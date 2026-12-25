<script setup lang="ts">
import { computed, provide, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import DefaultLayout from '@/layouts/DefaultLayout.vue'
import { useHead } from '@unhead/vue'
import { buildOrganizationLd } from '@/composables/useSeoHead'
import { LANG_TAG, LOCALE_KEY, localeOfMeta, type Locale } from '@/i18n/locale'

// 語系只看路由的 meta.locale，provide 給整棵元件樹，vue-i18n 的 locale 跟著同步。
// 2026-12 拿掉英文版之後沒有路由帶 meta.locale，所以一律是繁中（見 src/i18n/locale.ts）。
const route = useRoute()
const locale = computed<Locale>(() => localeOfMeta(route.meta))
provide(LOCALE_KEY, locale)
const i18n = useI18n({ useScope: 'global' })
watch(locale, (v) => { i18n.locale.value = v }, { immediate: true })

useHead({
  htmlAttrs: { lang: computed(() => LANG_TAG[locale.value]) },
  script: [{ type: 'application/ld+json', innerHTML: JSON.stringify(buildOrganizationLd()) }],
})
</script>
<template>
  <DefaultLayout :tool="route.meta.tool === true"><RouterView :key="$route.path" /></DefaultLayout>
</template>
