<script setup lang="ts">
import HelpTip from '../HelpTip.vue'
import { reactive, watch, useId } from 'vue'
import FieldMessage from './FieldMessage.vue'
import { buildWifi, isWifiPasswordMissing, type WifiEncryption, type WifiInputData } from '@/pure/buildWifi'
import { useFieldMessage } from '@/composables/useFieldMessage'
const emit = defineEmits<{ 'update:payload': [string] }>()
const props = defineProps<{ initial?: WifiInputData }>()
const f = reactive<WifiInputData>({
  ssid: '', password: '', encryption: 'WPA' as WifiEncryption, hidden: false, ...props.initial,
})
watch(f, () => emit('update:payload', buildWifi({ ...f })), { immediate: true, deep: true })
const uid = useId()
const ssidMessage = useFieldMessage(() => ({ ...f }), () => (!f.ssid.trim() && f.password ? '還沒填 WiFi 名稱。' : null)).shown
const passwordMessage = useFieldMessage(() => ({ ...f }), () =>
  f.ssid.trim() && isWifiPasswordMissing(f) ? '還沒填密碼。這個 WiFi 不用密碼的話，下面的加密方式選「不用密碼」。' : null).shown
</script>
<template>
  <div class="space-y-3">
    <div>
      <HelpTip name="WiFi 名稱" :id="`${uid}-ssid-help`">
        <template #head><label :for="`${uid}-ssid`" class="text-sm text-muted">WiFi 名稱</label></template>
        <p>手機 WiFi 清單上看到的那個名稱（路由器設定頁上叫 SSID），大小寫、空格都要跟路由器設定的一模一樣。之後換了密碼，要重新產生一張替換。</p>
      </HelpTip>
      <input :id="`${uid}-ssid`" v-model="f.ssid" :aria-describedby="`${uid}-ssid-help ${uid}-ssid-msg`" data-test="ssid" class="input-base mt-1" />
      <FieldMessage :id="`${uid}-ssid-msg`" :message="ssidMessage" tone="todo" />
    </div>
    <div>
      <label class="block"><span class="text-sm text-muted">密碼</span>
        <input v-model="f.password" :aria-describedby="`${uid}-pw-msg`" data-test="password" class="input-base mt-1" :disabled="f.encryption === 'nopass'" /></label>
      <FieldMessage :id="`${uid}-pw-msg`" :message="passwordMessage" tone="todo" />
    </div>
    <div>
      <HelpTip name="加密方式" :id="`${uid}-enc-help`">
        <template #head><label :for="`${uid}-enc`" class="text-sm font-700 text-ink">加密方式</label></template>
        <p>不確定就選 WPA/WPA2，現在的家用與店家路由器大多是它；WEP 只有很舊的設備在用；不用輸入密碼就能連的網路選「不用密碼」，密碼欄會停用。</p>
        <p>「隱藏的網路」：手機 WiFi 清單上看不到這個名稱、要手動輸入才連得上時才勾。iPhone 的相機不一定支援隱藏的網路，印出來之前先用 iPhone 掃一次，確認連得上。</p>
      </HelpTip>
      <!-- 選項帶了用途說明，比較長：寬度不夠放 16rem 時選單自己佔一行，「隱藏的網路」換到下一行，選項字才不會被截掉 -->
      <div class="flex gap-3 flex-wrap items-center mt-1">
        <select :id="`${uid}-enc`" v-model="f.encryption" :aria-describedby="`${uid}-enc-help`" class="input-base flex-[1_1_16rem] min-w-0 !w-auto">
          <option value="WPA">WPA/WPA2（大多數家用、店家）</option><option value="WEP">WEP（很舊的設備）</option><option value="nopass">不用密碼</option>
        </select>
        <label class="flex items-center gap-2 cursor-pointer"><input v-model="f.hidden" type="checkbox" class="accent-brand w-4 h-4" /><span class="text-sm font-600 text-ink whitespace-nowrap">隱藏的網路</span></label>
      </div>
    </div>
  </div>
</template>
