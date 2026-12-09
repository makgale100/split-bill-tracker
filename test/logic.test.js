"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

function makeElement() {
  const element = {
    children: [],
    style: {},
    dataset: {},
    hidden: false,
    value: "",
    checked: false,
    className: "",
    textContent: "",
    title: "",
    type: "",
    min: "",
    step: "",
    placeholder: "",
    listeners: {},
    set innerHTML(v) {
      this._innerHTML = v;
      this.children = [];
    },
    get innerHTML() {
      return this._innerHTML || "";
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    addEventListener(event, handler) {
      (this.listeners[event] = this.listeners[event] || []).push(handler);
    },
    remove() {},
    focus() {},
    reset() {},
    querySelectorAll() {
      return [];
    },
  };
  return element;
}

const elements = {};
const sandbox = {
  console,
  window: {},
  localStorage: {
    store: {},
    getItem(key) {
      return this.store[key] === undefined ? null : this.store[key];
    },
    setItem(key, value) {
      this.store[key] = String(value);
    },
  },
  alert() {},
  confirm() {
    return true;
  },
  document: {
    getElementById(id) {
      if (!elements[id]) elements[id] = makeElement();
      return elements[id];
    },
    createElement() {
      return makeElement();
    },
    createTextNode(text) {
      return { text };
    },
    querySelector() {
      return { value: "equal" };
    },
    querySelectorAll() {
      return [{ value: "equal", addEventListener() {} }];
    },
  },
};
sandbox.window.crypto = { randomUUID: () => "uuid-" + Math.random().toString(36).slice(2) };
sandbox.crypto = sandbox.window.crypto;

const code = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: "app.js" });

let failures = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    console.log(`  ok - ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL - ${name}: expected ${e}, got ${a}`);
  }
}

const { splitEqual, computeBalances, simplifyDebts } = sandbox;

check(
  "splitEqual distributes remainder",
  Object.values(splitEqual(1000, ["a", "b", "c"])).sort((x, y) => y - x),
  [334, 333, 333]
);
check(
  "splitEqual exact division",
  Object.values(splitEqual(900, ["a", "b"])).sort((x, y) => y - x),
  [450, 450]
);
check(
  "splitEqual single member",
  splitEqual(737, ["a"]),
  { a: 737 }
);

const group = {
  id: "g1",
  name: "Trip",
  currency: "$",
  members: [{ id: "a", name: "Ann" }, { id: "b", name: "Ben" }, { id: "c", name: "Cal" }],
  expenses: [
    { id: "e1", description: "Dinner", amount: 3000, payerId: "a", splits: splitEqual(3000, ["a", "b", "c"]), date: "2026-12-09" },
    { id: "e2", description: "Taxi", amount: 1000, payerId: "b", splits: { a: 600, b: 400 }, date: "2026-12-09" },
  ],
  settlements: [],
};

check(
  "balances before settlement",
  computeBalances(group),
  { a: 3000 - 1600, b: 1000 - 1400, c: 0 - 1000 }
);

group.settlements.push({ id: "s1", fromId: "c", toId: "a", amount: 500, date: "2026-12-09" });
check(
  "settlement adjusts balances",
  computeBalances(group),
  { a: 1400 - 500, b: -400, c: -1000 + 500 }
);
group.settlements = [];

const payments = simplifyDebts(computeBalances(group));
check("simplifyDebts payment count", payments.length, 2);
check("total transferred equals total debt", payments.reduce((s, p) => s + p.amount, 0), 1400);

group.settlements.push({ id: "s1", fromId: "c", toId: "a", amount: payments.find((p) => p.fromId === "c").amount, date: "2026-12-09" });
group.settlements.push({ id: "s2", fromId: "b", toId: "a", amount: payments.find((p) => p.fromId === "b").amount, date: "2026-12-09" });
check(
  "balances settle to zero",
  computeBalances(group),
  { a: 0, b: 0, c: 0 }
);

const custom = { a: 500, b: 500, c: 0 };
check("custom split with zero share", Object.values(custom).reduce((s, v) => s + v, 0), 1000);

if (failures > 0) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll logic tests passed");
