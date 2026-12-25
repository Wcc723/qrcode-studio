<script setup lang="ts">
import HelpTip from '../HelpTip.vue'
import { reactive, watch, useId } from 'vue'
import FieldMessage from './FieldMessage.vue'
import { buildVCard, type VCardInputData } from '@/pure/buildVCard'
import { cardPhoneProblemText } from '@/pure/phoneNumber'
import { vcardIssues } from '@/pure/vcard'
import { useFieldMessage } from '@/composables/useFieldMessage'
const emit = defineEmits<{ 'update:payload': [string] }>()
const props = defineProps<{ initial?: VCardInputData }>()
const f = reactive<VCardInputData>({
  firstName: '', lastName: '', phone: '', email: '', org: '', title: '', address: '', website: '',
  ...props.initial,
})
watch(f, () => emit('update:payload', buildVCard({ ...f })), { immediate: true, deep: true })
const uid = useId()
const field = (name: 'phone' | 'email' | 'website', message: string | (() => string)) =>
  reactive(useFieldMessage(() => f[name], () => (vcardIssues(f)[name] ? (typeof message === 'string' ? message : message()) : null)))
const phone = field('phone', () => cardPhoneProblemText(f.phone) ?? '請從電話號碼開始寫，分機放在後面；不填就把這一欄清空。')
const email = field('email', '請填一個完整的 Email，例如 name@example.com。')
const website = field('website', '請填一個完整的網址，例如 https://example.com。')
</script>
<template>
  <div>
    <HelpTip name="聯絡資訊" :id="`${uid}-help`">
      <template #head><span :id="`${uid}-label`" class="text-sm font-700 text-ink">聯絡資訊</span></template>
      <p>用的是手機通訊錄都認得的電子名片格式（vCard），對方用手機掃描後可以存進通訊錄，畫面依手機廠牌不同。留空的欄位會自動省略。</p>
      <p>欄位填得越多，QR Code 越密，印在名片上時建議只留最常用的幾項。沒有 LINE ID 欄位，可以把 LINE 加好友網址填在「網站」。</p>
    </HelpTip>
    <div role="group" :aria-labelledby="`${uid}-label`" :aria-describedby="`${uid}-help`" class="grid grid-cols-2 gap-3 mt-1">
      <label class="block"><span class="text-sm text-muted">名</span><input v-model="f.firstName" class="input-base mt-1" /></label>
      <label class="block"><span class="text-sm text-muted">姓</span><input v-model="f.lastName" class="input-base mt-1" /></label>
      <div>
        <label class="block"><span class="text-sm text-muted">電話</span><input v-model="f.phone" :aria-describedby="`${uid}-phone-msg`" :aria-invalid="!!phone.shown" class="input-base mt-1" @blur="phone.flush" /></label>
        <FieldMessage :id="`${uid}-phone-msg`" :message="phone.shown" />
      </div>
      <div>
        <label class="block"><span class="text-sm text-muted">Email</span><input v-model="f.email" :aria-describedby="`${uid}-email-msg`" :aria-invalid="!!email.shown" class="input-base mt-1" @blur="email.flush" /></label>
        <FieldMessage :id="`${uid}-email-msg`" :message="email.shown" />
      </div>
      <label class="block"><span class="text-sm text-muted">公司</span><input v-model="f.org" class="input-base mt-1" /></label>
      <label class="block"><span class="text-sm text-muted">職稱</span><input v-model="f.title" class="input-base mt-1" /></label>
      <label class="block col-span-2"><span class="text-sm text-muted">地址</span><input v-model="f.address" class="input-base mt-1" /></label>
      <div class="col-span-2">
        <label class="block"><span class="text-sm text-muted">網站</span><input v-model="f.website" :aria-describedby="`${uid}-website-msg`" :aria-invalid="!!website.shown" class="input-base mt-1" @blur="website.flush" /></label>
        <FieldMessage :id="`${uid}-website-msg`" :message="website.shown" />
      </div>
    </div>
  </div>
</template>
