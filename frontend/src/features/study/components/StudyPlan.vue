<script setup lang="ts">
import { reactive, ref } from 'vue'
import { planStudy, type Project } from '@/api/client'
import { ymd } from '@/lib/dates'
import { t } from '@/lib/i18n'
import { store } from '@/lib/storage'

// Lernplan neu verteilen: ab wann, wie viel am Tag, wie lange je Thema.
const props = defineProps<{ modules: Project[] }>()

const saved = (() => {
  try {
    return JSON.parse(store.get('kairo-study-plan') || '{}')
  } catch {
    return {}
  }
})()
const form = reactive({
  from: ymd(new Date()),
  start: (saved.start as string) || '10:00',
  hours: (saved.hours as number) || 4,
  topics: { ...(saved.topics as Record<string, number>) },
  laterFrom: (saved.laterFrom as string) || '',
  laterStart: (saved.laterStart as string) || '18:00',
  laterHours: (saved.laterHours as number) || 1,
})
const busy = ref(false)
const message = ref('')

async function submit() {
  if (!confirm(t('Alle künftigen Lerntermine werden ersetzt. Fortfahren?'))) return
  busy.value = true
  message.value = ''
  store.set('kairo-study-plan', JSON.stringify(form))
  const perDay = Math.round(form.hours * 60)
  try {
    const r = await planStudy({
      from: form.from,
      start: form.start,
      minutes_per_day: perDay,
      topic_minutes: Object.fromEntries(props.modules.map((m) => [m.id, form.topics[m.id] || 60])),
      ...(form.laterFrom && {
        later_from: form.laterFrom,
        later_start: form.laterStart,
        later_minutes_per_day: Math.round(form.laterHours * 60),
      }),
    })
    const lines = [t('{n} Lerntermine angelegt.', { n: r.blocks })]
    for (const [name, n] of Object.entries(r.unplaced))
      lines.push(t('{name}: {n} Themen passen nicht mehr vor die Prüfung.', { name, n }))
    if (r.skipped)
      lines.push(t('Für {n} Blöcke war neben deinen Terminen kein Platz.', { n: r.skipped }))
    if (r.needed_minutes > perDay)
      lines.push(t('Für alles bräuchtest du {h} Stunden am Tag.', { h: r.needed_minutes / 60 }))
    message.value = lines.join(' ')
  } catch (e) {
    message.value = e instanceof Error ? e.message : String(e)
  }
  busy.value = false
}
</script>

<template>
  <details class="sp">
    <summary>{{ $t('Lernplan verschieben') }}</summary>
    <form @submit.prevent="submit">
      <label>
        <span class="lbl">{{ $t('Weiter ab') }}</span>
        <input v-model="form.from" class="input" type="date" required />
      </label>
      <label>
        <span class="lbl">{{ $t('Beginn') }}</span>
        <input v-model="form.start" class="input" type="time" required />
      </label>
      <label>
        <span class="lbl">{{ $t('Stunden am Tag') }}</span>
        <input
          v-model.number="form.hours"
          class="input"
          type="number"
          min="0.5"
          max="12"
          step="0.5"
          required
        />
      </label>
      <label>
        <span class="lbl">{{ $t('Andere Zeiten ab (optional)') }}</span>
        <input v-model="form.laterFrom" class="input" type="date" />
      </label>
      <template v-if="form.laterFrom">
        <label>
          <span class="lbl">{{ $t('Dann Beginn') }}</span>
          <input v-model="form.laterStart" class="input" type="time" required />
        </label>
        <label>
          <span class="lbl">{{ $t('Dann Stunden am Tag') }}</span>
          <input
            v-model.number="form.laterHours"
            class="input"
            type="number"
            min="0.5"
            max="12"
            step="0.5"
            required
          />
        </label>
      </template>
      <label v-for="m in modules" :key="m.id">
        <span class="lbl">{{ $t('Minuten je Thema: {name}', { name: m.name }) }}</span>
        <input
          v-model.number="form.topics[m.id]"
          class="input"
          type="number"
          min="15"
          max="600"
          step="5"
          placeholder="60"
        />
      </label>
      <button type="submit" class="btn btn-secondary" :disabled="busy">
        {{ $t('Neu verteilen') }}
      </button>
    </form>
    <p v-if="message" role="status">{{ message }}</p>
  </details>
</template>

<style scoped>
.sp {
  margin-bottom: 16px;
}
.sp summary {
  cursor: pointer;
  color: var(--tx-secondary);
  font-size: var(--fs-m);
}
.sp form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  align-items: end;
  gap: 12px;
  margin-top: 10px;
}
.sp label {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.sp p {
  color: var(--tx-secondary);
  font-size: var(--fs-m);
}
</style>
