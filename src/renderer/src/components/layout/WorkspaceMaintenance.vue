<script setup lang="ts">
import { ref } from 'vue'
import { useWorkspaceStore } from '../../stores/workspace.store'

const workspace = useWorkspaceStore()
const templateOpen = ref(false)
function toggleTemplate() {
  templateOpen.value = !templateOpen.value
  if (templateOpen.value) void workspace.loadDailyTemplate()
}
</script>

<template>
  <section class="border-t border-gray-300 pt-2 space-y-2 text-xs">
    <div class="grid grid-cols-2 gap-1.5">
      <button class="border border-gray-300 px-1 py-1" :disabled="workspace.maintenanceBusy" @click="workspace.backupWorkspace()">备份工作区</button>
      <button class="border border-gray-300 px-1 py-1" :disabled="workspace.maintenanceBusy" @click="workspace.restoreWorkspaceBackup()">恢复到新目录</button>
      <button class="border border-gray-300 px-1 py-1" :disabled="workspace.maintenanceBusy" @click="workspace.checkWorkspace()">检查工作区</button>
      <button class="border border-gray-300 px-1 py-1" :disabled="workspace.maintenanceBusy" @click="workspace.checkWorkspace(true)">重建索引</button>
      <button class="border border-gray-300 px-1 py-1" :disabled="workspace.maintenanceBusy" @click="workspace.transferMarkdown('', false)">导入 Markdown 目录</button>
      <button class="border border-gray-300 px-1 py-1" :disabled="workspace.maintenanceBusy" @click="workspace.transferMarkdown('', true)">导出笔记和附件</button>
      <button class="border border-gray-300 px-1 py-1" :disabled="workspace.maintenanceBusy" @click="toggleTemplate">日记模板</button>
    </div>
    <form v-if="templateOpen" class="space-y-1" @submit.prevent="workspace.saveDailyTemplate()">
      <label for="daily-template">Markdown 正文，可用 <code v-text="'{{date}}'" /> 代表日期</label>
      <textarea id="daily-template" v-model="workspace.dailyTemplate" rows="6" class="w-full border border-gray-300 p-1" />
      <button type="submit" class="border border-gray-300 px-2 py-1" :disabled="workspace.maintenanceBusy">保存模板</button>
    </form>
    <p v-if="workspace.maintenanceBusy" role="status">正在处理…</p>
    <div v-if="workspace.maintenanceReport" class="border border-gray-300 p-2">
      <p>已索引 {{ workspace.maintenanceReport.indexed }} / {{ workspace.maintenanceReport.documents }} 篇笔记，发现 {{ workspace.maintenanceReport.issues.length }} 项问题。</p>
      <p v-if="workspace.maintenanceReport.recovered">已从中断的操作重新核对索引（{{ workspace.maintenanceReport.recovered }}）。</p>
      <ul class="max-h-40 overflow-auto divide-y divide-gray-200">
        <li v-for="(issue, index) in workspace.maintenanceReport.issues" :key="index" class="py-1 break-all">
          <strong>{{ issue.kind }}</strong> {{ issue.path }} · {{ issue.detail }}
        </li>
      </ul>
    </div>
  </section>
</template>
