# DSH Connect 商汤小浣熊

把 **商汤小浣熊（Raccoon Work，xiaohuanxiong.com）** 的模型与账号积分接入 DeepSeek Harness。安装并启用后，模型选择器出现 **商汤小浣熊**，设置里出现同名卡片。

带 `v0.3.0` 起，本插件把 [@jamesguooo/dsh-raccoon-connect](https://github.com/nk6tnyvw2z-pixel/dsh-raccoon-connect) 的账号、扫码登录、积分、模型启停与设置卡片能力移植过来并适配；**聊天请求仍由本仓库自己的、更轻的进程内直连请求框架完成**，没有本地回环 OpenAI shim。移植部分按 MIT 许可保留署名，见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。

## 功能

- **微信扫码登录**：在设置卡片点「扫码登录」，用微信扫描二维码并在手机确认；二维码过期/取消会自动换新，登录成功后卡片自动刷新。另保留桌面端只读登录态作为后备。
- **账号与积分**：显示昵称、ID、手机号（上游掩码）、可用积分及奖励/每日/会员/充值构成；支持领取登录奖励、刷新与退出扫码账号。
- **模型目录管理**：每轮刷新拉取实时目录与倍率、促销、上下文/输出上限、视觉与思考档位；在卡片里逐项启用/停用、全部启用/全部停用或手动刷新。
- **模型选择器集成**：模型带倍率或促销徽标（免费、限时折扣）；按目录声明提供 Off/Minimal/Low/Medium/High/Max 中模型实际支持的档位。
- **原生思考档位**：请求体使用 `raccoon_thinking_level`（`level_1`–`level_5`），不再发送错误的 `reasoning_effort`；选择 Off 时不发送档位字段。
- **流式对话与工具调用**：直接使用 DSH 维护的 pi-ai 转换层与本插件传输包装层，支持 SSE 文本、思考内容、tool_calls 往返和图片附件。
- **风控退避**：`200109` 是账号级临时限制，不是普通限流。命中后整个插件（聊天与账号/目录刷新）共享 **3 小时本地冷却**，不会再自动重试；后续请求在本地得到清晰提示，不触达上游。
- **可配置刷新**：默认 6 小时；刷新失败按 2 的幂退避（最长 24 小时，±10% 抖动），成功后恢复。
- **凭据安全**：DSH 凭据库存放扫码凭据；错误信息对 token/邮箱脱敏；设置路由仅回环地址且写操作校验进程内随机键。
- **无回环 shim**：入站只读取配置/凭据，直接向小浣熊网关发起 HTTPS，不监听本地端口。

## 安装

要求：DSH 桌面版或 CLI `0.3.0-rc.3` 及以上（上界 `<0.4.0-0` 已测），Node `^22.19.0 || >=24.0.0`。

在 DSH 的 **插件（Plugins）→ + 添加插件** 粘贴：

```text
https://github.com/huasong798/dsh-connect-raccoon.git
```

或从本地目录安装：

```sh
git clone https://github.com/huasong798/dsh-connect-raccoon.git
dsh plugin --profile desktop add ./dsh-connect-raccoon
```

启用并刷新 DSH 页面；必要时重启 DSH。

## 使用

1. 打开 **设置 → 插件设置 → 商汤小浣熊**。
2. 未扫码时点 **扫码登录**（需微信手机端）；也可以直接使用已登录的商汤小浣熊桌面端，无需重复扫码。
3. 登录后在 **模型** 标签页勾选要启用的模型。
4. 回到对话，在模型选择器选 **商汤小浣熊** 下的模型开始对话。将按目录倍率消耗该账号积分。

若设置卡片里的兜底目录或促销标签比官网旧，点一下刷新或等联网成功后更新。

## 配置

在 `cordis.patch.yml` 或插件设置表单中修改：

| 配置项 | 默认值 | 说明 |
|---|---|---|
| `enabled` | `true` | 是否挂载整个插件（provider、模型、卡片路由）；关闭后模型与卡片都不出现 |
| `authFile` | `""` | 桌面端只读凭据路径后备；扫码保存到 DSH 凭据库的账号优先 |
| `refreshIntervalHours` | `6` | 目录/积分自动刷新间隔（小时整数 1–168），失败退避最长 24 小时 |

```yaml
- id: dsh-connect-raccoon
  name: dsh-connect-raccoon
  config:
    enabled: true
    authFile: ""
    refreshIntervalHours: 6
```

环境变量：

- `DSH_CONNECT_RACCOON_AUTH_FILE`：桌面端凭据文件路径（`authFile` 为空时生效）。
- `DSH_CONNECT_RACCOON_DATA_DIR`：覆盖缓存/模型设置目录（旧名 `DSH_RACCOON_DATA_DIR` 兼容）。
- 默认缓存：`<profile>/.dsh-connect-raccoon/state/`；扫码凭据在 DSH 凭据库记录 `dsh-connect-raccoon/account`。

## 请求框架（本仓库保留的部分）

`lib/request-adapter.js` + `lib/transport.js` + `lib/restrictions.js` + `lib/gateway.js`：

1. PiAiAdapter 直接调用小浣熊网关，无本地转发端口和共享密钥。
2. `thinkingLevelMap` 把 DSH 档位映射到模型的 `level_N`，`onPayload` 改写为 `raccoon_thinking_level`。
3. 自定义重试策略明确排除 `RATE_LIMIT`；普通网络/服务端瞬时错误最多重试 2 次。
4. `200109` 由同一个账号级 guard 监听并通知账号客户端，使后台目录/积分/奖励也全部停止。
5. `fetchRaccoonCatalog` 与目录缓存共用同一上游，失败时保留上次成功目录。

## 验证状态

- **单元测试**：29 项通过（目录归一化、思考映射、凭据错误、网关错误分类、请求体改写、200109 冷却、刷新退避、旧目录促销隐藏、账号目录适配）。
- **隔离 DSH 实测（全 mock 上游，不消耗真实积分）**：
  - 扫码登录接口流程（begin → poll → 凭据库保存 → 状态刷新、积分、奖励、退出登录）。
  - 真实 DSH Web UI 中设置卡片可显示并走通扫码登录与积分展示。
  - 模型逐项关闭/开启后目录快照即时更新，适配器的 `getModels()` 直接读取该实时目录。
  - 真实 headless 对话返回模拟模型文本；抓包确认模型档位字段为 `raccoon_thinking_level=level_1`，无 `reasoning_effort`。
  - 模拟 `200109` 后自动请求数被拦截，未出现 5 次重试风暴。
- **未在真实账号复测**：由于测试期间账号被上游临时限制，0.3.0 没有向真实小浣熊发送登录/扫码/聊天请求；解除后应先确认官方桌面端恢复，再保守试用。别把 mock 通过描述成真实可用性保证。

## 风险与限制

- 非官方集成，依赖桌面/Web 客户端内部接口，商汤更新后可能失效；请遵守上游服务条款，账号风险自担。
- 本人没有把小浣熊官方客户端指纹（`AsyncOpenAI/Python`、`X-Stainless-*` 等）用于本仓库的聊天请求。上游仍可能按“非官方客户端访问”触发 `200109`，冷却与不重试只是降低损失，不能保证解封或永不再触发。
- 扫码登录、积分余额/奖励接口由移植的社区实现提供，本仓库仅在 mock 下验证；真实账号可用性待限制解除后确认。
- 未测试 macOS/Linux 桌面端路径，当前仅 Windows。
- 不包含余额账单、生图/生视频工具、联网搜索或账号池自动换号；本版本聚焦单账号接入。

## 开发

```sh
cd dsh-connect-raccoon
node --test tests/*.test.mjs
```

GitHub Actions 会在 Node 22/24 上运行语法检查和全部测试。

## 许可

MIT。移植模块的原版权与许可全文见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。本插件为独立项目，与商汤科技、商汤小浣熊或 DeepSeek 均无关联，未获其背书或授权。
