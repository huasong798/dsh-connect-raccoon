# 隐私与权限说明

本插件把商汤小浣熊（`https://xiaohuanxiong.com`）接入 DeepSeek Harness。
插件不收集遥测，不接入统计服务，不向小浣熊以外的主机发送数据。

## 读取和保存的数据

- **扫码登录凭据**：`accessToken`、`refreshToken` 与过期时间保存在 DSH 凭据库的记录 `credentialKey('dsh-connect-raccoon', 'account')`，不写入插件自己的 JSON 文件。点击卡片「退出登录」会删除该记录。
- **桌面端登录态（后备）**：如果 DSH 凭据库中没有扫码保存的账号，插件只读桌面端已有的 `auth.json` 换取当前访问令牌；默认位置为 `%USERPROFILE%\\.office-raccoon\\agent\\config\\auth.json`，可用配置项 `authFile` 或环境变量 `DSH_CONNECT_RACCOON_AUTH_FILE` 覆盖。插件不会修改该文件。
- **账号与积分**：昵称、ID、手机号掩码与积分余额只在进程内缓存 10 秒并展示在设置卡片，不写入磁盘。
- **模型目录与模型开关**：缓存位于 `<profile>/.dsh-connect-raccoon/state/catalog.json` 与 `settings.json`；可用环境变量 `DSH_CONNECT_RACCOON_DATA_DIR` 覆盖数据目录。
- **聊天内容与附件**：消息、系统提示词、工具调用和图片附件只在请求期间经进程内转发到小浣熊的 `/api/web/llm/v2/chat/completions`，插件不把聊天正文写入自己的磁盘文件。

## 网络目的地

- `https://xiaohuanxiong.com`：扫码登录、登录确认、刷新会话、用户信息、积分、登录奖励、模型目录和聊天。
- 不启动回环 HTTP 转发服务，不监听本地端口。

## 使用的 DSH 能力

- `llm`：注册 `raccoon` 供应商、适配器与可配置供应商。
- `credentials`（可选）：保存/读取/删除扫码登录凭据；没有该服务的精简 headless 配置仍可使用桌面端登录态。
- `webServer`（可选）：为设置卡片提供本机路由。
- `slots`（浏览器端）：在「设置 → 插件设置」注册设置卡片。

设置路由只接受回环 Host/Origin；写操作还要求进程内随机生成的 `x-dsh-connect-raccoon-key`。

## 用户控制

- 退出登录：删除扫码保存的 DSH 凭据；桌面端登录态请在桌面端自行退出。
- 停用插件：配置 `enabled: false` 后不注册供应商、不加载模型、不挂载卡片路由。
- 清理缓存：停止 DSH 后删除 `<profile>/.dsh-connect-raccoon/`。
