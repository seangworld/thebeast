import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertAutomationChangeConfirmed, buildPaymentAutomationContext, normalizePaymentAutomation } from "../src/lib/paymentAutomation";

test("existing payment records receive safe independent defaults", () => {
  assert.deepEqual(normalizePaymentAutomation({ id: "1", name: "Mortgage" }), { autoPayEnabled: false, reminderEnabled: true });
  assert.deepEqual(normalizePaymentAutomation({ id: "1", name: "Mortgage", auto_pay_enabled: true, reminder_enabled: false }), { autoPayEnabled: true, reminderEnabled: false });
  assert.deepEqual(normalizePaymentAutomation({ id: "1", name: "Mortgage", auto_pay_enabled: true, reminder_enabled: true }), { autoPayEnabled: true, reminderEnabled: true });
});

test("Auto Pay is context only and never implies payment completion", () => {
  const context = buildPaymentAutomationContext([
    { id: "auto", name: "Mortgage", auto_pay_enabled: true, reminder_enabled: true },
    { id: "manual", name: "Card", auto_pay_enabled: false, reminder_enabled: false },
  ]);
  assert.equal(context.items[0].paymentConfirmed, false);
  assert.equal(context.items[0].reminderEnabled, true);
  assert.equal(context.autoPayCount, 1);
  assert.equal(context.manualPaymentCount, 1);
  assert.equal(context.needsAttentionCount, 1);
});

test("agents require explicit confirmation before changing automation", () => {
  assert.throws(() => assertAutomationChangeConfirmed(false), /Explicit user confirmation/);
  assert.doesNotThrow(() => assertAutomationChangeConfirmed(true));
});

test("migration and responsive controls preserve owner-scoped RLS tables", () => {
  const migration = readFileSync("supabase/migrations/20260721000100_add_payment_automation_preferences.sql", "utf8");
  const controls = readFileSync("src/app/dashboard/money/components/PaymentAutomationControls.tsx", "utf8");
  const bills = readFileSync("src/app/dashboard/money/cashflow/components/BillsSection.tsx", "utf8");
  const debts = readFileSync("src/app/dashboard/money/cashflow/components/DebtsSection.tsx", "utf8");
  const debtWorkspace = readFileSync("src/app/dashboard/money/debts/page.tsx", "utf8");
  const assignments = readFileSync("src/app/dashboard/money/cashflow/components/CompactAssignmentSelect.tsx", "utf8");
  for (const table of ["bill_events", "debts"]) assert.match(migration, new RegExp(`alter table public\\.${table}`));
  assert.match(migration, /auto_pay_enabled boolean not null default false/g);
  assert.match(migration, /reminder_enabled boolean not null default true/g);
  assert.match(controls, /type="checkbox"/);
  assert.match(controls, /min-h-11/);
  assert.match(controls, /aria-live="polite"/);
  assert.match(controls, /previous settings restored/);
  assert.doesNotMatch(controls, /whitespace-nowrap|grid-cols-2|\\n/);
  for (const source of [bills, debts]) {
    assert.match(source, /lg:hidden/);
    assert.match(source, /hidden lg:block/);
    assert.doesNotMatch(source, /min-w-\[900px\]/);
    assert.doesNotMatch(source, /<th[^>]*>Auto<\/th>/);
    assert.match(source, /PaymentAutomationControls/);
    assert.match(source, /CompactAssignmentSelect/);
    assert.match(source, /className="[^"]*hidden[^"]*min-\[1440px\]:table-cell/);
    assert.match(source, /<details/);
  }
  assert.match(bills, /colSpan=\{6\}/);
  assert.match(debts, /colSpan=\{6\}/);
  assert.match(assignments, /aria-label=\{`\$\{label\}: \$\{selected\?\.detailLabel/);
  assert.match(assignments, /title=\{selected\?\.detailLabel/);
  assert.match(assignments, /type="radio"/);
  assert.match(assignments, /min-h-11/);
  assert.match(assignments, /onChange\(option\.value\); close\(\);/);
  assert.match(assignments, /compactIncomeLabel/);
  assert.match(assignments, /withoutBalance/);
  assert.doesNotMatch(debtWorkspace, /<th[^>]*>Auto<\/th>/);
  assert.doesNotMatch(debtWorkspace, /<div className="mt-3"><PaymentAutomationControls/);
  assert.match(debtWorkspace, /data-debt-actions-menu[\s\S]*\{automation\}/);
  assert.match(debtWorkspace, /actions and payment automation/);
  assert.match(debtWorkspace, /width=\{224\}/);
  assert.doesNotMatch(debtWorkspace, /width=\{560\}/);
});

test("BM-37 keeps each bill and debt automation control only inside its Actions dropdown", () => {
  for (const file of [
    "src/app/dashboard/money/cashflow/components/BillsSection.tsx",
    "src/app/dashboard/money/cashflow/components/DebtsSection.tsx",
  ]) {
    const source = readFileSync(file, "utf8");
    const controls = source.match(/<PaymentAutomationControls/g) || [];
    const popovers = source.match(/<OverlayPopover label="Actions"/g) || [];
    assert.equal(controls.length, 2);
    assert.equal(popovers.length, 2);
    assert.doesNotMatch(source, /<th[^>]*>Auto<\/th>/);
  }
});
