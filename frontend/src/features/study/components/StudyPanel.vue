<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { getStudy, setStudyWeight, type Study, type StudyTopic } from '@/api/client'
import Skeleton from '@/components/Skeleton.vue'
import { useLoader } from '@/composables/useLoader'
import StudyTopicView from './StudyTopicView.vue'

// Überblick zu einer Datei, neben der offenen Datei in der Seitenleiste. Ist sie noch kein Thema des Moduls, wird sie eins.
const props = defineProps<{ path: string; moduleId: string }>()

const study = ref<Study>()
const topic = ref<StudyTopic>()

const { error, load } = useLoader(async () => {
  const find = (s: Study) => s.topics.find((x) => x.path === props.path)
  let s = await getStudy(props.moduleId)
  if (!find(s)) {
    await setStudyWeight(props.moduleId, [props.path], 1)
    s = await getStudy(props.moduleId)
  }
  ;[study.value, topic.value] = [s, find(s)]
})
onMounted(load)
</script>

<template>
  <div>
    <p v-if="error" class="nt-empty" role="alert">{{ error }}</p>
    <StudyTopicView
      v-if="study && topic"
      :topic="topic"
      :module-id="moduleId"
      :jarvis="study.jarvis"
      :exams="study.exams.length"
      @changed="load"
    />
    <Skeleton v-else-if="!error" kind="text" :count="6" />
  </div>
</template>
