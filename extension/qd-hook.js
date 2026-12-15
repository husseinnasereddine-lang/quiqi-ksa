// Quiqi KSA on Quiqdash (runs inside the page, before Quiqdash's own code).
// Quiqdash loads an order's details with one request ("orderDetailsQuery" to orders-api).
// This keeps the receiver's current address from that answer in the page, so "Save to Address 1"
// (popup.js) can send the other address fields back unchanged. It changes nothing and sends nothing.
// The name is different from Quiqi's own copy, so both extensions can be installed together.
(() => {
  const realFetch = window.fetch;
  window.fetch = async function (...args) {
    const res = await realFetch.apply(this, args);
    try {
      const url = String((args[0] && args[0].url) || args[0]);
      const body = args[1] && typeof args[1].body === "string" ? args[1].body : "";
      if (url.includes("orders-api.quiqup.com/graph") && body.includes("orderDetailsQuery")) {
        res.clone().json().then((j) => {
          const n = j && j.data && j.data.orders && j.data.orders.edges && j.data.orders.edges[0] && j.data.orders.edges[0].node;
          if (!n) return;
          window.__quiqiKsaOrders = window.__quiqiKsaOrders || {};
          window.__quiqiKsaOrders[String(n.clientOrderID)] = { destination: n.destination || null, state: n.state || "" };
        }).catch(() => {});
      }
    } catch (e) { /* never break Quiqdash */ }
    return res;
  };
})();
