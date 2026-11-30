function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) { return cookies; }
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      cookies[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
    }
  }
  return cookies;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderMessage(status, payload) {
  const serialized = JSON.stringify(payload);
  const statusText = status === "success"
    ? "Authentication complete. Returning to Decap CMS..."
    : ("Authentication error: " + (payload && payload.error ? payload.error : "Unknown error"));
  const body = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Authenticating...</title></head>
<body>
<p id="msg">${escapeHtml(statusText)}</p>
<script>
(function () {
  var openerWin = window.opener;
  if (!openerWin) {
    document.getElementById("msg").textContent = "Popup opener not found. Please return to /admin/ and try again.";
    return;
  }
  function receiveMessage(e) {
    if (e.origin !== window.location.origin) {
      return;
    }
    openerWin.postMessage(
      "authorization:github:${status}:" + ${JSON.stringify(serialized)},
      e.origin
    );
    window.removeEventListener("message", receiveMessage, false);
    setTimeout(function () { window.close(); }, 300);
  }
  window.addEventListener("message", receiveMessage, false);
  openerWin.postMessage("authorizing:github", window.location.origin);
})();
</script>
</body>
</html>`;
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Cross-Origin-Opener-Policy": "unsafe-none",
      "Set-Cookie": "decap_oauth_state=; Path=/api/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=0"
    }
  });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
    return renderMessage("error", { error: "OAuth credentials are not configured." });
  }

  const cookies = parseCookies(request.headers.get("Cookie"));
  if (!code || !state || !cookies.decap_oauth_state || cookies.decap_oauth_state !== state) {
    return renderMessage("error", { error: "Invalid OAuth state or authorization code." });
  }

  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code: code
    })
  });

  const data = await tokenResponse.json();
  if (!tokenResponse.ok || data.error || !data.access_token) {
    return renderMessage("error", { error: data.error_description || data.error || "Token exchange failed." });
  }

  return renderMessage("success", {
    token: data.access_token,
    provider: "github"
  });
}
