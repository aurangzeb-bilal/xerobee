package org.gluu.agama.xerobee;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * Calls the Xerobee check API from an Agama flow.
 *
 * Config keys (add to the flow's section of project.json):
 *   XEROBEE_URL        base URL, for example https://api.xerobee.io
 *   XEROBEE_KEY_ID     the key ID from the Xerobee dashboard (xb_live_...)
 *   XEROBEE_SECRET     that key's signing secret (xbs_...)
 *   XEROBEE_FAIL_OPEN  "true" (default) lets signups through when Xerobee
 *                      cannot be reached; "false" blocks them
 *
 * Each request is signed with HMAC-SHA256 over "<unix seconds>.<body>".
 * The secret itself is never sent. The server rejects requests whose
 * timestamp is more than five minutes off, so the host clock must be right.
 *
 * The Agama engine compiles this file as Groovy, so every string
 * concatenation stays on one line and no string contains a dollar sign.
 */
public class XerobeeClient {

    // HTTP/1.1 is forced because the default HTTP/2 upgrade attempt fails against some servers over plain http.
    private static final HttpClient HTTP = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(2)).build();

    /**
     * Pass null for the field you are not checking at this step.
     *
     * Returns a map with:
     *   allowed      Boolean  true when the signup may continue
     *   wouldBlock   Boolean  true when it was allowed only because the matching rule or check is in preview
     *   emailReason  String   for example "rule_blocked", "disposable_domain"; null if no email was sent
     *   phoneReason  String   for example "rule_blocked", "invalid_number"; null if no phone was sent
     *   error        String   set only when Xerobee could not be reached or rejected the request
     */
    public static Map<String, Object> check(Map<String, String> config, String email, String phone, String context) {
        Map<String, Object> result = new HashMap<>();
        String failOpenSetting = config.get("XEROBEE_FAIL_OPEN");
        boolean failOpen = failOpenSetting == null || !failOpenSetting.trim().equalsIgnoreCase("false");

        try {
            String baseUrl = config.get("XEROBEE_URL");
            String keyId = config.get("XEROBEE_KEY_ID");
            String secret = config.get("XEROBEE_SECRET");
            if (baseUrl == null || keyId == null || secret == null) {
                throw new IllegalStateException("XEROBEE_URL, XEROBEE_KEY_ID and XEROBEE_SECRET must be configured");
            }

            StringBuilder json = new StringBuilder("{");
            appendField(json, "email", email);
            appendField(json, "phone", phone);
            appendField(json, "context", context);
            json.append("}");
            String body = json.toString();

            String timestamp = String.valueOf(System.currentTimeMillis() / 1000L);
            String signature = sign(secret.trim(), timestamp + "." + body);

            String url = baseUrl.replaceAll("/+\\z", "") + "/v1/check";
            HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofSeconds(2))
                .header("Content-Type", "application/json")
                .header("X-Xerobee-Key", keyId.trim())
                .header("X-Xerobee-Timestamp", timestamp)
                .header("X-Xerobee-Signature", signature)
                .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                .build();
            HttpResponse<String> response = HTTP.send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() != 200) {
                throw new IllegalStateException("Xerobee returned HTTP " + response.statusCode());
            }

            String decision = response.headers().firstValue("X-Xerobee-Decision").orElse("");
            if (!decision.equals("allow") && !decision.equals("block")) {
                throw new IllegalStateException("Xerobee response had no decision");
            }
            result.put("allowed", Boolean.valueOf(decision.equals("allow")));
            result.put("wouldBlock", Boolean.valueOf(response.headers().firstValue("X-Xerobee-Would-Block").orElse("false").equals("true")));
            result.put("emailReason", response.headers().firstValue("X-Xerobee-Email-Reason").orElse(null));
            result.put("phoneReason", response.headers().firstValue("X-Xerobee-Phone-Reason").orElse(null));
            return result;
        } catch (Exception e) {
            if (e instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            result.put("allowed", Boolean.valueOf(failOpen));
            result.put("wouldBlock", Boolean.FALSE);
            result.put("emailReason", null);
            result.put("phoneReason", null);
            result.put("error", String.valueOf(e.getMessage()));
            return result;
        }
    }

    private static String sign(String secret, String message) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] digest = mac.doFinal(message.getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder();
        for (int i = 0; i < digest.length; i++) {
            hex.append(String.format("%02x", digest[i] & 0xff));
        }
        return hex.toString();
    }

    private static void appendField(StringBuilder body, String name, String value) {
        if (value == null || value.trim().isEmpty()) {
            return;
        }
        if (body.length() > 1) {
            body.append(",");
        }
        String escaped = value.trim().replace("\\", "\\\\").replace("\"", "\\\"").replaceAll("[\\x00-\\x1f]", "");
        body.append("\"").append(name).append("\":\"").append(escaped).append("\"");
    }
}
