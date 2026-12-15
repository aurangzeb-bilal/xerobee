package org.gluu.agama.xerobee;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;

import io.jans.service.cdi.util.CdiUtil;
import jakarta.servlet.http.HttpServletRequest;

/**
 * Calls the Xerobee check API from an Agama flow.
 *
 * Config keys (add to the flow's section of project.json):
 *   XEROBEE_URL        base URL, for example https://api.xerobee.io
 *   XEROBEE_API_KEY    a key created in the Xerobee dashboard
 *   XEROBEE_FAIL_OPEN  "true" (default) lets signups through when Xerobee
 *                      cannot be reached; "false" blocks them
 *   XEROBEE_FORWARDED_HOPS  how many entries your own infrastructure adds to the
 *                      X-Forwarded-For header after the caller's address. Default "1",
 *                      which fits one Google load balancer in front of Cloud Run.
 *                      Use "0" when nothing is added after it, "2" when a second
 *                      proxy sits behind the load balancer. Used only by clientIp.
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
     *   ipReason     String   for example "rule_blocked", "velocity_limit"; null if no ip was sent
     *   error        String   set only when Xerobee could not be reached or rejected the request
     */
    public static Map<String, Object> check(Map<String, String> config, String email, String phone, String context) {
        return check(config, email, phone, context, null);
    }

    /**
     * The same check with the caller's IP address, so IP rules and per-IP limits apply.
     * Pass clientIp(config) for ip. A null or empty ip is simply left out.
     */
    public static Map<String, Object> check(Map<String, String> config, String email, String phone, String context, String ip) {
        Map<String, Object> result = new HashMap<>();
        String failOpenSetting = config.get("XEROBEE_FAIL_OPEN");
        boolean failOpen = failOpenSetting == null || !failOpenSetting.trim().equalsIgnoreCase("false");

        try {
            String baseUrl = config.get("XEROBEE_URL");
            String apiKey = config.get("XEROBEE_API_KEY");
            if (baseUrl == null || apiKey == null) {
                throw new IllegalStateException("XEROBEE_URL and XEROBEE_API_KEY must be configured");
            }

            StringBuilder body = new StringBuilder("{");
            appendField(body, "email", email);
            appendField(body, "phone", phone);
            appendField(body, "context", context);
            appendField(body, "ip", ip);
            body.append("}");

            String url = baseUrl.replaceAll("/+\\z", "") + "/v1/check";
            HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofSeconds(2))
                .header("Authorization", "Bearer " + apiKey.trim())
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body.toString()))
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
            result.put("ipReason", response.headers().firstValue("X-Xerobee-Ip-Reason").orElse(null));
            return result;
        } catch (Exception e) {
            if (e instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            result.put("allowed", Boolean.valueOf(failOpen));
            result.put("wouldBlock", Boolean.FALSE);
            result.put("emailReason", null);
            result.put("phoneReason", null);
            result.put("ipReason", null);
            result.put("error", String.valueOf(e.getMessage()));
            return result;
        }
    }

    /** The caller's address with the default of one proxy entry after it. */
    public static String clientIp() {
        return clientIp(null);
    }

    /**
     * The address of the person using the flow, read on the server from the current
     * request. Returns null when it cannot be read, and never throws.
     *
     * The address comes from X-Forwarded-For, counted from the end of the list: entries
     * at the start are supplied by the caller and can be forged, entries at the end are
     * added by your own proxies. XEROBEE_FORWARDED_HOPS says how many of those follow the
     * caller's address. Never take the IP from the mobile app's payload.
     */
    public static String clientIp(Map<String, String> config) {
        try {
            HttpServletRequest request = CdiUtil.bean(HttpServletRequest.class);
            if (request == null) {
                return null;
            }

            int hops = 1;
            String hopsSetting = config == null ? null : config.get("XEROBEE_FORWARDED_HOPS");
            if (hopsSetting != null && hopsSetting.trim().matches("[0-9]")) {
                hops = Integer.parseInt(hopsSetting.trim());
            }

            String forwarded = request.getHeader("X-Forwarded-For");
            if (forwarded != null && !forwarded.trim().isEmpty()) {
                String[] parts = forwarded.split(",");
                int index = Math.max(0, parts.length - 1 - hops);
                String candidate = parts[index].trim();
                if (candidate.matches("[0-9A-Fa-f:.]{3,45}")) {
                    return candidate;
                }
            }

            String remote = request.getRemoteAddr();
            return (remote == null || remote.trim().isEmpty()) ? null : remote.trim();
        } catch (Throwable t) {
            return null;
        }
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
