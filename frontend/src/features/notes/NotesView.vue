<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { listProjects, type Project } from '@/api/client'
import { PANES, useNotesState, type Pane } from './composables/useNotesState'
import NotesConflictDialog from './components/NotesConflictDialog.vue'
import NotesEditorPane from './components/NotesEditorPane.vue'
import NotesSidebar from './components/NotesSidebar.vue'
import StudyPanel from '@/features/study/components/StudyPanel.vue'
import { under } from '@/lib/noteFiles'
import './notesView.css'

const {
  tree,
  allFiles,
  obsidianDrawings,
  converting,
  converted,
  convertDrawings,
  paths,
  shown,
  split,
  focus,
  visible,
  bufs,
  docKind,
  setDocEd,
  docDirtyFlag,
  drawingRev,
  isDirty,
  conflict,
  saving,
  error,
  errorPane,
  treeOpen,
  toggleTree,
  ratio,
  startResize,
  nudge,
  toggleSplit,
  swapPane,
  ctx,
  onPickUploads,
  headings,
  openFile,
  openDrawing,
  createNoteFromLink,
  uploaded,
  templates,
  useTemplate,
  save,
  reload,
  treeLoaded,
  restored,
} = useNotesState(showQuiz)

const modules = ref<Project[]>([])
onMounted(async () => {
  try {
    modules.value = (await listProjects()).filter(
      (p) => p.kind === 'MODULE' && p.status === 'ACTIVE',
    )
  } catch {
    // ohne Module fehlt nur das Quiz-Symbol
  }
})

// Dateien im Ordner eines Uni-Moduls haben ein Quiz in der Seitenleiste.
const moduleOf = (p: string | null) =>
  p && /\.(md|pdf)$/i.test(p)
    ? modules.value.find((m) => m.notes_folder && under(p, m.notes_folder))
    : undefined
const tab = ref<'files' | 'quiz'>('files')
const picked = ref('') // geteilte Ansicht: Das Quiz bleibt bei seiner Datei, auch wenn man daneben in die Notiz klickt
const quizFile = computed(() => {
  const open = [focus.value, ...PANES].filter(visible).map((pn) => paths[pn])
  const path = open.includes(picked.value) ? picked.value : open.find(moduleOf)
  const module = moduleOf(path ?? null)
  return path && module ? { path, moduleId: module.id } : null
})
const shownTab = computed({
  get: () => (quizFile.value ? tab.value : 'files'),
  set: (v) => {
    tab.value = v
    if (v === 'quiz') picked.value = quizFile.value?.path ?? ''
  },
})
function showQuiz(path: string) {
  picked.value = path
  tab.value = 'quiz'
  if (!treeOpen.value) toggleTree()
}
const quizOpen = (path: string | null) =>
  treeOpen.value && shownTab.value === 'quiz' && quizFile.value?.path === path
function toggleQuiz(path: string) {
  if (quizOpen(path)) tab.value = 'files'
  else showQuiz(path)
}

function onActivatePane(pane: Pane) {
  focus.value = pane
}
</script>

<template>
  <div class="notes" :class="{ shut: !treeOpen, quiz: shownTab === 'quiz' }">
    <NotesSidebar
      v-model:tab="shownTab"
      :tree-open="treeOpen"
      :tree="tree"
      :loaded="treeLoaded"
      :ctx="ctx"
      :has-quiz="!!quizFile"
      @pick="onPickUploads"
      @close="toggleTree"
    >
      <template #quiz>
        <KeepAlive :max="5">
          <StudyPanel
            v-if="quizFile && shownTab === 'quiz'"
            :key="quizFile.path"
            :path="quizFile.path"
            :module-id="quizFile.moduleId"
          />
        </KeepAlive>
      </template>
    </NotesSidebar>

    <div
      class="eds"
      :class="{ split }"
      :style="
        split
          ? { gridTemplateColumns: `minmax(0, ${ratio}fr) minmax(0, ${1 - ratio}fr)` }
          : undefined
      "
    >
      <NotesEditorPane
        v-for="pn in PANES"
        :key="pn"
        :pane="pn"
        :restored="restored"
        :path="paths[pn]"
        :buf="bufs[pn]"
        :is-dirty="isDirty(pn)"
        :saving="saving"
        :split="split"
        :shown="shown"
        :focus="focus"
        :tree-open="treeOpen"
        :visible="visible(pn)"
        :error="error"
        :error-pane="errorPane"
        :obsidian-drawings="obsidianDrawings"
        :converted="converted"
        :converting="converting"
        :templates="templates"
        :all-files="allFiles"
        :heading="headings[pn]"
        :drawing-rev="drawingRev"
        :doc-kind="docKind"
        :has-quiz="!!moduleOf(paths[pn])"
        :quiz-open="quizOpen(paths[pn])"
        :other="paths[pn === 'note' ? 'doc' : 'note']"
        @activate-pane="onActivatePane"
        @toggle-tree="toggleTree"
        @toggle-split="toggleSplit"
        @toggle-quiz="toggleQuiz(paths[pn]!)"
        @swap="swapPane"
        @save="save"
        @reload="reload"
        @convert-drawings="convertDrawings"
        @close-converted="converted = null"
        @use-template="useTemplate"
        @update-text="bufs[pn].text = $event"
        @uploaded="uploaded"
        @error="error = $event"
        @open-drawing="openDrawing"
        @open-note="openFile"
        @create-note="createNoteFromLink"
        @set-doc-ed="setDocEd"
        @doc-dirty="docDirtyFlag = $event"
      />
      <div
        v-if="split"
        class="ed-split"
        role="separator"
        aria-orientation="vertical"
        :aria-label="$t('Breite der Hälften')"
        tabindex="0"
        :aria-valuenow="Math.round(ratio * 100)"
        aria-valuemin="25"
        aria-valuemax="75"
        :style="{ left: `${ratio * 100}%` }"
        @pointerdown="startResize"
        @keydown.left.prevent="nudge(-0.05)"
        @keydown.right.prevent="nudge(0.05)"
      />
    </div>

    <NotesConflictDialog
      :open="!!conflict"
      :path="paths[conflict ?? 'note'] ?? ''"
      @close="conflict = null"
      @reload="conflict && reload(conflict)"
      @save="conflict && save(true, conflict)"
    />
  </div>
</template>
