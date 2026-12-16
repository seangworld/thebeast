"use client";

import { HelocCalculatorLink } from "@/app/dashboard/money/components/HelocCalculatorLink";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  buildVelocityAdvisorResult,
  buildVelocityInputSnapshot,
  runVelocityBankingEngine,
  runVelocityEngine,
  canonicalDebtToVelocitySettings,
  deriveCanonicalAvailableCredit,
  isEligibleVelocityDebt,
  mergeVelocityDebtCreditDetails,
  resolveCanonicalVelocitySource,
} from "@/lib/velocity";
import type { VelocityEngineResult } from "@/lib/velocity";
import { buildCashIntelligence } from "@/lib/cashIntelligence";
import { buildFinancialDecision } from "@/lib/financialDecisionEngine";
import {
  DEFAULT_VELOCITY_SETTINGS,
  VELOCITY_SETTINGS_STORAGE_KEY,
  mapVelocitySettingsRow,
  mergeStoredVelocitySettings,
  velocitySettingsToUpsertPayload,
  type VelocitySettings,
} from "@/lib/velocity/settings";
import {
  formatCurrency as formatMoney,
  formatMonthCount as formatRecoveryMonths,
  formatPercent,
  parseNumber as parseAmount,
} from "@/lib/formatters";
import { getDebtStrategyLabel, isDebtStrategy } from "@/lib/debtStrategies";
import { BeastMoneyShell } from "@/app/dashboard/money/BeastMoneyShell";

type SnapshotValue = {
  label: string;
  value: string;
  detail?: string;
  alert?: boolean;
};

type RecommendationValue = {
  label: string;
  value: string;
  detail?: string;
  alert?: boolean;
};

function loadStoredVelocitySettings(userId: string) {
  try { return mergeStoredVelocitySettings(
    window.localStorage.getItem(`${VELOCITY_SETTINGS_STORAGE_KEY}:${userId}`)
  ); } catch { return null; }
}

function logVelocitySettingsError(context: string, error: unknown) {
  if (process.env.NODE_ENV !== "production") {
    console.error(context, error);
  }
}

const velocityRoadmap = [
  {
    phase: "Phase 1",
    items: [
      "Velocity Planner",
      "Chunk Recommendations",
      "Target Debt Recommendations",
      "Recovery Timeline",
    ],
  },
  {
    phase: "Phase 2",
    items: [
      "Multiple Velocity Sources",
      "Source Ranking Engine",
      "Best Source Recommendation",
      "Source Comparison",
    ],
  },
  {
    phase: "Phase 3",
    items: [
      "Cash Flow Timing Optimization",
      "Due Date Optimization",
      "Payment Timing Recommendations",
    ],
  },
  {
    phase: "Phase 4",
    items: [
      "Advanced Velocity Banking",
      "Daily Interest Modeling",
      "Average Daily Balance Analysis",
      "Full Velocity Simulation Engine",
    ],
  },
];

const advisorSectionOrder = [
  "recommendation",
  "why",
  "expected_result",
  "risks",
  "alternatives",
] as const;

function clampToZero(value: number) {
  return Math.max(value, 0);
}

function formatStrategyName(value: string) {
  return isDebtStrategy(value) ? getDebtStrategyLabel(value) : value;
}

function formatVelocityRiskStatus(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatConfirmedDate(value?: string | null) {
  return value ? new Date(value).toLocaleString() : "Not recorded";
}

export default function VelocityPlannerPage() {
  const [debts, setDebts] = useState<any[]>([]);
  const [creditFundingSources, setCreditFundingSources] = useState<Array<{id:string;name:string;type:string;linked_debt_id:string|null;is_active:boolean;credit_limit:number|null;interest_rate:number|null}>>([]);
  const [fundingSourceLoadError, setFundingSourceLoadError] = useState(false);
  const [incomes, setIncomes] = useState<any[]>([]);
  const [bills, setBills] = useState<any[]>([]);
  const [strategy, setStrategy] = useState("—");
  const [extraAttack, setExtraAttack] = useState<number | null>(null);
  const [startingBalance, setStartingBalance] = useState<number | null>(null);
  const [buffer, setBuffer] = useState<number | null>(null);
  const savePending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ownerId, setOwnerId] = useState("");
  const [velocitySettings, setVelocitySettings] =
    useState<VelocitySettings>(DEFAULT_VELOCITY_SETTINGS);
  const [settingsStatus, setSettingsStatus] = useState<
    "idle" | "saved" | "load_error" | "save_error" | "missing_user"
  >("idle");
  const velocitySnapshotAsOfDate = useMemo(() => new Date().toISOString(), []);

  const getUserId = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase.auth.getUser();
    return data?.user?.id;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setSettingsStatus("idle");
    try {
    const supabase = createClient();
    const userId = await getUserId();

    if (!userId) { setSettingsStatus("missing_user"); return; }
    setOwnerId(userId);

    const { data: debtRows, error: debtRowsError } = await supabase
      .from("debts")
      .select("*")
      .eq("user_id", userId);

    const { data: fundingRows, error: fundingRowsError } = await supabase
      .from("funding_sources")
      .select("id,name,type,linked_debt_id,is_active,credit_limit,interest_rate")
      .eq("user_id", userId)
      .in("type", ["heloc", "ploc"]);

    setFundingSourceLoadError(Boolean(fundingRowsError));
    setCreditFundingSources(fundingRowsError ? [] : (fundingRows || []));

    const { data: incomeRows, error: incomeRowsError } = await supabase
      .from("income_events")
      .select("*")
      .eq("user_id", userId)
      .order("next_date", { ascending: true });

    const { data: billRows, error: billRowsError } = await supabase
      .from("bill_events")
      .select("*")
      .eq("user_id", userId)
      .order("due_date", { ascending: true });

    const { data: debtSettings, error: debtSettingsError } = await supabase
      .from("debt_settings")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    const { data: cashSettings, error: cashSettingsError } = await supabase
      .from("cash_settings")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    const {
      data: velocitySettingsRow,
      error: velocitySettingsError,
    } = await supabase
      .from("velocity_settings")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    if (debtRowsError || incomeRowsError || billRowsError || debtSettingsError || cashSettingsError || velocitySettingsError) throw new Error("Incomplete Velocity records");
    setDebts(debtRows || []);
    setIncomes(incomeRows || []);
    setBills(billRows || []);
    setStrategy(debtSettings?.strategy || "—");
    setExtraAttack(
      debtSettings?.extra_payment != null
        ? Number(debtSettings.extra_payment)
        : null
    );
    setStartingBalance(
      cashSettings?.starting_balance != null
        ? Number(cashSettings.starting_balance)
        : null
    );
    setBuffer(
      cashSettings?.checking_buffer != null
        ? Number(cashSettings.checking_buffer)
        : null
    );

    if (velocitySettingsError) {
      logVelocitySettingsError(
        "Failed to load Velocity settings from Supabase:",
        velocitySettingsError
      );
      setSettingsStatus("load_error");
    } else {
      const storedSettings = velocitySettingsRow
        ? mapVelocitySettingsRow(velocitySettingsRow)
        : loadStoredVelocitySettings(userId) || DEFAULT_VELOCITY_SETTINGS;
      const hydratedDebts = mergeVelocityDebtCreditDetails(
        debtRows || [],
        fundingRowsError ? [] : fundingRows || []
      );
      const eligibleSources = hydratedDebts.filter(isEligibleVelocityDebt);
      setVelocitySettings({
        ...storedSettings,
        selected_debt_id:
          storedSettings.selected_debt_id ||
          (eligibleSources.length === 1 ? eligibleSources[0].id : ""),
      });
    }

    } catch { setSettingsStatus("load_error"); }
    finally { setLoading(false); }
  }, [getUserId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const refreshWhenVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        void load();
      }, 150);
    };

    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [load]);

  const activeDebts = useMemo(() => {
    return debts.filter(
      (debt) => !Boolean(debt.is_archived) && Number(debt.balance || 0) > 0
    );
  }, [debts]);

  const velocityDebts = useMemo(
    () => mergeVelocityDebtCreditDetails(debts, creditFundingSources),
    [creditFundingSources, debts]
  );
  const eligibleVelocityDebts = useMemo(
    () => velocityDebts.filter(isEligibleVelocityDebt),
    [velocityDebts]
  );
  const unlinkedCreditSources = useMemo(() =>
    creditFundingSources.filter(source =>
      source.is_active && !velocityDebts.some(debt =>
        debt.id === source.linked_debt_id && isEligibleVelocityDebt(debt)
      )
    ), [creditFundingSources, velocityDebts]);
  const selectedSourceResolution = useMemo(
    () => resolveCanonicalVelocitySource(velocitySettings.selected_debt_id, ownerId, velocityDebts),
    [ownerId, velocityDebts, velocitySettings.selected_debt_id]
  );
  const selectedHeloc = selectedSourceResolution.status === "ready" ? selectedSourceResolution.source : null;
  const effectiveVelocitySettings = useMemo(
    () => selectedHeloc
      ? canonicalDebtToVelocitySettings(selectedHeloc, velocitySettings)
      : canonicalDebtToVelocitySettings({ id: "unavailable", name: "Unavailable", balance: 0, credit_limit: 0, interest_rate: 0, minimum_payment: 0 }, velocitySettings),
    [selectedHeloc, velocitySettings]
  );

  const totalDebtBalance = useMemo(() => {
    return activeDebts.reduce(
      (sum, debt) => sum + Number(debt.balance || 0),
      0
    );
  }, [activeDebts]);

  const creditLimit = parseAmount(effectiveVelocitySettings.credit_limit);
  const currentBalance = parseAmount(effectiveVelocitySettings.current_balance);
  const maxUtilizationPercent = parseAmount(
    velocitySettings.max_utilization_percent
  );
  const emergencyReserveAmount = parseAmount(
    velocitySettings.emergency_reserve_amount
  );
  const recoveryMonths = clampToZero(
    parseAmount(velocitySettings.recovery_months)
  );
  const availableCredit = selectedHeloc ? deriveCanonicalAvailableCredit(selectedHeloc) : 0;
  const velocityUtilizationLimit =
    creditLimit * (maxUtilizationPercent / 100);
  const amountAboveSafeLimit = clampToZero(
    currentBalance - velocityUtilizationLimit
  );
  const remainingSafeCredit = clampToZero(
    velocityUtilizationLimit - currentBalance
  );
  const emergencyAdjustedSafeCredit = clampToZero(
    remainingSafeCredit - emergencyReserveAmount
  );
  const superVelocityCapacity = clampToZero(
    availableCredit - emergencyReserveAmount
  );
  const velocityHealthStatus = !selectedHeloc
    ? "Source Not Selected"
    : amountAboveSafeLimit > 0
      ? "Guardrail Exceeded"
      : "Within Guardrails";
  const cashIntelligence = useMemo(() => {
    return buildCashIntelligence({
      income: incomes,
      bills,
      debtMinimums: activeDebts,
      fundingSources: [
        {
          id: selectedHeloc?.id || "velocity-source-unavailable",
          name: selectedHeloc?.name || "Velocity source unavailable",
          current_balance: currentBalance,
          credit_limit: creditLimit,
          max_utilization_percent: maxUtilizationPercent,
          is_active: true,
        },
      ],
      settings: {
        currentCash: startingBalance ?? 0,
        cashBuffer: buffer ?? 0,
        emergencyReserveAmount,
        lookaheadDays: 30,
      },
      guardrails: {
        minimumCashAfterPayment: emergencyReserveAmount,
        maxSourceUtilizationPercent: maxUtilizationPercent,
      },
    });
  }, [
    activeDebts,
    bills,
    buffer,
    creditLimit,
    currentBalance,
    emergencyReserveAmount,
    incomes,
    maxUtilizationPercent,
    selectedHeloc,
    startingBalance,
  ]);
  const currentMonthlySurplus = cashIntelligence.monthlyAvailableCash;
  const monthlyRecoveryCapacity =
    currentMonthlySurplus != null && currentMonthlySurplus > 0
      ? currentMonthlySurplus
      : extraAttack != null && extraAttack > 0
        ? extraAttack
        : 0;
  const monthlyRecoverySource =
    currentMonthlySurplus != null && currentMonthlySurplus > 0
      ? "Cash Flow net monthly cash"
      : extraAttack != null && extraAttack > 0
        ? "Debt extra attack setting"
        : "No recovery capacity found";
  const recoveryBasedLimit = clampToZero(
    monthlyRecoveryCapacity * recoveryMonths
  );
  const limitingFactor =
    monthlyRecoveryCapacity <= 0
      ? "No Recovery Capacity"
      : emergencyAdjustedSafeCredit <= 0
        ? "No Safe Credit"
        : recoveryBasedLimit <= emergencyAdjustedSafeCredit &&
            recoveryBasedLimit <= availableCredit
          ? "Recovery Window"
          : emergencyAdjustedSafeCredit <= availableCredit
            ? "Safe Credit Guardrail"
            : "Available Credit";
  const velocityInputSnapshot = useMemo(() => {
    return buildVelocityInputSnapshot({
      as_of_date: velocitySnapshotAsOfDate,
      debts: activeDebts,
      incomes,
      bills,
      velocity_settings: effectiveVelocitySettings,
      starting_balance: startingBalance,
      cash_buffer: buffer,
      extra_attack: extraAttack,
    });
  }, [
    activeDebts,
    bills,
    buffer,
    extraAttack,
    incomes,
    startingBalance,
    effectiveVelocitySettings,
    velocitySnapshotAsOfDate,
  ]);
  const financialDecision = useMemo(() => {
    return buildFinancialDecision({
      cashIntelligence,
      debts: activeDebts,
      income: incomes,
      bills,
      fundingSources: [
        {
          id: selectedHeloc?.id || "velocity-source-unavailable",
          name: selectedHeloc?.name || "Velocity source unavailable",
          current_balance: currentBalance,
          credit_limit: creditLimit,
          max_utilization_percent: maxUtilizationPercent,
          is_active: true,
        },
      ],
      strategy: "velocity",
    });
  }, [
    activeDebts,
    bills,
    cashIntelligence,
    creditLimit,
    currentBalance,
    incomes,
    maxUtilizationPercent,
    selectedHeloc,
  ]);
  const velocityEngineResult = useMemo<VelocityEngineResult>(() => {
    return runVelocityEngine(velocityInputSnapshot);
  }, [velocityInputSnapshot]);
  const velocityBankingResult = useMemo(() => {
    return runVelocityBankingEngine({
      velocityInputSnapshot,
      cashIntelligence,
      financialDecision,
      velocityEngineResult,
    });
  }, [
    cashIntelligence,
    financialDecision,
    velocityEngineResult,
    velocityInputSnapshot,
  ]);
  const velocityAdvisorResult = useMemo(() => {
    return buildVelocityAdvisorResult(velocityEngineResult);
  }, [velocityEngineResult]);
  const chunkRecommendation = velocityEngineResult.chunk_recommendation;
  const recommendedChunk = clampToZero(
    velocityBankingResult.optimalChunkAmount
  );
  const riskStatus = formatVelocityRiskStatus(
    velocityEngineResult.risk_summary.risk_level
  );
  const recoveryTimeline = velocityBankingResult.recoveryTimeline;
  const interestSavings = velocityEngineResult.interest_savings;
  const recommendedVelocityTarget = useMemo(() => {
    const targetDebt = velocityEngineResult.target_debt;

    if (!targetDebt) return undefined;

    const balance = Number(targetDebt.balance || 0);
    const apr = Number(targetDebt.interest_rate || 0);
    const monthlyInterestCost = (balance * apr) / 100 / 12;

    return {
      ...targetDebt,
      balance,
      apr,
      monthlyInterestCost,
      opportunityScore: apr >= 20 ? "High" : apr >= 10 ? "Moderate" : "Low",
    };
  }, [velocityEngineResult.target_debt]);
  const chunkLimitingConstraint = chunkRecommendation?.constraints.find(
    (constraint) =>
      constraint.id === chunkRecommendation.limiting_constraint_id
  );
  const velocityTargetReason = !recommendedVelocityTarget
    ? "No active debt target"
    : recommendedChunk <= 0
      ? chunkRecommendation?.rationale?.[1] ||
        chunkLimitingConstraint?.detail ||
        "Velocity engine recommends holding cash."
      : chunkRecommendation?.rationale?.[1] ||
        `Limited by ${chunkRecommendation?.limiting_constraint_label || "engine guardrails"}.`;
  const recommendationValues: RecommendationValue[] = [
    {
      label: "Velocity Status",
      value: velocityBankingResult.status === "ready" ? "Ready" : "Wait",
      detail: velocityBankingResult.chunkAdvisor,
      alert: velocityBankingResult.status === "wait",
    },
    {
      label: "Recommended Chunk",
      value: formatMoney(recommendedChunk),
      detail:
        chunkRecommendation?.hold_reason && recommendedChunk <= 0
          ? `Hold reason: ${chunkRecommendation.limiting_constraint_label}.`
          : chunkRecommendation?.limiting_constraint_label
            ? `Limited by ${chunkRecommendation.limiting_constraint_label}.`
            : "Engine-selected payment amount from the current Velocity snapshot.",
      alert: recommendedChunk <= 0,
    },
    {
      label: "Optimal Timing",
      value:
        velocityBankingResult.status === "ready"
          ? "Now"
          : "Next income window",
      detail: velocityBankingResult.optimalChunkTiming,
      alert: velocityBankingResult.status === "wait",
    },
    {
      label: "Velocity Funding Account",
      value: velocityBankingResult.fundingSourceSelection?.name || "Not Available",
      detail: velocityBankingResult.fundingSourceSelection
        ? `Safe capacity: ${formatMoney(
            velocityBankingResult.fundingSourceSelection.safeCapacity
          )}.`
        : "No eligible Velocity funding account found.",
      alert: !velocityBankingResult.fundingSourceSelection,
    },
    {
      label: "Monthly Recovery Capacity",
      value: formatMoney(monthlyRecoveryCapacity),
      detail: `Source: ${monthlyRecoverySource}.`,
      alert: monthlyRecoveryCapacity <= 0,
    },
    {
      label: "Recovery Window",
      value: `${recoveryMonths || 0} Months`,
      detail: `Recovery-based limit: ${formatMoney(recoveryBasedLimit)}.`,
    },
    {
      label: "Safe Credit Available",
      value: formatMoney(emergencyAdjustedSafeCredit),
      detail: `After ${formatMoney(emergencyReserveAmount)} emergency reserve.`,
      alert: emergencyAdjustedSafeCredit <= 0,
    },
    {
      label: "Limiting Factor",
      value: limitingFactor,
    },
    {
      label: "Risk Status",
      value: riskStatus,
      alert: riskStatus === "High",
    },
  ];

  const snapshotValues: SnapshotValue[] = [
    {
      label: "Credit Limit",
      value: selectedHeloc ? formatMoney(creditLimit) : "Select a credit source",
    },
    {
      label: "Current Balance",
      value: selectedHeloc ? formatMoney(currentBalance) : "Select a credit source",
    },
    {
      label: "Available Credit",
      value: selectedHeloc ? formatMoney(availableCredit) : "Select a credit source",
      alert: !selectedHeloc || availableCredit < 0,
    },
    {
      label: "Utilization Limit Amount",
      value: selectedHeloc ? formatMoney(velocityUtilizationLimit) : "Not available",
      detail: selectedHeloc ? `${maxUtilizationPercent || 0}% of credit limit.` : undefined,
    },
    {
      label: "Remaining Safe Credit",
      value: selectedHeloc ? formatMoney(remainingSafeCredit) : "Not available",
      alert: Boolean(selectedHeloc) && remainingSafeCredit < 0,
    },
    {
      label: "Emergency Reserve",
      value: formatMoney(emergencyReserveAmount),
    },
    {
      label: "Current Strategy",
      value: loading ? "Loading..." : formatStrategyName(strategy),
      detail:
        extraAttack == null ? undefined : `Extra attack: ${formatMoney(extraAttack)}`,
    },
    {
      label: "Active Debt Count",
      value: loading ? "Loading..." : String(activeDebts.length),
    },
    {
      label: "Total Debt Balance",
      value: loading ? "Loading..." : formatMoney(totalDebtBalance),
      detail:
        currentMonthlySurplus == null
          ? undefined
          : `Cash Flow net monthly cash estimate: ${formatMoney(currentMonthlySurplus)}`,
    },
  ];

  function updateVelocitySetting<K extends keyof VelocitySettings>(
    key: K,
    value: VelocitySettings[K]
  ) {
    setVelocitySettings((current) => ({
      ...current,
      [key]: value,
    }));
    setSettingsStatus("idle");
  }

  async function saveVelocitySettings() {
    if (savePending.current || loading || settingsStatus === "load_error") return;
    savePending.current = true; setSaving(true);
    try {
    const supabase = createClient();
    const userId = await getUserId();

    if (!userId) {
      setSettingsStatus("missing_user");
      return;
    }

    const { error } = await supabase.from("velocity_settings").upsert(
      {
        user_id: userId,
        ...velocitySettingsToUpsertPayload(velocitySettings),
      },
      { onConflict: "user_id" }
    );

    if (error) {
      logVelocitySettingsError(
        "Failed to save Velocity settings to Supabase:",
        error
      );
      setSettingsStatus("save_error");
      return;
    }

    try {
      window.localStorage.setItem(
        `${VELOCITY_SETTINGS_STORAGE_KEY}:${userId}`,
        JSON.stringify(velocitySettings)
      );
    } catch {
      // Supabase is the durable source of truth. Browser mirroring is optional.
    }

    setSettingsStatus("saved");
    } catch { setSettingsStatus("save_error"); }
    finally { savePending.current = false; setSaving(false); }
  }

  if (loading || settingsStatus === "load_error" || settingsStatus === "missing_user") return <BeastMoneyShell title="Velocity Banking" description="Review your saved cash flow and planning assumptions."><div className="beast-panel p-5" role="status"><p>{loading ? "Loading your saved records…" : settingsStatus === "missing_user" ? "Sign in to view your Velocity plan." : "Your records could not be fully loaded. Retry before reviewing or changing this plan."}</p>{!loading ? <button className="beast-button mt-3" onClick={() => void load()}>Try again</button> : null}</div></BeastMoneyShell>;

  return (
    <BeastMoneyShell
      title="Velocity Banking"
      description="Understand readiness, guardrails, recovery timing, risks, and deterministic comparisons before using revolving credit for debt payoff."
    >
      <div className="money-page-stack">
        <div className="money-section-card"><HelocCalculatorLink /></div>

        <section className="grid gap-4 lg:grid-cols-2">
          <div className="money-section-card">
            <h2 className="money-section-title">What is Velocity Banking?</h2>
            <p className="mt-3 text-sm text-[#c7cfdb]">
              Velocity uses available monthly cash flow, debt information,
              and a revolving credit source to accelerate debt payoff while
              maintaining safety guardrails.
            </p>
            <ul className="mt-4 grid gap-2 text-sm text-[#9aa7b8] sm:grid-cols-2">
              <li>Cash flow efficiency</li>
              <li>Debt reduction</li>
              <li>Risk management</li>
              <li>Preserving liquidity</li>
            </ul>
          </div>

          <div className="money-section-card">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <h2 className="money-section-title">Velocity Planning Boundaries</h2>
              <span className="w-fit rounded border border-yellow-300/50 bg-yellow-950/30 px-3 py-1 text-xs font-semibold text-yellow-100">
                Current Scope
              </span>
            </div>
            <p className="mt-3 text-sm text-[#c7cfdb]">
              Use the current Velocity planner for one primary revolving source,
              cash timing, debt reduction, and liquidity guardrails. Keep other
              source ideas as planning notes until they are ready to model.
            </p>
          </div>
        </section>

        <section className="money-section-panel">
          <div className="money-section-header"><div><h2 className="money-section-title">How Beast models it</h2><p className="money-section-description">Beast compares a guarded revolving-credit chunk with minimum-only and conventional payoff paths. It includes source interest, utilization, emergency reserve, monthly recovery capacity, and the required recovery window.</p></div></div>
          <div className="grid gap-4 p-5 md:grid-cols-3">
            <div className="money-section-card"><h3 className="font-bold text-white">What could go wrong?</h3><p className="mt-2 text-sm text-[#9aa7b8]">Variable rates, fees, new charges, income disruption, or slow recovery can erase modeled savings and increase secured-credit risk.</p></div>
            <div className="money-section-card"><h3 className="font-bold text-white">Safety criteria</h3><p className="mt-2 text-sm text-[#9aa7b8]">Beast requires a suitable source, available credit within the utilization limit, preserved emergency reserves, positive recovery capacity, and recovery inside the configured window.</p></div>
            <div className="money-section-card"><h3 className="font-bold text-white">Alternatives</h3><p className="mt-2 text-sm text-[#9aa7b8]">Compare minimum payments, debt snowball, and debt avalanche. Holding cash is the correct result whenever Velocity guardrails do not pass.</p></div>
          </div>
        </section>

        <section className="money-section-panel">
          <div className="money-section-header">
            <div>
            <h2 className="money-section-title">Velocity Snapshot</h2>
            <p className="money-section-description">
              Credit line details come from linked BeastMoney Debts and Funding Sources. Income, bills, and cash settings come from Cash Flow.
            </p>
            </div>
          </div>
          <div className="money-summary-grid p-5">
            {snapshotValues.map((item) => (
              <div key={item.label} className="money-section-card">
                <div className="money-metric-label">{item.label}</div>
                <div
                  className={`money-metric-value ${
                    item.alert ? "text-red-200" : ""
                  }`}
                >
                  {item.value}
                </div>
                {item.detail ? (
                  <p className="mt-2 text-sm text-[#9aa7b8]">{item.detail}</p>
                ) : null}
              </div>
            ))}
          </div>
        </section>

        <section className="money-section-panel">
          <div className="money-section-header">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="money-section-title">
                  Velocity Health / Guardrail Status
                </h2>
                <p className="money-section-description">
                  A plain-language breakdown of source credit, utilization
                  guardrails, and emergency reserve protection.
                </p>
              </div>
              <span
                className={`w-fit rounded border px-3 py-1 text-xs font-semibold ${
                  !selectedHeloc
                    ? "border-yellow-300/50 bg-yellow-950/30 text-yellow-100"
                    : amountAboveSafeLimit > 0
                    ? "border-red-300/50 bg-red-950/30 text-red-100"
                    : "border-green-300/50 bg-green-950/30 text-green-100"
                }`}
              >
                {velocityHealthStatus}
              </span>
            </div>
          </div>

          <div className="grid gap-4 p-5 lg:grid-cols-[1fr_2fr]">
            <div className="money-section-card">
              <div className="money-metric-label">Guardrail Position</div>
              <div
                className={`mt-2 text-2xl font-bold ${
                  !selectedHeloc
                    ? "text-yellow-100"
                    : amountAboveSafeLimit > 0
                      ? "text-red-200"
                      : "text-green-200"
                }`}
              >
                {velocityHealthStatus}
              </div>
              <p className="mt-2 text-sm text-[#9aa7b8]">
                {!selectedHeloc
                  ? "Select or link an eligible HELOC before reviewing source guardrails."
                  : amountAboveSafeLimit > 0
                  ? `Current balance is ${formatMoney(amountAboveSafeLimit)} above the safe utilization limit.`
                  : "Current balance is within the configured utilization guardrail."}
              </p>
            </div>

            <div className="beast-surface p-4">
              <div className="grid gap-3 text-sm text-[#c7cfdb] sm:grid-cols-2 xl:grid-cols-3">
                <div>
                  <div className="text-[#7f8da3]">Credit Limit</div>
                  <div className="mt-1 font-bold">{selectedHeloc ? formatMoney(creditLimit) : "Not available"}</div>
                </div>
                <div>
                  <div className="text-[#7f8da3]">Current Balance</div>
                  <div className="mt-1 font-bold">
                    {selectedHeloc ? formatMoney(currentBalance) : "Not available"}
                  </div>
                </div>
                <div>
                  <div className="text-[#7f8da3]">
                    Available Credit = Credit Limit - Current Balance
                  </div>
                  <div className="mt-1 font-bold">
                    {selectedHeloc ? formatMoney(availableCredit) : "Not available"}
                  </div>
                </div>
                <div>
                  <div className="text-[#7f8da3]">
                    Safe Utilization Limit = Credit Limit x Max Utilization %
                  </div>
                  <div className="mt-1 font-bold">
                    {selectedHeloc ? formatMoney(velocityUtilizationLimit) : "Not available"}
                  </div>
                </div>
                <div>
                  <div className="text-[#7f8da3]">Remaining Safe Credit</div>
                  <div className="mt-1 font-bold">
                    {selectedHeloc ? formatMoney(remainingSafeCredit) : "Not available"}
                  </div>
                </div>
                <div>
                  <div className="text-[#7f8da3]">Above Safe Limit</div>
                  <div
                    className={`mt-1 font-bold ${
                      selectedHeloc && amountAboveSafeLimit > 0 ? "text-red-200" : ""
                    }`}
                  >
                    {selectedHeloc ? formatMoney(amountAboveSafeLimit) : "Not available"}
                  </div>
                </div>
                <div>
                  <div className="text-[#7f8da3]">Emergency Reserve</div>
                  <div className="mt-1 font-bold">
                    {formatMoney(emergencyReserveAmount)}
                  </div>
                </div>
                <div>
                  <div className="text-[#7f8da3]">
                    Emergency-Protected Credit
                  </div>
                  <div className="mt-1 font-bold">
                    {selectedHeloc ? formatMoney(superVelocityCapacity) : "Not available"}
                  </div>
                </div>
                <div>
                  <div className="text-[#7f8da3]">
                    Guardrail-Protected Credit
                  </div>
                  <div className="mt-1 font-bold">
                    {selectedHeloc ? formatMoney(emergencyAdjustedSafeCredit) : "Not available"}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="grid gap-4 lg:grid-cols-2">
          <div className="beast-card">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="money-section-title">Selected HELOC</h2>
              <span className="w-fit rounded border border-[#2a3242] px-3 py-1 text-xs font-semibold text-[#c7cfdb]">
                BeastMoney account data
              </span>
            </div>

            {fundingSourceLoadError ? (
              <p className="mt-4 text-sm text-amber-300" role="status">Funding accounts could not be checked. Retry before assuming a HELOC is missing.</p>
            ) : null}
            {unlinkedCreditSources.length > 0 ? (
              <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-950/20 p-4" role="status">
                <h3 className="font-bold text-amber-200">Funding accounts needing a Velocity link</h3>
                <p className="mt-2 text-sm text-slate-300">These active credit accounts are saved under Funding Sources but are not linked to an eligible BeastMoney debt. They are shown here for visibility, not used in Velocity calculations until the account records are reconciled.</p>
                <ul className="mt-3 space-y-2 text-sm">
                  {unlinkedCreditSources.map(source => (
                    <li key={source.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-700/70 p-2">
                      <span className="font-semibold text-white">{source.name} <span className="text-slate-400">({source.type.toUpperCase()})</span></span>
                      <span className="text-slate-300">{source.credit_limit != null ? `Limit: ${formatMoney(Number(source.credit_limit))}` : "Credit limit not recorded"}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-slate-300">Review the existing funding account and debt records before linking. Do not add a duplicate HELOC just to make it appear here.</p>
                <Link href="/dashboard/money/cashflow#funding-sources" className="beast-button mt-3 inline-flex">Review funding accounts</Link>
              </div>
            ) : null}

            <label className="mt-4 block text-sm text-[#c7cfdb]" htmlFor="velocity-selected-debt">Change selected HELOC</label>
            <select disabled={saving} id="velocity-selected-debt" className="beast-input mt-2" value={velocitySettings.selected_debt_id} onChange={(event) => updateVelocitySetting("selected_debt_id", event.target.value)}>
              <option value="">Select an eligible debt</option>
              {eligibleVelocityDebts.map((debt) => <option key={debt.id} value={debt.id}>{debt.name}</option>)}
            </select>

            {selectedHeloc ? (
              <dl className="mt-4 grid min-w-0 gap-3 rounded-lg border border-[#2a3242] bg-[#111827]/60 p-4 text-sm sm:grid-cols-2" data-selected-heloc-summary="true">
                <div><dt className="text-[#7f8da3]">Name</dt><dd className="break-words font-bold">{selectedHeloc.name}</dd></div>
                <div><dt className="text-[#7f8da3]">Current balance</dt><dd>{formatMoney(currentBalance)}</dd></div>
                <div><dt className="text-[#7f8da3]">Credit limit</dt><dd>{formatMoney(creditLimit)}</dd></div>
                <div><dt className="text-[#7f8da3]">Available credit</dt><dd>{formatMoney(availableCredit)}</dd></div>
                <div><dt className="text-[#7f8da3]">APR</dt><dd>{formatPercent(Number(selectedHeloc.interest_rate || 0))}</dd></div>
                <div><dt className="text-[#7f8da3]">Utilization</dt><dd>{formatPercent(creditLimit > 0 ? (currentBalance / creditLimit) * 100 : 0)}</dd></div>
                <div><dt className="text-[#7f8da3]">Minimum / recurring payment</dt><dd>{formatMoney(Number(selectedHeloc.minimum_payment || 0))}</dd></div>
                <div><dt className="text-[#7f8da3]">Due day</dt><dd>{selectedHeloc.due_date ? `Day ${selectedHeloc.due_date}` : "Not set"}</dd></div>
                <div><dt className="text-[#7f8da3]">Auto Pay / reminder</dt><dd>{selectedHeloc.auto_pay_enabled ? "Auto Pay on" : "Manual payment"} · {selectedHeloc.reminder_enabled === false ? "Reminder off" : "Reminder on"}</dd></div>
                <div><dt className="text-[#7f8da3]">Last confirmed update</dt><dd>{formatConfirmedDate(selectedHeloc.updated_at || selectedHeloc.created_at)}</dd></div>
              </dl>
            ) : (
              <div className="mt-4 rounded-lg border border-yellow-300/40 bg-yellow-950/30 p-4 text-sm text-yellow-100" role="status">
                <p className="font-bold">HELOC selection needs attention</p><p className="mt-1">{selectedSourceResolution.message}</p>
              </div>
            )}
            <p className="mt-3 text-sm text-[#9aa7b8]">The debt record supplies the balance. A linked Funding Source supplies a missing credit limit or APR. Old Velocity balance values are ignored once an eligible debt is selected.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link className="beast-button" href="/dashboard/money/debts">Edit account</Link>
              <button className="beast-button-secondary" type="button" onClick={load}>Refresh / recalculate</button>
            </div>
          </div>

          <div id="velocity-guardrails" className="beast-card scroll-mt-24">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="money-section-title">Velocity Guardrails</h2>
              <span className="w-fit rounded border border-[#2a3242] px-3 py-1 text-xs font-semibold text-[#c7cfdb]">
                Active Inputs
              </span>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="text-sm text-[#c7cfdb]">
                  Maximum Utilization
                </label>
                <input
                  disabled={saving}
                  className="beast-input mt-2"
                  inputMode="decimal"
                  max="100"
                  min="0"
                  type="number"
                  value={velocitySettings.max_utilization_percent}
                  onChange={(event) =>
                    updateVelocitySetting(
                      "max_utilization_percent",
                      event.target.value
                    )
                  }
                />
              </div>
              <div>
                <label className="text-sm text-[#c7cfdb]">Recovery Window</label>
                <input
                  disabled={saving}
                  className="beast-input mt-2"
                  inputMode="numeric"
                  min="1"
                  type="number"
                  value={velocitySettings.recovery_months}
                  onChange={(event) =>
                    updateVelocitySetting("recovery_months", event.target.value)
                  }
                />
              </div>
              <div>
                <label className="text-sm text-[#c7cfdb]">
                  Emergency Reserve
                </label>
                <input
                  disabled={saving}
                  className="beast-input mt-2"
                  inputMode="decimal"
                  min="0"
                  type="number"
                  value={velocitySettings.emergency_reserve_amount}
                  onChange={(event) =>
                    updateVelocitySetting(
                      "emergency_reserve_amount",
                      event.target.value
                    )
                  }
                  placeholder="0.00"
                />
              </div>
              <label className="flex min-h-[44px] items-center gap-3 text-sm text-[#c7cfdb]">
                <input
                  disabled={saving}
                  type="checkbox"
                  checked={velocitySettings.allow_super_velocity}
                  onChange={(event) =>
                    updateVelocitySetting(
                      "allow_super_velocity",
                      event.target.checked
                    )
                  }
                />
                Allow Super Velocity
              </label>
            </div>

            <div className="mt-5 rounded-lg border border-[#2a3242] p-4">
              <div className="grid gap-3 text-sm text-[#c7cfdb] sm:grid-cols-3">
                <div>
                  <div className="text-[#7f8da3]">Available Credit</div>
                  <div className="mt-1 font-bold">{formatMoney(availableCredit)}</div>
                </div>
                <div>
                  <div className="text-[#7f8da3]">Utilization Limit</div>
                  <div className="mt-1 font-bold">
                    {formatMoney(velocityUtilizationLimit)}
                  </div>
                </div>
                <div>
                  <div className="text-[#7f8da3]">Remaining Safe Credit</div>
                  <div
                    className={`mt-1 font-bold ${
                      remainingSafeCredit < 0 ? "text-red-200" : ""
                    }`}
                  >
                    {formatMoney(remainingSafeCredit)}
                  </div>
                </div>
              </div>
            </div>

            {velocitySettings.allow_super_velocity ? (
              <div className="mt-4 rounded-lg border border-red-300/40 bg-red-950/30 p-4 text-sm font-semibold text-red-100">
                Super Velocity increases risk by allowing use of nearly all
                available revolving credit. Proceed with caution.
              </div>
            ) : null}

            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                className="beast-button w-fit"
                disabled={saving}
                onClick={saveVelocitySettings}
              >
                Save Velocity Settings
              </button>
              {settingsStatus === "saved" ? (
                <span className="text-sm text-green-200">Settings saved.</span>
              ) : null}
              {settingsStatus === "save_error" ? (
                <span className="text-sm text-red-200">
                  Settings could not be saved to your account. Please try again.
                </span>
              ) : null}
            </div>
          </div>
        </section>

        <section className="money-section-panel">
          <div className="money-section-header">
            <div>
            <h2 className="money-section-title">Velocity Results</h2>
            <p className="mt-1 text-sm text-yellow-200">
              Deterministic recommendations using saved guardrails, cash flow,
              debt details, and the current Velocity engine.
            </p>
            </div>
          </div>
          <div className="money-summary-grid p-5">
            {recommendationValues.map((item) => (
              <div key={item.label} className="money-section-card">
                <div className="money-metric-label">{item.label}</div>
                <div
                  className={`money-metric-value ${
                    item.alert ? "text-red-200" : ""
                  }`}
                >
                  {item.value}
                </div>
                {item.detail ? (
                  <p className="mt-2 text-sm text-[#9aa7b8]">{item.detail}</p>
                ) : null}
              </div>
            ))}
            {velocitySettings.allow_super_velocity ? (
              <div className="beast-card border-red-300/40 bg-red-950/20">
                <div className="text-sm text-red-100">
                  Super Velocity Capacity
                </div>
                <div className="mt-2 break-words text-2xl font-bold text-red-100">
                  {formatMoney(superVelocityCapacity)}
                </div>
                <p className="mt-2 text-xs text-red-100/80">
                  Experimental capacity based on available credit after
                  emergency reserve. This is not used for the recommended chunk.
                </p>
              </div>
            ) : null}
            {recommendedChunk > 0 && recommendedVelocityTarget ? (
              <div className="beast-card">
                <div className="text-sm text-[#c7cfdb]">
                  Recommended Velocity Target
                </div>
                <div className="mt-2 break-words text-2xl font-bold">
                  {recommendedVelocityTarget.name || "Unnamed Debt"}
                </div>
                <div className="mt-4 grid gap-2 text-sm text-[#c7cfdb]">
                  <div>
                    APR: {formatPercent(recommendedVelocityTarget.apr)}
                  </div>
                  <div>
                    Balance: {formatMoney(recommendedVelocityTarget.balance)}
                  </div>
                  <div>
                    Minimum Payment:{" "}
                    {formatMoney(
                      Number(recommendedVelocityTarget.minimum_payment || 0)
                    )}
                  </div>
                  <div>
                    Monthly Interest Cost: ~
                    {formatMoney(recommendedVelocityTarget.monthlyInterestCost)}
                  </div>
                  <div>
                    Opportunity Score:{" "}
                    {recommendedVelocityTarget.opportunityScore}
                  </div>
                </div>
                <p className="mt-3 text-sm text-[#9aa7b8]">
                  Reason: {velocityTargetReason}
                </p>
              </div>
            ) : (
              <div className="beast-card border-yellow-300/40 bg-yellow-950/20">
                <div className="text-sm text-yellow-100">
                  Recommended Velocity Target
                </div>
                <div className="mt-2 break-words text-2xl font-bold text-yellow-100">
                  Velocity Action Not Recommended
                </div>
                <p className="mt-3 text-sm text-yellow-100/80">
                  Reason: {velocityTargetReason}
                </p>
              </div>
            )}
            <div className="beast-card">
              <div className="text-sm text-[#c7cfdb]">Recovery Timeline</div>
              <div
                className={`mt-2 break-words text-2xl font-bold ${
                  recoveryTimeline?.status === "Exceeds Guardrails"
                    ? "text-red-200"
                    : recoveryTimeline?.status === "Not Available"
                      ? "text-yellow-100"
                      : "text-green-200"
                }`}
              >
                {formatRecoveryMonths(recoveryTimeline?.months_required ?? null)}
              </div>
              <div className="mt-4 grid gap-2 text-sm text-[#c7cfdb]">
                <div>Recommended Chunk: {formatMoney(recommendedChunk)}</div>
                <div>
                  Monthly Recovery Capacity:{" "}
                  {formatMoney(recoveryTimeline?.monthly_recovery_capacity ?? 0)}
                </div>
                <div>
                  Recovery Goal:{" "}
                  {formatRecoveryMonths(recoveryTimeline?.recovery_months ?? 0)}
                </div>
                <div>
                  Recovery Complete:{" "}
                  {recoveryTimeline?.completion_date || "Not Available"}
                </div>
                <div>Status: {recoveryTimeline?.status || "Not Available"}</div>
              </div>
              <p className="mt-3 text-sm text-[#9aa7b8]">
                The recovery timeline estimates how long it will take to restore
                the Velocity Source balance using current recovery capacity
                assumptions.
              </p>
            </div>
            <div className="beast-card">
              <div className="text-sm text-[#c7cfdb]">Interest Savings</div>
              <div className="mt-2 break-words text-2xl font-bold">
                {formatMoney(interestSavings?.net_interest_saved || 0)}
              </div>
              <div className="mt-4 grid gap-2 text-sm text-[#c7cfdb]">
                <div>
                  Gross Debt Interest Saved:{" "}
                  {formatMoney(interestSavings?.gross_interest_saved || 0)}
                </div>
                <div>
                  Velocity Source Cost:{" "}
                  {formatMoney(
                    interestSavings?.velocity_source_interest_cost || 0
                  )}
                </div>
                <div>
                  Minimum-Only Interest:{" "}
                  {formatMoney(interestSavings?.baseline_total_interest || 0)}
                </div>
                <div>
                  Velocity Interest:{" "}
                  {formatMoney(interestSavings?.velocity_total_interest || 0)}
                </div>
                <div>
                  Months Compared: {interestSavings?.months_compared || 0}
                </div>
              </div>
              <p className="mt-3 text-sm text-[#9aa7b8]">
                Net savings compare minimum-only debt payoff against the
                Velocity strategy after estimated source interest cost.
              </p>
            </div>
            <div className="beast-card xl:col-span-2">
              <div className="text-sm text-[#c7cfdb]">Chunk Calendar</div>
              <div className="mt-4 grid gap-3">
                {velocityBankingResult.chunkCalendar.map((item) => (
                  <div
                    key={`${item.type}-${item.month}-${item.label}`}
                    className="rounded-lg border border-[#2a3242] bg-[#0f1419] p-3"
                  >
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="text-sm font-semibold text-white">
                          {item.label}
                        </div>
                        <div className="text-xs text-[#7f8da3]">
                          {item.dateLabel}
                        </div>
                      </div>
                      <div className="text-sm font-bold text-green-200">
                        {formatMoney(item.amount)}
                      </div>
                    </div>
                    <p className="mt-2 text-xs text-[#9aa7b8]">{item.detail}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="beast-card xl:col-span-3">
              <div className="text-sm text-[#c7cfdb]">Velocity Payment Schedule</div>
              <div className="beast-table-wrap mt-4" tabIndex={0} role="region" aria-label="Velocity banking schedule table">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="text-xs uppercase text-[#7f8da3]">
                    <tr>
                      <th className="py-2 pr-4">Month</th>
                      <th className="py-2 pr-4">Target</th>
                      <th className="py-2 pr-4">Payment</th>
                      <th className="py-2 pr-4">Source Recovery</th>
                      <th className="py-2 pr-4">Remaining Debt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2a3242]">
                    {velocityBankingResult.paymentSchedule.slice(0, 6).map((row) => (
                      <tr key={`${row.month}-${row.target}`}>
                        <td className="py-3 pr-4">Month {row.month}</td>
                        <td className="py-3 pr-4">{row.target}</td>
                        <td className="py-3 pr-4">{formatMoney(row.total_payment)}</td>
                        <td className="py-3 pr-4">
                          {formatMoney(row.velocity_source_payment || 0)}
                        </td>
                        <td className="py-3 pr-4">
                          {formatMoney(row.remaining_debt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-[#9aa7b8]">
                Showing the first six projected months from the unified strategy schedule.
              </p>
            </div>
            <div className="beast-card sm:col-span-2 xl:col-span-3">
              <div className="flex flex-col gap-1 border-b border-[#2a3242] pb-4">
                <div className="text-sm text-[#38bdf8]">Read-only</div>
                <h3 className="money-section-title">Beast Advisor</h3>
              </div>
              <div className="mt-5 grid gap-5 lg:grid-cols-2">
                {advisorSectionOrder.map((sectionId) => {
                  const section = velocityAdvisorResult.sections[sectionId];

                  return (
                    <div
                      key={section.id}
                      className="rounded-lg border border-[#2a3242] p-4"
                    >
                      <div className="text-sm font-semibold text-[#e5e7eb]">
                        {section.title}
                      </div>
                      <p className="mt-2 text-sm text-[#c7cfdb]">
                        {section.summary}
                      </p>
                      {section.facts.length > 0 ? (
                        <div className="mt-3 grid gap-2 text-sm text-[#c7cfdb] sm:grid-cols-2">
                          {section.facts.map((fact) => (
                            <div key={`${section.id}-${fact.label}`}>
                              <div className="text-[#9aa7b8]">
                                {fact.label}
                              </div>
                              <div className="mt-1 font-semibold text-[#e5e7eb]">
                                {fact.value}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}
                      {section.items.length > 0 ? (
                        <ul className="mt-3 space-y-2 text-sm text-[#9aa7b8]">
                          {section.items.map((item, index) => {
                            const separatorIndex = item.indexOf(": ");
                            const label =
                              separatorIndex > 0
                                ? item.slice(0, separatorIndex)
                                : null;
                            const value =
                              separatorIndex > 0
                                ? item.slice(separatorIndex + 2)
                                : item;

                            return (
                              <li key={`${section.id}-${index}`}>
                                {label ? (
                                  <>
                                    <span className="font-semibold text-[#e5e7eb]">
                                      {label}:
                                    </span>{" "}
                                    <span>{value}</span>
                                  </>
                                ) : (
                                  item
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section className="beast-card">
          <h2 className="money-section-title">Full Velocity Roadmap</h2>
          <div className="mt-4 grid gap-3 md:grid-cols-4">
            {velocityRoadmap.map((phase) => (
              <div
                key={phase.phase}
                className="rounded-lg border border-[#2a3242] p-4"
              >
                <div className="text-sm font-semibold text-[#38bdf8]">
                  {phase.phase}
                </div>
                <ul className="mt-3 space-y-2 text-sm text-[#c7cfdb]">
                  {phase.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>
    </BeastMoneyShell>
  );
}
