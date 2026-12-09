# Split Bill Tracker

A simple, zero-dependency split-bill (shared expense) tracker. Runs entirely in the browser — no build step, no server, no external libraries. Data is stored in your browser's `localStorage`.

## Features

- **Groups** — create multiple groups (e.g. "Trip to Lisbon", "Flat 4B"), each with its own members, expenses, and currency symbol. Delete a group with all its data.
- **Members** — add members to a group; members used in expenses or settlements are protected from accidental removal.
- **Expenses** — log an expense with an amount, description, and who paid. Split it:
  - **Equally** between any subset of members (remainder cents are distributed fairly), or
  - **Custom** — enter each member's exact share; the form validates that shares add up to the total.
- **Balances dashboard** — each member's current net balance: what they are owed (paid more than their share), what they owe, or settled.
- **Settle up** — a simplified debt list computed with a greedy min-cash-flow algorithm, so the fewest possible payments clear all debts. Each suggested payment has a **Mark settled** button.
- **Settlement history** — settled payments are recorded (and applied to balances); each can be undone.

## Running

Open `index.html` directly in a browser, or serve the folder:

```bash
npx serve .
# or
python3 -m http.server 8080
```

Then visit the printed URL.

## Testing the logic

A small Node smoke test covers the split math, balance computation, and debt simplification:

```bash
node test/logic.test.js
```

## How it works

- All money amounts are stored as integer **cents** to avoid floating-point errors.
- A member's balance = everything they paid − their share of every expense − payments they've settled.
- The settle-up list repeatedly matches the largest debtor with the largest creditor until all balances reach zero.

## Project structure

```
index.html   Page structure
styles.css   Styling
app.js       State, rendering, and all logic
test/        Logic smoke test
```
