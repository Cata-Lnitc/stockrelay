# The delivery API

All paths below are relative to the supplied API base, which includes `/api`. Clients accept HTTPS endpoints and loopback HTTP for local development. Use one session per person. The service derives workspace membership and permissions from the authenticated user.

## Sign in and choose a delivery

| Method | Path | Contract |
| --- | --- | --- |
| GET | `/health` | Returns service name, local mode and version |
| GET | `/auth/options` | Indicates whether the local terminal receives the code |
| POST | `/auth/code` | Supply `team` and `phone`. Wait for the cooldown before requesting a new code. |
| POST | `/auth/verify` | Supply `team`, `phone`, and the one-time `code`. Keep the resulting token in the user's session. |
| GET | `/me` | Read effective capabilities, team settings, visible staff and the configuration revision |
| GET | `/members` | Supports `q`, `address`, `area`, `page`, and the permission-gated `archive` flag |
| GET | `/members/{id}` | Fetch the member revision and positions visible to this user |
| GET | `/work` | Fetch the current person's tasks. Use `canComplete` to enable receipt controls. |
| POST | `/auth/logout` | Send an empty JSON object to invalidate the active session |

Send an `Authorization` header with the Bearer scheme for authenticated requests. Send UTF-8 JSON for commands. Keep identifiers in request bodies or path segments and tokens out of query strings. For sensitive deployments, disable query-string logging in proxies.

## Dispatch and receipt

| Endpoint | Required input |
| --- | --- |
| POST `/deliveries` | A unique `requestId`, `member`, `owner`, ISO calendar `day` and at least one item. Optional `slot` and `instructions`. |
| GET `/deliveries/{id}` | Returns `task`, `positions`, and `configRev`. Show this snapshot to the recipient. |
| POST `/deliveries/{id}` | A replacement plan including the current task `rev`. Keep the member unchanged. |
| POST `/deliveries/{id}/cancel` | `requestId`, `rev`, and a nonempty `reason` |
| POST `/deliveries/{id}/complete` | Explicit actuals, the three reviewed revisions and a stable `requestId` |

A plan's `lines` contain `sku` and positive integer `qty`. Its `extras` contain `name`, `unit`, optional `spec`, and a positive `qty`. An extra cannot duplicate an existing catalog identifier, name or alias. Extra precision is configured under `otherGoods` in [workflow.json](../server/workflow.json).

A receipt uses the server-assigned extra **ID** instead of the label. Map `task.rev` to `rev`, `task.member_rev` to `memberRev`, and the top-level `configRev` to the same key. Submit each scheduled line exactly once, including explicit zeros. At least one item must have arrived. If some items remain, an optional `remainingDay` schedules the undelivered quantities. An optional `outcome` records the handoff note.

Only the current eligible recipient can confirm delivery. Dispatch never reserves stock. The transaction rechecks the task and relevant revisions, records actuals and reduces only the delivered catalog quantities. A conflicting change aborts the transaction.

**Retry discipline.** Generate a request ID once per user action. Keep the serialized request intact on a transport timeout and retry the same path with the same identity and body. A new ID represents a new action. On HTTP 409, load a fresh snapshot and ask the person to review again. On 401 discard the session. On 403 respect the permission boundary. On 429 wait before retrying.

## Use a client

Each snippet takes parameters from the host application. Keep authenticated clients scoped to the signed-in user. Do not print credentials, full responses or member details.

### JavaScript

```js
import { stockRelay, prepareReceipt } from '../clients/javascript/stockrelay.mjs'

export async function deliver(base, token, reviewed, inputs) {
  const session = stockRelay({ base, token })
  const receipt = prepareReceipt(reviewed, inputs)
  return session.complete(reviewed.task.id, receipt)
}
```

Supply `stock` and `extras` as maps keyed by SKU and extra ID. Pass the request ID as `requestId`. The full UI can use the same service through [uni.request](../src/work.ts).

### Python

Add [clients/python](../clients/python) to the application's module path. Python 3.11+ needs no third-party package.

```python
from stockrelay import StockRelay, prepare_receipt

def deliver(base, token, reviewed, request_id, stock, extras):
    session = StockRelay(base, token)
    receipt = prepare_receipt(reviewed, request_id=request_id, stock=stock, extras=extras)
    return session.complete(reviewed['task']['id'], receipt)
```

Supply mappings keyed by SKU and extra ID. The client also exposes `request_code`, `sign_in`, `members`, `delivery`, `work`, `dispatch`, `revise`, `cancel`, `report`, `close_follow_up` and `sign_out`. A failed HTTP request raises `RelayError` with a numeric status.

### Java

Use the [Maven module](../clients/java/pom.xml) with Java 17 or newer. Build it with `mvn -f clients/java/pom.xml package` or include the module in a parent build. Pass the server response as a Gson JsonObject and quantities as maps of BigDecimal.

```java
import dev.stockrelay.StockRelay;
import com.google.gson.JsonObject;
import java.io.IOException;
import java.math.BigDecimal;
import java.util.Map;

class Handoff {
    JsonObject deliver(StockRelay session, JsonObject reviewed, String requestId,
                       Map<String, BigDecimal> stock, Map<String, BigDecimal> extras)
            throws IOException, InterruptedException {
        var receipt = StockRelay.prepareReceipt(reviewed, requestId, stock, extras, null, "");
        var id = reviewed.getAsJsonObject("task").get("id").getAsString();
        return session.complete(id, receipt);
    }
}
```

Use `new StockRelay(apiBase, token)` with a URI or call `signIn` on an unauthenticated client. Exceptions expose the response status without printing the response body.

See the [server routes](../server/http.ts), [task transitions](../server/delivery.ts), [inventory operations](../server/ledger.ts) and [role policy](../server/policy.ts) for additional capabilities.
