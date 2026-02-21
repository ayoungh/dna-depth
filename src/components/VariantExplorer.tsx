"use client";

import { useEffect, useMemo, useState } from "react";
import type { EnrichedData } from "@/hooks/useVariantEnrichment";

export type RiskLevel = "high" | "moderate" | "low";

export type ParsedVariant = {
  rsid: string;
  chromosome: string;
  position: number;
  genotype: string;
  riskLevel: RiskLevel;
};

type RiskFilter = "all" | "high" | "moderate" | "low";

const CHR_ORDER = ["1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","X","Y"];

function getRiskPriority(r: RiskLevel): number { return r === "high" ? 2 : r === "moderate" ? 1 : 0; }

const INTEL_NOTES: Record<RiskLevel, string> = {
  high:     "Elevated genomic signal detected. This variant shows a statistically significant association with an increased phenotypic risk. Review with clinical oversight.",
  moderate: "Moderate signal confidence. Population-level data suggests a partial association. Risk modifier in context of haplotype.",
  low:      "Nominal risk classification. Variant is benign or of uncertain significance at population-level thresholds.",
};

export default function VariantExplorer({
  variants,
  selectedVariant,
  onSelectVariant,
  selectedChromosome,
  onSelectChromosome,
  enrichedByRsid,
  fetchVariantEnrichment,
}: {
  variants: ParsedVariant[];
  selectedVariant: ParsedVariant | null;
  onSelectVariant: (v: ParsedVariant | null) => void;
  selectedChromosome: string | null;
  onSelectChromosome: (chr: string | null) => void;
  enrichedByRsid: Map<string, EnrichedData>;
  fetchVariantEnrichment: (rsid: string) => Promise<EnrichedData | null>;
}) {
  const [riskFilter, setRiskFilter] = useState<RiskFilter>("all");
  const [isDrawerLoading, setIsDrawerLoading] = useState(false);
  const [drawerData, setDrawerData] = useState<EnrichedData | null>(null);

  const chrCounts = useMemo(() => {
    const m = new Map<string, { count: number; maxRisk: RiskLevel }>();
    variants.forEach(v => {
      const cur = m.get(v.chromosome);
      if (!cur) { m.set(v.chromosome, { count: 1, maxRisk: v.riskLevel }); }
      else {
        cur.count++;
        if (getRiskPriority(v.riskLevel) > getRiskPriority(cur.maxRisk)) cur.maxRisk = v.riskLevel;
      }
    });
    return m;
  }, [variants]);

  const filtered = useMemo(() => {
    return variants.filter(v =>
      (riskFilter === "all" || v.riskLevel === riskFilter) &&
      (selectedChromosome === null || v.chromosome === selectedChromosome)
    );
  }, [variants, riskFilter, selectedChromosome]);

  const highCount     = useMemo(() => variants.filter(v => v.riskLevel === "high").length, [variants]);
  const moderateCount = useMemo(() => variants.filter(v => v.riskLevel === "moderate").length, [variants]);
  const lowCount      = useMemo(() => variants.filter(v => v.riskLevel === "low").length, [variants]);

  const drawerOpen = selectedVariant !== null;
  const drawerRiskLabel = drawerData?.clinvar?.significance || `${selectedVariant?.riskLevel.toUpperCase()} RISK`;
  const drawerCondition = drawerData?.clinvar?.condition?.trim() || "—";
  const drawerStatus = drawerData?.clinvar?.reviewStatus?.trim() || "Not available";
  const dbsnpLink = selectedVariant ? `https://www.ncbi.nlm.nih.gov/snp/${selectedVariant.rsid}` : "";
  const clinvarLink = selectedVariant ? `https://www.ncbi.nlm.nih.gov/clinvar/?term=${encodeURIComponent(selectedVariant.rsid)}` : "";
  const hasFrequency =
    drawerData?.frequency?.gnomad != null ||
    drawerData?.frequency?.afr != null ||
    drawerData?.frequency?.amr != null ||
    drawerData?.frequency?.eas != null ||
    drawerData?.frequency?.eur != null ||
    drawerData?.frequency?.sas != null;

  useEffect(() => {
    let cancelled = false;

    async function loadDrawerEnrichment(rsid: string) {
      const cached = enrichedByRsid.get(rsid);
      if (cached) {
        setDrawerData(cached);
        setIsDrawerLoading(false);
        return;
      }

      setIsDrawerLoading(true);
      setDrawerData(null);
      const data = await fetchVariantEnrichment(rsid);
      if (cancelled) return;
      setDrawerData(data);
      setIsDrawerLoading(false);
    }

    if (!selectedVariant) {
      setIsDrawerLoading(false);
      setDrawerData(null);
      return () => { cancelled = true; };
    }

    void loadDrawerEnrichment(selectedVariant.rsid);
    return () => { cancelled = true; };
  }, [selectedVariant, fetchVariantEnrichment, enrichedByRsid]);

  function renderFrequencyRow(label: string, value?: number) {
    if (value == null) return null;
    const pct = Math.max(0, Math.min(100, value * 100));
    return (
      <div className="freq-row" key={label}>
        <span>{label}</span>
        <div className="freq-meter">
          <div className="freq-meter-fill" style={{ width: `${pct}%` }} />
        </div>
        <span className="freq-value">{pct.toFixed(1)}%</span>
      </div>
    );
  }

  return (
    <div className="explorer-section panel panel-accent">
      {/* ── Chromosome Sidebar ── */}
      <aside className="chr-sidebar">
        <div className="chr-sidebar-title">Chromosomes</div>
        <div
          className={`chr-sidebar-item${selectedChromosome === null ? " chr-item-selected" : ""}`}
          onClick={() => onSelectChromosome(null)}
        >
          <span>All</span>
          <span className="chr-count-badge">{variants.length}</span>
        </div>
        {CHR_ORDER.map(chr => {
          const data = chrCounts.get(chr);
          if (!data) return null;
          return (
            <div
              key={chr}
              className={`chr-sidebar-item${selectedChromosome === chr ? " chr-item-selected" : ""}`}
              onClick={() => onSelectChromosome(selectedChromosome === chr ? null : chr)}
            >
              <span>Chr {chr}</span>
              <span className={`chr-count-badge`} style={{
                background: data.maxRisk === "high" ? "rgba(255,61,82,0.15)" : data.maxRisk === "moderate" ? "rgba(255,170,51,0.15)" : undefined
              }}>
                {data.count}
              </span>
            </div>
          );
        })}
      </aside>

      {/* ── Main Panel ── */}
      <div className="variant-main-panel">
        <div className="filter-strip">
          {(["all", "high", "moderate", "low"] as RiskFilter[]).map(f => (
            <button
              key={f}
              className={`filter-chip chip-${f}${riskFilter === f ? " chip-active" : ""}`}
              onClick={() => setRiskFilter(f)}
            >
              {f === "all" ? `All` : f === "high" ? `High (${highCount})` : f === "moderate" ? `Moderate (${moderateCount})` : `Low (${lowCount})`}
            </button>
          ))}
          <span className="filter-count">{filtered.length.toLocaleString()} records</span>
        </div>

        <div className="variant-table-wrap">
          {filtered.length === 0 ? (
            <div className="table-empty">No variants match current filters</div>
          ) : (
            <table className="variant-table">
              <thead>
                <tr>
                  <th>rsID</th><th>Chr</th><th>Position</th><th>Genotype</th><th>Risk</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, 500).map((v, i) => (
                  <tr
                    key={`${v.rsid}-${i}`}
                    className={selectedVariant?.rsid === v.rsid ? "row-selected" : ""}
                    onClick={() => onSelectVariant(selectedVariant?.rsid === v.rsid ? null : v)}
                  >
                    <td className="td-rsid">{v.rsid}</td>
                    <td className="td-chr">{v.chromosome}</td>
                    <td className="td-pos">{v.position.toLocaleString()}</td>
                    <td className="td-genotype">{v.genotype}</td>
                    <td>
                      <span className={`risk-pill risk-pill-${v.riskLevel}`}>{v.riskLevel}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {filtered.length > 500 && (
            <div className="table-empty" style={{ padding: "0.75rem" }}>
              Showing 500 of {filtered.length.toLocaleString()} — apply filters to narrow results
            </div>
          )}
        </div>
      </div>

      {/* ── Detail Drawer ── */}
      <aside className={`detail-drawer${drawerOpen ? " drawer-open" : ""}`}>
        {selectedVariant && (
          <>
            <div className="drawer-header">
              <div>
                <div className="drawer-rsid">{selectedVariant.rsid}</div>
                <div className="drawer-subtitle">Chr {selectedVariant.chromosome} · {selectedVariant.position.toLocaleString()} bp</div>
              </div>
              <button className="drawer-close" onClick={() => onSelectVariant(null)}>✕</button>
            </div>
            <div className="drawer-body">
              {isDrawerLoading && (
                <div className="drawer-skeleton">
                  <div className="skeleton-line w-70" />
                  <div className="skeleton-line w-50" />
                  <div className="skeleton-line w-90" />
                  <div className="skeleton-line w-75" />
                </div>
              )}

              {!isDrawerLoading && (
                <>
                  <div>
                    <div className="drawer-field-label">Gene</div>
                    <div className="drawer-field-value">
                      {drawerData?.geneSymbol || "—"}
                      {drawerData?.geneName ? <span className="drawer-secondary-text"> · {drawerData.geneName}</span> : null}
                    </div>
                  </div>

                  <div>
                    <div className="drawer-field-label">Function</div>
                    <div className="drawer-field-value">{drawerData?.consequence || "Not available"}</div>
                  </div>

                  <div>
                    <div className="drawer-field-label">Risk</div>
                    <div className={`drawer-risk-banner drawer-risk-${selectedVariant.riskLevel}`}>
                      {drawerRiskLabel}
                    </div>
                  </div>

                  <div>
                    <div className="drawer-field-label">Condition</div>
                    <div className="drawer-field-value">{drawerCondition}</div>
                  </div>

                  <div>
                    <div className="drawer-field-label">Status</div>
                    <div className="drawer-field-value">{drawerStatus}</div>
                  </div>

                  <div>
                    <div className="drawer-field-label">Allele Frequency</div>
                    {hasFrequency ? (
                      <div className="frequency-grid">
                        {renderFrequencyRow("gnomAD", drawerData?.frequency?.gnomad)}
                        {renderFrequencyRow("African", drawerData?.frequency?.afr)}
                        {renderFrequencyRow("Latino", drawerData?.frequency?.amr)}
                        {renderFrequencyRow("East Asian", drawerData?.frequency?.eas)}
                        {renderFrequencyRow("European", drawerData?.frequency?.eur)}
                        {renderFrequencyRow("South Asian", drawerData?.frequency?.sas)}
                      </div>
                    ) : (
                      <div className="drawer-secondary-text">Not available</div>
                    )}
                  </div>

                  <div>
                    <div className="drawer-field-label">Genotype</div>
                    <div className="drawer-field-value">{selectedVariant.genotype}</div>
                  </div>

                  <div>
                    <div className="drawer-field-label">Intelligence Brief</div>
                    <div className="drawer-intel-note">{INTEL_NOTES[selectedVariant.riskLevel]}</div>
                  </div>

                  <div>
                    <div className="drawer-field-label">Links</div>
                    <div className="drawer-links">
                      <a href={dbsnpLink} target="_blank" rel="noreferrer">dbSNP</a>
                      <a href={clinvarLink} target="_blank" rel="noreferrer">ClinVar</a>
                    </div>
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
