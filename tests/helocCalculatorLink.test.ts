import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

test("BeastMoney links only to the canonical public HELOC calculator without exporting member data", () => {
  const link = readFileSync("src/app/dashboard/money/components/HelocCalculatorLink.tsx","utf8");
  assert.ok(link.includes('href="https://www.seangworld.com/tools/heloc-calculator"'));
  assert.ok(link.includes('target="_blank"'));
  assert.ok(link.includes('rel="noopener noreferrer"'));
  assert.doesNotMatch(link,/fetch\(|supabase|searchParams|\?[^"]*"/i);
  for (const path of ["src/app/dashboard/money/debts/page.tsx","src/app/dashboard/money/velocity/page.tsx","src/app/dashboard/money/cashflow/components/FundingSourcesSection.tsx"]) {
    const page = readFileSync(path,"utf8");
    assert.match(page,/<HelocCalculatorLink \/>/);
  }
});
