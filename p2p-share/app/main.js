import { createApp } from 'vue'
import AntDesignVue from 'ant-design-vue'
import 'ant-design-vue/dist/reset.css'
import './app/globals.css'

import App from './App.vue'
import router from './router'

const app = createApp(App)

app.use(AntDesignVue)
app.use(router)

app.mount('#app')
