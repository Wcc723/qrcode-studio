import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import UnoCSS from 'unocss/vite'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  // 掛在 hub 網域的子路徑 www.pocketool.app/qrcode-studio/。
  // build.outDir 一起搬，讓 dist 內檔案路徑與線上 URL 路徑一一對齊，
  // wrangler 的 assets.directory 才能維持 ./dist。
  base: '/qrcode-studio/',
  build: {
    outDir: 'dist/qrcode-studio',
    // Vite 預設只顧到 Safari 16.4，會把 (max-width: 640px) 縮寫成 (width<=640px)。16.3 以前不認得這種寫法，
    // 整段 @media 不成立，手機版面就不見了。其他瀏覽器照 Vite 的預設，只把 Safari 往前推。
    // scripts/old-safari-check.mjs 會在產物上擋
    cssTarget: ['chrome111', 'edge111', 'firefox114', 'safari15.4', 'ios15.4'],
  },
  plugins: [vue(), UnoCSS()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  ssgOptions: {
    script: 'async',
    // 不要改回 'minify'：vite-ssg 的 minify 用 html-minifier-terser 的 collapseWhitespace，會削掉文字節點
    // 頭尾的空白（`<label><input> 使用漸層 </label>` 變成「 使用漸層」），client 的 vnode 還留著，
    // hydrate 時每一頁都報 text mismatch。不壓縮每頁 gzip 後只多約 140 bytes。src/hydration.test.ts 會擋。
    formatting: 'none',
    dirStyle: 'nested',
    includedRoutes(paths) {
      // /404 由 catch-all 路由渲染 NotFoundPage，build 後由 gen-sitemap.mjs 提升成 dist/404.html
      return [...paths.filter((p: string) => !p.includes(':')), '/404']
    },
  },
})
