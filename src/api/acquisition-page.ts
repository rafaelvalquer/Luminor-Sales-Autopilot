/**
 * Página pública de aquisição de interessados da Luminor Software.
 * O interessado solicita uma demonstração gratuita e autoriza contato
 * pelo WhatsApp de forma explícita (sem inferir consentimento).
 */

export function renderAcquisitionPage(): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="index,follow" />
<title>Luminor Software - peça uma demonstração gratuita do seu site</title>
<meta name="description" content="Solicite uma demonstração gratuita de site personalizado para a sua empresa. Feito pela Luminor Software." />
<style>
  :root {
    --ink: #14161a;
    --ink-2: #1d2127;
    --ivory: #f6f2ea;
    --paper: #fffdf8;
    --muted: #6b6f76;
    --line: #e4ddd0;
    --accent: #1f6f5c;
    --accent-2: #c9a227;
    --radius: 22px;
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0;
    background:
      radial-gradient(1200px 700px at 85% -10%, rgba(201,162,39,.18), transparent 60%),
      radial-gradient(900px 600px at -10% 20%, rgba(31,111,92,.16), transparent 55%),
      var(--ivory);
    color: var(--ink);
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .wrap { width: min(1160px, 100% - 2.5rem); margin-inline: auto; }
  header { padding: 26px 0; display: flex; align-items: center; justify-content: space-between; }
  .brand { display: flex; align-items: center; gap: 12px; font-weight: 700; letter-spacing: -.01em; }
  .mark { width: 38px; height: 38px; border-radius: 12px; background: var(--ink); display: grid; place-items: center; }
  .mark svg { width: 20px; height: 20px; }
  .badge { font-size: 12px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: var(--accent); border: 1px solid rgba(31,111,92,.25); padding: 8px 12px; border-radius: 999px; background: rgba(31,111,92,.06); }
  .hero { display: grid; gap: 48px; padding: 40px 0 70px; align-items: start; }
  @media (min-width: 960px) { .hero { grid-template-columns: 1.05fr .95fr; gap: 64px; padding: 64px 0 90px; } }
  .eyebrow { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; color: var(--muted); }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--accent-2); }
  h1 { font-family: ui-serif, Georgia, "Times New Roman", serif; font-weight: 600; letter-spacing: -.03em; line-height: 1.02; font-size: clamp(2.6rem, 6vw, 4.6rem); margin: 18px 0 20px; }
  h1 em { font-style: italic; color: var(--accent); }
  .lede { font-size: clamp(1.02rem, 1.6vw, 1.2rem); line-height: 1.65; color: #3c4047; max-width: 52ch; }
  .points { list-style: none; padding: 0; margin: 30px 0 0; display: grid; gap: 14px; }
  .points li { display: flex; gap: 12px; align-items: flex-start; color: #33373d; }
  .check { flex: 0 0 auto; width: 22px; height: 22px; border-radius: 50%; background: rgba(31,111,92,.12); color: var(--accent); display: grid; place-items: center; font-size: 12px; font-weight: 800; margin-top: 2px; }
  .card { background: var(--paper); border: 1px solid var(--line); border-radius: var(--radius); padding: clamp(22px, 4vw, 38px); box-shadow: 0 40px 80px -50px rgba(20,22,26,.45); }
  .card h2 { font-family: ui-serif, Georgia, serif; font-size: 1.7rem; letter-spacing: -.02em; margin: 0 0 6px; }
  .card p.sub { margin: 0 0 24px; color: var(--muted); font-size: .95rem; line-height: 1.5; }
  .grid { display: grid; gap: 16px; }
  @media (min-width: 620px) { .grid.two { grid-template-columns: 1fr 1fr; } }
  label { display: block; font-size: 13px; font-weight: 650; margin-bottom: 7px; color: #34383e; }
  input, select, textarea {
    width: 100%; border: 1px solid #d9d1c3; background: #fff; color: var(--ink);
    border-radius: 12px; padding: 13px 14px; font: inherit; font-size: 15px; outline: none;
    transition: border-color .15s, box-shadow .15s;
  }
  input:focus, select:focus, textarea:focus { border-color: var(--accent); box-shadow: 0 0 0 4px rgba(31,111,92,.12); }
  textarea { min-height: 84px; resize: vertical; }
  .consent { display: flex; gap: 12px; align-items: flex-start; margin-top: 20px; padding: 14px; border-radius: 14px; background: #f7f4ec; border: 1px solid var(--line); }
  .consent input { width: 18px; height: 18px; margin-top: 2px; accent-color: var(--accent); }
  .consent span { font-size: 13px; line-height: 1.5; color: #454a51; }
  .hp { position: absolute; left: -9999px; opacity: 0; height: 0; width: 0; overflow: hidden; }
  button {
    margin-top: 22px; width: 100%; border: 0; border-radius: 999px; padding: 16px 22px; cursor: pointer;
    background: var(--ink); color: #fff; font: inherit; font-weight: 700; font-size: 15px; letter-spacing: .01em;
    transition: transform .15s, background .15s;
  }
  button:hover { background: var(--accent); transform: translateY(-1px); }
  button:disabled { opacity: .6; cursor: wait; transform: none; }
  .micro { margin-top: 14px; font-size: 12px; color: var(--muted); text-align: center; line-height: 1.5; }
  .result { display: none; margin-top: 18px; padding: 16px; border-radius: 14px; font-size: 14px; line-height: 1.55; }
  .result.ok { display: block; background: rgba(31,111,92,.1); color: #145242; border: 1px solid rgba(31,111,92,.25); }
  .result.err { display: block; background: rgba(180,35,24,.08); color: #8f1d14; border: 1px solid rgba(180,35,24,.2); }
  footer { padding: 34px 0 50px; color: var(--muted); font-size: 12.5px; display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; border-top: 1px solid var(--line); margin-top: 30px; }
  .steps { display: grid; gap: 18px; margin-top: 34px; }
  @media (min-width: 720px) { .steps { grid-template-columns: repeat(3, 1fr); } }
  .step { border-top: 1px solid var(--line); padding-top: 14px; }
  .step b { display: block; font-family: ui-serif, Georgia, serif; font-size: 1.05rem; margin-bottom: 4px; }
  .step span { font-size: 13px; color: var(--muted); line-height: 1.5; }
</style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="brand">
        <span class="mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><path d="M5 4v16h13" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><circle cx="17.5" cy="6.5" r="2.5" fill="#c9a227"/></svg>
        </span>
        Luminor Software
      </div>
      <span class="badge">Demonstração gratuita</span>
    </header>

    <main class="hero">
      <section>
        <span class="eyebrow"><span class="dot"></span> Sites que parecem feitos para o seu negócio</span>
        <h1>Seu negócio merece um site à <em>altura</em> dele.</h1>
        <p class="lede">
          A Luminor Software desenha e desenvolve sites profissionais, personalizados para a sua marca.
          Peça uma demonstração gratuita: a gente estuda o seu negócio e mostra como o site poderia ficar.
        </p>
        <ul class="points">
          <li><span class="check">✓</span><span>Identidade visual própria, feita a partir da sua marca.</span></li>
          <li><span class="check">✓</span><span>Site rápido, responsivo e pensado para gerar contatos.</span></li>
          <li><span class="check">✓</span><span>Domínio <b>.com.br</b> e hospedagem inclusos no primeiro ano.</span></li>
          <li><span class="check">✓</span><span>Sem compromisso: a demonstração é gratuita e você decide depois.</span></li>
        </ul>
        <div class="steps">
          <div class="step"><b>1. Você conta</b><span>Empresa, segmento e o que precisa melhorar.</span></div>
          <div class="step"><b>2. A gente desenha</b><span>Uma proposta visual personalizada, não um template.</span></div>
          <div class="step"><b>3. Você recebe</b><span>A demonstração pelo WhatsApp, no seu tempo.</span></div>
        </div>
      </section>

      <section class="card" aria-labelledby="form-title">
        <h2 id="form-title">Peça sua demonstração</h2>
        <p class="sub">Leva menos de dois minutos. Depois a gente continua pelo WhatsApp.</p>
        <form id="demo-form" novalidate>
          <div class="grid two">
            <div>
              <label for="companyName">Empresa *</label>
              <input id="companyName" name="companyName" maxlength="200" required placeholder="Nome da sua empresa" />
            </div>
            <div>
              <label for="contactName">Seu nome</label>
              <input id="contactName" name="contactName" maxlength="120" placeholder="Como te chamamos?" />
            </div>
            <div>
              <label for="phone">WhatsApp *</label>
              <input id="phone" name="phone" inputmode="tel" maxlength="40" required placeholder="(11) 99999-9999" />
            </div>
            <div>
              <label for="city">Cidade *</label>
              <input id="city" name="city" maxlength="120" required placeholder="Cidade - UF" />
            </div>
            <div>
              <label for="segment">Segmento *</label>
              <input id="segment" name="segment" maxlength="120" required placeholder="Barbearia, clínica, restaurante..." />
            </div>
            <div>
              <label for="websiteUrl">Site atual</label>
              <input id="websiteUrl" name="websiteUrl" maxlength="500" placeholder="https://... (se tiver)" />
            </div>
          </div>
          <div style="margin-top:16px">
            <label for="interest">O que você quer melhorar? (opcional)</label>
            <textarea id="interest" name="interest" maxlength="1000" placeholder="Ex.: não tenho site; o meu não abre bem no celular; quero receber mais contatos..."></textarea>
          </div>
          <div class="hp" aria-hidden="true">
            <label for="website_confirm">Não preencha</label>
            <input id="website_confirm" name="website_confirm" tabindex="-1" autocomplete="off" />
          </div>
          <label class="consent" for="consent">
            <input id="consent" name="consent" type="checkbox" required />
            <span>
              Autorizo a Luminor Software a entrar em contato comigo pelo WhatsApp sobre esta demonstração
              gratuita de site. Entendo que posso pedir para parar a qualquer momento.
              <a href="#privacidade" style="color:var(--accent)">Saiba como usamos seus dados.</a>
            </span>
          </label>
          <button id="submit" type="submit">Quero minha demonstração gratuita</button>
          <p class="micro">Sem spam. Sem cobrança. Um contato comercial da Luminor, no seu tempo.</p>
          <div id="result" class="result" role="status" aria-live="polite"></div>
        </form>
      </section>
    </main>

    <footer id="privacidade">
      <span>© ${new Date().getFullYear()} Luminor Software · CNPJ conforme contrato · contato pelo WhatsApp informado no formulário.</span>
      <span>Usamos seus dados apenas para a demonstração solicitada. Pedidos de remoção são respeitados imediatamente.</span>
    </footer>
  </div>

<script>
  const form = document.getElementById("demo-form");
  const result = document.getElementById("result");
  const submit = document.getElementById("submit");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    result.className = "result";
    result.textContent = "";
    if (!document.getElementById("consent").checked) {
      result.className = "result err";
      result.textContent = "Para continuar, marque a autorização de contato pelo WhatsApp.";
      return;
    }
    const data = Object.fromEntries(new FormData(form).entries());
    submit.disabled = true;
    submit.textContent = "Enviando...";
    try {
      const response = await fetch("/public/demo-request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...data, consent: data.consent === "on" }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        result.className = "result err";
        result.textContent = payload.message || "Não foi possível enviar agora. Tente novamente.";
      } else {
        result.className = "result ok";
        result.textContent = "Recebemos seu pedido! Protocolo " + payload.protocol + ". A Luminor vai te chamar no WhatsApp para combinar a demonstração.";
        form.reset();
      }
    } catch {
      result.className = "result err";
      result.textContent = "Falha de conexão. Tente novamente em instantes.";
    } finally {
      submit.disabled = false;
      submit.textContent = "Quero minha demonstração gratuita";
    }
  });
</script>
</body>
</html>`;
}
