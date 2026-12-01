// Ölçüm (GA4 + Meta Pixel) yalnız ziyaretçi onayından sonra yüklenir (KVKK).
// Dönüşüm: sunucu YENİ demo talebini kaydettikten sonra generate_lead / Lead.
(function () {
  var cfg = window.OLCUM || {}, loaded = false;
  var store = { get: function () { try { return localStorage.getItem("onay"); } catch (e) { return null; } }, set: function (v) { try { localStorage.setItem("onay", v); } catch (e) {} } };
  var ck = document.getElementById("ck");

  function loadTracking() {
    if (loaded) return;
    loaded = true;
    if (cfg.ga4) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      gtag("js", new Date());
      gtag("config", cfg.ga4);
      var s = document.createElement("script");
      s.async = true; s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(cfg.ga4);
      document.head.appendChild(s);
    }
    if (cfg.pixel) {
      !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); }; if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = "2.0"; n.queue = []; t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); }(window, document, "script", "https://connect.facebook.net/en_US/fbevents.js");
      fbq("init", cfg.pixel);
      fbq("track", "PageView");
    }
  }
  function track(ga, params, fb) {
    if (window.gtag) gtag("event", ga, params || {});
    if (fb && window.fbq) fbq("track", fb, params || {});
  }

  if (store.get() === "1") loadTracking(); else if (store.get() === null) ck.hidden = false;
  ck.addEventListener("click", function (e) {
    var c = e.target.getAttribute("data-c");
    if (c === null) return;
    var revoke = c === "0" && store.get() === "1";
    store.set(c); ck.hidden = true;
    if (c === "1") loadTracking(); else if (revoke) location.reload();
  });
  document.getElementById("ckset").addEventListener("click", function (e) { e.preventDefault(); ck.hidden = false; });

  var f = document.getElementById("f"), msg = document.getElementById("msg"), btn = document.getElementById("b"), started = false;
  f.addEventListener("input", function () { if (!started) { started = true; track("demo_form_start"); } });
  f.addEventListener("submit", async function (e) {
    e.preventDefault();
    msg.className = "full"; msg.textContent = "";
    var d = Object.fromEntries(new FormData(f)), q = new URLSearchParams(location.search);
    d.consent = f.consent.checked;
    d.source = [q.get("utm_source"), q.get("utm_campaign")].filter(Boolean).join(" / ").slice(0, 200);
    btn.disabled = true;
    try {
      var r = await fetch("/api/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) });
      var j = await r.json();
      if (!r.ok) throw new Error(j.error);
      if (!j.duplicate) track("generate_lead", { currency: "TRY", value: 350 }, "Lead");
      f.reset();
      msg.classList.add("good"); msg.textContent = "Talebiniz alındı. Bir iş günü içinde arayacağız.";
    } catch (err) {
      msg.classList.add("err"); msg.textContent = err.message || "Gönderilemedi, tekrar deneyin.";
    } finally { btn.disabled = false; }
  });
})();
