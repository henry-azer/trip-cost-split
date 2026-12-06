# Trip Split

Split trip expenses between friends. No backend, no account, no tracking.
Static files only: `index.html`, `styles.css`, `app.js`, `logic.js`.

- Add people any time, rename or remove them (only if they are in no payment).
- Each payment: what, how much, who paid, who it was for.
  - **Equally** between the chosen people
  - **Custom amounts**: fix some people's part, the rest is split equally
  - **By shares**: weights (2 shares vs 1)
- Settle-up screen: minimal transfers plus per-person balances.
- **Save file / Open / drag and drop** a `.tripsplit.json` to keep editing later. The trip also autosaves in the browser.
- **Share** builds a WhatsApp message (editable, copy or open WhatsApp).

Money is stored as integer cents, so splits never lose a cent.

## Run locally

    python3 -m http.server 8000   # then open http://localhost:8000/?sample

## Test

    node --test

## Deploy (GitHub Pages)

Push to `main`. Then Settings › Pages › Source: **GitHub Actions**. The workflow in `.github/workflows/pages.yml` runs the tests and publishes.
