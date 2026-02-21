"use client";

import { useState, useCallback, useRef } from "react";
import type { ParsedVariant, RiskLevel } from "@/components/VariantExplorer";

// ─── Enriched variant type ────────────────────────────────────────────────────
export type FrequencyData = {
  gnomad?: number;
  afr?: number;
  amr?: number;
  eas?: number;
  eur?: number;
  sas?: number;
};

export type ClinVarData = {
  significance: string;
  condition: string;
  reviewStatus: string;
};

export type EnrichedData = {
  geneSymbol?: string;
  geneName?: string;
  consequence?: string;
  vartype?: string;
  clinvar?: ClinVarData;
  frequency?: FrequencyData;
  dbsnpBuild?: number;
};

export type EnrichmentState = {
  enriched: Map<string, EnrichedData>;
  batchProgress: number;   // 0–1
  batchTotal: number;
  batchDone: number;
  batchClinvarCount: number;
  isBatching: boolean;
};

// ─── API helpers ─────────────────────────────────────────────────────────────
const BASE = "https://myvariant.info/v1";
const FIELDS = "dbsnp.rsid,dbsnp.gene,dbsnp.alleles,dbsnp.vartype,dbsnp.dbsnp_build,clinvar.rcv,clinvar.rsid";
const BATCH_SIZE = 250; // MyVariant.info supports up to 1000 per POST

function toRsid(value: unknown): string {
  if (typeof value === "string") {
    if (value.startsWith("rs")) return value;
    if (/^\d+$/.test(value)) return `rs${value}`;
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value)) return `rs${Math.trunc(value)}`;
  return "";
}

function getFirst<T>(value: T | T[] | undefined | null): T | undefined {
  if (Array.isArray(value)) return value[0];
  return value ?? undefined;
}

function parseHit(hit: Record<string, unknown>): EnrichedData {
  const dbsnp = (hit.dbsnp ?? {}) as Record<string, unknown>;
  const clinvar = (hit.clinvar ?? {}) as Record<string, unknown>;
  const gene = (getFirst(dbsnp.gene as Record<string, unknown> | Array<Record<string, unknown>>) ?? {}) as Record<string, unknown>;
  const alleles = (dbsnp.alleles as Array<Record<string, unknown>>) ?? [];

  // Population frequencies: find the allele with the highest global gnomAD freq
  let bestFreq: FrequencyData | undefined;
  for (const a of alleles) {
    const freq = (a.freq ?? {}) as Record<string, number>;
    if (freq.gnomad != null) {
      bestFreq = {
        gnomad: freq.gnomad,
        afr: freq["gnomad_afr"] ?? freq.afr,
        amr: freq["gnomad_amr"] ?? freq.amr,
        eas: freq["gnomad_eas"] ?? freq.eas,
        eur: freq["gnomad_nfe"] ?? freq.eur,
        sas: freq["gnomad_sas"] ?? freq.sas,
      };
      break;
    }
  }

  // ClinVar — rcv can be array or single object
  let clinvarOut: ClinVarData | undefined;
  const rcvRaw = getFirst(clinvar.rcv as Record<string, unknown> | Array<Record<string, unknown>>);
  const rcvList: Array<Record<string, unknown>> = Array.isArray(rcvRaw)
    ? rcvRaw
    : rcvRaw ? [rcvRaw as Record<string, unknown>] : [];
  if (rcvList.length > 0) {
    const rcv = rcvList[0];
    const sig = ((rcv.clinical_significance as string) ?? "").trim();
    const cond = ((rcv.conditions as Record<string, unknown>)?.name as string) ?? "";
    const status = ((rcv.review_status as string) ?? "").trim();
    if (sig) {
      clinvarOut = { significance: sig, condition: cond, reviewStatus: status };
    }
  }

  // Consequence: first SO name from gene.so or gene.rnas[0].so
  let consequence: string | undefined;
  const soArr = (gene.so as Array<Record<string, unknown>>) ?? [];
  if (soArr.length > 0) consequence = soArr[0].name as string;
  if (!consequence) {
    const rnas = (gene.rnas as Array<Record<string, unknown>>) ?? [];
    const rnaSo = (rnas[0]?.so as Array<Record<string, unknown>>) ?? [];
    if (rnaSo.length > 0) consequence = rnaSo[0].name as string;
  }

  return {
    geneSymbol: (gene.symbol as string) || undefined,
    geneName: (gene.name as string) || undefined,
    consequence: consequence?.replace(/_/g, " "),
    vartype: dbsnp.vartype as string,
    dbsnpBuild: dbsnp.dbsnp_build as number,
    frequency: bestFreq,
    clinvar: clinvarOut,
  };
}

function clinvarToRisk(significance: string): RiskLevel | null {
  const s = significance.toLowerCase();
  if (s.includes("pathogenic") && !s.includes("likely") && !s.includes("benign")) return "high";
  if (s.includes("likely pathogenic")) return "moderate";
  if (s.includes("benign") || s.includes("likely benign")) return "low";
  return null;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────
export function useVariantEnrichment() {
  const [state, setState] = useState<EnrichmentState>({
    enriched: new Map(),
    batchProgress: 0,
    batchTotal: 0,
    batchDone: 0,
    batchClinvarCount: 0,
    isBatching: false,
  });

  const cacheRef = useRef<Map<string, EnrichedData>>(new Map());

  // On-demand single variant fetch
  const fetchOne = useCallback(async (rsid: string): Promise<EnrichedData | null> => {
    if (cacheRef.current.has(rsid)) return cacheRef.current.get(rsid)!;
    try {
      const res = await fetch(`${BASE}/query?q=${encodeURIComponent(rsid)}&fields=${FIELDS}&size=1`);
      if (!res.ok) return null;
      const json = await res.json() as { hits: Array<Record<string, unknown>> };
      const hit = json.hits?.[0];
      if (!hit) return null;
      const data = parseHit(hit);
      cacheRef.current.set(rsid, data);
      setState(prev => ({ ...prev, enriched: new Map(cacheRef.current) }));
      return data;
    } catch {
      return null;
    }
  }, []);

  // Batch enrich top variants after upload, updating variants' riskLevels
  const batchEnrich = useCallback(async (
    variants: ParsedVariant[],
    onRiskUpdates: (updates: Array<{ rsid: string; risk: RiskLevel }>) => void,
  ) => {
    // Prioritise: high-risk first, then moderate, then others up to 1000 total
    const prioritised = [
      ...variants.filter(v => v.riskLevel === "high"),
      ...variants.filter(v => v.riskLevel === "moderate"),
      ...variants.filter(v => v.riskLevel === "low"),
    ].slice(0, 1000);

    const total = prioritised.length;
    if (total === 0) return;

    setState(prev => ({ ...prev, isBatching: true, batchTotal: total, batchDone: 0, batchProgress: 0, batchClinvarCount: 0 }));
    let clinvarFound = 0;

    for (let offset = 0; offset < total; offset += BATCH_SIZE) {
      const chunk = prioritised.slice(offset, offset + BATCH_SIZE);
      const rsids = chunk.map(v => v.rsid);
      try {
        const body = new URLSearchParams({
          q: rsids.join(","),
          scopes: "dbsnp.rsid",
          fields: FIELDS,
          size: String(chunk.length),
        });
        const res = await fetch(`${BASE}/query`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
          body,
        });
        if (res.ok) {
          const payload = await res.json() as Array<Record<string, unknown>> | { hits?: Array<Record<string, unknown>> };
          const hits = Array.isArray(payload) ? payload : (payload.hits ?? []);
          const updates: Array<{ rsid: string; risk: RiskLevel }> = [];
          for (const hit of hits) {
            const rsid = toRsid(hit.query ?? hit["dbsnp.rsid"] ?? (hit.dbsnp as Record<string, unknown> | undefined)?.rsid);
            if (!rsid) continue;
            const data = parseHit(hit);
            cacheRef.current.set(rsid, data);
            // Update real risk from ClinVar if available
            if (data.clinvar?.significance) {
              clinvarFound++;
              const newRisk = clinvarToRisk(data.clinvar.significance);
              if (newRisk) updates.push({ rsid, risk: newRisk });
            }
          }
          if (updates.length > 0) onRiskUpdates(updates);
        }
      } catch { /* ignore chunk errors */ }

      const done = Math.min(offset + BATCH_SIZE, total);
      setState(prev => ({
        ...prev,
        enriched: new Map(cacheRef.current),
        batchDone: done,
        batchProgress: done / total,
        batchClinvarCount: clinvarFound,
      }));
      // Small delay between chunks to be a polite API citizen
      if (offset + BATCH_SIZE < total) await new Promise(r => setTimeout(r, 300));
    }

    setState(prev => ({ ...prev, isBatching: false, batchProgress: 1 }));
  }, []);

  const clearEnrichment = useCallback(() => {
    cacheRef.current = new Map();
    setState({ enriched: new Map(), batchProgress: 0, batchTotal: 0, batchDone: 0, batchClinvarCount: 0, isBatching: false });
  }, []);

  return { ...state, fetchOne, batchEnrich, clearEnrichment };
}
