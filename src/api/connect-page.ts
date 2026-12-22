/** Página local de conexão do WhatsApp (QR auto-atualizável), protegida por token efêmero. */

export interface ConnectPageOptions {
  state: string;
  connectedAt: number | null;
  lastError: string | null;
  enabled: boolean;
}

export function renderConnectPage(token: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>Conectar WhatsApp · Luminor</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0b1220; color: #e2e8f0; font-family: ui-sans-serif, system-ui, "Segoe UI", sans-serif; }
    .card { width: min(460px, calc(100% - 2rem)); background: #111a2e; border: 1px solid #1f2b45; border-radius: 24px; padding: 28px; box-shadow: 0 30px 80px -40px #000; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .mark { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: #fbbf24; color: #0b1220; font-weight: 800; font-size: 20px; }
    h1 { font-size: 20px; margin: 18px 0 4px; }
    p { color: #94a3b8; font-size: 14px; line-height: 1.6; margin: 0; }
    .qr { margin: 22px auto; display: grid; place-items: center; width: 300px; height: 300px; border-radius: 18px; background: #fff; padding: 10px; }
    .qr img { width: 100%; height: 100%; object-fit: contain; }
    .status { display: flex; align-items: center; gap: 8px; justify-content: center; font-size: 13px; font-weight: 600; }
    .dot { width: 9px; height: 9px; border-radius: 999px; background: #fbbf24; }
    .connected .dot { background: #34d399; }
    .error { color: #f87171; }
    ol { padding-left: 18px; color: #94a3b8; font-size: 13px; line-height: 1.8; }
    .success { display: none; text-align: center; padding: 30px 0; }
    .success h2 { color: #34d399; font-size: 22px; margin: 12px 0 6px; }
    .hint { margin-top: 18px; font-size: 11px; color: #475569; text-align: center; }
  </style>
</head>
<body>
  <div class="card" id="card">
    <div class="brand">
      <div class="mark">L</div>
      <div>
        <div style="font-weight:700">Luminor Software</div>
        <div style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#64748b">Sales Autopilot</div>
      </div>
    </div>

    <div id="content">
      <h1>Conectar o WhatsApp</h1>
      <p>Escaneie o código com o celular do Rafael. A sessão fica salva neste computador.</p>

      <div class="qr" id="qr-box">
        <img id="qr" alt="QR Code do WhatsApp" />
      </div>

      <div class="status" id="status"><span class="dot"></span><span id="status-text">Gerando QR Code…</span></div>
      <div class="status error" id="error" style="display:none"></div>

      <ol>
        <li>Abra o WhatsApp no celular.</li>
        <li>Toque em <strong>Dispositivos conectados</strong> → <strong>Conectar dispositivo</strong>.</li>
        <li>Aponte a câmera para o QR acima.</li>
      </ol>
    </div>

    <div class="success" id="success">
      <div style="font-size:42px">✓</div>
      <h2>WhatsApp conectado</h2>
      <p>A sessão está ativa. Você já pode fechar esta página e voltar ao Codex.</p>
    </div>

    <p class="hint">Página local protegida por token temporário. Não compartilhe este endereço.</p>
  </div>

  <script>
    const token = ${JSON.stringify(token)};
    const qr = document.getElementById("qr");
    const statusText = document.getElementById("status-text");
    const statusBox = document.getElementById("status");
    const errorBox = document.getElementById("error");
    const content = document.getElementById("content");
    const success = document.getElementById("success");
    let timer = null;

    async function refresh() {
      try {
        const response = await fetch("/connect/whatsapp/status?token=" + encodeURIComponent(token), { cache: "no-store" });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const data = await response.json();
        if (data.enabled === false) {
          statusText.textContent = "Gateway WhatsApp desativado nesta instalação.";
          return;
        }
        if (data.state === "connected") {
          content.style.display = "none";
          success.style.display = "block";
          statusBox.classList.add("connected");
          if (timer) clearInterval(timer);
          return;
        }
        statusText.textContent = data.state === "qr_required" ? "Aguardando leitura do QR Code" : "Status: " + data.state;
        if (data.qrDataUrl) qr.src = data.qrDataUrl;
        if (data.lastError) {
          errorBox.style.display = "flex";
          errorBox.textContent = data.lastError;
        } else {
          errorBox.style.display = "none";
        }
      } catch (error) {
        statusText.textContent = "Falha ao consultar o gateway: " + error.message;
      }
    }

    refresh();
    timer = setInterval(refresh, 3000);
  </script>
</body>
</html>`;
}
