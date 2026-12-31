(() => {
  const isEmbed = new URLSearchParams(location.search).get("wt_embed") === "1";
  if (isEmbed) document.documentElement.classList.add("wt-ia-embed");

  if (window.__wtIaEnhanced) return;
  window.__wtIaEnhanced = true;

  const PREFIX_RE = /^\/(zh-tw|en|ru|de|fr|es|pt|pl|ja|ko)(?=\/|$)/i;

  const I18N = {
    zh: {
      g1: "载具与数据", g2: "战绩与对局", g3: "模拟与行情",
      replays: "单局回放", player: "玩家统计",
      tree: "科技树", models: "载具模型", missiles: "弹道计算",
      gdQuick: "关联页面：",
      modelsNote: "本页已合并「三维模型 / 自定义挂载」与「装甲 / 穿深模拟」（原 /penetration/）",
    },
    "zh-tw": {
      g1: "載具與數據", g2: "戰績與對局", g3: "模擬與行情",
      replays: "單局回放", player: "玩家統計",
      tree: "科技樹", models: "載具模型", missiles: "彈道計算",
      gdQuick: "關聯頁面：",
      modelsNote: "本頁已合併「三維模型 / 自訂掛載」與「裝甲 / 穿深模擬」（原 /penetration/）",
    },
    en: {
      g1: "Vehicles & Data", g2: "Stats & Matches", g3: "Sim & Market",
      replays: "Battle Replays", player: "Player Stats",
      tree: "Tech Tree", models: "Vehicle Models", missiles: "Ballistics",
      gdQuick: "Related:",
      modelsNote: "Includes 3D vehicle/loadout preview and armor penetration simulation (formerly /penetration/).",
    },
    ru: {
      g1: "Техника и данные", g2: "Статистика и бои", g3: "Сим и рынок",
      replays: "Повторы боёв", player: "Статистика игрока",
      tree: "Дерево техники", models: "Модели техники", missiles: "Баллистика",
      gdQuick: "Связанное:",
      modelsNote: "Объединяет 3D-модели / подвесы и симуляцию пробития брони (ранее /penetration/).",
    },
    ja: {
      g1: "車両・データ", g2: "戦績・対戦", g3: "模擬・市場",
      replays: "戦闘リプレイ", player: "プレイヤー統計",
      tree: "技術ツリー", models: "車両モデル", missiles: "弾道計算",
      gdQuick: "関連ページ：",
      modelsNote: "3Dモデル・兵装プレビューと装甲貫通シミュレーション（旧 /penetration/）を統合しています。",
    },
    ko: {
      g1: "장비 및 데이터", g2: "전적 및 대전", g3: "시뮬 및 마켓",
      replays: "전투 리플레이", player: "플레이어 통계",
      tree: "연구 트리", models: "장비 모델", missiles: "탄도 계산",
      gdQuick: "관련 페이지:",
      modelsNote: "3D 모델·무장 미리보기와 장갑 관통 시뮬레이션(구 /penetration/)이 통합되어 있습니다.",
    },
    de: {
      g1: "Fahrzeuge & Daten", g2: "Statistik & Gefechte", g3: "Sim & Markt",
      replays: "Gefechtsreplays", player: "Spielerstatistik",
      tree: "Forschungsbaum", models: "Fahrzeugmodelle", missiles: "Ballistik",
      gdQuick: "Verknüpft:",
      modelsNote: "Enthält 3D-Modelle/Zuladungen sowie Panzerungs- und Durchschlagssimulation (ehemals /penetration/).",
    },
    fr: {
      g1: "Véhicules & Données", g2: "Stats & Matchs", g3: "Sim & Marché",
      replays: "Replays", player: "Stats joueur",
      tree: "Arbre techno", models: "Modèles 3D", missiles: "Balistique",
      gdQuick: "Liés :",
      modelsNote: "Regroupe l'aperçu 3D/emports et la simulation de pénétration (anciennement /penetration/).",
    },
    es: {
      g1: "Vehículos y datos", g2: "Estadísticas", g3: "Sim y mercado",
      replays: "Repeticiones", player: "Estadísticas jugador",
      tree: "Árbol tecnológico", models: "Modelos 3D", missiles: "Balística",
      gdQuick: "Relacionado:",
      modelsNote: "Incluye vista previa 3D/cargas y simulación de penetración (antes /penetration/).",
    },
    pt: {
      g1: "Veículos e dados", g2: "Estatísticas", g3: "Sim e mercado",
      replays: "Replays", player: "Stats do jogador",
      tree: "Árvore tecnológica", models: "Modelos 3D", missiles: "Balística",
      gdQuick: "Relacionado:",
      modelsNote: "Inclui prévia 3D/armamentos e simulação de penetração (antigo /penetration/).",
    },
    pl: {
      g1: "Pojazdy i dane", g2: "Statystyki i bitwy", g3: "Symulacje i rynek",
      replays: "Powtórki", player: "Statystyki gracza",
      tree: "Drzewko badań", models: "Modele 3D", missiles: "Balistyka",
      gdQuick: "Powiązane:",
      modelsNote: "Zawiera podgląd 3D/uzbrojenia oraz symulację penetracji pancerza (dawniej /penetration/).",
    },
  };

  function getLangInfo() {
    const raw = (document.documentElement.lang || "zh").toLowerCase();
    const m = location.pathname.match(PREFIX_RE);
    const prefix = m ? m[0].toLowerCase() : "";
    const key = (raw === "zh-tw" || raw === "zh-hant" || raw === "zh-hk") ? "zh-tw" : raw.split("-")[0];
    return { prefix, t: I18N[key] || I18N.zh };
  }

  function stripPrefix(pathname) {
    const p = (pathname || "/").replace(PREFIX_RE, "") || "/";
    return p.endsWith("/") ? p : p + "/";
  }

  // Embedded iframe child: report live height & accept theme sync from parent
  if (isEmbed) {
    const sendHeight = () => {
      try {
        const el = document.querySelector(".uid-main, main, #root") || document.body;
        const h = Math.max(420, Math.ceil(Math.max(el.scrollHeight, document.documentElement.scrollHeight) + 12));
        parent.postMessage({ type: "wt-ia-embed-height", height: h }, location.origin);
      } catch {}
    };
    const startEmbed = () => {
      sendHeight();
      if (typeof ResizeObserver === "function") {
        const ro = new ResizeObserver(sendHeight);
        ro.observe(document.documentElement);
        const main = document.querySelector(".uid-main, main, #root");
        if (main) ro.observe(main);
      }
      setInterval(sendHeight, 700);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startEmbed, { once: true });
    else startEmbed();
    window.addEventListener("message", (ev) => {
      if (ev.origin !== location.origin || !ev.data) return;
      if (ev.data.type === "wt-ia-theme" && ev.data.theme) {
        document.documentElement.dataset.theme = ev.data.theme;
        document.documentElement.style.colorScheme = ev.data.theme;
      }
    });
    return;
  }

  // Non-destructive sidebar grouping via CSS order (keeps React-owned <a> DOM order intact for :nth-child icons)
  const ROUTE_ORDER = {
    "/": 10,
    "/tree/": 21,
    "/models/": 22,
    "/paint/": 23,
    "/gamedata/": 24,
    "/replays/": 31,
    "/winrates/": 32,
    "/map/": 33,
    "/blacklist/": 34,
    "/missiles/": 41,
    "/market/": 42,
  };

  function applySidebarGroups() {
    const { t } = getLangInfo();
    document.querySelectorAll("#site-header-root .site-nav").forEach((nav) => {
      if (nav.dataset.wtIaGrouped === "1") return;
      const links = [...nav.querySelectorAll(":scope > a[href]")];
      if (links.length < 6) return;
      nav.dataset.wtIaGrouped = "1";
      nav.classList.add("wt-ia-grouped-nav");

      let matched = 0;
      for (const a of links) {
        try {
          const path = stripPrefix(new URL(a.getAttribute("href"), location.origin).pathname);
          if (Object.hasOwn(ROUTE_ORDER, path)) {
            a.style.order = String(ROUTE_ORDER[path]);
            matched++;
          } else {
            a.style.order = "90";
          }
        } catch {}
      }
      if (matched < 5) return;

      for (const [ord, label] of [[20, t.g1], [30, t.g2], [40, t.g3]]) {
        const div = document.createElement("div");
        div.className = "wt-ia-group-label";
        div.style.order = String(ord);
        div.setAttribute("aria-hidden", "true");
        div.textContent = label;
        nav.appendChild(div);
      }
    });
  }

  const prefetched = new Set();
  function prefetchUrl(href) {
    try {
      const u = new URL(href, location.origin);
      if (u.origin !== location.origin || u.href === location.href || prefetched.has(u.pathname + u.search)) return;
      prefetched.add(u.pathname + u.search);
      const link = document.createElement("link");
      link.rel = "prefetch";
      link.as = "document";
      link.href = u.href;
      document.head.appendChild(link);
    } catch {}
  }

  function attachNavPrefetch() {
    document.querySelectorAll("#site-header-root .site-nav a[href]").forEach((a) => {
      if (a.dataset.wtPrefetch === "1") return;
      a.dataset.wtPrefetch = "1";
      const go = () => prefetchUrl(a.href);
      a.addEventListener("pointerenter", go, { passive: true });
      a.addEventListener("focus", go, { passive: true });
    });
  }

  function currentNickParam() {
    try {
      const q = new URLSearchParams(location.search).get("nickname");
      if (q && q.trim()) return q.trim().slice(0, 64);
      const inp = document.querySelector(".replay-search input[type=text], .replay-search input:not([type]), .player-search input");
      if (inp && inp.value && inp.value.trim()) return inp.value.trim().slice(0, 64);
    } catch {}
    return "";
  }

  // Seamless zero-reload in-page switcher between /replays/ and /player/
  // Keeps sidebar & .wt-ia-tabs mounted so wt-glass plays the FULL 560ms liquid-glass spring glide!
  function initReplaysPlayerTabs() {
    if (document.querySelector(".wt-ia-tabs")) return;
    const { prefix, t } = getLangInfo();
    const initialRoute = stripPrefix(location.pathname);
    if (initialRoute !== "/replays/" && initialRoute !== "/player/") return;

    const main = document.querySelector(".replay-page .uid-main, .player-page .uid-main, main");
    if (!main) return;

    // Wrap existing page content (all siblings inside main) so we can cross-fade cleanly
    // Non-destructive: keep React children directly inside <main>

    const embedPane = document.createElement("div");
    embedPane.className = "wt-ia-pane wt-ia-pane-embed";
    embedPane.hidden = true;

    const peerRoute = initialRoute === "/replays/" ? "/player/" : "/replays/";
    let iframe = null;
    let activeRoute = initialRoute;

    const nav = document.createElement("div");
    nav.className = "wt-ia-tabs mode-tabs";
    nav.setAttribute("role", "tablist");
    nav.setAttribute("aria-label", `${t.replays} / ${t.player}`);

    let hideTimer = 0;
    let rafId = 0;
    const setTabCurrent = (route) => {
      nav.querySelectorAll("button").forEach((el) => {
        el.setAttribute("aria-pressed", el.dataset.route === route ? "true" : "false");
      });
    };

    const syncEmbedTheme = () => {
      if (!iframe || !iframe.contentWindow) return;
      try {
        iframe.contentWindow.postMessage({ type: "wt-ia-theme", theme: document.documentElement.dataset.theme || "light" }, location.origin);
      } catch {}
    };

    const themeObs = new MutationObserver(syncEmbedTheme);
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    window.addEventListener("message", (ev) => {
      if (ev.origin !== location.origin || !ev.data) return;
      if (ev.data.type === "wt-ia-embed-height" && iframe && Number.isFinite(ev.data.height)) {
        iframe.style.height = `${Math.max(420, Math.min(20000, ev.data.height))}px`;
      }
    });

    function ensureIframe(nick) {
      const targetSearch = nick ? `?nickname=${encodeURIComponent(nick)}&wt_embed=1` : "?wt_embed=1";
      const src = prefix + peerRoute + targetSearch;
      if (!iframe) {
        iframe = document.createElement("iframe");
        iframe.className = "wt-ia-embed-frame";
        iframe.title = peerRoute === "/player/" ? t.player : t.replays;
        iframe.setAttribute("scrolling", "no");
        iframe.style.opacity = "0";
        iframe.addEventListener("load", () => {
          iframe.style.opacity = "1";
          syncEmbedTheme();
        });
        iframe.src = src;
        embedPane.appendChild(iframe);
      } else if (nick && iframe.dataset.nick !== nick) {
        iframe.style.opacity = "0";
        iframe.src = src;
      }
      iframe.dataset.nick = nick || "";
    }

    function switchTo(route, push = true) {
      if (route === activeRoute) return;
      const nick = currentNickParam();
      activeRoute = route;
      // Flip aria-current IMMEDIATELY so wt-glass runs the full 560ms spring liquid-glass glide!
      setTabCurrent(route);

      const url = prefix + route + (nick ? `?nickname=${encodeURIComponent(nick)}` : "");
      if (push) {
        try { history.pushState({ wtIaRoute: route }, "", url); } catch {}
      }

      if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0; }
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      if (route === initialRoute) {
        embedPane.classList.remove("is-active");
        embedPane.hidden = true;
        main.classList.remove("wt-ia-showing-embed");
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (activeRoute === initialRoute) {
            main.classList.remove("wt-ia-showing-embed");
            main.classList.remove("wt-ia-showing-embed");
          }
        });
      } else {
        ensureIframe(nick);
        main.classList.add("wt-ia-showing-embed");
        main.classList.add("wt-ia-showing-embed");
        embedPane.hidden = false;
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (activeRoute !== initialRoute) {
            embedPane.hidden = false;
            embedPane.classList.add("is-active");
          }
        });
      }
    }

    for (const [route, label] of [["/replays/", t.replays], ["/player/", t.player]]) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wt-ia-tab";
      btn.dataset.route = route;
      btn.textContent = label;
      btn.setAttribute("aria-pressed", route === initialRoute ? "true" : "false");
      btn.addEventListener("pointerenter", () => prefetchUrl(prefix + route + "?wt_embed=1"), { passive: true });
      btn.addEventListener("click", (ev) => {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) {
          window.open(prefix + route, "_blank");
          return;
        }
        switchTo(route, true);
      });
      nav.appendChild(btn);
    }

    window.addEventListener("popstate", () => {
      const r = stripPrefix(location.pathname);
      if (r === "/replays/" || r === "/player/") switchTo(r, false);
    });
    main.insertBefore(nav, main.firstChild);
    main.appendChild(embedPane);
  }

  function injectOtherEnhancements() {
    const { prefix, t } = getLangInfo();
    const route = stripPrefix(location.pathname);

    if (route === "/models/") {
      if (document.querySelector(".wt-ia-note-bar")) return;
      const root = document.querySelector("#root main, #root > div");
      if (!root) return;
      const note = document.createElement("div");
      note.className = "wt-ia-note-bar";
      note.textContent = t.modelsNote;
      root.prepend(note);
    } else if (route === "/gamedata/") {
      if (document.querySelector(".wt-ia-quick-links")) return;
      const h1 = document.querySelector("main h1, #root h1");
      if (!h1) return;
      const anchor = h1.closest("header, .page-head, .uid-heading") || h1;
      const bar = document.createElement("div");
      bar.className = "wt-ia-quick-links";
      const lbl = document.createElement("span");
      lbl.textContent = t.gdQuick;
      bar.appendChild(lbl);
      for (const [r, text] of [["/tree/", t.tree], ["/models/", t.models], ["/missiles/", t.missiles]]) {
        const a = document.createElement("a");
        a.href = prefix + r;
        a.textContent = text;
        bar.appendChild(a);
      }
      anchor.after(bar);
    }
  }

  function run() {
    applySidebarGroups();
    attachNavPrefetch();
    initReplaysPlayerTabs();
    injectOtherEnhancements();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
  else run();

  const obs = new MutationObserver(() => {
    applySidebarGroups();
    attachNavPrefetch();
    initReplaysPlayerTabs();
    injectOtherEnhancements();
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(() => {
    obs.disconnect();
    // The models page builds the sidebar anew between ground vehicles and aircraft, at any time.
    const header = document.querySelector("#site-header-root");
    if (!header) return;
    const redo = () => { applySidebarGroups(); attachNavPrefetch(); };
    new MutationObserver(redo).observe(header, { childList: true, subtree: true });
    redo();
  }, 12000);
})();
