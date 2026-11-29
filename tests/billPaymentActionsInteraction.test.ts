import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import React, { useState } from "react";
import { JSDOM } from "jsdom";
import BillPaymentControls, {
  type BillPaymentResult,
} from "../src/app/dashboard/money/cashflow/components/BillPaymentControls";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/dashboard/money/cashflow",
});
Object.defineProperties(globalThis, {
  window: { value: dom.window, configurable: true },
  document: { value: dom.window.document, configurable: true },
  navigator: { value: dom.window.navigator, configurable: true },
  HTMLElement: { value: dom.window.HTMLElement, configurable: true },
  Node: { value: dom.window.Node, configurable: true },
  MutationObserver: { value: dom.window.MutationObserver, configurable: true },
  IS_REACT_ACT_ENVIRONMENT: { value: true, configurable: true, writable: true },
});

const { cleanup, fireEvent, render, waitFor, within } = require("@testing-library/react") as typeof import("@testing-library/react");

afterEach(() => cleanup());

const bill = {
  id: "electric",
  name: "Electric",
  amount: 120,
  paid: 20,
  remaining: 100,
  frequency: "monthly",
  nextDueDateInput: "2026-08-15",
  nextDueDateDisplay: "August 15",
  status: "Due Soon",
};

function Harness({
  addBillPayment,
  markBillPaid,
  resetBillDueDate = async () => ({ ok: true, message: "Saved." }),
  currentBill = bill,
  editing = false,
  paymentWritesAvailable = true,
}: {
  addBillPayment: (amount: number, operationId: string) => Promise<BillPaymentResult>;
  markBillPaid: (operationId: string) => Promise<BillPaymentResult>;
  resetBillDueDate?: (id: string, nextDueDate: string | null) => Promise<BillPaymentResult>;
  currentBill?: typeof bill;
  editing?: boolean;
  paymentWritesAvailable?: boolean;
}) {
  const [partialPayments, setPartialPayments] = useState<Record<string, string>>({});
  return React.createElement(BillPaymentControls, {
    bill: currentBill,
    editingBillId: editing ? currentBill.id : null,
    partialPayments,
    setPartialPayments,
    addBillPayment: async (_bill, amount, id) => addBillPayment(amount, id),
    markBillPaid: async (_bill, id) => markBillPaid(id),
    startEditBill: () => undefined,
    saveBillEdit: async () => undefined,
    cancelEditBill: () => undefined,
    archiveBill: async () => undefined,
    resetBillDueDate,
    paymentWritesAvailable,
  });
}

test("bill partial payment invokes the atomic writer once with a stable operation identity", async () => {
  const calls: Array<{ amount: number; operationId: string }> = [];
  const view = render(React.createElement(Harness, {
    addBillPayment: async (amount, id) => {
      calls.push({ amount, operationId: id });
      return { ok: true, message: "Bill payment recorded and due state refreshed." };
    },
    markBillPaid: async () => ({ ok: true, message: "Paid." }),
  }));

  fireEvent.change(within(view.container).getByPlaceholderText("Partial payment"), {
    target: { value: "45" },
  });
  fireEvent.click(within(view.container).getByRole("button", { name: "Partial Payment" }));

  await waitFor(() => assert.equal(calls.length, 1));
  assert.equal(calls[0]?.amount, 45);
  assert.match(calls[0]?.operationId || "", /^[0-9a-f-]{36}$/i);
  await within(view.container).findByRole("status");
});

test("bill full payment invokes the canonical full-cycle command", async () => {
  const calls: string[] = [];
  const view = render(React.createElement(Harness, {
    addBillPayment: async () => ({ ok: true, message: "Paid." }),
    markBillPaid: async (id) => {
      calls.push(id);
      return { ok: true, message: "Bill payment recorded and due state refreshed." };
    },
  }));

  fireEvent.click(within(view.container).getByRole("button", { name: "Pay" }));
  await waitFor(() => assert.equal(calls.length, 1));
  assert.match(calls[0] || "", /^[0-9a-f-]{36}$/i);
});

test("failed bill payment preserves input and retries the same operation ID", async () => {
  const calls: string[] = [];
  const view = render(React.createElement(Harness, {
    addBillPayment: async (_amount, id) => {
      calls.push(id);
      return {
        ok: false,
        message: "Unable to record the bill payment. Your entry was preserved; please retry.",
      };
    },
    markBillPaid: async () => ({ ok: true, message: "Paid." }),
  }));

  const input = within(view.container).getByPlaceholderText("Partial payment") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "45" } });
  fireEvent.click(within(view.container).getByRole("button", { name: "Partial Payment" }));
  await within(view.container).findByRole("alert");
  fireEvent.click(within(view.container).getByRole("button", { name: "Partial Payment" }));

  await waitFor(() => assert.equal(calls.length, 2));
  assert.equal(calls[0], calls[1]);
  assert.equal(input.value, "45");
});

test("bill payment controls are disabled with safe copy during maintenance", () => {
  const view = render(React.createElement(Harness, {
    paymentWritesAvailable: false,
    addBillPayment: async () => ({ ok: true, message: "Paid." }),
    markBillPaid: async () => ({ ok: true, message: "Paid." }),
  }));

  assert.equal(
    within(view.container).getByRole("button", { name: "Partial Payment" }).hasAttribute("disabled"),
    true
  );
  assert.equal(
    within(view.container).getByRole("button", { name: "Pay" }).hasAttribute("disabled"),
    true
  );
  assert.match(view.container.textContent || "", /temporarily unavailable while BeastMoney is being updated/);
});

test("yearly bill Actions calendar saves the exact next due date without making a payment", async () => {
  const calls: Array<{ id: string; date: string | null }> = [];
  const view = render(React.createElement(Harness, {
    currentBill: { ...bill, frequency: "yearly", status: "Late", nextDueDateInput: "2026-11-15" },
    addBillPayment: async () => assert.fail("Changing the due date must not record a payment"),
    markBillPaid: async () => assert.fail("Changing the due date must not mark a bill paid"),
    resetBillDueDate: async (id, date) => {
      calls.push({ id, date });
      return { ok: true, message: "Next due date updated." };
    },
  }));

  const scope = within(view.container);
  fireEvent.click(scope.getByRole("button", { name: "Reset Due Date" }));
  const dateInput = scope.getByLabelText("Select custom next due date") as HTMLInputElement;
  assert.equal(dateInput.type, "date");
  assert.equal(dateInput.value, "2026-11-15");
  assert.deepEqual(calls, []);
  fireEvent.change(dateInput, { target: { value: "2027-01-15" } });
  fireEvent.click(scope.getByRole("button", { name: "Save Custom Date" }));

  const status = await scope.findByRole("status");
  assert.equal(status.textContent, "Next due date updated.");
  assert.deepEqual(calls, [{ id: bill.id, date: "2027-01-15" }]);
  assert.equal(scope.queryByLabelText("Select custom next due date"), null);
});

test("a failed due date save keeps the selected date available for retry", async () => {
  const view = render(React.createElement(Harness, {
    addBillPayment: async () => assert.fail("Unexpected payment"),
    markBillPaid: async () => assert.fail("Unexpected payment"),
    resetBillDueDate: async () => ({ ok: false, message: "Could not update the next due date." }),
  }));

  const scope = within(view.container);
  fireEvent.click(scope.getByRole("button", { name: "Reset Due Date" }));
  const dateInput = scope.getByLabelText("Select custom next due date") as HTMLInputElement;
  fireEvent.change(dateInput, { target: { value: "" } });
  assert.equal(scope.getByRole("button", { name: "Save Custom Date" }).hasAttribute("disabled"), true);
  fireEvent.change(dateInput, { target: { value: "2027-01-15" } });
  fireEvent.click(scope.getByRole("button", { name: "Save Custom Date" }));

  assert.equal((await scope.findByRole("alert")).textContent, "Could not update the next due date.");
  assert.equal(dateInput.value, "2027-01-15");
});

test("the due date picker remains available without exiting bill edit mode", async () => {
  const calls: Array<string | null> = [];
  const view = render(React.createElement(Harness, {
    editing: true,
    addBillPayment: async () => assert.fail("Unexpected payment"),
    markBillPaid: async () => assert.fail("Unexpected payment"),
    resetBillDueDate: async (_id, date) => {
      calls.push(date);
      return { ok: true, message: "Next due date updated." };
    },
  }));
  const scope = within(view.container);
  assert.equal(scope.queryByRole("button", { name: "Pay", exact: true }), null);
  fireEvent.click(scope.getByRole("button", { name: "Reset Due Date" }));
  fireEvent.change(scope.getByLabelText("Select custom next due date"), { target: { value: "2027-01-15" } });
  fireEvent.click(scope.getByRole("button", { name: "Save Custom Date" }));
  await scope.findByRole("status");
  assert.deepEqual(calls, ["2027-01-15"]);
  assert.ok(scope.getByRole("button", { name: "Save", exact: true }));
});
