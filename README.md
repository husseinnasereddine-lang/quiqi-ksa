# Quiqi KSA

A Chrome extension for Quiqup's KSA orders on Quiqdash. It turns a Saudi national address code into a full address, or finds the code from the address, and saves it to the order in one click.

It has the same KSA logic as [Quiqi](https://github.com/husseinnasereddine-lang/quiqi-extension), on its own, in green and purple. It contains no client data.

## What it does

Open a KSA order at `business-ae-beta.quiqup.com/order/<id>` and click the green Quiqi icon.

- **Search** (the order has a code like `ABCD1234`): gets the full address from Google, with no new tab.
- **Find national address** (no code, but Address 1 has text): searches that text, up to 4 ways. The code must end with the address's building number. With no building number, only a code in Google's map card counts.
- **One format**, from English or Arabic results: code, building and street, additional number, district, city, postal code.
- **Save to Address 1**, or **Save address + national address** when the code was found from the address.

**Check the address before you click Save.** One click replaces the receiver's Address 1. Address 2, apartment, town, country and map pin stay as they are. The popup shows what Address 1 was before.

It won't save when Quiqdash has the receiver's Edit greyed out, or when the order is In Transit, Out for delivery, Delivered, Cancelled or Returned.

## Install

1. Download or clone this repository.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the **`extension`** folder.
4. Pin **Quiqi KSA** to the toolbar.
5. Refresh any Quiqdash order that was already open.

It can be installed next to Quiqi.

## Privacy

- Uses your own Quiqdash login. There are no API keys.
- Sends only the national address code, or the Address 1 text and city, to Google Search, and only when you click a search button.
- Changes an order only when you click Save.

## Files

| File | What |
|---|---|
| `extension/popup.js` | Reads the receiver, searches, formats and saves |
| `extension/popup.html`, `popup.css` | The popup and its colours (set at the top of `popup.css`) |
| `extension/qd-hook.js` | Keeps the receiver's current address from Quiqdash, so a save leaves the other fields unchanged |

The current Quiqi also keeps its KSA box, so a fix to the KSA logic has to be made in both: here in `popup.js`, and there in `ksa-popup.js`.

## Known limits

- Google gives no code for an address without a building number, or for a map pin alone.
- Quiqdash ignores a separate postal code, so it stays at the end of Address 1.
- If Google asks for a robot check, open the linked search, do the check, then search again.
