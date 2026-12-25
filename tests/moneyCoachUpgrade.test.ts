import { moneyEvidenceCatalog } from "../src/lib/moneyCoachEvidence";
import test from "node:test";
import assert from "node:assert/strict";
import { buildMoneyCoachStructuredRecords, type MoneyCoachContextRows } from "../src/lib/digitalStaffRuntime/moneyContext";
import { moneyCoachFinancialAssessment } from "../src/lib/moneyCoachAnalysis";
import { buildCashTimeline } from "../src/lib/cashflow";
import { getMonthlyFrequencyMultiplier, normalizeRecurringAmountToMonthly } from "../src/lib/financialMetrics";
import { executeSpecialist, verifySpecialistResult, type SpecialistSnapshot } from "../src/lib/directorAssignments";
import { verifyMoneyCoachReasoning, moneyCoachResearchQuery, type MoneyCoachReasoning } from "../src/lib/moneyCoachReasoning";
import { projectRetirementScenario, type RetirementScenario } from "../src/lib/retirementModel";
import { selectDigitalStaffModel, validateRuntimePlan, nextBillLookupPlan } from "../src/lib/digitalStaffRuntime/runtime";
import { moneyCoachModelConfiguration, moneyCoachProviderLimits } from "../src/lib/moneyCoachModelConfig";
import type { RuntimeContext, RuntimePlan } from "../src/lib/digitalStaffRuntime/types";
const date=new Date("2026-10-18T12:00:00Z");
function rows():MoneyCoachContextRows {return {incomes:[{id:"salary",name:"Salary",amount:4000,frequency:"monthly",next_date:"2026-10-20"}],bills:[{id:"rent",name:"Rent",amount:1200,frequency:"monthly",due_date:25}],debts:[{id:"card-a",name:"Card A",balance:4000,minimum_payment:120,interest_rate:25,due_date:25},{id:"card-b",name:"Card B",balance:1200,minimum_payment:50,interest_rate:10,due_date:25}],cashSettings:{starting_balance:5000,checking_buffer:1000},fundingSources:[],goals:[],debtSettings:{strategy:"avalanche",extra_payment:300}};}
function summary(r=rows()){return buildMoneyCoachStructuredRecords(r,date)[0].record as {monthlyIncome:number|null;safeToSpendToday:number|null;currentCash:number|null;financialAssessment:ReturnType<typeof moneyCoachFinancialAssessment>};}
function context(r=rows()):RuntimeContext {return {ownerId:"synthetic-a",professionalId:"beastmoney.money-coach",conversationId:"test",message:{id:"m",role:"user",text:"Compare my debt payoff strategies without sacrificing cash reserves.",createdAt:date.toISOString()},recentMessages:[],memories:[],structuredRecords:buildMoneyCoachStructuredRecords(r,date),state:{currentTopic:null,currentWorkspace:null,lastProfessionalQuestion:null,unresolvedQuestions:[],corrections:[],pendingApprovals:[],currentGoal:null,previousDecisions:[]},workspace:"/dashboard/money/coach"};}
function reasoning(c:RuntimeContext=context()):MoneyCoachReasoning{return {snapshotId:moneyEvidenceCatalog(c).snapshotId,objective:"Compare current saved debt strategies",status:"supported",claims:[{path:"monthlyIncome",value:4000,meaning:"Saved recurring income"}],alternatives:["Preserve reserve","Compare avalanche and snowball"],uncertainties:[]};}
function snapshot(r=rows()):SpecialistSnapshot{return {ownerId:"synthetic-a",capability:"money.cash-review",complete:true,money:r};}
for(const frequency of ["once","one-time","one_time","one off","non-recurring"]) test(`one-time ${frequency} contributes once to dated cash, never monthly recurrence`,()=>{
 assert.equal(normalizeRecurringAmountToMonthly(750,frequency),0);
 const timeline=buildCashTimeline({incomes:[{name:"Reimbursement",amount:750,frequency,next_date:"2026-10-20"}],bills:[],debts:[],startDate:date,days:100});assert.equal(timeline.length,1);assert.equal(timeline[0].amount,750);
 const past=buildCashTimeline({incomes:[{amount:750,frequency,next_date:"2026-09-01"}],bills:[],debts:[],startDate:date,days:100});assert.equal(past.length,0);
});
test("existing every-N-month intervals normalize consistently",()=>{assert.equal(getMonthlyFrequencyMultiplier("every_2_months"),0.5);assert.equal(getMonthlyFrequencyMultiplier("every_3_months"),1/3);assert.equal(getMonthlyFrequencyMultiplier("every_6_months"),1/6)});
test("mixed one-time income keeps a correct canonical recurring total",()=>{const r=rows();r.incomes.push({id:"refund",name:"One-time reimbursement",amount:900,frequency:"once",next_date:"2026-10-20"});assert.equal(summary(r).monthlyIncome,4000);assert.equal(summary(r).financialAssessment.cashVerified,true)});
test("misclassified reimbursement is disputed without editing canonical source",()=>{const r=rows();r.incomes.push({id:"refund",name:"One-time reimbursement",amount:900,frequency:"monthly",next_date:"2026-10-20"});const before=JSON.stringify(r),s=summary(r);assert.equal(s.monthlyIncome,null);assert.equal(s.financialAssessment.facts.recurringIncomeExcludingDisputed,4000);assert.ok(s.financialAssessment.issues.some(i=>i.code==="recurrence_requires_confirmation"));assert.equal(JSON.stringify(r),before);assert.throws(()=>executeSpecialist(snapshot(r),date.toISOString()),/confirmation/)});
test("unknown cash is not manufactured as zero",()=>{const r=rows();r.cashSettings=null;const s=summary(r);assert.equal(s.currentCash,null);assert.equal(s.safeToSpendToday,null);assert.equal(s.financialAssessment.cashVerified,false);assert.equal(s.financialAssessment.debtComparisons.length,0)});
test("known zero balance and zero APR stay known",()=>{const r=rows();r.cashSettings!.starting_balance=0;r.debts[0].interest_rate=0;const s=summary(r);assert.equal(s.currentCash,0);assert.equal(s.financialAssessment.cashVerified,true);assert.ok(!s.financialAssessment.issues.some(i=>i.code==="missing_or_invalid_apr"));assert.equal(s.financialAssessment.facts.supportedExtraPayment,0)});
test("canonical avalanche comparison differs from quick-win strategy without guarantees",()=>{const a=summary().financialAssessment;assert.equal(a.debtComparisons.length,3);const avalanche=a.debtComparisons.find(s=>s.strategy==="avalanche")!,snowball=a.debtComparisons.find(s=>s.strategy==="snowball")!;assert.equal(avalanche.firstTarget,"Card A");assert.equal(snowball.firstTarget,"Card B");assert.ok(avalanche.totalInterest<snowball.totalInterest);assert.match(a.limitations.join(" "),/constant saved APR/)});
test("missing APR blocks payoff certification but preserves valid cash arithmetic",()=>{const r=rows();delete r.debts[0].interest_rate;const a=summary(r).financialAssessment;assert.equal(a.cashVerified,true);assert.equal(a.debtComparisons.length,0);assert.ok(a.issues.some(i=>i.code==="missing_or_invalid_apr"))});
test("promotional expiry is honestly unsupported rather than modeled as permanent 0 percent",()=>{const r=rows();r.debts[0].name="Promotional card expiring soon";r.debts[0].interest_rate=0;const a=summary(r).financialAssessment;assert.ok(a.issues.some(i=>i.code==="promotional_terms_unavailable"));assert.equal(a.debtComparisons.length,0)});
test("near-term cash shortage blocks extra debt attack despite monthly income",()=>{const r=rows();r.cashSettings!.starting_balance=1200;r.bills[0].amount=3000;r.bills[0].due_date=19;const a=summary(r).financialAssessment;assert.equal(a.facts.cashShortfall,true);assert.equal(a.facts.supportedExtraPayment,0);assert.match(a.priorities.join(" "),/essential obligations/)});
test("current source evidence wins over stale memory and numeric claims are checked",()=>{const c=context();c.memories=[{key:"cash",value:99999,updatedAt:"2020-01-01"}];assert.deepEqual(verifyMoneyCoachReasoning(c,reasoning(c)),[]);const bad=reasoning(c);bad.claims[0].value=99999;assert.match(verifyMoneyCoachReasoning(c,bad).join(),/does not match/);const changed=rows();changed.incomes[0].amount=2500;assert.ok(verifyMoneyCoachReasoning(context(changed),reasoning()).length)});
test("numeric verifier cannot traverse prototype or non-finite claims",()=>{for(const path of ["__proto__.value","constructor.name","monthlyIncome.unknown"]){const a=reasoning();a.claims[0].path=path;assert.ok(verifyMoneyCoachReasoning(context(),a).length)}const a=reasoning();a.claims[0].value=NaN;assert.ok(verifyMoneyCoachReasoning(context(),a).length)});
test("incomplete or disputed evidence cannot support an unconditional recommendation",()=>{const r=rows();r.cashSettings=null;assert.ok(verifyMoneyCoachReasoning(context(r),reasoning()).length);const c=context(r),a=reasoning(c);a.status="conditional";a.claims=[];a.uncertainties=["Missing saved balance"];assert.deepEqual(verifyMoneyCoachReasoning(c,a),[])});
test("Avery rejects forged output and requests correction after sources change",()=>{const s=snapshot(),result=executeSpecialist(s,date.toISOString());assert.equal(verifySpecialistResult(result,s,date.toISOString()),null);const forged={...result,output:{...(result.output as object),monthlyIncome:99999}};assert.ok(verifySpecialistResult(forged,s,date.toISOString()));const changed=rows();changed.incomes[0].amount=2500;assert.ok(verifySpecialistResult(result,snapshot(changed),date.toISOString()));assert.equal(verifySpecialistResult(executeSpecialist(snapshot(changed),date.toISOString()),snapshot(changed),date.toISOString()),null)});
test("bounded supporting samples retain retirement context even with many bills and debts",()=>{const r=rows();r.bills=Array.from({length:20},(_,id)=>({...r.bills[0],id:String(id)}));r.retirementScenarios=[{id:"r1",name:"Assumptions",assumptions:{}}];const records=buildMoneyCoachStructuredRecords(r,date);assert.ok(records.length<=20);assert.ok(records.some(r=>r.domain.endsWith(":retirement-scenario")))});
test("zero-growth retirement retains ten years of annual contributions",()=>{const v=(key:string,value:number)=>({key,value,source:"user_entered_official" as const,asOf:"2026-10-18",confidence:"high" as const});const s:RetirementScenario={currentAge:v("current",40),targetAge:v("target",50),lifeExpectancy:v("life",90),inflationRate:v("inflation",2),preRetirementGrowthRate:v("growth",0),postRetirementGrowthRate:v("post",0),safeWithdrawalRate:v("withdrawal",4),retirementBalances:[v("balance",10000)],annualContributions:[v("annual",1000)],retirementIncome:[],annualExpenses:v("expenses",30000)};assert.equal(projectRetirementScenario(s).projectedBalance,20000);assert.match(projectRetirementScenario(s).warnings.join(),/not guarantees/)});
test("Money-only explicit candidates preserve other agents' model selection",()=>{const c=context();assert.equal(selectDigitalStaffModel(c,{BEAST_MONEY_COACH_MODEL_CONFIG:"luna-medium-v1"}),"gpt-5.6-luna");assert.equal(selectDigitalStaffModel({...c,professionalId:"beastfusion.fusion-director"},{BEAST_MONEY_COACH_MODEL_CONFIG:"luna-medium-v1"}),"gpt-6.2-sol");assert.throws(()=>moneyCoachModelConfiguration("unknown"),/Unsupported/);assert.equal(moneyCoachProviderLimits("gpt-6.1-sol").reasoning.effort,"high");assert.equal(moneyCoachProviderLimits("gpt-5.6-luna").max_output_tokens,4800)});
test("failed numeric grounding suppresses a recommendation and all proposed side effects",()=>{const bad=reasoning();bad.claims[0].value=9000;const p={intent:"answer",response:"You can safely pay $9000",state:context().state,nextQuestion:null,proposals:[],toolCalls:[],research:null,handoff:null,navigationTarget:null,financialAnalysis:bad,responseContract:{}} as unknown as RuntimePlan;const result=validateRuntimePlan(context(),p);assert.match(result.response,/could not verify/);assert.equal(result.research,null);assert.equal(result.proposals.length,0)});

test("external Money research never receives personal balances, account numbers or names",()=>{const q=moneyCoachResearchQuery("My name is Sean Stone, SSN 123-45-6789, account 9876543210, income $175000; what is the IRS contribution limit for 2026?");assert.match(q,/IRS.*2026/);assert.doesNotMatch(q,/Sean|Stone|123|987|175000/)});

test("unknown obligation timing and unsupported semimonthly dates cannot certify affordability",()=>{const r=rows();delete r.bills[0].due_date;assert.equal(summary(r).financialAssessment.cashVerified,false);const s=rows();s.incomes[0].frequency="semi-monthly";assert.ok(summary(s).financialAssessment.issues.some(i=>i.code==="unsupported_semimonthly_timing"))});

test("month-end obligations clamp without skipping February or losing the saved day",()=>{const timeline=buildCashTimeline({incomes:[],bills:[{name:"Rent",amount:700,due_date:31,frequency:"monthly"}],debts:[],startDate:new Date("2027-01-20T12:00:00Z"),days:75});assert.deepEqual(timeline.map(e=>[e.date.getMonth()+1,e.date.getDate()]),[[1,31],[2,28],[3,31]])});
test("annual income aliases do not become monthly timeline inflows",()=>{const timeline=buildCashTimeline({incomes:[{name:"Annual",amount:1200,next_date:"2026-11-01",frequency:"annual"}],bills:[],debts:[],startDate:date,days:100});assert.equal(timeline.length,1)});

test("a legitimate recurring reimbursement is not automatically reclassified or blocked by its label",()=>{const r=rows();r.incomes.push({id:"allowance",name:"Monthly employer reimbursement",amount:100,frequency:"monthly",next_date:"2026-10-20"});const a=summary(r).financialAssessment;assert.equal(a.cashVerified,true);assert.equal(summary(r).monthlyIncome,4100);assert.ok(a.issues.some(i=>i.code==="classification_review"));assert.equal(a.facts.disputedIncomeSources.length,0)});

 test("impossible calendar dates cannot certify cash timing or fall back from an invalid override",()=>{
 for(const value of ["2026-02-30", "2026-04-31", "2026-13-01"]){const r=rows();r.incomes[0].next_date=value;assert.equal(summary(r).financialAssessment.cashVerified,false,value);}
 const r=rows();r.bills[0].next_due_date_after_payment="2026-10-32";assert.equal(summary(r).financialAssessment.cashVerified,false);
 const s=rows();s.bills[0].next_due_date_after_payment="2026-11-31";assert.equal(summary(s).financialAssessment.cashVerified,false);
 const leap=rows();leap.incomes[0].next_date="2028-02-29";assert.equal(summary(leap).financialAssessment.cashVerified,true);
 });

test("Next scheduled bill comes from the full timeline, not the three displayed bill rows", () => {
  const r = rows();
  r.bills = [25,26,27,19].map(day => ({id:String(day),name:"Bill "+day,amount:day,frequency:"monthly",due_date:day}));
  const c = context(r);
  const record = c.structuredRecords[0].record as Record<string,unknown>;
  assert.deepEqual(record.nextScheduledBill,{name:"Bill 19",date:"2026-10-19"});
  assert.equal(moneyEvidenceCatalog(c).entries.find(e=>e.selector==="nextScheduledBillAmount")?.value,19);
});
test("APR glossary answers can carry conditional evidence without inventing a personal rate", () => {
  const c = context();
  c.message.text="What is APR?";
  const analysis: MoneyCoachReasoning = {...reasoning(c),objective:"Define APR",status:"conditional",claims:[],alternatives:[],uncertainties:["No personal rate established."]};
  assert.deepEqual(verifyMoneyCoachReasoning(c,analysis,"answer"),[]);
  assert.ok(verifyMoneyCoachReasoning(c,null,"answer").length);
});

test("next-bill dates survive missing cash settings but never a broken or truncated bill schedule", () => {
  const r = rows();
  r.cashSettings = null;
  const read = () => buildMoneyCoachStructuredRecords(r, date)[0].record as Record<string, unknown>;
  assert.equal(summary(r).financialAssessment.cashVerified, false);
  assert.equal(summary(r).safeToSpendToday, null);
  assert.deepEqual(read().nextScheduledBill, {name:"Rent",date:"2026-10-25"});
  r.bills.push({...r.bills[0], id:"unknown", due_date:null});
  assert.equal(read().nextScheduledBill, null);
  r.bills = Array.from({length:200}, (_,i)=>({...r.bills[0], id:String(i)}));
  assert.equal(read().nextScheduledBill, null);
});

test("a verified next-bill lookup is not a supported affordability recommendation", () => {
  const r = rows();
  r.cashSettings = null;
  const c = context(r);
  c.message.text = "What is my next bill due? Give only its name and due date. Do not change anything.";
  const plan = nextBillLookupPlan(c)!;
  const result = validateRuntimePlan(c,plan);
  assert.equal(result.response, "Rent — due 2026-10-25.");
  assert.deepEqual(result.validationFailures, []);
  assert.deepEqual(result.toolCalls, []);
  assert.deepEqual(result.proposals, []);
  assert.equal(result.research, null);
  assert.ok(validateRuntimePlan(c,{...plan,financialAnalysis:{...plan.financialAnalysis!,status:"supported"}}).validationFailures.length);
  for (const q of ["Can I afford my next bill?", "What is my next bill due? Pay it.", "What is my next bill due and how should I pay it?"]) {
    c.message.text = q;
    assert.equal(nextBillLookupPlan(c), null);
  }
  r.bills[0].due_date = null;
  const invalid = context(r);
  invalid.message.text = "Which bill is due next?";
  assert.doesNotMatch(nextBillLookupPlan(invalid)!.response, /Rent|2026-/);
});
