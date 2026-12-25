/** 測試用：照網址把整個站畫成 HTML，跟預渲染走同一套元件與路由 */
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createHead } from '@unhead/vue/server'
import { createI18n } from 'vue-i18n'
import App from './App.vue'
import { routerOptions } from './router'
import zhTW from './locales/zh-TW'

export async function ssr(path: string): Promise<string> {
  const app = createSSRApp(App)
  app.use(createI18n({ legacy: false, locale: 'zh-TW', fallbackLocale: 'zh-TW', messages: { 'zh-TW': zhTW } }))
  app.use(createHead())
  const router = createRouter({ ...routerOptions, history: createMemoryHistory('/qrcode-studio/') })
  app.use(router)
  await router.push(path)
  await router.isReady()
  return renderToString(app)
}
