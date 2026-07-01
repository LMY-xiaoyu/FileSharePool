# P2P 点对点文件分享 - Vue 版本

基于 Vue 3 + Ant Design Vue + Vite 的 P2P 文件分享前端应用。

## 技术栈

- **前端框架**: Vue 3
- **UI 组件库**: Ant Design Vue
- **构建工具**: Vite
- **状态管理**: Pinia (可选)
- **路由**: Vue Router
- **样式**: Tailwind CSS
- **实时通信**: Socket.io-client

## 项目结构

```
p2p-share-vue/
├── app/
│   ├── components/      # Vue 组件
│   │   ├── FileSelector.vue
│   │   └── FileItem.vue
│   ├── views/           # 页面组件
│   │   ├── HomeView.vue
│   │   └── RoomView.vue
│   ├── lib/             # 工具库
│   │   └── signal-client.js
│   ├── App.vue          # 根组件
│   ├── main.js          # 入口文件
│   ├── router.js        # 路由配置
│   └── globals.css      # 全局样式
├── public/              # 静态资源
├── index.html           # HTML 模板
├── vite.config.js       # Vite 配置
├── tailwind.config.js   # Tailwind CSS 配置
├── postcss.config.js    # PostCSS 配置
├── package.json         # 项目配置
└── .env.example         # 环境变量示例
```

## 安装与运行

### 安装依赖

```bash
npm install
```

### 运行开发服务器

```bash
npm run dev
```

### 构建生产版本

```bash
npm run build
```

### 预览生产版本

```bash
npm run preview
```

## 环境变量

复制 `.env.example` 文件为 `.env`，并根据需要修改配置：

```bash
VITE_SIGNALING_SERVER=http://localhost:3001
```

## 功能特性

- 创建和加入房间
- 文件选择和上传
- 实时文件列表同步
- 在线用户列表
- 文件下载

## 信令服务器

需要配合 Go 信令服务器运行：

```
https://github.com/your-username/signaling-server-go
```

服务器地址默认为 `http://localhost:3001`。

## 许可证

MIT
