<script setup lang="ts">
import { computed, ref } from 'vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { Check, ChevronDown, X } from 'lucide-vue-next'
import { normalize } from '@/lib/domain'

/** Bộ lọc dạng "chip": bấm mở danh sách chọn nhiều, có ô tìm khi nhiều lựa chọn. */
const model = defineModel<string[]>({ required: true })
const props = defineProps<{ label: string; options: { value: string; label: string }[] }>()
const q = ref('')
const shown = computed(() => props.options.filter((o) => !q.value || normalize(o.label).includes(normalize(q.value))))
const summary = computed(() => {
  if (!model.value.length) return ''
  const first = props.options.find((o) => o.value === model.value[0])?.label ?? ''
  return model.value.length === 1 ? first : `${first} +${model.value.length - 1}`
})
function toggle(v: string) {
  model.value = model.value.includes(v) ? model.value.filter((x) => x !== v) : [...model.value, v]
}
</script>

<template>
  <PopoverRoot>
    <PopoverTrigger
      class="inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[13px] whitespace-nowrap transition-colors"
      :class="model.length ? 'border-brand-300 bg-brand-50 text-brand-800 dark:border-brand-700 dark:bg-brand-900 dark:text-brand-100' : 'border-line bg-surface text-ink hover:bg-surface-2'"
    >
      <span :class="{ 'text-brand-600 dark:text-brand-300': model.length > 0 }">{{ label }}</span>
      <template v-if="model.length"><span>:</span><span class="max-w-40 truncate font-medium">{{ summary }}</span></template>
      <X v-if="model.length" class="ml-0.5 size-3.5 opacity-70 hover:opacity-100" @click.stop="model = []" />
      <ChevronDown v-else class="size-3.5 opacity-60" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent align="start" :side-offset="6" class="card z-50 w-64 p-1.5 shadow-xl">
        <input v-if="options.length > 8" v-model="q" class="input mb-1.5 h-8" placeholder="Tìm…" />
        <div class="max-h-72 overflow-y-auto scroll-thin">
          <button
            v-for="o in shown"
            :key="o.value"
            class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-surface-2"
            @click="toggle(o.value)"
          >
            <span class="flex size-4 shrink-0 items-center justify-center rounded border" :class="model.includes(o.value) ? 'border-brand-600 bg-brand-600 text-white' : 'border-line'">
              <Check v-if="model.includes(o.value)" class="size-3" />
            </span>
            <slot name="option" :option="o">{{ o.label }}</slot>
          </button>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
