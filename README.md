# DNA Depth

![DNA Depth screenshot](./screenshot.png)

DNA Depth is an interactive, browser-based DNA variant explorer built with Next.js.
It turns raw consumer DNA files (MyHeritage, 23andMe, AncestryDNA formats) into a visual analysis experience with:

- an interactive 3D double-helix view
- chromosome-level navigation
- filterable variant table and detail drawer
- live enrichment from public genomic sources (via MyVariant.info)

## Why This Project

Most raw DNA tools are dense and hard to explore visually. DNA Depth focuses on:

- visual orientation first
- fast local parsing of large variant files
- enrichment-on-demand and lightweight batch annotation
- clear risk-style labeling for exploration

## Key Features

- Upload and parse raw DNA files directly in the browser
- Interactive helix visualization with risk color mapping
- Chromosome minimap + table filtering
- Variant detail drawer with:
  - gene symbol/name
  - molecular consequence
  - ClinVar significance/condition/review status
  - population allele frequency bars (when available)
  - quick links to dbSNP and ClinVar
- Batch annotation progress banner after upload

## Data Sources

Variant annotations are fetched from [MyVariant.info](https://myvariant.info), which aggregates data from sources like dbSNP, ClinVar, and gnomAD.

## Privacy

- Raw DNA files are parsed locally in your browser.
- The app queries MyVariant.info using variant identifiers (`rsIDs`) for enrichment.
- No authentication flow or backend database is required for local use.

## Important Disclaimer

DNA Depth is for educational and exploratory use only.
It is **not** a medical device and does **not** provide medical advice, diagnosis, or treatment guidance.
Always consult qualified healthcare professionals for clinical interpretation.

## Tech Stack

- Next.js (App Router)
- React + TypeScript
- Three.js + React Three Fiber
- CSS-based custom UI styling

## Getting Started

### Prerequisites

- Node.js 18+
- pnpm (recommended) or npm

### Install

```bash
pnpm install
```

### Run

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

## Usage

1. Start the app.
2. Upload a DNA file (`.csv`, `.txt`, `.tsv`).
3. Wait for initial annotation progress to complete.
4. Explore variants in the table, minimap, and helix.
5. Click any variant to open enriched details.

You can test quickly with the included sample file:
`public/sample_dna.txt`

## Project Structure

```text
src/app/page.tsx                 Main app flow and upload/orchestration
src/components/VariantExplorer.tsx
src/components/HorizontalHelixScene.tsx
src/components/ChromosomeMinimap.tsx
src/hooks/useVariantEnrichment.ts
public/                          Sample data assets
```

## Development Notes

- This project currently contains existing lint/type issues unrelated to runtime usage in the modified enrichment flow.
- If you plan to harden for production, prioritize:
  - TypeScript strictness cleanup
  - comprehensive tests (parser + enrichment mapping)
  - robust error/retry handling around external API calls

## Roadmap Ideas

- Save/load analysis sessions
- richer trait/phenotype overlays
- user-defined variant lists/watchlists
- exportable reports
- improved accessibility and keyboard navigation

## Contributing

Issues and pull requests are welcome.
For substantial changes, open an issue first to discuss scope and approach.

## License

MIT
