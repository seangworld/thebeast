import type { SupabaseClient } from "@supabase/supabase-js";
import { moneyCalendarDate } from "../../../../lib/moneyCalendarDate";

export function buildResetDueDatePayload(nextDueDate: string | null = null) {
  return { next_due_date_after_payment: nextDueDate };
}

export function isValidDueDateInput(value: string) {
  return Number.isFinite(moneyCalendarDate(value).getTime());
}

export async function persistBillDueDate(
  client: SupabaseClient,
  userId: string,
  billId: string,
  nextDueDate: string | null
) {
  const { data, error } = await client
    .from("bill_events")
    .update(buildResetDueDatePayload(nextDueDate))
    .eq("id", billId)
    .eq("user_id", userId)
    .select("id, next_due_date_after_payment")
    .single();

  return !error && data?.id === billId && data.next_due_date_after_payment === nextDueDate;
}
