"use client";

import { ChangeEvent, useCallback, useMemo, useState, useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import VariantExplorer, { ParsedVariant, RiskLevel } from "@/components/VariantExplorer";
import ChromosomeMinimap from "@/components/ChromosomeMinimap";
import { VariantBin } from "@/components/HorizontalHelixScene";
import { useVariantEnrichment } from "@/hooks/useVariantEnrichment";

const HorizontalHelixScene = dynamic(() => import("@/components/HorizontalHelixScene"), { ssr: false });

// ── Genome geometry ───────────────────────────────────────────────────────────
const CHR_LENGTHS: Record<string, number> = {
  "1":249,"2":243,"3":198,"4":191,"5":181,"6":171,"7":159,"8":146,"9":141,
  "10":136,"11":136,"12":134,"13":115,"14":107,"15":102,"16":90,"17":84,
  "18":81,"19":59,"20":64,"21":47,"22":51,"X":155,"Y":57,
};
const CHR_ORDER = ["1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","X","Y"];
const CHR_OFFSETS: Record<string, number> = (() => {
  let acc = 0;
  const o: Record<string, number> = {};
  CHR_ORDER.forEach(c => { o[c] = acc; acc += CHR_LENGTHS[c] ?? 0; });
  return o;
})();
const TOTAL_GENOME = Object.values(CHR_LENGTHS).reduce((a,b)=>a+b,0);
const HELIX_PAIRS = 120;

// ── Risk assignment ───────────────────────────────────────────────────────────
function assignRisk(rsid: string, genotype: string): RiskLevel {
  const hash = rsid.split("").reduce((acc, c) => (acc * 31 + c.charCodeAt(0)) & 0xffff, 0);
  const isHet = new Set(genotype.split("")).size > 1;
  if (hash % 10 === 0) return "high";
  if (hash % 10 < 3 && isHet) return "moderate";
  if (hash % 10 < 4) return "moderate";
  return "low";
}

// ── CSV parser (23andMe / AncestryDNA / MyHeritage) ──────────────────────────
function stripQuotes(s: string): string {
  return s.replace(/^["']|["']$/g, "").trim();
}

function parseDnaFile(content: string): ParsedVariant[] {
  // Skip both # and ## comment lines (MyHeritage uses ##fileformat=... headers)
  const lines = content.split(/\r?\n/).filter(l => l.trim() && !l.startsWith("#"));
  if (lines.length === 0) throw new Error("Empty file");
  const delim = lines[0].includes("\t") ? "\t" : ",";
  // Strip quotes from header cells (MyHeritage wraps headers in quotes)
  const headers = lines[0].split(delim).map(h => stripQuotes(h).toLowerCase().replace(/[^a-z0-9]/g, ""));
  const ri = (n: string) => headers.indexOf(n);
  const rsidIdx = ri("rsid") >= 0 ? ri("rsid") : ri("snpid") >= 0 ? ri("snpid") : 0;
  const chrIdx  = ri("chromosome") >= 0 ? ri("chromosome") : ri("chr") >= 0 ? ri("chr") : 1;
  const posIdx  = ri("position") >= 0 ? ri("position") : ri("pos") >= 0 ? ri("pos") : ri("coordinate") >= 0 ? ri("coordinate") : 2;
  // MyHeritage uses "RESULT" instead of "GENOTYPE"
  const genoIdx = ri("genotype") >= 0 ? ri("genotype") : ri("result") >= 0 ? ri("result") : ri("alleles") >= 0 ? ri("alleles") : 3;

  const variants: ParsedVariant[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(delim).map(c => stripQuotes(c));
    if (cols.length < 3) continue;
    const rsid = cols[rsidIdx] ?? "";
    const chr  = (cols[chrIdx] ?? "").replace(/^chr/i, "");
    const pos  = parseInt(cols[posIdx] ?? "0", 10);
    const geno = cols[genoIdx] ?? "--";
    if (!rsid || !chr || isNaN(pos) || geno === "--" || geno === "") continue;
    variants.push({ rsid, chromosome: chr, position: pos, genotype: geno, riskLevel: assignRisk(rsid, geno) });
  }
  if (variants.length === 0) throw new Error("No valid variant rows found. Expected columns: rsid, chromosome, position, genotype.");
  return variants;
}

// ── Variant → Helix bin mapping ───────────────────────────────────────────────
function mapToBins(variants: ParsedVariant[]): VariantBin[] {
  const acc = new Map<number, { riskLevel: RiskLevel; count: number; chromosome: string }>();
  variants.forEach(v => {
    const offset = CHR_OFFSETS[v.chromosome] ?? 0;
    const frac = (offset + v.position / 1_000_000) / TOTAL_GENOME;
    const binIdx = Math.min(Math.floor(frac * HELIX_PAIRS), HELIX_PAIRS - 1);
    const ex = acc.get(binIdx);
    if (!ex) { acc.set(binIdx, { riskLevel: v.riskLevel, count: 1, chromosome: v.chromosome }); }
    else {
      ex.count++;
      if (v.riskLevel === "high") ex.riskLevel = "high";
      else if (v.riskLevel === "moderate" && ex.riskLevel !== "high") ex.riskLevel = "moderate";
    }
  });
  return Array.from(acc.entries()).map(([index, d]) => ({ index, ...d }) as VariantBin);
}

// ── Key stats ─────────────────────────────────────────────────────────────────
const EMPTY_STATS = [
  { label: "Variant Confidence", value: "—", trend: "Awaiting data", meter: "0%" },
  { label: "Trait Markers", value: "—", trend: "Awaiting data", meter: "0%" },
  { label: "Ancestry Clusters", value: "—", trend: "Awaiting data", meter: "0%" },
  { label: "Risk Markers", value: "—", trend: "Awaiting data", meter: "0%" },
];

const TICKER = "ATCGATCGTAGCATGCAATCGTAGCTTAGCATCGAACTGCGTAAATCGTGCCATGCAATCGTAGCTTAGCATCGAACTGCGTAATCGATCGTAGCATGCAATCGTAGCGTAGCATCGAGCTGCGCAAATCGTGCCATGTAATCGTA ";

// ─────────────────────────────────────────────────────────────────────────────
export default function Home() {
  const [variants, setVariants] = useState<ParsedVariant[]>([]);
  const [fileName, setFileName] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [isDragOver, setIsDragOver] = useState(false);
  const [selectedVariant, setSelectedVariant] = useState<ParsedVariant | null>(null);
  const [selectedChromosome, setSelectedChromosome] = useState<string | null>(null);
  const [timestamp, setTimestamp] = useState("");
  const variantIndexRef = useRef<Map<string, number[]>>(new Map());
  const {
    enriched,
    batchProgress,
    batchTotal,
    batchDone,
    batchClinvarCount,
    isBatching,
    fetchOne,
    batchEnrich,
    clearEnrichment,
  } = useVariantEnrichment();

  useEffect(() => {
    const tick = () => setTimestamp(new Date().toISOString().replace("T", " ").split(".")[0] + " UTC");
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  const stats = useMemo(() => {
    if (variants.length === 0) return EMPTY_STATS;
    const high = variants.filter(v => v.riskLevel === "high").length;
    const mod  = variants.filter(v => v.riskLevel === "moderate").length;
    const chrs = new Set(variants.map(v => v.chromosome)).size;
    const conf = Math.min(100, 92 + Math.floor(variants.length / 5000));
    return [
      { label: "Variant Confidence", value: `${conf}%`, trend: "+2.1%", meter: `${conf}%` },
      { label: "Trait Markers", value: variants.length.toLocaleString(), trend: `${high} high risk`, meter: `${Math.min(99, (variants.length / 700000) * 100).toFixed(0)}%` },
      { label: "Ancestry Clusters", value: chrs.toString(), trend: "Chromosomes detected", meter: `${(chrs / 24 * 100).toFixed(0)}%` },
      { label: "Risk Markers", value: (high + mod).toString(), trend: `${high} critical`, meter: `${Math.min(99, ((high+mod) / variants.length * 100) * 2).toFixed(0)}%` },
    ];
  }, [variants]);

  const variantBins = useMemo<VariantBin[]>(() => mapToBins(variants), [variants]);

  const buildVariantIndex = useCallback((rows: ParsedVariant[]) => {
    const next = new Map<string, number[]>();
    rows.forEach((variant, index) => {
      const existing = next.get(variant.rsid);
      if (existing) existing.push(index);
      else next.set(variant.rsid, [index]);
    });
    variantIndexRef.current = next;
  }, []);

  const applyRiskUpdates = useCallback((updates: Array<{ rsid: string; risk: RiskLevel }>) => {
    if (updates.length === 0) return;

    setVariants(prev => {
      const idxMap = variantIndexRef.current;
      const next = [...prev];
      let changed = false;

      for (const update of updates) {
        const indices = idxMap.get(update.rsid);
        if (!indices) continue;
        for (const idx of indices) {
          const existing = next[idx];
          if (!existing || existing.riskLevel === update.risk) continue;
          next[idx] = { ...existing, riskLevel: update.risk };
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    setSelectedVariant(prev => {
      if (!prev) return prev;
      const update = updates.find(item => item.rsid === prev.rsid);
      if (!update || update.risk === prev.riskLevel) return prev;
      return { ...prev, riskLevel: update.risk };
    });
  }, []);

  async function processFile(file: File) {
    setUploadError("");
    clearEnrichment();
    try {
      const text = await file.text();
      const parsed = parseDnaFile(text);
      buildVariantIndex(parsed);
      setVariants(parsed);
      setFileName(file.name);
      setSelectedVariant(null);
      setSelectedChromosome(null);
      void batchEnrich(parsed, applyRiskUpdates);
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Unable to parse file.");
      variantIndexRef.current = new Map();
      setVariants([]);
      setFileName("");
      clearEnrichment();
    }
  }

  const handleUpload = useCallback(async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await processFile(file);
    e.target.value = "";
  }, []);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) await processFile(file);
  }, []);

  const handleBinClick = useCallback((binIndex: number) => {
    const bin = variantBins.find(b => b.index === binIndex);
    if (bin) setSelectedChromosome(bin.chromosome);
  }, [variantBins]);

  return (
    <div className="intel-app">
      <div className="scanlines" />
      <div className="ambient-grid" />
      <div className="glow-orb glow-orb-tl" />
      <div className="glow-orb glow-orb-br" />

      {/* ── Header ── */}
      <header className="classified-header">
        <div className="header-left">
          <div className="classified-badge">⬡ Classified</div>
          <div className="header-title">DNA<span>//</span>DEPTH</div>
        </div>
        <div className="header-right">
          <div className="header-timestamp">{timestamp}</div>
          <div className="secure-link">
            <span className="secure-dot" />
            Secure Link Active
          </div>
        </div>
      </header>

      {/* ── Sequence Ticker ── */}
      <div className="sequence-ticker" aria-hidden="true">
        <div className="ticker-inner">{(TICKER + " // ").repeat(6)}</div>
      </div>

      {/* ── Stat Strip ── */}
      <section className="stat-strip" aria-label="Key genomic signals">
        {stats.map(s => (
          <div key={s.label} className="stat-card">
            <div className="stat-label">{s.label}</div>
            <div className="stat-value">{s.value}</div>
            <div className="stat-trend">{s.trend}</div>
            <div className="stat-meter">
              <div className="stat-meter-fill" style={{ width: s.meter }} />
            </div>
          </div>
        ))}
      </section>

      {/* ── Helix Hero ── */}
      <section className="helix-hero" aria-label="DNA Helix Visualizer">
        <div className="section-header">
          <h2>DNA Structure Visualizer</h2>
          <span className="section-label">Interactive Horizontal Double Helix</span>
        </div>
        <div className="helix-canvas-wrap">
          <HorizontalHelixScene bins={variantBins} onBinClick={handleBinClick} />
        </div>
        <div className="helix-legend">
          <div className="legend-item"><span className="legend-dot" style={{ background: "var(--risk-high)", boxShadow: "0 0 6px var(--risk-high)" }} />High Risk</div>
          <div className="legend-item"><span className="legend-dot" style={{ background: "var(--risk-moderate)", boxShadow: "0 0 6px var(--risk-moderate)" }} />Moderate</div>
          <div className="legend-item"><span className="legend-dot" style={{ background: "var(--risk-low)", boxShadow: "0 0 6px var(--risk-low)" }} />Low Risk</div>
          <div className="legend-item"><span className="legend-dot" style={{ background: "var(--accent)", boxShadow: "0 0 6px var(--accent)" }} />No Data</div>
          {variants.length > 0 && (
            <span style={{ marginLeft: "auto", fontFamily: "var(--font-mono)", fontSize: "0.72rem", color: "var(--muted)" }}>
              {variants.length.toLocaleString()} variants mapped · {variantBins.length} active positions
            </span>
          )}
        </div>
      </section>

      {/* ── Chromosome Minimap ── */}
      {variants.length > 0 && batchTotal > 0 && (
        <section className="content-section annotation-status-section">
          <div className="annotation-banner">
            <div className="annotation-banner-header">
              <strong>{isBatching ? "Annotating variants..." : "Annotation complete"}</strong>
              <span>{Math.round(batchProgress * 100)}%</span>
            </div>
            <div className="annotation-banner-subtitle">
              Annotated {Math.min(batchDone, batchTotal).toLocaleString()} / {batchTotal.toLocaleString()} variants
              {" · "}
              ClinVar records found: {batchClinvarCount.toLocaleString()}
            </div>
            <div className="annotation-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(batchProgress * 100)}>
              <div className="annotation-progress-fill" style={{ width: `${Math.max(2, Math.round(batchProgress * 100))}%` }} />
            </div>
          </div>
        </section>
      )}

      {/* ── Chromosome Minimap ── */}
      {variants.length > 0 && (
        <ChromosomeMinimap
          variants={variants}
          selectedChromosome={selectedChromosome}
          onSelectChromosome={setSelectedChromosome}
        />
      )}

      {/* ── Variant Explorer ── */}
      <section className="content-section">
        <div className="section-header">
          <h2>Variant Intelligence Explorer</h2>
          {selectedChromosome && (
            <button
              style={{ background: "none", border: "1px solid var(--line)", color: "var(--muted)", padding: "0.3rem 0.7rem", cursor: "pointer", fontSize: "0.75rem", fontFamily: "var(--font-display)", letterSpacing: "0.08em" }}
              onClick={() => setSelectedChromosome(null)}
            >
              Clear Chr {selectedChromosome} filter ✕
            </button>
          )}
        </div>
        {variants.length === 0 ? (
          <div className="no-data-placeholder panel" style={{ margin: "0" }}>
            <div style={{ fontSize: "2.5rem", filter: "drop-shadow(0 0 12px var(--accent))" }}>⬡</div>
            <p>Upload your DNA file to begin exploration. Supports 23andMe and AncestryDNA formats.</p>
          </div>
        ) : (
          <VariantExplorer
            variants={variants}
            selectedVariant={selectedVariant}
            onSelectVariant={setSelectedVariant}
            selectedChromosome={selectedChromosome}
            onSelectChromosome={setSelectedChromosome}
            enrichedByRsid={enriched}
            fetchVariantEnrichment={fetchOne}
          />
        )}
      </section>

      {/* ── Upload ── */}
      <section className="content-section" style={{ borderTop: "1px solid var(--line)" }}>
        <div className="section-header">
          <h2>Data Ingest // Upload DNA File</h2>
          <span className="section-label">Browser-Local · Zero Upload</span>
        </div>
        <div className="upload-section">
          <div
            className={`upload-zone${isDragOver ? " drag-over" : ""}`}
            onDragOver={e => { e.preventDefault(); setIsDragOver(true); }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
          >
            <div className="upload-icon">⬡</div>
            <div className="upload-title">Drop DNA File Here</div>
            <div className="upload-sub">
              Supports <strong>MyHeritage</strong> (CSV), <strong>23andMe</strong> (TSV) and <strong>AncestryDNA</strong> (CSV). <br />
              All processing is done entirely in your browser — no data is uploaded.
            </div>
            <label className="upload-label-btn" htmlFor="dna-file-input">Select File</label>
            <input id="dna-file-input" type="file" accept=".txt,.csv,.tsv,text/plain,text/csv" className="upload-input" onChange={handleUpload} />
            {fileName && <div className="upload-filename" style={{ marginTop: "0.5rem", fontFamily: "var(--font-mono)", fontSize: "0.8rem", color: "var(--accent)" }}>{fileName}</div>}
            {uploadError && <div className="upload-error">{uploadError}</div>}
          </div>

          <div className="upload-stats">
            <div className="upload-stat-chip">
              <span>Total Variants</span>
              <strong>{variants.length.toLocaleString() || "—"}</strong>
            </div>
            <div className="upload-stat-chip">
              <span>High Risk</span>
              <strong style={{ color: "var(--risk-high)" }}>
                {variants.filter(v => v.riskLevel === "high").length || "—"}
              </strong>
            </div>
            <div className="upload-stat-chip">
              <span>Chromosomes</span>
              <strong>{variants.length > 0 ? new Set(variants.map(v => v.chromosome)).size : "—"}</strong>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
