<!-- 此檔由共用頂列正本同步（版本 1.0.0），不要在這裡改。 -->
<!--
  口袋工具共用頂列（契約見共用頂列文件；資料：pocketool-header-data.mjs）。
  放在每一頁的最上面、各站自己的頁首之前（「跳到主要內容」的連結要在它前面）。不固定在畫面上，捲動就離開。
  只用 Vue 本身，不 import vue-router、UnoCSS 或任何站的元件，丟進哪一站都能編譯、能預渲染。

  整條是一個 <nav>（不是 <header>：各站已經有自己的頁首，一頁不放兩個 banner），由左到右：站徽與字標、所有工具、關於。
  props：site 是目前這站的代號，locale 是 zh-Hant、zh-Hans、en、ja、ko。
  各站看起來都一樣：底色、字色、分隔線有共用的預設值，各站只改內容寬與左右留白；有深色模式的站在自己的深色選擇器改顏色變數。
  模板裡的字緊貼標籤、同一個元素的內容寫在同一行：預渲染後再壓縮 HTML 的站才不會跟瀏覽器端 render 對不上。
-->
<script setup lang="ts">
import { computed, type PropType } from 'vue'
import type { PocketoolFooterLocale } from '../pocketool-footer/pocketool-footer-data.mjs'
import { pocketoolHeaderModel, type PocketoolHeaderSiteKey } from './pocketool-header-data.mjs'

const props = defineProps({
  /** 目前這站的代號 */
  site: { type: String as PropType<PocketoolHeaderSiteKey>, required: true },
  /** 頁面語系 */
  locale: { type: String as PropType<PocketoolFooterLocale>, default: 'zh-Hant' },
})

const m = computed(() => pocketoolHeaderModel(props.site, props.locale))
</script>

<template>
  <nav class="pth" :aria-label="m.label" :lang="m.lang" :data-pocketool-header="m.version">
    <div class="pth__inner">
      <a class="pth__brand" :href="m.brand.href" :hreflang="m.brand.hreflang" :aria-label="m.brand.label"><img class="pth__mark" :src="m.brand.mark" :srcset="m.brand.srcset" sizes="24px" width="24" height="24" alt="" /><span>{{ m.label }}</span></a>
      <a v-for="l in m.links" :key="l.key" class="pth__link" :href="l.href" :hreflang="l.hreflang">{{ l.label }}</a>
    </div>
  </nav>
</template>

<style scoped>
/*
 * 變數（預設值寫在 var() 的第二個參數）：底 --pth-bg、字 --pth-ink、分隔線 --pth-line、滑過 --pth-link-hover、
 * 內容寬 --pth-max-width、左右留白 --pth-gutter（手機）與 --pth-gutter-wide（720px 以上）。
 * 高度固定 45px（44px 的點擊高度加 1px 線），圖有寬高，載入時不會推動下面的內容。列印時不出現。
 */
.pth {
  box-sizing: border-box;
  border-bottom: 1px solid var(--pth-line, #e8ddd3);
  background: var(--pth-bg, #fffbf6);
  font-size: 16px;
  line-height: 44px;
}

.pth__inner {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  max-width: var(--pth-max-width, 1200px);
  height: 44px;
  margin: 0 auto;
  padding: 0 var(--pth-gutter, 16px);
}

.pth__brand,
.pth__link {
  min-height: 44px;
  line-height: 44px;
  color: var(--pth-ink, #352b26);
  text-decoration: none;
  white-space: nowrap;
}

.pth__brand {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-right: auto;
  font-weight: 700;
}

.pth__mark {
  display: block;
  width: 24px;
  height: 24px;
}

.pth__link {
  min-width: 44px;
  margin-left: 12px;
  font-weight: 500;
  text-align: center;
}

.pth__brand:hover,
.pth__link:hover {
  color: var(--pth-link-hover, #b94320);
}

/* 頂列貼著頁面頂端，焦點框往內畫，上緣才不會被視窗切掉；框線的粗細與顏色照各站 */
.pth__brand:focus-visible,
.pth__link:focus-visible {
  outline-offset: -3px;
}

@media (min-width: 720px) {
  .pth__inner {
    padding: 0 var(--pth-gutter-wide, 32px);
  }

  .pth__link {
    margin-left: 24px;
  }
}

@media print {
  .pth {
    display: none;
  }
}
</style>
