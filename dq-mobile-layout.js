/* Mobile panel navigation. Desktop keeps the full three-column workspace. */
(() => {
  const nav = document.getElementById("dqMobileTabbar");
  if (!nav) return;
  const buttons = [...nav.querySelectorAll("[data-dq-mobile-tab]")];
  const valid = new Set(["play", "worlds", "social", "systems"]);
  const setTab = (tab, focus = false) => {
    if (!valid.has(tab)) return;
    document.body.dataset.dqMobileTab = tab;
    for (const button of buttons) {
      const active = button.dataset.dqMobileTab === tab;
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
      button.tabIndex = active ? 0 : -1;
      if (active && focus) button.focus({ preventScroll: true });
    }
    const activePanel = document.querySelector(
      tab === "play" || tab === "social"
        ? "#gameAppRoot > section:nth-child(2)"
        : tab === "worlds"
          ? "#gameAppRoot > section:nth-child(1)"
          : "#gameAppRoot > section:nth-child(3)"
    );
    if (activePanel) activePanel.scrollTop = 0;
  };
  nav.addEventListener("click", event => {
    const button = event.target.closest("[data-dq-mobile-tab]");
    if (button) setTab(button.dataset.dqMobileTab);
  });
  nav.addEventListener("keydown", event => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    const current = buttons.findIndex(button => button.getAttribute("aria-selected") === "true");
    const next = (current + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
    event.preventDefault();
    setTab(buttons[next].dataset.dqMobileTab, true);
  });
  setTab("play");
})();
