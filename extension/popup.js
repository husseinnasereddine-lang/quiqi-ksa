// Quiqi KSA: the popup. On a Quiqdash order page it reads the RECEIVER's national address code
// (4 letters + 4 digits, e.g. ABCD1234) and shows the full address Google gives for it, or finds the
// code from the text in Address 1. One click saves the result to the order.
// The search is a plain request for Google's results page: no tab or window opens.
(function () {
  const QD_ORDER = /^https:\/\/business-ae-beta\.quiqup\.com\/order\/\d+/;
  const box = document.getElementById("ksa");
  if (!box) return;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Runs inside the Quiqdash order page and reads the receiver only. Works on the normal order page
  // (Receiver Info), on /ops (Receiver), and while Edit or Admin edit is open (reads the form's fields).
  async function readReceiver() {
    const inp = (n) => { const e = document.querySelector('input[name="destination.' + n + '"]'); return e ? e.value.trim() : ""; };
    const tidy = (v) => v.toUpperCase().replace(/\s/g, "");
    const isCode = (v) => /^[A-Z]{4}\d{4}$/.test(v);
    let sec = "";
    for (let k = 0; k < 30; k++) {
      const form = tidy(inp("address.ksa_national_address"));
      if (isCode(form)) return { code: form, name: inp("contact_name"), country: inp("address.country"), city: inp("address.city") || inp("address.town") };
      const t = document.body.innerText;
      let i = t.indexOf("Receiver Info"), j = i >= 0 ? t.indexOf("Order Info", i) : -1;
      if (i < 0) { i = t.search(/\nReceiver\n/); j = i >= 0 ? t.indexOf("\nParcel\n", i) : -1; }
      if (i >= 0) { sec = t.slice(i, j > i ? j : i + 3000); break; }
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!sec) return null;
    // An empty field has no line of its own, so the next label would be read as its value: skip labels.
    const LABEL = /^(name|phone( number)?|e-?mail|country|city|town|area|state|address ?\d?|apartment( number)?|national address|post ?code|postal code|coordinates|notes?)$/i;
    const val = (label) => {
      const v = ((sec.match(new RegExp("\\n" + label + "\\s*\\n\\s*([^\\n]*)", "i")) || [])[1] || "").trim();
      return LABEL.test(v) ? "" : v;
    };
    const fromField = tidy(val("NATIONAL ADDRESS"));
    let code = isCode(fromField) ? fromField : "";
    if (!code && /saudi|^K?SA$/i.test(val("COUNTRY"))) { const m = sec.toUpperCase().match(/\b[A-Z]{4}\s?\d{4}\b/); if (m) code = m[0].replace(/\s/g, ""); }
    return { code, name: val("NAME"), country: val("COUNTRY"), city: val("CITY"), address1: inp("address.address1") || val("ADDRESS1") };
  }

  // Runs inside the Quiqdash order page (Chrome's "MAIN" world, so it can use Quiqdash's sign-in).
  // Replaces the RECEIVER's Address 1 with the new address, without opening any form: it sends the
  // same request Quiqdash's Admin edit sends when you save the receiver address
  // (PUT {platform API}/quiqdash/orders/waypoints/{order}). Whatever was in Address 1 is replaced, not
  // added to. Address 2, apartment, town, country and map pin are sent back exactly as they are now.
  // Everything it needs is inside this function, because Chrome runs it in the page on its own.
  async function saveAddress1(address, orderId, nationalCode) {
    const newAddress = String(address || "").trim();
    if (!newAddress) return { ok: false, error: "There's no address to save." };

    // Quiqdash greys out the receiver's Edit (e.g. In Transit orders): respect that.
    const editBtn = [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") || b.innerText || "").trim() === "Edit receiver");
    if (editBtn && (editBtn.disabled || editBtn.getAttribute("aria-disabled") === "true")) {
      return { ok: false, error: "Quiqdash doesn't allow editing this order's receiver right now (Edit is greyed out). Nothing was changed." };
    }
    const badge = (document.body.innerText.match(/Order - \d+\s*\n\s*([^\n]+)/) || [])[1] || "";
    if (/^(in transit|out for delivery|delivered|delivery complete|cancell?ed|returned|return)/i.test(badge.trim())) {
      return { ok: false, error: "This order is " + badge.trim() + ", so Quiqdash doesn't allow editing it. Nothing was changed." };
    }

    // The receiver as Quiqdash loaded it (kept by qd-hook.js when the page loaded).
    const saved = (window.__quiqiKsaOrders || {})[orderId];
    const dest = saved && saved.destination;
    if (!dest) return { ok: false, error: "Quiqi KSA hasn't read this order's receiver yet. Reload the order page and try again. Nothing was changed." };
    const a = dest.address || {};
    const pick = (k) => (a[k] !== undefined && a[k] !== null && a[k] !== "" ? a[k] : dest[k]);
    const c = pick("coordinates") || {};
    const lat = Number(c.latitude ?? c.lat), lng = Number(c.longitude ?? c.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { ok: false, error: "This order has no map pin, so Quiqi KSA won't save from here. Nothing was changed." };
    const old = String(pick("address1") || "");
    if (old.trim() === newAddress) return { ok: false, old, error: "Address 1 already has this address. Nothing was changed." };

    const base = (globalThis.import_meta_env || {}).VITE_PLATFORM_BASE_URL;
    if (!base) return { ok: false, error: "Couldn't find Quiqdash's API address on this page. Nothing was changed." };
    let token = null;
    try { token = window.Clerk && window.Clerk.session && (await window.Clerk.session.getToken({ template: "default" })); } catch (e) { /* handled below */ }
    if (!token) return { ok: false, error: "You don't seem to be signed in to Quiqdash. Sign in again and retry. Nothing was changed." };

    const body = {
      address1: newAddress,
      address2: String(pick("address2") || ""),
      apartment_number: String(pick("apartmentNumber") || ""),
      town: String(pick("town") || pick("city") || ""),
      country: String(pick("country") || dest.addressCountry || ""),
      coordinates: { lat, lng },
      pin_check_type: "oms_update",
      waypoint_type: "destination",
    };
    // A code found from the address also goes in the National Address field (Quiqdash's own
    // Admin edit sends ksa_national_address in this same request for KSA receivers).
    if (nationalCode) body.ksa_national_address = String(nationalCode);
    let res;
    try {
      res = await fetch(base.replace(/\/$/, "") + "/quiqdash/orders/waypoints/" + encodeURIComponent(orderId), {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify(body),
      });
    } catch (e) {
      return { ok: false, old, error: "Couldn't reach Quiqdash (" + (e.message || e) + "). Reload the order to check whether it changed." };
    }
    if (!res.ok) {
      let why = "";
      try { const j = await res.clone().json(); why = j.message || j.error || (j.errors && JSON.stringify(j.errors)) || ""; } catch (e) { why = (await res.text().catch(() => "")).slice(0, 200); }
      return { ok: false, old, error: "Quiqdash refused the change (" + res.status + ")" + (why ? ": " + why : "") + ". Nothing was changed." };
    }
    // Keep Quiqi's copy in step, so a second save sends the new value as the old one.
    if (dest.address && typeof dest.address === "object") dest.address.address1 = newAddress; else dest.address1 = newAddress;
    return { ok: true, old };
  }

  function render(rcv, result, busy) {
    let h = `<div class="card"><div class="h">Receiver address</div>`;
    h += `<div class="who">${esc(rcv.name || "Receiver")}${rcv.city ? " · " + esc(rcv.city) : ""}</div>`;
    const saveLabel = result && result.fromAddress ? "Save address + national address" : "Add to Address 1";
    if (rcv.code) {
      h += `<div class="row"><span class="code">${esc(rcv.code)}</span></div>`;
    } else {
      h += `<div class="note">No national address on this order. Address 1:</div><div class="addr">${esc(rcv.address1)}</div>
          <div class="row"><button id="ksaGo" ${busy ? "disabled" : ""}>${busy ? "Searching…" : result ? "Search again" : "Find national address"}</button></div>`;
    }
    if (busy) h += `<div class="note">Looking it up on Google, this takes a few seconds…</div>`;
    if (result && result.ok && result.fromAddress) h += `<div class="row"><span class="note">Found national address</span><span class="code">${esc(result.code)}</span></div>`;
    if (result && result.ok) {
      h += `<div class="addr" id="ksaAddr">${esc(result.address)}</div>
            <div class="row"><button id="ksaPaste">${saveLabel}</button></div>
            <div id="ksaPasteMsg"></div>
            <div class="note">From ${esc(result.source)}. Check it matches the order first: one click replaces the order's receiver Address 1 in Quiqdash${result.fromAddress ? ", and puts " + esc(result.code) + " in National Address" : ""}.</div>`;
    } else if (result) {
      h += `<div class="err">${esc(result.error || "Something went wrong.")}</div>`;
      if (result.searchUrl) h += `<div class="note"><a href="${esc(result.searchUrl)}" target="_blank">Open the Google search</a> to look yourself.</div>`;
    }
    box.innerHTML = h + `</div>`;
    const go = document.getElementById("ksaGo");
    if (go) go.onclick = () => search(rcv);
    const ps = document.getElementById("ksaPaste");
    // One click saves.
    if (ps) ps.onclick = async () => {
      const msg = document.getElementById("ksaPasteMsg");
      ps.disabled = true; ps.textContent = "Saving…";
      msg.innerHTML = "";
      let out, tab;
      try {
        [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const orderId = ((tab.url || "").match(/\/order\/(\d+)/) || [])[1];
        if (!orderId) throw new Error("this isn't a Quiqdash order page");
        const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: saveAddress1, args: [result.address, orderId, result.fromAddress ? result.code : ""] });
        out = r && r.result;
      } catch (e) { out = { ok: false, error: "Quiqi KSA couldn't reach the page (" + (e.message || e) + "). Nothing was changed." }; }
      if (out && out.ok) {
        ps.textContent = "Saved ✓";
        msg.innerHTML = `<div class="note">Address 1 was "${esc(out.old || "empty")}"${result.fromAddress ? ` and National Address is now ${esc(result.code)}` : ""}. The order page reloads to show the change.</div>`;
        setTimeout(() => chrome.tabs.reload(tab.id), 1200);
      } else {
        ps.disabled = false; ps.textContent = saveLabel;
        msg.innerHTML = `<div class="err">${esc((out && out.error) || "Something went wrong. Check the order before trying again.")}</div>`;
      }
    };
  }

  const cacheKey = (rcv) => (rcv.code ? "ksa:" + rcv.code : "ksa-rev:" + rcv.address1);

  async function search(rcv) {
    const rescan = document.getElementById("rescan");
    rescan.disabled = true; // one search at a time
    render(rcv, null, true);
    let result;
    try { result = rcv.code ? await lookup(rcv.code) : await reverseLookup(rcv); }
    catch (e) { result = { ok: false, error: "Quiqi KSA couldn't search (" + (e.message || e) + ").", searchUrl: googleUrl(rcv.code || rcv.address1) }; }
    await chrome.storage.session.set({ [cacheKey(rcv)]: result });
    render(rcv, result, false);
    rescan.disabled = false;
  }

  const googleUrl = (code) => "https://www.google.com/search?hl=en&q=" + encodeURIComponent(code);

  // Gets Google's results page for the code without opening any tab, and reads the address
  // from it. One request each time an order with a code is opened (then remembered until Chrome closes),
  // or two when the code alone finds nothing: for some codes Google only shows its map card when
  // "Saudi Arabia" is added ("KSA" or the city name don't work).
  async function lookup(code) {
    let url;
    for (const q of [code, code + " Saudi Arabia"]) {
      url = googleUrl(q);
      const res = await fetch(url, { credentials: "include" });
      if (/\/sorry\//.test(res.url) || res.status === 429) {
        return { ok: false, error: "Google wants to check you're not a robot. Open the search, do the check, then click Re-scan.", searchUrl: url };
      }
      if (!res.ok) return { ok: false, error: "Google answered with an error (" + res.status + ").", searchUrl: url };
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      const found = readAddress(toLines(doc), code);
      // Quiqdash's address save ignores a separate postal code,
      // so the postal code stays at the end of the address, after the city, and is saved with Address 1.
      if (found) { const f = formatKsa(found.address, code); return { ok: true, code, address: f.postcode ? f.address + " " + f.postcode : f.address, source: found.source }; }
    }
    return { ok: false, error: "Google didn't show an address for " + code + ".", searchUrl: url };
  }

  // Reverse search: the order has an address but no national address code. Google's map card
  // shows the code for "building number + street" (in the card itself), not for a
  // map pin or a district alone. A code's 4 digits are the building number, so a code is only taken
  // when it ends with the address's building number; with no building number, only a code in Google's
  // map card counts. At most 4 Google requests per click.
  function reverseQueries(address1, city) {
    const a = toLatinDigits(address1)
      .replace(/\b(saudi arabia|kingdom of saudi arabia)\b|المملكة العربية السعودية|السعودية/gi, " ")
      .replace(/\b\d{5}\b/g, " ").replace(/\s+/g, " ").replace(/^[\s,،]+|[\s,،]+$/g, "").trim();
    const cityIn = city && !a.toLowerCase().includes(String(city).toLowerCase());
    const b = (a.match(/(?:^|[\s,،])(\d{4})(?=[\s,،]|$)/) || [])[1] || "";
    let street = "";
    if (b) { const m = a.match(new RegExp("(?:^|[\\s,،])" + b + "\\s+([^,،]+)")); if (m) street = m[1].trim(); }
    const qs = [a];
    if (b && street) qs.push(b + " " + street + (city ? " " + city : ""), b + " " + street);
    if (cityIn) qs.push(a + ", " + city);
    return { building: b, queries: [...new Set(qs.filter(Boolean))].slice(0, 4) };
  }

  async function reverseLookup(rcv) {
    const { building, queries } = reverseQueries(rcv.address1, rcv.city);
    if (!queries.length) return { ok: false, error: "Address 1 is empty, so there's nothing to search." };
    for (const q of queries) {
      const url = googleUrl(q);
      const res = await fetch(url, { credentials: "include" });
      if (/\/sorry\//.test(res.url) || res.status === 429) return { ok: false, error: "Google wants to check you're not a robot. Open the search, do the check, then click Search again.", searchUrl: url };
      if (!res.ok) continue;
      const lines = toLines(new DOMParser().parseFromString(await res.text(), "text/html"));
      const mi = lines.findIndex((l) => /^(Map results|نتائج الخريطة)$/i.test(l));
      // With a building number: any code on the page that ends with it. Without one: only a code in
      // Google's own map card, which is Google matching the address to one place.
      const zone = building ? lines : mi >= 0 ? lines.slice(mi, mi + 7) : [];
      const code = ((zone.join(" ").toUpperCase().match(/\b[A-Z]{4}\d{4}\b/g) || []).find((c) => !building || c.endsWith(building))) || "";
      if (!code) continue;
      const found = readAddress(lines, code);
      if (!found) continue;
      const f = formatKsa(found.address, code);
      return { ok: true, code, fromAddress: true, query: q, address: f.postcode ? f.address + " " + f.postcode : f.address, source: found.source + " (searched “" + q + "”)" };
    }
    return { ok: false, error: "Google didn't find a national address for this address (tried " + queries.length + " searches). Check the building number and street, or ask the customer for their national address code.", searchUrl: googleUrl(queries[0]) };
  }

  // The page's text, one line per block (the parsed page isn't drawn, so there's no innerText).
  function toLines(doc) {
    const BLOCK = /^(DIV|P|H1|H2|H3|H4|LI|UL|OL|TR|TD|TABLE|SECTION|HEADER|FOOTER|BR|CITE)$/;
    const out = []; let cur = "";
    const walk = (n) => {
      if (n.nodeType === 3) { cur += n.nodeValue; return; }
      if (n.nodeType !== 1 || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|IMG)$/i.test(n.tagName)) return;
      const b = BLOCK.test(n.tagName);
      if (b) { out.push(cur); cur = ""; }
      for (const c of n.childNodes) walk(c);
      if (b) { out.push(cur); cur = ""; }
    };
    if (doc.body) walk(doc.body);
    out.push(cur);
    return out.map((s) => toLatinDigits(s).replace(/\s+/g, " ").trim()).filter(Boolean);
  }

  // Puts a Google address in the agreed order:
  //   ABCD1234، 1234 شارع المثال، 5678, Example District, Jeddah
  // = code، building and street، additional number, district, city. The 5-digit postal code is taken
  // out (lookup puts it back after the city) and "Saudi Arabia" is dropped. After the code and after Arabic parts
  // the separator is the Arabic comma "، ", otherwise ", ".
  // Arabic-Indic (٠١٢) and Persian (۰۱۲) digits to 0-9, so Arabic results read the same as English ones.
  function toLatinDigits(s) {
    return String(s || "").replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) & 15));
  }

  function formatKsa(raw, code) {
    const C = code.toUpperCase();
    let postcode = "";
    const parts = [];
    for (let p of toLatinDigits(raw).split(/\s*[,،]\s*/)) {
      p = p.trim();
      if (!p || /^(saudi arabia|ksa|kingdom of saudi arabia|المملكة العربية السعودية|السعودية)$/i.test(p)) continue;
      // The postal code: 5 digits, alone or at the end of a part ("Jeddah 23753").
      // Also "الرمز البريدي 23753" and "23753 جدة" (postal code first, as Arabic results sometimes put it).
      p = p.replace(/^(postal code|postcode|zip( code)?|الرمز البريدي|رمز بريدي)\s*:?\s*/i, "");
      let m = p.match(/(?:^|\s)(\d{5})(?:-\d{4})?$/);
      if (m) { if (!postcode) postcode = m[1]; p = p.slice(0, m.index).trim(); if (!p) continue; }
      else if ((m = p.match(/^(\d{5})\s+(?=\D)/))) { if (!postcode) postcode = m[1]; p = p.slice(m[0].length).trim(); }
      if (p.toUpperCase() === C) continue; // the code goes first, once
      if (!parts.some((x) => x.toLowerCase() === p.toLowerCase())) parts.push(p);
    }
    const all = [code.toUpperCase(), ...parts];
    const arabic = /[؀-ۿ]/;
    let address = "";
    all.forEach((p, i) => { address += p + (i === all.length - 1 ? "" : i === 0 || arabic.test(p) ? "، " : ", "); });
    return { address, postcode };
  }

  function readAddress(lines, code) {
    const C = code.toUpperCase();
    const clean = (s) => s.replace(/\s*Read more\s*$/i, "").replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim();
    // 1. Google's own map card: "Map results", a title line (a street, or just the code), then the
    //    address line with the postal code. The code may be in either line, but it must be in the card:
    //    a card without it is some other place.
    const mi = lines.findIndex((l) => /^(Map results|نتائج الخريطة)$/i.test(l));
    let end = Math.min(mi + 7, lines.length);
    for (let i = mi + 1; mi >= 0 && i < end; i++) if (/^(Web results|نتائج الويب)$/i.test(lines[i])) end = i;
    if (mi >= 0 && lines.slice(mi + 1, end).some((l) => l.toUpperCase().includes(C))) {
      let k = -1;
      for (let i = mi + 1; i < end && k < 0; i++) if (/\b\d{5}\b/.test(lines[i])) k = i;
      for (let i = mi + 1; i < end && k < 0; i++) if (lines[i].toUpperCase().includes(C) && lines[i].toUpperCase() !== C) k = i;
      if (k > 0) {
        const prev = lines[k - 1];
        const usePrev = k - 1 > mi && prev.toUpperCase() !== C && !lines[k].includes(prev) && !/^(Directions|Share|Website)$/i.test(prev);
        let address = clean(usePrev ? prev + ", " + lines[k] : lines[k]);
        if (!address.toUpperCase().includes(C)) address = code + ", " + address;
        return { address, source: "Google map card" };
      }
    }
    // 2. First web result whose text has the code and a 5-digit postal code.
    for (let k = 0; k < lines.length; k++) {
      const l = lines[k];
      if (!l.toUpperCase().includes(C) || !/\b\d{5}\b/.test(l)) continue;
      const sentence = l.split(/(?<=\.)\s+/).find((s) => s.toUpperCase().includes(C)) || l;
      let site = "";
      for (let b = k - 1; b >= Math.max(0, k - 4); b--) {
        const m = lines[b].match(/https?:\/\/([^\s›/]+)/);
        if (m) { site = m[1].replace(/^www\./, ""); break; }
      }
      return { address: clean(sentence.replace(/^[A-Z][a-z]{2} \d{1,2}, \d{4}\s*[—-]\s*/, "")), source: site ? "web result from " + site : "Google results" };
    }
    return null;
  }

  // Header: Quiqi's face and one line saying what it's doing.
  function head(mood, text, busy) {
    const face = document.getElementById("face");
    face.innerHTML = `<span class="eyes">${esc(mood)}</span>`;
    face.classList.toggle("busy", !!busy);
    document.getElementById("sub").textContent = text;
  }
  function message(text, sub) {
    box.innerHTML = `<div class="empty">${esc(text)}</div>`;
    head("•_•", sub);
  }

  async function readOrder(fresh) {
    box.innerHTML = `<div class="loading">Reading the receiver<span class="dots"></span><div class="skel"><i></i><i></i><i></i></div></div>`;
    head("•ᴗ•", "Reading this order…", true);
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !QD_ORDER.test(tab.url || "")) return message("Open a KSA order on Quiqdash, then click Quiqi KSA.", "Not a Quiqdash order");
    let rcv;
    try {
      const [out] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readReceiver });
      rcv = out && out.result;
    } catch (e) { return message("Couldn't read this page (" + (e.message || e) + "). Reload the order and try again.", "Couldn't read this order"); }
    if (!rcv) return message("Couldn't find the receiver on this page. Wait for the order to finish loading, then click Re-scan.", "Couldn't read this order");
    const ksa = /saudi|^K?SA$/i.test(rcv.country);
    if (!rcv.code && !ksa) return message("This order's receiver isn't in Saudi Arabia, so there's nothing to do here.", "Not a KSA order");
    if (!rcv.code && String(rcv.address1 || "").trim().length <= 3) return message("This receiver has no national address code and no Address 1 to search.", "Nothing to search");
    const saved = (await chrome.storage.session.get(cacheKey(rcv)))[cacheKey(rcv)];
    head("^ᴗ^", "Order " + tab.url.match(/\/order\/(\d+)/)[1]);
    const known = !fresh && saved && saved.ok ? saved : null;
    // With a national address code the search starts by itself. Without one, the agent starts it.
    if (rcv.code && !known) return search(rcv);
    render(rcv, known, false);
  }

  document.getElementById("rescan").onclick = () => readOrder(true);
  readOrder();
})();
