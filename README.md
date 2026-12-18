# DSH Connect 商汤小浣熊

把本机已登录的 **商汤小浣熊（Raccoon Work）** 桌面端模型接入 DeepSeek Harness。安装并启用后，DSH 的模型选择器会出现 **商汤小浣熊** 供应商及其模型；无需手动复制 API Key，也不需要另开代理。

## 功能

- 复用本机商汤小浣熊桌面端的登录态，不内置、不上传、不共享凭据；每次请求都会重新读取令牌，桌面端重新登录或切换账号后无需重启插件。
- 自动读取实时模型目录，显示每个模型的**积分倍率**（例如 `GLM-5.3-Flash · x0.20`）；限免与限时折扣模型带对应徽标。
- 目录更新后通知 DSH 立即刷新模型列表，不需要手动刷新页面。
- 自动刷新目录（默认每 6 小时一次）；刷新失败保留上次成功结果，并自动拉长重试间隔（最长 24 小时）。
- 按模型目录声明支持思考档位（Minimal / Low / Medium / High / Max）和默认档位。
- 按模型目录的 `vision` 标签启用图片输入。
- 非个人（组织）账号会像桌面端一样附带 `X-Org-Code` 请求头。
- 调用请求直接发往商汤小浣熊桌面端所用的模型网关，**真实消耗当前登录账号的积分**。
- 停用或卸载插件后，DSH 不再注册 `raccoon` 供应商。

## 前置条件

1. 已安装并登录商汤小浣熊桌面端（在 Windows 上验证于 1.3.3）。
2. 已安装 DeepSeek Harness `0.3.0-rc.3`（开发与验证版本）。
3. 桌面端至少成功登录过一次，以便生成本机凭据。

凭据默认读取：

```text
%USERPROFILE%\.office-raccoon\agent\config\auth.json
```

## 安装

在 DSH 的 **插件（Plugins）** 页面点击 **+ 添加插件**，粘贴仓库地址后安装：

```text
https://github.com/huasong798/dsh-connect-raccoon.git
```

也可以克隆到本地后按目录安装：

```sh
git clone https://github.com/huasong798/dsh-connect-raccoon.git
dsh plugin --profile desktop add ./dsh-connect-raccoon
```

安装后确认插件开关为开启，刷新 DSH 页面或新开一个会话，在会话输入框的模型选择器中选择 **商汤小浣熊**，再选择具体模型。

模型名后的 `x0.20`、`x0.75` 等表示该次调用所展示的**实际倍率**；`x0.00` 表示当前限免。倍率与活动状态来自上游目录，会随目录刷新更新。联网刷新成功之前，插件只使用内置的最近已知模型名单，此时不显示倍率和活动徽标，避免把记住的价格当成当前价格。

## 配置

插件提供三个可选配置项，在 DSH 的插件设置表单或配置的 `cordis.patch.yml` 中修改：

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 是否注册「商汤小浣熊」供应商；关闭后 DSH 不再提供这个模型来源 |
| `authFile` | `""` | 登录凭据文件路径；留空时先读环境变量 `DSH_CONNECT_RACCOON_AUTH_FILE`，再默认读取上面的路径 |
| `refreshIntervalHours` | `6` | 模型目录的自动刷新间隔（小时，1–168） |

```yaml
# ~/.dsh/profiles/desktop/cordis.patch.yml
- id: dsh-connect-raccoon
  name: dsh-connect-raccoon
  config:
    enabled: true
    authFile: ""
    refreshIntervalHours: 6
```

修改配置后需要重新加载插件（重启 DSH，或在插件页关闭再开启该插件）。

## 工作原理

- 从桌面端本机登录文件读取访问令牌和组织身份。
- 以该令牌请求 `https://xiaohuanxiong.com/api/web/llm/v2/model_catalog` 获取实时模型目录。
- 通过 DSH 的 `llm` 适配器注册 `raccoon` 路由；请求以 OpenAI 兼容的流式 Chat Completions 发往同一网关的 `/chat/completions`。
- 本插件只把 DSH 发起的请求转交给商汤小浣熊网关，不存储聊天正文，不收集遥测，也不改写账号或计费状态。

## 已知限制与注意事项

- 这是非官方集成，依赖桌面客户端内部使用的接口与本机登录格式；商汤小浣熊更新后可能失效。
- 插件不具备官方授权，使用前请自行评估账号与合规风险；所有调用按上游规则计入你自己的账号积分。
- 仅支持模型目录中 `api_protocol: chat` 的聊天模型；当前会展示可见模型和目录默认模型，隐藏的日期路由实验模型不单独展示。
- 目录中的积分倍率与活动说明为上游展示值，最终扣费以商汤小浣熊账号账单为准。本版本不提供积分余额或账单页面。
- 目录会在成功联网后动态更新；刷新失败时使用上次结果。若登录令牌失效，请先重新登录桌面端。
- 已在 DSH `0.3.0-rc.3` 上实机验证普通对话、默认思考档位、流式返回与工具调用往返；图片输入按目录 `vision` 标记声明并通过 DSH 附件服务转换，但未做图片端到端测试，实际效果取决于上游网关。
- 组织账号的 `X-Org-Code` 行为按桌面端源码实现，但只在个人账号上实测过。
- 当前只在 Windows 上验证；其他系统未测试。

## 开发

```sh
cd dsh-connect-raccoon
node --test tests/*.test.mjs
```

目录字段映射、凭据读取、网关请求、模型描述和刷新退避都是纯函数，位于 `lib/`，由单元测试覆盖；DSH 适配与网关注册位于 `index.js`。

## 许可证

MIT. 本插件为独立项目，与商汤科技、商汤小浣熊或 DeepSeek 均无关联，未获其背书或授权。产品名称仅用于说明兼容对象。
