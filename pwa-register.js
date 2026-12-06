/* Register the PWA shell after the page has loaded. */
if ("serviceWorker" in navigator && location.protocol === "https:" && !["localhost", "127.0.0.1"].includes(location.hostname)) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { scope: "./" })
      .catch(error => console.warn("Duck Quack offline shell unavailable:", error));
  });
}
