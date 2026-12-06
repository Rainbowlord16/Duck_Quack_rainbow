/* Register the PWA shell after the page has loaded. */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { scope: "./" })
      .catch(error => console.warn("Duck Quack offline shell unavailable:", error));
  });
}
