"use client";

import { Dispatch, SetStateAction, useRef, useState } from "react";
import type { BillRow } from "./BillsSection";
import { isValidDueDateInput } from "../dueDateReset";
import { createFinancialOperationId } from "../../../../../lib/atomicFinancialCommands";
import { BEASTMONEY_PAYMENT_MAINTENANCE_MESSAGE } from "../../../../../lib/beastMoneyPaymentWriteGate";

export type BillPaymentResult = { ok: boolean; message: string };

type BillPaymentControlsProps = {
  bill: BillRow;
  editingBillId: string | null;
  partialPayments: Record<string, string>;
  setPartialPayments: Dispatch<SetStateAction<Record<string, string>>>;
  addBillPayment: (bill: BillRow, amount: number, operationId: string) => Promise<BillPaymentResult>;
  markBillPaid: (bill: BillRow, operationId: string) => Promise<BillPaymentResult>;
  startEditBill: (bill: BillRow) => void;
  saveBillEdit: (id: string) => Promise<void>;
  cancelEditBill: () => void;
  archiveBill: (id: string) => Promise<void>;
  resetBillDueDate: (id: string, nextDueDate: string | null) => Promise<BillPaymentResult>;
  paymentWritesAvailable: boolean;
};

export default function BillPaymentControls({
  bill,
  editingBillId,
  partialPayments,
  setPartialPayments,
  addBillPayment,
  markBillPaid,
  startEditBill,
  saveBillEdit,
  cancelEditBill,
  archiveBill,
  resetBillDueDate,
  paymentWritesAvailable,
}: BillPaymentControlsProps) {
  const actionClass = "w-full whitespace-nowrap px-4 text-sm";
  const [showDueDatePicker, setShowDueDatePicker] = useState(false);
  const [customDueDate, setCustomDueDate] = useState("");
  const [isResettingDueDate, setIsResettingDueDate] = useState(false);
  const [dueDateResult, setDueDateResult] = useState<BillPaymentResult | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const pendingPayment = useRef<{ fingerprint: string; operationId: string } | null>(null);

  async function submitPayment(mode: "partial" | "full", amount: number) {
    const fingerprint = JSON.stringify({ billId: bill.id, mode, amount });
    const operationId = pendingPayment.current?.fingerprint === fingerprint
      ? pendingPayment.current.operationId
      : createFinancialOperationId();
    pendingPayment.current = { fingerprint, operationId };
    setPaymentStatus(null);
    const result = mode === "full"
      ? await markBillPaid(bill, operationId)
      : await addBillPayment(bill, amount, operationId);
    setPaymentStatus({ type: result.ok ? "success" : "error", message: result.message });
    if (result.ok) pendingPayment.current = null;
  }

  function openDueDatePicker() {
    setCustomDueDate(bill.nextDueDateInput);
    setDueDateResult(null);
    setShowDueDatePicker(true);
  }

  async function handleResetDueDate(nextDueDate: string | null) {
    setDueDateResult(null);
    setIsResettingDueDate(true);
    try {
      const result = await resetBillDueDate(bill.id, nextDueDate);
      setDueDateResult(result);
      if (result.ok) setShowDueDatePicker(false);
    } finally {
      setIsResettingDueDate(false);
    }
  }

  const dateControls = (
    <div className="grid min-w-0 gap-2">
        <button type="button" onClick={openDueDatePicker} disabled={showDueDatePicker} className={`beast-button-secondary ${actionClass}`}>
          Reset Due Date
        </button>

        {showDueDatePicker ? (
          <div role="group" aria-label={`${bill.name} reset due date`} className="grid min-w-0 gap-3 rounded-xl border border-[#2a3242] bg-[#0f1419] p-3">
            <p className="text-[#c7cfdb]">This sets the next occurrence without changing the bill’s frequency or payment history.</p>
            <label className="money-field-label">
              Select custom next due date
              <input type="date" value={customDueDate} onChange={(event) => setCustomDueDate(event.target.value)} disabled={isResettingDueDate} className="beast-input mt-2 min-w-0 w-full" />
            </label>
            <button type="button" onClick={() => void handleResetDueDate(customDueDate)} disabled={isResettingDueDate || !isValidDueDateInput(customDueDate)} className={`beast-button ${actionClass}`}>
              {isResettingDueDate ? "Saving…" : "Save Custom Date"}
            </button>
            {bill.next_due_date_after_payment ? (
              <button type="button" onClick={() => void handleResetDueDate(null)} disabled={isResettingDueDate} className="beast-button-secondary w-full text-sm">
                Clear exact date and use due day
              </button>
            ) : null}
            <button type="button" onClick={() => { setShowDueDatePicker(false); setDueDateResult(null); }} disabled={isResettingDueDate} className="beast-button-secondary w-full text-sm">
              Cancel Date Change
            </button>
          </div>
        ) : null}
        {dueDateResult ? <p role={dueDateResult.ok ? "status" : "alert"} className={dueDateResult.ok ? "rounded bg-emerald-950/60 px-3 py-2 text-emerald-200" : "rounded bg-red-950/60 px-3 py-2 text-red-200"}>{dueDateResult.message}</p> : null}

    </div>
  );

  return editingBillId === bill.id ? (
    <div className="grid min-w-0 gap-2">
      {dateControls}
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" onClick={() => saveBillEdit(bill.id)} className="beast-button">Save</button>
        <button type="button" onClick={cancelEditBill} className="beast-button-secondary">Cancel</button>
      </div>
    </div>
  ) : (
    <div className="grid min-w-0 gap-2 text-sm" data-action-menu-list="bill">
      {dateControls}
      <div
        className="grid min-w-0 grid-cols-1 gap-2"
        data-mobile-money-payment-form="bill"
      >
        <input
          type="number"
          value={partialPayments[bill.id] || ""}
          onChange={(e) =>
            setPartialPayments((prev) => ({
              ...prev,
              [bill.id]: e.target.value,
            }))
          }
          placeholder="Partial payment"
          className="beast-input h-9 px-2 text-sm"
          disabled={!paymentWritesAvailable}
        />

        <button
          type="button"
          onClick={() => void submitPayment("partial", Number(partialPayments[bill.id] || 0))}
          disabled={!paymentWritesAvailable}
          className={`beast-button-secondary ${actionClass}`}
        >
          Partial Payment
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2">
        <button type="button" disabled={!paymentWritesAvailable} onClick={() => void submitPayment("full", Number(bill.remaining || 0))} className={`beast-button ${actionClass}`}>
          Pay
        </button>

        {!paymentWritesAvailable ? <p role="status" className="rounded bg-amber-950/50 px-3 py-2 text-sm text-amber-100">{BEASTMONEY_PAYMENT_MAINTENANCE_MESSAGE}</p> : null}

        {paymentStatus ? <p role={paymentStatus.type === "error" ? "alert" : "status"} className={paymentStatus.type === "error" ? "rounded bg-red-950/60 px-3 py-2 text-sm text-red-200" : "rounded bg-emerald-950/60 px-3 py-2 text-sm text-emerald-200"}>{paymentStatus.message}</p> : null}

        <button type="button" onClick={() => startEditBill(bill)} className={`beast-button-secondary ${actionClass}`}>
          Edit
        </button>

        <button
          type="button"
          onClick={() => { if (window.confirm(`Archive ${bill.name}?`)) void archiveBill(bill.id); }}
          className={`beast-button-secondary ${actionClass}`}
        >
          Archive
        </button>
      </div>
    </div>
  );
}
