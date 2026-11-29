import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { isValidDueDateInput, persistBillDueDate } from "../src/app/dashboard/money/cashflow/dueDateReset";

test("bill calendar accepts exact date-only values without normalizing invalid dates", () => {
  for (const date of ["2027-01-15", "2028-02-29"]) {
    assert.equal(isValidDueDateInput(date), true, date);
  }
  for (const date of ["", "2027-02-29", "2027-01-15T00:00:00Z", "2027-1-15"]) {
    assert.equal(isValidDueDateInput(date), false, date);
  }
});

test("exact bill date persists on the owner's bill without rewriting frequency or history", async () => {
  const bill = {
    id: "sample-bill",
    user_id: "sample-owner",
    due_date: 15,
    frequency: "yearly",
    next_due_date_after_payment: "2026-11-15",
  };
  const calls: string[] = [];
  const client = createClient("https://example.invalid", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const method = init?.method || "GET";
        calls.push(method);
        const [id, user] = [url.searchParams.get("id"), url.searchParams.get("user_id")];
        assert.equal(url.pathname, "/rest/v1/bill_events");
        if (id !== `eq.${bill.id}` || user !== `eq.${bill.user_id}`) {
          return Response.json({ message: "No rows updated" }, { status: 406 });
        }
        if (method === "PATCH") {
          const payload = JSON.parse(String(init?.body));
          assert.deepEqual(payload, { next_due_date_after_payment: "2027-01-15" });
          assert.equal(url.searchParams.get("select"), "id,next_due_date_after_payment");
          bill.next_due_date_after_payment = payload.next_due_date_after_payment;
        }
        return Response.json(bill);
      },
    },
  });

  assert.equal(await persistBillDueDate(client, "different-owner", bill.id, "2027-01-15"), false);
  assert.equal(bill.next_due_date_after_payment, "2026-11-15");
  assert.equal(await persistBillDueDate(client, bill.user_id, bill.id, "2027-01-15"), true);
  const { data, error } = await client.from("bill_events").select("*").eq("id", bill.id).eq("user_id", bill.user_id).single();
  assert.equal(error, null);
  assert.equal(data.next_due_date_after_payment, "2027-01-15");
  assert.equal(data.frequency, "yearly");
  assert.equal(data.due_date, 15);
  assert.deepEqual(calls, ["PATCH", "PATCH", "GET"]);
});
