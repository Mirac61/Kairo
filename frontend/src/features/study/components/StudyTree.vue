<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import type { StudyTopic } from '@/api/client'
import { t } from '@/lib/i18n'
import {
  cellWidth,
  nodeState,
  shortName,
  splitName,
  topicStage,
  treeRows,
  unmet,
} from '@/lib/study'

// Skill-Tree im Stil der App. Die Anordnung kommt aus treeRows; waagerecht wird sie in Prozent gesetzt und
// wächst mit dem Platz, darum muss nichts im DOM gemessen werden. Neue Knotenarten (z. B. Boss-Quiz) brauchen
// hier eine Klasse und eine Zeile Text.
const props = defineProps<{ topics: StudyTopic[]; next?: string; today: string }>()

const H = 96
const GAP_Y = 44
const STRETCH = 2.3 // die Karten selbst wachsen nur bis 200px, der Rest wird Abstand

const mastered = computed(() => props.topics.filter((x) => x.mastered_on).length)

const STAGES = computed(() => [
  t('Neu'),
  t('Angefangen'),
  t('Bestanden'),
  t('Sitzt'),
  t('Sitzt sicher'),
])
const legend = computed(() => [
  t('Angefangen'),
  t('Bestanden (ab 60 %)'),
  t('Sitzt (7 Tage)'),
  t('Sitzt sicher (30 Tage)'),
])

const node = (topic: StudyTopic) => {
  const state = nodeState(topic, props.topics)
  const stage = topicStage(topic)
  const card = splitName(shortName(topic, props.topics))
  const first = unmet(topic, props.topics)
    .map((o) => splitName(shortName(o, props.topics)))
    .map((c) => c.no || c.name)
  const text = topic.missing
    ? t('Datei fehlt')
    : stage && topic.due <= props.today
      ? t('Heute dran')
      : stage
        ? STAGES.value[stage]!
        : state === 'later'
          ? t('Erst {names}', { names: first.join(', ') })
          : topic.id === props.next
            ? t('Als Nächstes')
            : t('Neu')
  // Auf der Karte steht bei gesperrten Themen nur ein Schloss mit der ersten Voraussetzung, sonst wird es am Handy zu eng.
  const locked = !topic.missing && !stage && state === 'later'
  const more = first.length > 1 ? ` +${first.length - 1}` : ''
  const progress = stage
    ? `, ${t('Stufe {n} von 4', { n: stage })}, ${t('Zuletzt {n} %', { n: topic.last_score })}`
    : ''
  return {
    ...card,
    topic,
    state,
    stage,
    locked,
    text: locked ? first[0]! + more : text,
    label: `${topic.name}, ${text}${progress}`,
    style: {},
  }
}

const tree = computed(() => {
  const { rows, width, loose } = treeRows(props.topics)
  const at = new Map<string, { x: number; mastered: boolean }>()
  const edges: { key: string; d: string; done: boolean }[] = []
  const nodes = rows.flatMap((row, depth) => {
    const y = depth * (H + GAP_Y)
    for (const c of row) {
      const later = nodeState(c.topic, props.topics) === 'later'
      let from = { x: 0, mastered: false }
      for (const k of c.above) {
        from = at.get(k)!
        const half = GAP_Y / 2
        const curve = `M${from.x} ${y - GAP_Y}C${from.x} ${y - half} ${c.x} ${y - half} ${c.x} ${y}`
        edges.push({
          key: `${k}-${c.key}`,
          d: c.lane ? `${curve}v${H}` : curve,
          done: from.mastered && !later, // hell ist nur der Weg, der schon offen steht
        })
      }
      at.set(c.key, { x: c.x, mastered: c.lane ? from.mastered : !!c.topic.mastered_on })
    }
    return row
      .filter((c) => !c.lane)
      .map((c) => ({
        ...node(c.topic),
        style: {
          top: `${y}px`,
          left: `${(100 * c.x) / width}%`,
          width: `${(100 * cellWidth(c)) / width}%`,
        },
      }))
  })
  const height = rows.length * (H + GAP_Y) - GAP_Y
  return { nodes, edges, width, height, loose: loose.map(node) }
})

const groups = computed(() =>
  [
    {
      key: 'tr-map',
      nodes: tree.value.nodes,
      style: {
        width: `clamp(${tree.value.width}px, 100%, ${tree.value.width * STRETCH}px)`,
        height: `${tree.value.height}px`,
      },
    },
    { key: 'tr-loose', nodes: tree.value.loose, style: {} },
  ].filter((g) => g.nodes.length),
)

// Passt der Baum nicht in die Breite, soll wenigstens das nächste Thema zu sehen sein.
const root = ref<HTMLElement>()
onMounted(() => {
  const el = root.value?.querySelector<HTMLElement>('.tr-map .next')
  const box = el?.closest('.tr-scroll')
  if (el && box) box.scrollLeft = el.offsetLeft + (el.offsetWidth - box.clientWidth) / 2
})
</script>

<template>
  <div ref="root" class="tr">
    <span
      class="tr-bar"
      role="progressbar"
      :aria-label="$t('Fortschritt')"
      aria-valuemin="0"
      :aria-valuemax="topics.length"
      :aria-valuenow="mastered"
    >
      <i :style="{ width: `${(100 * mastered) / topics.length}%` }" />
    </span>

    <div v-for="g in groups" :key="g.key" class="tr-scroll">
      <h3 v-if="g.key === 'tr-loose' && groups.length > 1" class="tr-h">
        {{ $t('Ohne Verbindung') }}
      </h3>
      <div :class="g.key" :style="g.style">
        <svg
          v-if="g.key === 'tr-map'"
          :viewBox="`0 0 ${tree.width} ${tree.height}`"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path v-for="e in tree.edges" :key="e.key" :d="e.d" :class="{ done: e.done }" />
        </svg>
        <RouterLink
          v-for="n in g.nodes"
          :key="n.topic.id"
          class="tr-node"
          :class="[n.state, { next: n.topic.id === next }]"
          :style="n.style"
          :title="n.label"
          :aria-label="n.label"
          :to="{ path: '/notes', query: { open: n.topic.path, quiz: '1' } }"
        >
          <span class="tr-top">
            <span v-if="n.no">{{ n.no }}</span>
            <span class="tr-text"
              ><svg v-if="n.locked" class="ic"><use href="#i-lock" /></svg>{{ n.text }}</span
            >
          </span>
          <span class="tr-name">{{ n.name }}</span>
          <span class="tr-steps"><i v-for="i in 4" :key="i" :class="{ on: i <= n.stage }" /></span>
        </RouterLink>
      </div>
    </div>

    <div class="tr-legend">
      <p>
        {{
          $t(
            'Die Striche zeigen, wie fest ein Thema sitzt. Je öfter du das Quiz bestehst, desto länger wird die Pause bis zur nächsten Wiederholung.',
          )
        }}
      </p>
      <span v-for="(name, i) in legend" :key="name">
        <span class="tr-steps" aria-hidden="true"
          ><i v-for="k in 4" :key="k" :class="{ on: k <= i + 1 }"
        /></span>
        {{ name }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.tr-bar {
  display: block;
  height: 4px;
  border-radius: var(--r-pill);
  background: var(--bg-3);
  overflow: hidden;
}
.tr-bar i {
  display: block;
  height: 100%;
  background: var(--a-blue-hi);
  transition: width var(--dur-fold) var(--ease-fold);
}
.tr-scroll {
  overflow-x: auto;
  padding: 20px 4px 4px;
}
.tr-map {
  position: relative;
  margin: 0 auto;
}
.tr-map > svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: var(--br-default);
  stroke-width: 1.5;
}
.tr-map > svg path {
  vector-effect: non-scaling-stroke;
}
.tr-map > svg .done {
  stroke: var(--a-blue-hi);
}
.tr-h {
  margin: 0 0 8px;
  color: var(--tx-muted);
  font: 500 var(--fs-s)/1.3 var(--font-ui);
}
.tr-loose {
  display: grid;
  grid-template-columns: repeat(auto-fill, 160px);
  gap: 16px;
}
.tr-node {
  container-type: inline-size;
  box-sizing: border-box;
  height: 96px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px;
  border: 1px solid var(--br-default);
  border-radius: var(--r-l);
  background: var(--bg-card);
  color: var(--tx-primary);
  text-decoration: none;
  transition:
    border-color var(--dur) var(--ease),
    background var(--dur) var(--ease);
}
.tr-map .tr-node {
  position: absolute;
  max-width: 200px;
  translate: -50%;
}
.tr-node.later {
  border-color: var(--br-subtle);
  color: var(--tx-muted);
}
/* Ohne Hover trägt nur das nächste Thema den Akzent am Rand. */
.tr-node.next {
  border-color: var(--a-blue-hi);
}
/* Nach .later und .next, damit es bei allen Karten gewinnt */
.tr-node:hover {
  border-color: var(--a-blue-hi);
  background: color-mix(in srgb, var(--a-blue-hi) 10%, var(--bg-card));
  color: var(--tx-primary);
}
.tr-top {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  color: var(--tx-muted);
  font: 400 var(--fs-s)/1.2 var(--font-ui);
  white-space: nowrap;
}
.tr-text {
  overflow: hidden;
  text-overflow: ellipsis;
}
.tr-text .ic {
  width: 11px;
  height: 11px;
  margin-right: 4px;
  vertical-align: -1px;
}
.next .tr-text {
  color: var(--a-blue-tx);
}
.tr-name {
  overflow: hidden;
  font: 500 var(--fs-l)/1.2 var(--font-ui);
  hyphens: auto;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
}
.tr-steps {
  display: flex;
  gap: 3px;
}
.tr-node .tr-steps {
  margin-top: auto;
}
.tr-steps i {
  flex: 1;
  height: 4px;
  border-radius: var(--r-pill);
  background: var(--bg-3);
}
.tr-steps i.on {
  background: var(--a-blue-hi);
}
.tr-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
  margin-top: 28px;
  padding-top: 14px;
  border-top: 1px solid var(--br-subtle);
  color: var(--tx-muted);
  font: 400 var(--fs-s)/1.4 var(--font-ui);
}
.tr-legend p {
  flex-basis: 100%;
  margin: 0;
}
.tr-legend > span {
  display: flex;
  align-items: center;
  gap: 8px;
}
.tr-legend .tr-steps {
  width: 44px;
}
/* Schmale Karte (Handy) */
@container (max-width: 120px) {
  .tr-top {
    font-size: var(--fs-xs);
  }
  .tr-name {
    font-size: var(--fs-m);
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }
}
@media (max-width: 720px) {
  .tr-node {
    gap: 4px;
    padding: 9px;
  }
}
</style>
