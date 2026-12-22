package dev.stockrelay;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/** Immutable session. Reuse the HTTP connection pool, never another user's credentials. */
public final class StockRelay {
    private static final HttpClient HTTP = HttpClient.newBuilder()
        .followRedirects(HttpClient.Redirect.NEVER)
        .connectTimeout(Duration.ofSeconds(10)).build();
    private final String base;
    private final String token;

    public StockRelay(URI apiBase) {
        this(apiBase, "");
    }

    public StockRelay(URI apiBase, String token) {
        String host = apiBase.getHost();
        boolean local = host != null && Set.of("localhost", "127.0.0.1", "[::1]").contains(host);
        if (host == null || apiBase.getRawUserInfo() != null || apiBase.getRawQuery() != null ||
            apiBase.getRawFragment() != null || !("https".equals(apiBase.getScheme()) ||
            (local && "http".equals(apiBase.getScheme())))) {
            throw new IllegalArgumentException("Choose HTTPS or a local loopback endpoint");
        }
        if (!token.isEmpty() && !token.matches("[0-9a-f]{64}")) {
            throw new IllegalArgumentException("Malformed session");
        }
        this.base = apiBase.toASCIIString().replaceFirst("/+$", "");
        this.token = token;
    }

    public static final class RelayException extends IOException {
        public final int status;
        RelayException(int status) {
            super("StockRelay returned HTTP " + status);
            this.status = status;
        }
    }

    private JsonObject request(String path, JsonObject body) throws IOException, InterruptedException {
        var builder = HttpRequest.newBuilder(URI.create(base + path)).timeout(Duration.ofSeconds(20))
            .header("Accept", "application/json").header("Cache-Control", "no-store");
        if (!token.isEmpty()) builder.header("Authorization", "Bearer " + token);
        if (body != null) {
            builder.header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body.toString(), StandardCharsets.UTF_8));
        }
        var response = HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (response.statusCode() / 100 != 2) throw new RelayException(response.statusCode());
        return JsonParser.parseString(response.body()).getAsJsonObject();
    }

    private static String segment(String id) {
        if (!id.matches("[a-zA-Z0-9_-]+")) throw new IllegalArgumentException("Invalid resource ID");
        return id;
    }

    private static JsonObject credentials(String team, String phone) {
        var body = new JsonObject();
        body.addProperty("team", team);
        body.addProperty("phone", phone);
        return body;
    }

    public JsonObject health() throws IOException, InterruptedException {
        return request("/health", null);
    }

    public JsonObject requestCode(String team, String phone) throws IOException, InterruptedException {
        return request("/auth/code", credentials(team, phone));
    }

    public StockRelay signIn(String team, String phone, String code) throws IOException, InterruptedException {
        var body = credentials(team, phone);
        body.addProperty("code", code);
        var result = request("/auth/verify", body);
        if (!result.has("token")) throw new RelayException(401);
        return new StockRelay(URI.create(base), result.get("token").getAsString());
    }

    public void signOut() throws IOException, InterruptedException {
        request("/auth/logout", new JsonObject());
    }

    public JsonObject me() throws IOException, InterruptedException { return request("/me", null); }
    public JsonObject work() throws IOException, InterruptedException { return request("/work", null); }

    public JsonObject members(Map<String, String> filters) throws IOException, InterruptedException {
        var query = filters.entrySet().stream().map(pair -> URLEncoder.encode(pair.getKey(), StandardCharsets.UTF_8)
            + "=" + URLEncoder.encode(pair.getValue(), StandardCharsets.UTF_8)).collect(Collectors.joining("&"));
        return request("/members?" + query, null);
    }

    public JsonObject member(String id) throws IOException, InterruptedException {
        return request("/members/" + segment(id), null);
    }

    public JsonObject delivery(String id) throws IOException, InterruptedException {
        return request("/deliveries/" + segment(id), null);
    }

    public JsonObject dispatch(JsonObject plan) throws IOException, InterruptedException {
        return request("/deliveries", plan);
    }

    public JsonObject revise(String id, JsonObject plan) throws IOException, InterruptedException {
        return request("/deliveries/" + segment(id), plan);
    }

    public JsonObject complete(String id, JsonObject receipt) throws IOException, InterruptedException {
        return request("/deliveries/" + segment(id) + "/complete", receipt);
    }

    public JsonObject cancel(String id, JsonObject change) throws IOException, InterruptedException {
        return request("/deliveries/" + segment(id) + "/cancel", change);
    }

    public JsonObject report(LocalDate day) throws IOException, InterruptedException {
        return request("/report" + (day == null ? "" : "?day=" + day), null);
    }

    public JsonObject closeFollowUp(String id, JsonObject feedback) throws IOException, InterruptedException {
        return request("/visits/" + segment(id) + "/close", feedback);
    }

    private static JsonArray quantities(JsonArray plan, String key, Map<String, BigDecimal> amounts, boolean whole) {
        var lines = new JsonArray();
        var seen = new HashSet<String>();
        for (JsonElement item : plan) {
            var line = item.getAsJsonObject();
            String id = line.get(key).getAsString();
            BigDecimal qty = amounts.get(id);
            if (!seen.add(id) || qty == null || qty.signum() < 0 || qty.compareTo(line.get("qty").getAsBigDecimal()) > 0
                || (whole && qty.stripTrailingZeros().scale() > 0)) {
                throw new IllegalArgumentException("Check actual quantity");
            }
            var actual = new JsonObject();
            actual.addProperty(key, id);
            actual.addProperty("qty", qty);
            lines.add(actual);
        }
        if (!seen.equals(amounts.keySet())) throw new IllegalArgumentException("Check every line");
        return lines;
    }

    /** Construct once from the reviewed snapshot. Retain the same request ID for a transport retry. */
    public static JsonObject prepareReceipt(JsonObject detail, String requestId, Map<String, BigDecimal> stock,
            Map<String, BigDecimal> extras, LocalDate remainingDay, String outcome) {
        var task = detail.getAsJsonObject("task");
        if (!task.get("canComplete").getAsBoolean()) throw new IllegalArgumentException("Not the recipient");
        if (requestId.length() < 12 || requestId.length() > 128) throw new IllegalArgumentException("Invalid request ID");
        var receipt = new JsonObject();
        receipt.addProperty("requestId", requestId);
        receipt.add("rev", task.get("rev"));
        receipt.add("memberRev", task.get("member_rev"));
        receipt.add("configRev", detail.get("configRev"));
        receipt.add("lines", quantities(task.getAsJsonArray("lines"), "sku", stock, true));
        receipt.add("extras", quantities(task.getAsJsonArray("extras"), "id", extras, false));
        if (stock.values().stream().noneMatch(q -> q.signum() > 0)
            && extras.values().stream().noneMatch(q -> q.signum() > 0))
            throw new IllegalArgumentException("Enter a delivered quantity");
        if (remainingDay != null) receipt.addProperty("remainingDay", remainingDay.toString());
        receipt.addProperty("outcome", outcome == null ? "" : outcome);
        return receipt;
    }
}
