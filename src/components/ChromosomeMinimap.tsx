"use client";

import { useMemo } from "react";
import type { ParsedVariant } from "./VariantExplorer";

const CHR_ORDER = ["1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","X","Y"];
const CHR_LENGTHS: Record<string, number> = {
  "1":249,"2":243,"3":198,"4":191,"5":181,"6":171,"7":159,"8":146,"9":141,
  "10":136,"11":136,"12":134,"13":115,"14":107,"15":102,"16":90,"17":84,
  "18":81,"19":59,"20":64,"21":47,"22":51,"X":155,"Y":57,
};
const TOTAL = Object.values(CHR_LENGTHS).reduce((a,b)=>a+b,0);

const RISK_MAP: Record<string, string> = {
  high: "var(--risk-high)", moderate: "var(--risk-moderate)", low: "var(--risk-low)",
};

type ChrInfo = { count: number; maxRisk: "high" | "moderate" | "low" | "none" };

export default function ChromosomeMinimap({
  variants, selectedChromosome, onSelectChromosome,
}: {
  variants: ParsedVariant[];
  selectedChromosome: string | null;
  onSelectChromosome: (chr: string | null) => void;
}) {
  const chrData = useMemo(() => {
    const m = new Map<string, ChrInfo>();
    CHR_ORDER.forEach(c => m.set(c, { count: 0, maxRisk: "none" }));
    variants.forEach(v => {
      const d = m.get(v.chromosome);
      if (!d) return;
      d.count++;
      if (v.riskLevel === "high") d.maxRisk = "high";
      else if (v.riskLevel === "moderate" && d.maxRisk !== "high") d.maxRisk = "moderate";
      else if (d.maxRisk === "none") d.maxRisk = "low";
    });
    return m;
  }, [variants]);

  const maxCount = useMemo(() => {
    let m = 1;
    chrData.forEach(d => { if (d.count > m) m = d.count; });
    return m;
  }, [chrData]);

  return (
    <div className="chr-minimap-section">
      <div className="chr-minimap-label">Genome Map // Click to filter</div>
      <div className="chr-minimap-track">
        {CHR_ORDER.map(chr => {
          const data = chrData.get(chr)!;
          const widthPct = (CHR_LENGTHS[chr] / TOTAL) * 100;
          const fillH = data.count > 0 ? Math.max(20, (data.count / maxCount) * 100) : 0;
          const bColor = RISK_MAP[data.maxRisk] ?? "rgba(93,224,255,0.15)";
          const isSelected = selectedChromosome === chr;
          return (
            <div
              key={chr}
              className={`chr-bar${isSelected ? " chr-selected" : ""}`}
              style={{
                flexBasis: `${widthPct}%`,
                background: data.count > 0
                  ? `rgba(8,20,36,0.9)`
                  : `rgba(4,10,20,0.6)`,
                borderColor: isSelected ? "var(--accent)" : data.count > 0 ? "rgba(93,224,255,0.15)" : "transparent",
              }}
              title={`Chr ${chr} — ${data.count} variants`}
              onClick={() => onSelectChromosome(isSelected ? null : chr)}
            >
              <div className="chr-bar-label">{chr}</div>
              {data.count > 0 && (
                <div
                  className="chr-bar-fill"
                  style={{ height: `${fillH}%`, background: bColor, opacity: 0.6 }}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
