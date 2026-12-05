import { createPinia } from 'pinia'
import { createApp } from 'vue'
import { skUi } from 'sk-ui'
import App from './App.vue'
import { brand } from './brand'
import { router } from './router'
import './styles/main.css'

createApp(App).use(createPinia()).use(router).use(skUi, { brand }).mount('#app')
