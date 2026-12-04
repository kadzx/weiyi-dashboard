import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import PreviewView from './views/PreviewView.vue'
import './styles/main.css'

const query = new URLSearchParams(location.search)
const preview = query.get('preview')
const app = preview ? createApp(PreviewView, { id: preview, blockId: query.get('block') ?? undefined }) : createApp(App)
app.use(createPinia())
app.mount('#app')
