"use client";

import type { Dispatch, SetStateAction } from "react";
import BillPaymentControls, { type BillPaymentResult } from "./BillPaymentControls";
import { PaymentAutomationControls, type AutomationPatch } from "../../components/PaymentAutomationControls";
import { normalizePaymentAutomation } from "@/lib/paymentAutomation";
import { CompactAssignmentSelect, compactIncomeLabel } from "./CompactAssignmentSelect";
import { OverlayPopover } from "./OverlayPopover";
import { PaymentConfigurationControl } from "./PaymentConfigurationControl";
import type { PaymentConfigurationRecord } from "@/lib/paymentConfiguration";

type BillFrequency =
  | "weekly"
  | "biweekly"
  | "monthly"
  | "every_2_months"
  | "every_3_months"
  | "every_6_months"
  | "yearly";

export type BillRow = {
  id: string;
  name: string;
  amount: number;
  paid: number;
  remaining: number;
  frequency: string;
  due_date?: number;
  assigned_income_date?: string | null;
  funding_source_id?: string | null;
  payment_account_id?: string | null;
  funding_account_type?: "account" | "income_pot" | null;
  funding_account_id?: string | null;
  funding_strategy_id?: string | null;
  nextDueDateInput: string;
  next_due_date_after_payment?: string | null;
  nextDueDateDisplay: string;
  status: string;
  auto_pay_enabled?: boolean | null;
  reminder_enabled?: boolean | null;
};

type OptionItem = {
  value: string;
  label: string;
};

type IncomeBucket = {
  id: string;
  date: string;
  dropdownLabel: string;
};

type FundingSource = {
  id: string;
  name: string;
};

type BillsSectionProps = {
  showBills: boolean;
  setShowBills: () => void;
  activeBills: BillRow[];
  editingBillId: string | null;
  editBillName: string;
  editBillAmount: string;
  editBillDueDate: string;
  editBillFrequency: BillFrequency;
  setEditBillName: (value: string) => void;
  setEditBillAmount: (value: string) => void;
  setEditBillDueDate: (value: string) => void;
  setEditBillFrequency: (value: BillFrequency) => void;
  billFrequencyOptions: OptionItem[];
  getFrequencyLabel: (value: string) => string;
  incomeBucketPlans: IncomeBucket[];
  activeFundingSources: FundingSource[];
  updateBillIncomeDate: (billId: string, assignedIncomeDate: string) => void;
  updateBillPaymentConfiguration: (
    billId: string,
    patch: Partial<PaymentConfigurationRecord>
  ) => void;
  partialPayments: Record<string, string>;
  setPartialPayments: Dispatch<SetStateAction<Record<string, string>>>;
  addBillPayment: (bill: BillRow, amount: number, operationId: string) => Promise<BillPaymentResult>;
  markBillPaid: (bill: BillRow, operationId: string) => Promise<BillPaymentResult>;
  startEditBill: (bill: BillRow) => void;
  saveBillEdit: (id: string) => Promise<void>;
  cancelEditBill: () => void;
  archiveBill: (id: string) => Promise<void>;
  resetBillDueDate: (id: string, nextDueDate: string | null) => Promise<BillPaymentResult>;
  updatePaymentAutomation: (id: string, patch: AutomationPatch) => Promise<void>;
  paymentWritesAvailable: boolean;
};

export default function BillsSection({
  showBills,
  setShowBills,
  activeBills,
  editingBillId,
  editBillName,
  editBillAmount,
  editBillDueDate,
  editBillFrequency,
  setEditBillName,
  setEditBillAmount,
  setEditBillDueDate,
  setEditBillFrequency,
  billFrequencyOptions,
  getFrequencyLabel,
  incomeBucketPlans,
  activeFundingSources,
  updateBillIncomeDate,
  updateBillPaymentConfiguration,
  partialPayments,
  setPartialPayments,
  addBillPayment,
  markBillPaid,
  startEditBill,
  saveBillEdit,
  cancelEditBill,
  archiveBill,
  resetBillDueDate,
  updatePaymentAutomation,
  paymentWritesAvailable,
}: BillsSectionProps) {
  const incomeOptions = incomeBucketPlans.map((bucket) => ({ value: bucket.date, compactLabel: compactIncomeLabel(bucket.dropdownLabel), detailLabel: bucket.dropdownLabel }));
  return (
    <section id="bills" className="money-section-panel">
      <div className="money-section-header">
        <div>
          <h2 className="money-section-title">Bills</h2>
          <p className="money-section-description">
            Compact operating view. Edit a bill to change amount, due day,
            or frequency.
          </p>
        </div>

        <button onClick={setShowBills} className="beast-button-secondary">
          {showBills ? "Hide" : `Show (${activeBills.length})`}
        </button>
      </div>

      {showBills && (
        <>
          <div
            className="grid min-w-0 gap-3 p-3 lg:hidden"
            data-mobile-bill-cards="true"
          >
            {activeBills.length === 0 ? (
              <div className="rounded-xl border border-[#2a3242] bg-[#111827] p-4 text-sm text-[#c7cfdb]">
                No bills added yet.
              </div>
            ) : (
              activeBills.map((bill) => (
                <article
                  key={bill.id}
                  className="min-w-0 overflow-hidden rounded-xl border border-[#2a3242] bg-[#111827] p-4"
                >
                  {editingBillId === bill.id ? (
                    <div className="grid min-w-0 gap-3">
                      <input
                        value={editBillName}
                        onChange={(e) => setEditBillName(e.target.value)}
                        placeholder="Bill name"
                        className="beast-input"
                      />

                      <div className="grid min-w-0 gap-2">
                        <input
                          type="number"
                          value={editBillAmount}
                          onChange={(e) => setEditBillAmount(e.target.value)}
                          placeholder="Amount"
                          className="beast-input"
                        />

                        <input
                          type="number"
                          min="1"
                          max="31"
                          value={editBillDueDate}
                          onChange={(e) => setEditBillDueDate(e.target.value)}
                          placeholder="Due day"
                          className="beast-input"
                        />

                        <select
                          value={editBillFrequency}
                          onChange={(e) =>
                            setEditBillFrequency(e.target.value as BillFrequency)
                          }
                          className="beast-input"
                        >
                          {billFrequencyOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ) : (
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="break-words text-base font-black text-white">
                            {bill.name}
                          </h3>
                          <p className="mt-1 text-xs text-[#7f8da3]">
                            Due {bill.nextDueDateDisplay}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          <div className="text-xs font-bold uppercase text-[#7f8da3]">
                            Remaining
                          </div>
                          <div className="font-black text-white">
                            ${Number(bill.remaining || 0).toFixed(2)}
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 grid min-w-0 grid-cols-2 gap-2 text-sm">
                        <div className="min-w-0 rounded-lg border border-[#2a3242] bg-[#0f1419] p-3">
                          <div className="text-xs font-bold uppercase text-[#7f8da3]">
                            Status
                          </div>
                          <div
                            className={
                              bill.status === "Paid"
                                ? "mt-1 font-semibold text-green-300"
                                : bill.status === "Partial" || bill.status === "Due Soon"
                                ? "mt-1 font-semibold text-yellow-300"
                                : bill.status === "Late"
                                ? "mt-1 font-semibold text-red-300"
                                : "mt-1 font-semibold text-[#c7cfdb]"
                            }
                          >
                            {bill.status}
                          </div>
                        </div>

                        <div className="min-w-0 rounded-lg border border-[#2a3242] bg-[#0f1419] p-3">
                          <div className="text-xs font-bold uppercase text-[#7f8da3]">
                            Amount Due
                          </div>
                          <div className="mt-1 truncate font-semibold text-[#dbe3ef]">
                            ${Number(bill.amount || 0).toFixed(2)}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="mt-4 min-w-0">
                    {editingBillId === bill.id ? <BillPaymentControls
                      bill={bill}
                      editingBillId={editingBillId}
                      partialPayments={partialPayments}
                      setPartialPayments={setPartialPayments}
                      addBillPayment={addBillPayment}
                      markBillPaid={markBillPaid}
                      startEditBill={startEditBill}
                      saveBillEdit={saveBillEdit}
                      cancelEditBill={cancelEditBill}
                      archiveBill={archiveBill}
                      resetBillDueDate={resetBillDueDate}
                      paymentWritesAvailable={paymentWritesAvailable}
                    /> : <OverlayPopover label="Actions" width={224} testId="bill-actions">{() => <div className="grid min-w-0 gap-3 whitespace-normal"><PaymentAutomationControls name={bill.name} {...normalizePaymentAutomation(bill)} onSave={(patch) => updatePaymentAutomation(bill.id, patch)} /><BillPaymentControls
                      bill={bill}
                      editingBillId={editingBillId}
                      partialPayments={partialPayments}
                      setPartialPayments={setPartialPayments}
                      addBillPayment={addBillPayment}
                      markBillPaid={markBillPaid}
                      startEditBill={startEditBill}
                      saveBillEdit={saveBillEdit}
                      cancelEditBill={cancelEditBill}
                      archiveBill={archiveBill}
                      resetBillDueDate={resetBillDueDate}
                      paymentWritesAvailable={paymentWritesAvailable}
                    /></div>}</OverlayPopover>}
                  </div>

                  {editingBillId !== bill.id ? (
                    <details className="mt-4 min-w-0 rounded-lg border border-[#2a3242] bg-[#0f1419] p-3">
                      <summary className="cursor-pointer text-sm font-bold text-[#dbe3ef]">
                        Details
                      </summary>

                      <div className="mt-3 grid min-w-0 gap-3 text-sm text-[#c7cfdb]">
                        <div className="min-w-0">
                          Paid: ${Number(bill.paid || 0).toFixed(2)} |{" "}
                          {getFrequencyLabel(bill.frequency)}
                        </div>

                        <div className="grid min-w-0 gap-1">
                          <span className="text-xs font-bold uppercase text-[#7f8da3]">
                            Income Pot
                          </span>
                          <CompactAssignmentSelect
                            label={`${bill.name} income pot`}
                            value={bill.assigned_income_date || ""}
                            options={incomeOptions}
                            onChange={(value) => updateBillIncomeDate(bill.id, value)}
                          />
                        </div>

                        <div className="grid min-w-0 gap-1">
                          <span className="text-xs font-bold uppercase text-[#7f8da3]">
                            Payment Setup
                          </span>
                          <PaymentConfigurationControl
                            label={`${bill.name} payment configuration`}
                            record={bill}
                            accounts={activeFundingSources}
                            incomePots={incomeBucketPlans}
                            onChange={(patch) =>
                              updateBillPaymentConfiguration(bill.id, patch)
                            }
                          />
                        </div>
                      </div>
                    </details>
                  ) : null}
                </article>
              ))
            )}
          </div>

          <div className="hidden lg:block" role="region" aria-label="Bills table">
          <table className="money-aligned-table w-full table-fixed text-sm">
            <colgroup data-money-table-columns="bills">
              <col className="w-[28%]" />
              <col className="w-[14%]" />
              <col className="w-[14%]" />
              <col className="w-[17%]" />
              <col className="hidden w-[14%] min-[1440px]:table-column" />
              <col className="w-[13%]" />
            </colgroup>
            <thead>
              <tr>
                <th className="money-table-cell money-table-align-left">Bill</th>
                <th className="money-table-cell money-table-align-right">Remaining</th>
                <th className="money-table-cell money-table-align-center">Next Due</th>
                <th className="money-table-cell money-table-align-center">Income Pot</th>
                <th className="money-table-cell money-table-align-center hidden min-[1440px]:table-cell">Payment Setup</th>
                <th className="money-table-cell money-table-align-center">Actions</th>
              </tr>
            </thead>

            <tbody>
              {activeBills.length === 0 ? (
                <tr>
                  <td colSpan={6}>No bills added yet.</td>
                </tr>
              ) : (
                activeBills.map((bill) => (
                  <tr key={bill.id}>
                    <td className="money-table-cell money-table-align-left align-top">
                      {editingBillId === bill.id ? (
                        <div className="grid gap-2">
                          <input
                            value={editBillName}
                            onChange={(e) => setEditBillName(e.target.value)}
                            placeholder="Bill name"
                            className="beast-input"
                          />

                          <div className="grid gap-2 sm:grid-cols-3">
                            <input
                              type="number"
                              value={editBillAmount}
                              onChange={(e) => setEditBillAmount(e.target.value)}
                              placeholder="Amount"
                              className="beast-input"
                            />

                            <input
                              type="number"
                              min="1"
                              max="31"
                              value={editBillDueDate}
                              onChange={(e) => setEditBillDueDate(e.target.value)}
                              placeholder="Due day"
                              className="beast-input"
                            />

                            <select
                              value={editBillFrequency}
                              onChange={(e) =>
                                setEditBillFrequency(e.target.value as BillFrequency)
                              }
                              className="beast-input"
                            >
                              {billFrequencyOptions.map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div className="font-semibold">{bill.name}</div>
                          <div className="mt-1 text-xs text-[#7f8da3]">
                            Due: ${Number(bill.amount || 0).toFixed(2)} | {getFrequencyLabel(bill.frequency)}
                          </div>
                        </div>
                      )}
                      <details className="mt-2 text-xs text-[#9aa7b8]"><summary className="cursor-pointer font-semibold text-cyan-200">Row details</summary><div className="mt-2 grid gap-1"><span>Paid: ${Number(bill.paid || 0).toFixed(2)}</span><span>Income pot: {incomeOptions.find((option) => option.value === bill.assigned_income_date)?.detailLabel || "Unassigned"}</span><span>Payment setup is available in the Payment Setup control.</span><span>Status: {bill.status}</span></div></details>
                    </td>

                    <td className="money-table-cell money-table-align-right align-top font-semibold">
                      ${Number(bill.remaining || 0).toFixed(2)}
                    </td>

                    <td className="money-table-cell money-table-align-center align-top">{bill.nextDueDateDisplay}</td>

                    <td className="money-table-cell money-table-align-center align-top">
                      <CompactAssignmentSelect label={`${bill.name} income pot`} value={bill.assigned_income_date || ""} options={incomeOptions} onChange={(value) => updateBillIncomeDate(bill.id, value)} />
                    </td>

                    <td className="money-table-cell money-table-align-center hidden align-top min-[1440px]:table-cell">
                      <PaymentConfigurationControl
                        label={`${bill.name} payment configuration`}
                        record={bill}
                        accounts={activeFundingSources}
                        incomePots={incomeBucketPlans}
                        onChange={(patch) =>
                          updateBillPaymentConfiguration(bill.id, patch)
                        }
                      />
                    </td>

                    <td className="money-table-cell money-table-align-center align-top">
                      <OverlayPopover label="Actions" width={224} testId="bill-actions">{() => <div className="min-w-0 whitespace-normal">
                      <PaymentAutomationControls compact name={bill.name} {...normalizePaymentAutomation(bill)} onSave={(patch) => updatePaymentAutomation(bill.id, patch)} />
                      <div className="mt-3 border-t border-[#2a3242] pt-3">
                      <BillPaymentControls
                        bill={bill}
                        editingBillId={editingBillId}
                        partialPayments={partialPayments}
                        setPartialPayments={setPartialPayments}
                        addBillPayment={addBillPayment}
                        markBillPaid={markBillPaid}
                        startEditBill={startEditBill}
                        saveBillEdit={saveBillEdit}
                        cancelEditBill={cancelEditBill}
                        archiveBill={archiveBill}
                        resetBillDueDate={resetBillDueDate}
                        paymentWritesAvailable={paymentWritesAvailable}
                      />
                      </div>
                      </div>}</OverlayPopover>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          </div>
        </>
      )}
    </section>
  );
}
