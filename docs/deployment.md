# Configure a workspace

## Local development

Node.js 24+ runs the server TypeScript directly. Install dependencies with `npm ci`. Use an interactive terminal for `npm run init:team`. Create only fictional identifiers in local mode. The command reads the initial identity interactively and rejects a duplicate workspace ID. No fixture, example member, default account or prefilled product is supplied.

Run `npm run build:web`, then `npm start`. The service binds to loopback. Local data stays under `.local/database`. Keep this directory private. For frontend development, start `npm run dev:web` in another terminal. Both tools read the local port from `SR_PORT`. The application uses the same-origin `/api` path on the web.

Copy [.env.example](../.env.example) to a private `.env` only when settings are needed. Keep the local server on loopback. A development login code is visible in its terminal. Do not expose this mode through a tunnel, shared proxy or public host.

## PostgreSQL deployment

1. Create an empty, dedicated PostgreSQL database and a restricted application role. In that database create a schema named `stockrelay` owned by the application role. The connection must allow the application to create objects in this schema. Startup checks the schema before applying [the schema definition](../server/schema.sql).
2. Set `SR_MODE=postgres` and inject `SR_DATABASE_URL` privately. Use a verified encrypted connection for a remote database. Rehearse initialization on an isolated database first. Never point the project at an unrelated schema.
3. Run `npm run init:team` with the same environment. The operator must have permission to register the owner. Provide the approved owner's phone through the terminal.
4. Set `PUBLIC_ORIGIN` to the HTTPS root origin and complete the SMS configuration below. Build the frontend. Start the API behind a TLS reverse proxy that preserves the original Host and Origin and only forwards to the loopback listener.
5. Use a single application instance initially. OTP digests and spreadsheet preview proofs depend on process-local keys. For multiple replicas, move that state into an approved shared service and coordinate notification workers. Confirm rate limits, privacy controls, database backups and restore procedures before accepting live records.

| Settings | Purpose |
| --- | --- |
| `SMS_SECRET_ID`, `SMS_SECRET_KEY` | Server-side provider credentials |
| `SMS_REGION`, `SMS_APP_ID`, `SMS_SIGN`, `SMS_TEMPLATE` | Region, registered application, approved sender and template |
| `SMS_PARAMETERS` | Comma-separated parameter names in provider order. Include `code`. `minutes` is optional. |
| `WX_SUBSCRIBE_ENABLED`, `WX_TASK_SUBSCRIBE_ENABLED` | Independent opt-ins for review and task notifications |
| `WECHAT_APP_ID`, `WECHAT_SECRET`, `WECHAT_RELEASE` | Shared provider settings. Release mode accepts `developer`, `trial` or `formal`. |
| `WECHAT_TEMPLATE_ID`, `WECHAT_FIELDS_JSON` | Approved review template and field mapping |
| `WECHAT_TASK_TEMPLATE_ID`, `WECHAT_TASK_FIELDS_JSON` | Approved task template and field mapping |

Provider settings are read by [providers.ts](../server/providers.ts). Keep messaging disabled until template mappings, consent, delivery and failure handling have been verified. A visible task in the workspace does not establish that an external message arrived.

## WeChat Mini Program and native mobile

- Set `VITE_STOCKRELAY_API` to the HTTPS API base ending in `/api`. Anything with a `VITE_` prefix is client-visible. Never put server credentials there.
- Configure your own identifiers in a private copy of [the manifest](../src/manifest.json). For WeChat, register the request and download origins for your environment. Run `npm run build:wechat` and open `dist/build/mp-weixin` in WeChat DevTools.
- For Android and iOS run `npm run build:app` to create resources. Package them with the appropriate uni-app tooling and signing credentials in your own environment. Review platform-specific permissions, secure session storage and privacy disclosures before distribution.
- Web and WeChat support spreadsheet selection. For native builds use the web workspace to import files. WeChat subscription prompts run only in the WeChat build.
- The default operating day follows UTC+8. When moving to another region, adapt the clock helpers in [core.ts](../server/core.ts) and [work.ts](../src/work.ts) together and review scheduling and export timestamps.

## Customize safely

New teams inherit [defaults](../server/defaults.json). Edit product names, units, staff permissions and review policies in the workspace once a team exists. The product catalog, bundles, area options and extra shortcuts start empty. Workflow IDs have business meaning. Changing an ID that is already used by a task requires a migration. Changing a label does not change quantity semantics.

## Publish just the demo

The [hosted demo](https://cata-lnitc.github.io/stockrelay/) uses a separate gh-pages branch. Its root contains only index.html and an empty .nojekyll file. The project root index.html belongs to the authenticated workspace and should stay out of this branch.

1. From the project root, run `npm run package:demo`. The packager reads the demo sources and MIT notice, then embeds the styles and scripts with matching Content Security Policy hashes.
2. Take dist/offline/StockRelay-Demo.html from the build output and publish it as index.html along with .nojekyll. Use a dedicated publishing branch. Keep the source tree, credentials, tests, local storage and working data out of the site. Do not save a populated browser tab as HTML.
3. In your repository's [Pages settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site), choose the root of that branch and use HTTPS. Point both README files at your own URL. Append #zh to open in Simplified Chinese.
4. Compare the served file with your packaged HTML and check that the form starts empty. Repeat the publication step after updating demo sources. Changes to the main branch do not replace the published file automatically.

The browser can download the same empty file from the live page. Form entries never become part of its URL or of the offline download. See the [privacy notes](../SECURITY.md).
