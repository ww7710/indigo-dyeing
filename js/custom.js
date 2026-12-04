/**
 * 一抹藍・染出傳統新潮流｜三峽藍染文化數位推廣專題
 * 全站原生互動控制核心 (js/custom.js - 無 jQuery / 無 Bootstrap JS 依賴)
 * 功能包含：導覽列黏滯陰影、手機版漢堡選單開關、平滑錨點捲動與區段偵測、頁籤切換
 */

document.addEventListener("DOMContentLoaded", () => {
  initStickyNavbarShadow();
  initMobileMenuToggle();
  initSmoothAnchorNavigation();
  initNativeTabs();
});

/* ==========================================================================
   1. 導覽列滾動陰影偵測 (Sticky Navbar Scroll Shadow)
   ========================================================================== */
function initStickyNavbarShadow() {
  const navbar = document.querySelector(".navbar");
  if (!navbar) return;

  const updateShadow = () => {
    if (window.scrollY > 20) {
      navbar.classList.add("is-scrolled");
    } else {
      navbar.classList.remove("is-scrolled");
    }
  };

  window.addEventListener("scroll", updateShadow, { passive: true });
  updateShadow();
}

/* ==========================================================================
   2. 手機版漢堡選單開關控制 (Mobile Hamburger Collapse)
   ========================================================================== */
function initMobileMenuToggle() {
  const togglers = document.querySelectorAll(".navbar-toggler");
  if (!togglers.length) return;

  togglers.forEach((toggler) => {
    const targetSelector =
      toggler.getAttribute("data-bs-target") || "#navbarNav";
    const targetEl = document.querySelector(targetSelector);
    if (!targetEl) return;

    // 點擊漢堡按鈕切換展開／收合狀態
    toggler.addEventListener("click", () => {
      const isExpanded = toggler.getAttribute("aria-expanded") === "true";
      toggler.setAttribute("aria-expanded", String(!isExpanded));
      targetEl.classList.toggle("show", !isExpanded);
    });

    // 手機版點擊任一導覽列連結後自動收合選單
    targetEl.querySelectorAll(".nav-link").forEach((link) => {
      link.addEventListener("click", () => {
        toggler.setAttribute("aria-expanded", "false");
        targetEl.classList.remove("show");
      });
    });
  });
}

/* ==========================================================================
   3. 平滑錨點捲動與目前瀏覽區段追蹤 (Smooth Scroll & ScrollSpy)
   ========================================================================== */
function initSmoothAnchorNavigation() {
  const navbar = document.querySelector(".navbar");
  const navScrollLinks = Array.from(
    document.querySelectorAll(".navbar-nav .nav-item .click-scroll")
  );
  const customLinks = Array.from(document.querySelectorAll(".custom-link"));

  // 共用平滑捲動計算函式（扣除固定導覽列高度）
  const scrollToTarget = (hash) => {
    if (!hash || !hash.startsWith("#")) return false;
    const targetEl = document.querySelector(hash);
    if (!targetEl) return false;

    const headerHeight = navbar ? navbar.offsetHeight + 10 : 84;
    const targetTop =
      targetEl.getBoundingClientRect().top + window.scrollY - headerHeight;

    window.scrollTo({
      top: Math.max(0, targetTop),
      behavior: "smooth",
    });
    return true;
  };

  // 綁定頁面內錨點按鈕點擊事件 (.custom-link 與 .click-scroll)
  [...new Set([...navScrollLinks, ...customLinks])].forEach((link) => {
    link.addEventListener("click", (e) => {
      const href = link.getAttribute("href");
      if (href && href.startsWith("#") && document.querySelector(href)) {
        e.preventDefault();
        scrollToTarget(href);
      }
    });
  });

  // 僅針對包含本頁錨點 (#...) 的導覽連結啟用滾動位置高亮
  const localAnchors = navScrollLinks.filter((link) => {
    const href = link.getAttribute("href");
    return href && href.startsWith("#") && document.querySelector(href);
  });

  if (!localAnchors.length) return;

  localAnchors.forEach((link, idx) => {
    link.classList.toggle("active", idx === 0);
    link.classList.toggle("inactive", idx !== 0);
  });

  const onScrollSpy = () => {
    const scrollPos = window.scrollY;
    let activeLink = localAnchors[0];

    localAnchors.forEach((link) => {
      const target = document.querySelector(link.getAttribute("href"));
      if (target) {
        const offsetSection =
          target.getBoundingClientRect().top + window.scrollY - 96;
        if (scrollPos + 1 >= offsetSection) {
          activeLink = link;
        }
      }
    });

    localAnchors.forEach((link) => {
      const isCurrent = link === activeLink;
      link.classList.toggle("active", isCurrent);
      link.classList.toggle("inactive", !isCurrent);
    });
  };

  window.addEventListener("scroll", onScrollSpy, { passive: true });
}

/* ==========================================================================
   4. 原生頁籤切換控制 (Native Tabs Switcher，取代 Bootstrap Tabs JS)
   ========================================================================== */
function initNativeTabs() {
  const tabTriggers = document.querySelectorAll('[data-bs-toggle="tab"]');
  if (!tabTriggers.length) return;

  tabTriggers.forEach((trigger) => {
    trigger.addEventListener("click", () => {
      const tabList = trigger.closest('[role="tablist"]');
      const targetSelector = trigger.getAttribute("data-bs-target");
      const targetPane = targetSelector
        ? document.querySelector(targetSelector)
        : null;
      if (!targetPane) return;

      // 重設同一群組內所有頁籤按鈕狀態
      if (tabList) {
        tabList.querySelectorAll('[data-bs-toggle="tab"]').forEach((btn) => {
          btn.classList.remove("active");
          btn.setAttribute("aria-selected", "false");
        });
      }

      // 重設對應內容面板群組狀態
      const tabContent = targetPane.parentElement;
      if (tabContent) {
        tabContent.querySelectorAll(".tab-pane").forEach((pane) => {
          pane.classList.remove("active", "show");
        });
      }

      // 啟動目標頁籤與對應內容面板
      trigger.classList.add("active");
      trigger.setAttribute("aria-selected", "true");
      targetPane.classList.add("active");
      requestAnimationFrame(() => {
        targetPane.classList.add("show");
      });
    });
  });
}
