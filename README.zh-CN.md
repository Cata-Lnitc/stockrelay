# StockRelay · 库存与配送协作模板

**[在线体验中文版](https://cata-lnitc.github.io/stockrelay/#zh)** · [English demo](https://cata-lnitc.github.io/stockrelay/) · [用模板创建项目](https://github.com/Cata-Lnitc/stockrelay/generate) · [English](README.md)

按会员记录库存，分派配送任务，签收后按实送数量核对剩余库存。完整工作区还支持成员权限、配送片区和后续跟进。

[![点击打开中文版，填写空白配送单](docs/images/workspace-zh.png)](https://cata-lnitc.github.io/stockrelay/#zh)

## 从派单到签收

[直接在线体验](https://cata-lnitc.github.io/stockrelay/#zh)，无需下载或登录。演示从空白页面开始，请自拟货名，不要填写个人信息。

1. 在「库存产品」填写货名、单位、可提库存和计划数量，点「加入清单」。同一单可添加「其他货物」。派单前可以逐项修改。
2. 点「确认派单」，页面会自动切换到接单人视角。填写实送数量，未送到的填零。「按计划补齐空白项」会保留手动填写的数量，包括零。
3. 点「确认送达」核对库存变化。库存产品按实送数量扣减，其他货物只记实送。未送完的部分可以继续派单。

演示内容仅保留在当前标签页内存中，刷新即清空。页面未接入统计工具或业务服务器。托管方 GitHub Pages [会出于安全目的记录访问 IP](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection)。双人独立登录、跨设备同步和权限检查需要运行完整工作区。

需要离线使用时，点页面底部的「保存离线版」。下载文件不包含当前输入。也可以下载项目后打开 [demo/index.html](demo/index.html)，在右上角切换语言。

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
