<script setup lang="ts">
// Platzhalter beim ersten Laden. Die Ansicht gibt ihre Container-Klasse mit (class), damit ihr Raster
// und ihre Handy-Regeln auch hier gelten. Aussehen: .sk* in design.css.
withDefaults(defineProps<{ kind?: 'rows' | 'cards' | 'grid' | 'text'; count?: number }>(), {
  kind: 'rows',
  count: 6,
})
// Wie viele Balken ein Eintrag je Form hat.
const BARS = { rows: 3, cards: 4, grid: 8, text: 1 }
</script>

<template>
  <div class="sk-wrap" :class="`sk-${kind}`" role="status" aria-busy="true">
    <span class="sr-only">{{ $t('Lädt …') }}</span>
    <div v-for="i in count" :key="i" class="sk-item" aria-hidden="true">
      <i v-for="b in BARS[kind]" :key="b" class="sk"></i>
    </div>
  </div>
</template>
