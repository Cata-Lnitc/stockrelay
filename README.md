# StockRelay · 库存与配送协作

**[Try the live demo](https://cata-lnitc.github.io/stockrelay/)** · **[中文在线体验](https://cata-lnitc.github.io/stockrelay/#zh)** · [Use this template](https://github.com/Cata-Lnitc/stockrelay/generate) · [中文指南](README.zh-CN.md) · [API guide](docs/api.md)

Plan a delivery, record what arrived and check the new stock balance. StockRelay tracks inventory by member and lets a team share delivery assignments and follow-up work.

[![Open the live StockRelay demo with a blank dispatch form and an empty delivery list](docs/images/workspace.png)](https://cata-lnitc.github.io/stockrelay/)

## Try a delivery

[Open the demo in your browser](https://cata-lnitc.github.io/stockrelay/). No download or sign-in is required. The form starts empty. Use invented item names and keep personal information out of it.

1. Add a stock item with its unit, available stock and planned quantity. You can include extras in the same delivery. Edit any line before assigning it.
2. Choose **Assign delivery** to switch to the recipient's view. Record what arrived. Enter zero for anything left behind. **Fill blank quantities** copies the plan only into empty fields.
3. Confirm receipt. Only the stock items you received reduce the balance. Carry any remaining quantities into another delivery.

Entries stay in memory in this tab and clear on reload. The demo has no analytics or application server. GitHub Pages [logs visitor IP addresses for security](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection). Separate logins and shared inventory require the full workspace.

For offline use, choose **Save offline demo** at the bottom of the page. The download always starts empty. You can also open [demo/index.html](demo/index.html) from a checkout.

## Choose an integration

| What you need | Starting point |
| --- | --- |
| Team workspace and API | [Node.js and TypeScript](server/start.ts) with embedded PGlite or a dedicated PostgreSQL schema |
| Desktop and mobile web | [Vue 3 workspace](src/pages/home/index.vue) with responsive member and task views |
| WeChat Mini Program | [uni-app pages](src/pages.json), platform pickers, foreground sync and optional subscription messaging |
| Android and iOS | [uni-app manifest](src/manifest.json) and native app target, ready for your own application ID and signing setup |
| React, Vue, Svelte or plain HTML | [Drop-in delivery inbox](ui/README.md) with one event for opening a task |
| Python | [Standard-library client](clients/python/stockrelay.py) for internal tools, jobs and service integrations |
| Java | [Java 17 client](clients/java) using HttpClient and Gson |
| Node.js and browsers | [Fetch client](clients/javascript/stockrelay.mjs) with an injectable transport |

The TypeScript service owns transactions and permissions. The three clients share its [request and receipt contract](docs/api.md). The web and offline demos support English and Simplified Chinese. The full workspace ships with a Chinese interface.

## Start a private workspace

Use Node.js 24 or newer, npm, and an interactive terminal. Start in the project root.

```sh
npm ci
npm run init:team
npm run build:web
npm start
```

Open [the local workspace](http://127.0.0.1:4310/). Provisioning asks for a workspace ID, workspace label, owner alias and login ID. In local mode invent an 11-digit ID beginning with 1. Request the one-time code on the sign-in screen and read it in the running server terminal. No SMS provider is used in local mode.

A new workspace has no product catalog, member records, scheduled tasks or built-in accounts. Under **工作设置** add a product and its unit, then create an invited account. Create a member, record a verified opening quantity, and use a second browser profile to accept a delivery. Stop the server before provisioning another workspace against the same local database.

## What the workspace handles

<img align="right" width="242" alt="Compact Chinese dispatch view with empty inputs" src="docs/images/mobile.png">

- **Dispatch and receipt.** Assign, reassign, cancel, record partial deliveries and schedule the remainder. Recording a receipt checks the selected member, current assignee and revisions in a transaction.
- **Inventory.** Track quantities by member and SKU. Register pickups, additions, returns, exchanges and corrections. An unknown quantity and a verified zero have different meanings.
- **Member directory.** Search by name, phone, identifier, address fragment or editable delivery area. Restrict internal fields by permission.
- **Follow-up.** Review consent and stock signals, assign individual tasks, verify attendance and close missed visits. Members of staff see their own assigned work.
- **Operations.** Preview spreadsheet imports, export authorized reports, and review configuration history and audit events.

Business labels, thresholds, role permissions, contact channels and task states live in [workspace defaults](server/defaults.json) and [workflow settings](server/workflow.json). Runtime workspaces retain their own settings.

<br clear="both">

## Build targets and handoff

| Command | Result |
| --- | --- |
| `npm run dev:web` | Local Vite frontend with an API proxy. Start the API separately. |
| `npm run build:web` | Web assets in `dist/build/h5` served by the Node application |
| `npm run build:wechat` | Project in `dist/build/mp-weixin` for WeChat DevTools |
| `npm run build:app` | Native app resources for packaging in HBuilderX |
| `npm run package:demo` | A self-contained HTML file under `dist/offline` |

Read [deployment and data boundaries](docs/deployment.md) before connecting any external service. The template does not include platform credentials, a public backend, a signed application or a populated database.

## Adapt it with an AI assistant

Copy this prompt into your coding tool in a fresh checkout.

```text
Adapt StockRelay to my team's delivery process. First inspect the workspace settings,
the API contract and the client I selected. Describe the smallest changes needed.
Preserve role boundaries, explicit receipt quantities, optimistic revisions and
retry-safe submissions. Keep catalog stock separate from untracked extras.
Start with empty state. Do not use personal records, credentials or copied fixtures.
Ask before connecting a service or publishing anything. Explain what you changed
and which behaviors still need validation. Reply in the language I used.
```

## License

[MIT](LICENSE). The icon generation script uses [Phosphor Icons](PHOSPHOR-LICENSE.txt) under its own MIT notice.
