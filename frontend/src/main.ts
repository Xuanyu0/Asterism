import { createApp } from 'vue'
import App from './App.vue'
import router from './router'

// 副作用导入：挂载 window.bootstrapDevTools
import '@/dev/bootstrap'
// 副作用导入：挂载 window.panLatency
import '@/dev/pan_latency'

import 'katex/dist/katex.min.css'

import './assets/main.css'
import './assets/ui-components.css'

const app = createApp(App)

app.use(router)

app.mount('#app')
