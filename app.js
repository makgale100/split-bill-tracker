"use strict";

const STORAGE_KEY = "split-bill-tracker.v1";

const state = loadState();
const ui = { activeGroupId: null };

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.groups)) return parsed;
    }
  } catch (err) {
    console.warn("Could not load saved data:", err);
  }
  return { groups: [] };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function uid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function getActiveGroup() {
  return state.groups.find((g) => g.id === ui.activeGroupId) || null;
}

function getMember(group, memberId) {
  return group.members.find((m) => m.id === memberId) || null;
}

function memberName(group, memberId) {
  const m = getMember(group, memberId);
  return m ? m.name : "Unknown";
}

function formatCents(group, cents) {
  const symbol = group.currency || "$";
  const sign = cents < 0 ? "-" : "";
  return sign + symbol + (Math.abs(cents) / 100).toFixed(2);
}

function parseAmountToCents(value) {
  const n = Number.parseFloat(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

function splitEqual(totalCents, memberIds) {
  const shares = {};
  const n = memberIds.length;
  const base = Math.floor(totalCents / n);
  let remainder = totalCents - base * n;
  for (const id of memberIds) {
    let share = base;
    if (remainder > 0) {
      share += 1;
      remainder -= 1;
    }
    shares[id] = share;
  }
  return shares;
}

function computeBalances(group) {
  const balances = {};
  for (const m of group.members) balances[m.id] = 0;
  for (const e of group.expenses) {
    if (!(e.payerId in balances)) balances[e.payerId] = 0;
    balances[e.payerId] += e.amount;
    for (const [memberId, cents] of Object.entries(e.splits)) {
      if (!(memberId in balances)) balances[memberId] = 0;
      balances[memberId] -= cents;
    }
  }
  for (const s of group.settlements) {
    if (s.fromId in balances) balances[s.fromId] += s.amount;
    if (s.toId in balances) balances[s.toId] -= s.amount;
  }
  return balances;
}

function simplifyDebts(balances) {
  const debtors = [];
  const creditors = [];
  for (const [memberId, cents] of Object.entries(balances)) {
    if (cents < 0) debtors.push({ memberId, amount: -cents });
    else if (cents > 0) creditors.push({ memberId, amount: cents });
  }
  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const payments = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].amount, creditors[j].amount);
    payments.push({
      fromId: debtors[i].memberId,
      toId: creditors[j].memberId,
      amount,
    });
    debtors[i].amount -= amount;
    creditors[j].amount -= amount;
    if (debtors[i].amount === 0) i += 1;
    if (creditors[j].amount === 0) j += 1;
  }
  return payments;
}

const $ = (id) => document.getElementById(id);

function render() {
  renderGroupBar();
  const group = getActiveGroup();
  const app = $("app");
  const welcome = $("welcome");
  if (!group) {
    app.hidden = true;
    welcome.hidden = false;
    return;
  }
  app.hidden = false;
  welcome.hidden = true;
  renderMembers(group);
  renderExpenseForm(group);
  renderExpenses(group);
  renderBalances(group);
  renderSettleUp(group);
  renderSettlements(group);
}

function renderGroupBar() {
  const bar = $("group-bar");
  const select = $("group-select");
  bar.hidden = state.groups.length === 0;
  select.innerHTML = "";
  for (const group of state.groups) {
    const option = document.createElement("option");
    option.value = group.id;
    option.textContent = group.name;
    select.appendChild(option);
  }
  if (ui.activeGroupId) select.value = ui.activeGroupId;
  $("delete-group-btn").hidden = state.groups.length === 0;
}

function renderMembers(group) {
  const list = $("member-list");
  const empty = $("members-empty");
  list.innerHTML = "";
  empty.hidden = group.members.length > 0;
  for (const member of group.members) {
    const li = document.createElement("li");

    const left = document.createElement("span");
    left.className = "member-name";
    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.textContent = member.name.trim().charAt(0).toUpperCase() || "?";
    left.appendChild(avatar);
    left.appendChild(document.createTextNode(member.name));

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "delete-btn";
    removeBtn.title = "Remove member";
    removeBtn.textContent = "✕";
    removeBtn.addEventListener("click", () => removeMember(group.id, member.id));

    li.appendChild(left);
    li.appendChild(removeBtn);
    list.appendChild(li);
  }
}

function removeMember(groupId, memberId) {
  const group = getActiveGroup();
  if (!group || group.id !== groupId) return;
  const used =
    group.expenses.some((e) => e.payerId === memberId || memberId in e.splits) ||
    group.settlements.some((s) => s.fromId === memberId || s.toId === memberId);
  if (used) {
    alert("This member is part of existing expenses or settlements and cannot be removed.");
    return;
  }
  group.members = group.members.filter((m) => m.id !== memberId);
  saveState();
  render();
}

function renderExpenseForm(group) {
  const payerSelect = $("expense-payer");
  payerSelect.innerHTML = "";
  for (const member of group.members) {
    const option = document.createElement("option");
    option.value = member.id;
    option.textContent = member.name;
    payerSelect.appendChild(option);
  }

  const equalBox = $("equal-split-members");
  equalBox.innerHTML = "";
  for (const member of group.members) {
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = true;
    checkbox.dataset.memberId = member.id;
    label.appendChild(checkbox);
    label.appendChild(document.createTextNode(member.name));
    equalBox.appendChild(label);
  }

  renderCustomSplitInputs(group);
}

function renderCustomSplitInputs(group) {
  const box = $("custom-split-inputs");
  box.innerHTML = "";
  for (const member of group.members) {
    const label = document.createElement("label");
    label.textContent = member.name;
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.step = "0.01";
    input.placeholder = "0.00";
    input.dataset.memberId = member.id;
    input.addEventListener("input", () => updateCustomSplitStatus());
    box.appendChild(label);
    box.appendChild(input);
  }
  updateCustomSplitStatus();
}

function updateCustomSplitStatus() {
  const group = getActiveGroup();
  const status = $("custom-split-status");
  if (!group) return;
  const total = parseAmountToCents($("expense-amount").value) || 0;
  let assigned = 0;
  for (const input of $("custom-split-inputs").querySelectorAll("input")) {
    const cents = parseAmountToCents(input.value);
    if (cents) assigned += cents;
  }
  const diff = assigned - total;
  status.textContent = total === 0
    ? "Enter an expense amount first."
    : diff === 0
      ? "Fully assigned ✓"
      : `${formatCents(group, Math.abs(diff))} ${diff > 0 ? "over" : "left"} (assigned ${formatCents(group, assigned)} of ${formatCents(group, total)})`;
  status.style.color = diff === 0 ? "var(--green)" : "var(--muted)";
}

function showExpenseError(message) {
  const error = $("expense-error");
  error.textContent = message;
  error.hidden = false;
}

function hideExpenseError() {
  $("expense-error").hidden = true;
}

function collectExpenseForm(group) {
  hideExpenseError();
  const description = $("expense-description").value.trim();
  const amount = parseAmountToCents($("expense-amount").value);
  const payerId = $("expense-payer").value;
  const splitType = document.querySelector('input[name="split-type"]:checked').value;

  if (!description) return showExpenseError("Please enter a description."), null;
  if (!amount) return showExpenseError("Please enter an amount greater than zero."), null;
  if (!payerId) return showExpenseError("Please select who paid."), null;

  let splits;
  if (splitType === "equal") {
    const selected = Array.from(
      $("equal-split-members").querySelectorAll("input:checked")
    ).map((c) => c.dataset.memberId);
    if (selected.length === 0) return showExpenseError("Select at least one member to split between."), null;
    splits = splitEqual(amount, selected);
  } else {
    splits = {};
    for (const input of $("custom-split-inputs").querySelectorAll("input")) {
      const cents = parseAmountToCents(input.value);
      if (cents) splits[input.dataset.memberId] = cents;
    }
    const assigned = Object.values(splits).reduce((sum, cents) => sum + cents, 0);
    if (assigned !== amount) {
      return showExpenseError(
        `Custom shares (${formatCents(group, assigned)}) must add up to the total (${formatCents(group, amount)}).`
      ), null;
    }
  }

  return { description, amount, payerId, splits };
}

function addExpense(group, data) {
  group.expenses.unshift({
    id: uid(),
    description: data.description,
    amount: data.amount,
    payerId: data.payerId,
    splits: data.splits,
    date: todayISO(),
  });
  saveState();
  $("expense-form").reset();
  render();
}

function removeExpense(groupId, expenseId) {
  const group = getActiveGroup();
  if (!group || group.id !== groupId) return;
  group.expenses = group.expenses.filter((e) => e.id !== expenseId);
  saveState();
  render();
}

function renderExpenses(group) {
  const list = $("expense-list");
  const empty = $("expenses-empty");
  list.innerHTML = "";
  empty.hidden = group.expenses.length > 0;
  for (const expense of group.expenses) {
    const li = document.createElement("li");

    const main = document.createElement("div");
    main.className = "expense-main";
    const title = document.createElement("div");
    title.className = "expense-title";
    title.textContent = expense.description;
    const meta = document.createElement("div");
    meta.className = "expense-meta";
    const parts = Object.entries(expense.splits)
      .map(([memberId, cents]) => `${memberName(group, memberId)}: ${formatCents(group, cents)}`)
      .join(", ");
    meta.textContent = `${expense.date} · paid by ${memberName(group, expense.payerId)} · ${parts}`;
    main.appendChild(title);
    main.appendChild(meta);

    const amount = document.createElement("span");
    amount.className = "expense-amount";
    amount.textContent = formatCents(group, expense.amount);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "delete-btn";
    removeBtn.title = "Delete expense";
    removeBtn.textContent = "🗑";
    removeBtn.addEventListener("click", () => removeExpense(group.id, expense.id));

    li.appendChild(main);
    li.appendChild(amount);
    li.appendChild(removeBtn);
    list.appendChild(li);
  }
}

function renderBalances(group) {
  const list = $("balance-list");
  list.innerHTML = "";
  const balances = computeBalances(group);
  for (const member of group.members) {
    const cents = balances[member.id] || 0;
    const li = document.createElement("li");

    const left = document.createElement("span");
    left.className = "member-name";
    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.textContent = member.name.trim().charAt(0).toUpperCase() || "?";
    left.appendChild(avatar);
    left.appendChild(document.createTextNode(member.name));

    const amount = document.createElement("span");
    amount.className = "balance-amount " + (cents > 0 ? "positive" : cents < 0 ? "negative" : "zero");
    const label = cents > 0 ? "gets back" : cents < 0 ? "owes" : "settled";
    amount.textContent = `${formatCents(group, Math.abs(cents))} · ${label}`;

    li.appendChild(left);
    li.appendChild(amount);
    list.appendChild(li);
  }
}

function renderSettleUp(group) {
  const list = $("settle-list");
  const banner = $("settled-banner");
  list.innerHTML = "";
  const payments = simplifyDebts(computeBalances(group));
  banner.hidden = payments.length > 0;
  for (const payment of payments) {
    const li = document.createElement("li");

    const who = document.createElement("span");
    who.className = "who";
    who.innerHTML = "";
    const from = document.createElement("strong");
    from.textContent = memberName(group, payment.fromId);
    const to = document.createElement("strong");
    to.textContent = memberName(group, payment.toId);
    who.appendChild(from);
    who.appendChild(document.createTextNode(" pays "));
    who.appendChild(to);

    const right = document.createElement("span");
    right.style.display = "flex";
    right.style.alignItems = "center";
    right.style.gap = "10px";
    const amount = document.createElement("span");
    amount.className = "amount";
    amount.textContent = formatCents(group, payment.amount);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-primary btn-small";
    button.textContent = "Mark settled";
    button.addEventListener("click", () => settlePayment(group.id, payment));
    right.appendChild(amount);
    right.appendChild(button);

    li.appendChild(who);
    li.appendChild(right);
    list.appendChild(li);
  }
}

function settlePayment(groupId, payment) {
  const group = getActiveGroup();
  if (!group || group.id !== groupId) return;
  group.settlements.unshift({
    id: uid(),
    fromId: payment.fromId,
    toId: payment.toId,
    amount: payment.amount,
    date: todayISO(),
  });
  saveState();
  render();
}

function removeSettlement(groupId, settlementId) {
  const group = getActiveGroup();
  if (!group || group.id !== groupId) return;
  group.settlements = group.settlements.filter((s) => s.id !== settlementId);
  saveState();
  render();
}

function renderSettlements(group) {
  const list = $("settlement-list");
  const empty = $("settlements-empty");
  list.innerHTML = "";
  empty.hidden = group.settlements.length > 0;
  for (const settlement of group.settlements) {
    const li = document.createElement("li");

    const text = document.createElement("span");
    const from = document.createElement("strong");
    from.textContent = memberName(group, settlement.fromId);
    const to = document.createElement("strong");
    to.textContent = memberName(group, settlement.toId);
    text.appendChild(from);
    text.appendChild(document.createTextNode(" paid "));
    text.appendChild(to);
    text.appendChild(
      document.createTextNode(` ${formatCents(group, settlement.amount)}`)
    );

    const right = document.createElement("span");
    right.style.display = "flex";
    right.style.alignItems = "center";
    right.style.gap = "10px";
    const date = document.createElement("span");
    date.className = "settlement-date";
    date.textContent = settlement.date;
    const undoBtn = document.createElement("button");
    undoBtn.type = "button";
    undoBtn.className = "delete-btn";
    undoBtn.title = "Undo settlement";
    undoBtn.textContent = "↩";
    undoBtn.addEventListener("click", () => removeSettlement(group.id, settlement.id));
    right.appendChild(date);
    right.appendChild(undoBtn);

    li.appendChild(text);
    li.appendChild(right);
    list.appendChild(li);
  }
}

function createGroup() {
  const name = $("new-group-name").value.trim();
  const currency = $("new-group-currency").value.trim() || "$";
  if (!name) {
    $("new-group-name").focus();
    return;
  }
  const group = {
    id: uid(),
    name,
    currency,
    members: [],
    expenses: [],
    settlements: [],
  };
  state.groups.push(group);
  ui.activeGroupId = group.id;
  saveState();
  hideNewGroupForm();
  render();
}

function deleteGroup() {
  const group = getActiveGroup();
  if (!group) return;
  if (!confirm(`Delete group "${group.name}" with all its expenses? This cannot be undone.`)) return;
  state.groups = state.groups.filter((g) => g.id !== group.id);
  ui.activeGroupId = state.groups.length > 0 ? state.groups[0].id : null;
  saveState();
  render();
}

function showNewGroupForm() {
  $("new-group-form").hidden = false;
  $("new-group-name").focus();
}

function hideNewGroupForm() {
  $("new-group-form").hidden = true;
  $("new-group-name").value = "";
  $("new-group-currency").value = "$";
}

function addMember() {
  const group = getActiveGroup();
  if (!group) return;
  const input = $("member-name");
  const name = input.value.trim();
  if (!name) return;
  group.members.push({ id: uid(), name });
  saveState();
  input.value = "";
  render();
  $("member-name").focus();
}

function wireEvents() {
  $("group-select").addEventListener("change", (event) => {
    ui.activeGroupId = event.target.value;
    render();
  });

  $("new-group-btn").addEventListener("click", showNewGroupForm);
  $("welcome-new-group-btn").addEventListener("click", showNewGroupForm);
  $("cancel-group-btn").addEventListener("click", hideNewGroupForm);
  $("create-group-btn").addEventListener("click", createGroup);
  $("new-group-name").addEventListener("keydown", (event) => {
    if (event.key === "Enter") createGroup();
  });
  $("delete-group-btn").addEventListener("click", deleteGroup);

  $("member-form").addEventListener("submit", (event) => {
    event.preventDefault();
    addMember();
  });

  $("expense-amount").addEventListener("input", updateCustomSplitStatus);
  $("expense-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const group = getActiveGroup();
    if (!group) return;
    const data = collectExpenseForm(group);
    if (data) addExpense(group, data);
  });

  for (const radio of document.querySelectorAll('input[name="split-type"]')) {
    radio.addEventListener("change", () => {
      const custom = document.querySelector('input[name="split-type"]:checked').value === "custom";
      $("equal-split-box").hidden = custom;
      $("custom-split-box").hidden = !custom;
      if (custom) updateCustomSplitStatus();
    });
  }
}

wireEvents();

if (state.groups.length > 0) {
  ui.activeGroupId = state.groups[0].id;
}
render();
