<script setup lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'

const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'outline'
    size?: 'sm' | 'md' | 'lg' | 'icon'
    type?: 'button' | 'submit'
    disabled?: boolean
    class?: string
  }>(),
  { variant: 'secondary', size: 'md', type: 'button' },
)

const cls = computed(() =>
  cn(
    'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4',
    {
      primary: 'bg-brand-600 text-white shadow-sm hover:bg-brand-700',
      secondary: 'border border-line bg-surface text-ink shadow-sm hover:bg-surface-2',
      outline: 'border border-brand-600 text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:border-brand-400 dark:hover:bg-brand-900',
      ghost: 'text-ink hover:bg-surface-2',
      danger: 'bg-red-600 text-white shadow-sm hover:bg-red-700',
      success: 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700',
    }[props.variant],
    { sm: 'h-8 px-2.5 text-[13px]', md: 'h-9 px-3.5 text-sm', lg: 'h-11 px-5 text-[15px]', icon: 'size-9' }[props.size],
    props.class,
  ),
)
</script>

<template>
  <button :type="type" :disabled="disabled" :class="cls"><slot /></button>
</template>
