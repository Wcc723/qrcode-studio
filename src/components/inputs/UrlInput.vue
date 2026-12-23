<script setup lang="ts">
import HelpTip from '../HelpTip.vue'
import { ref, watch, useId } from 'vue'
import FieldMessage from './FieldMessage.vue'
import { buildUrl, type UrlInputData } from '@/pure/buildUrl'
import { checkWebUrl } from '@/pure/webUrl'
import { useFieldMessage } from '@/composables/useFieldMessage'
import { useUiCopy } from '@/locales/ui'
const emit = defineEmits<{ 'update:payload': [string] }>()
const props = defineProps<{ initial?: UrlInputData }>()
const url = ref(props.initial?.url ?? '')
const uid = useId()
const t = useUiCopy().generator.url
watch(url, () => emit('update:payload', buildUrl({ url: url.value })), { immediate: true })
const { shown, flush } = useFieldMessage(() => url.value, () => {
  const result = checkWebUrl(url.value)
  if (result.status === 'ok' || result.status === 'empty') return null
  return result.belongsTo ? t.useOtherType[result.belongsTo] : t.issues[result.status]
})
</script>
<template>
  <div>
    <HelpTip :name="t.label" :id="`${uid}-help`">
      <template #head><label :for="uid" class="text-sm text-muted">{{ t.label }}</label></template>
      <p>{{ t.help }}</p>
    </HelpTip>
    <input :id="uid" v-model="url" :aria-describedby="`${uid}-help ${uid}-msg`" :aria-invalid="!!shown" class="input-base mt-1" type="url" placeholder="https://example.com" @blur="flush" />
    <FieldMessage :id="`${uid}-msg`" :message="shown" />
  </div>
</template>
