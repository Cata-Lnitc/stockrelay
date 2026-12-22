# StockRelay · 库存与配送协作模板

用同一套库存规则完成派单、实送签收、库存核对和后续跟进。支持网页、微信小程序及 App 工程，另提供 Python、Java、JavaScript 接入代码。

[创建自己的模板副本](https://github.com/Cata-Lnitc/stockrelay/generate) · [下载单文件 Demo](https://github.com/Cata-Lnitc/stockrelay/releases/latest/download/StockRelay-Demo.html) · [English](README.md)

![空白工作区中的配送明细与派送清单](docs/images/workspace-zh.png)

## 先体验派单和签收

下载 HTML 文件后直接打开，点击右上角「中文」。也可以下载并解压整个项目，再打开 [demo/index.html](demo/index.html)。页面从空白开始，使用自拟内容即可。

1. 选择「库存产品」，填入货物、单位、可提库存和计划数量。临时货物请切换到「其他货物」添加。
2. 点击「确认派单」。此时库存保持原值，页面切换到接单人视角。
3. 逐项填写实送数量。未送的填零，至少有一项送达才能确认。
4. 点击「已配送完成」核对结果。库存产品按实送数量扣减，其他货物只记录实送。未送完的部分可安排续送。

离线版在一个页面内切换角色，刷新清空，不上传内容。双人独立登录、跨设备同步和权限检查需要运行完整工作区。

## 建立自己的工作区

准备 Node.js 24 或更高版本和 npm。在项目根目录打开终端，按顺序执行。

```sh
npm ci
npm run init:team
npm run build:web
npm start
```

1. 初始化时自行填写工作区编号、工作区名称、负责人称呼和登录编号。本机开发模式请自拟以 1 开头的 11 位编号，不要输入真实手机号。
2. 打开 [本机工作台](http://127.0.0.1:4310/)，使用刚才设置的工作区编号和登录编号。点「获取验证码」，到启动服务的终端查看一次性验证码。本机模式不发短信。
3. 在「工作设置」建立产品、单位、配送片区和员工账号。空白项目没有预置人员或商品。临时货物可以直接派送。
4. 新增会员，按已核实的数量登记期初库存。未核实的留空，已核实没有库存的填零。
5. 在另一浏览器用户配置中登录受邀账号。负责人通过「任务」安排配送，接单人在本人任务内核对实送，双方查看同一会员的数量变化。

## 选择技术栈

| 入口 | 用途 |
| --- | --- |
| [Node.js + TypeScript](server/start.ts) | 业务接口、事务和权限。默认本机 PGlite，可选 PostgreSQL |
| [Vue 3 + uni-app](src/pages/home/index.vue) | 完整中文工作台，适配桌面和移动页面 |
| [微信小程序](src/pages.json) | 执行 `npm run build:wechat`，配置自己的 AppID 和 HTTPS 服务地址 |
| [Android / iOS](src/manifest.json) | 执行 `npm run build:app` 生成应用资源，后续自行配置签名和打包 |
| [网页 UI 适配](ui/README.md) | React、Vue、Svelte 和原生网页复用同一个待派送列表 |
| [Python](clients/python/stockrelay.py) · [Java](clients/java) · [JavaScript](clients/javascript/stockrelay.mjs) | 通过同一 API 查询、派单、转派、签收、取消和查看核对结果 |

完整业务后端使用 Node.js，Python 和 Java 是可集成进现有服务的客户端。工作区支持按权限配置成员、商品、库存、地址片区、任务和跟进规则。只处理数量，未集成计价、支付或回款。

默认本机服务仅监听回环地址。手机异地访问需要自己部署 HTTPS 服务。平台账号、短信、订阅消息、数据库和签名材料均需自行配置。App 端的表格期初导入请使用网页或微信小程序完成。

## 开发资料

- [API 与幂等签收](docs/api.md)
- [部署、隐私与打包](docs/deployment.md)
- [数据和账号边界](SECURITY.md)
- [可直接复制的英文 AI 改造提示词](README.md#adapt-it-with-an-ai-assistant)

代码使用 [MIT 许可](LICENSE)，图标保留 [Phosphor Icons 许可](PHOSPHOR-LICENSE.txt)。
