# F-Flow — process intelligence and business analytics
A portfolio-level browser application for analyzing business event logs. F-Flow turns purchase-request or other sequential event data into activity metrics, observed process variants, SQL analysis, what-if estimates and a stakeholder report.

## Demo
Open the hosted app. No account, API key, Python, or database server is required. A deterministic **synthetic** procurement dataset has 280 cases and 1,386 events. It is not a company's data.

## Run locally
Serve the `dist/` directory using an ordinary HTTP static server, e.g. `npx serve dist` with Node.js. A static host such as Netlify can deploy **dist** directly; no compilation is needed. Do not open index.html with file:// because SQLite WASM needs an HTTP origin.

## Input schema
CSV, XLSX (first worksheet), or JSON array / {"events": [...]}:
| Field | Type | Meaning |
| --- | --- | --- |
| case_id | text | Stable process instance |
| activity | text | Event activity |
| timestamp | ISO date/time | Activity completion (timezone-less treated as UTC) |
| department | text | Case department (first event) |
| duration_minutes | nonnegative number | Active processing time |
| cost | nonnegative number | Recorded event cost, USD |
| status | enum | completed, pending, cancelled |
A case's final chronologically ordered event supplies its status. Samples are in examples/. Invalid and duplicate rows are removed and counted. The first 200 removed rows appear in the cleaning log. Data is held in memory and resets on reload. Maximum supported file size is 10 MB and 30,000 events.

## Metrics
- Case cycle time = last event completion − first event start (first completion minus first duration).
- SLA compliance = percent of completed cases whose cycle time is at or below threshold.
- Queue time between consecutive events = max(0, next completion − next duration − previous completion). First event has no measurable prior queue. Bottleneck is maximum cumulative queue across observed events.
- Rework = a repeated activity within a case, not definitive evidence of an error.
- Case period filter uses case start relative to latest event in dataset. Department is from first event. SQL uses all cleaned records, independent of dashboard filters.
- What-if: reduce observed queue and/or active processing of the chosen activity in completed cases. Annual labor savings = per-completed-case active hours saved × assumed monthly completed volume × 12 × hourly rate. First-year ROI = (labor savings − investment) / investment. Queue reduction does not directly imply labor savings. Assumes sequential activities, linear reductions and consistent volume; does not prove causality.

## Technical architecture
- Vanilla HTML/CSS/JavaScript responsive frontend.
- Pure analytics and validation module: `dist/analytics.js`.
- SQLite compiled to WebAssembly via sql.js 1.17.0; actual read-only SQL against indexed event_log and case_summary tables in memory. SELECT/WITH statements, up to 1,000 displayed rows, no SQL writes. Very expensive queries may slow the tab; this is not a multi-user warehouse.
- ExcelJS 4.4.0 browser bundle for Excel import. Dependencies are vendored and licenses are included.
- No user data is uploaded to a backend. All imports and processing happen locally in the browser. No data is persisted across page reloads.
- CSV export neutralizes formula-like strings to reduce spreadsheet injection risk.

## Verification
`node --test tests/analytics.test.cjs` (Node 18+).
Tests cover parsing, data cleaning, exact hand-calculated KPIs, SQL aggregates and joins, read-only mode, scenario estimates, filtering, and reproducibility. Browser preview smoke checks covered the dashboard, process map, real SQL query, simulator, data explorer and report. This is a prototype, not production enterprise software; it has no identity system, shared database, or statistical forecasting.

## Business analyst use case
A process owner wants to identify the activity consuming most wait time and assess where to investigate first. The dashboard makes the baseline measurable, SQL enables ad hoc analysis, and scenario controls estimate potential impact. Implementation is contingent on validating causal assumptions with stakeholders and measuring a pilot.

### Import workflow
The global **Import data** button and the Data Explorer import controls open the same modal. A successful import validates and cleans records, updates every workspace section without changing the selected page, and shows the validation totals. Select **Done** to dismiss the modal or **Open Data Explorer** to inspect the cleaned event log and rejected-row details. A failed import leaves the current dataset unchanged. ISO timestamps with up to nine fractional-second digits are accepted and normalized to milliseconds.

Run all regression tests with `node --test tests/*.test.cjs`. The import integration tests use a lightweight DOM test double to verify navigation, validation feedback, failure/retry, cancellation, and drop handling.

### Interactive workbench (1.3)
Weekly performance supports cycle time, completed-case count, and SLA compliance from the current filters. Selecting a week shows the corresponding cohort's counts and results. In Process analysis, choose an observed path and select an activity to inspect queue time, work time, costs, and incoming/outgoing transitions; the selected activity can be passed directly to the scenario simulator. The cleaned event log supports ascending and descending sorting by column without changing source records.

### Starter page and top navigation (1.4)
F-Flow opens at Home when no section is specified in the URL. Home explains the project and includes a case/event inspector driven by the active dataset, with previous/next case and event controls. The horizontal navigation switches between all six analysis tools. Overview uses a performance ledger alongside the interactive trend chart, and its department comparison can filter or clear the current analysis scope. Importing from Home or any tool keeps that section selected and refreshes the shared dataset.

### Case drill-through (1.5)
Find cases globally from the header or Ctrl/Cmd+K. The case explorer is a local, read-only drawer: search by case ID, department, activity or status; filter or sort; select an event to inspect its UTC timestamp, queue, work, cost and status; export the selected case. Overview's selected week and SLA misses, Process analysis's selected activity, and Data Explorer's case IDs open relevant case scopes without modifying dashboard filters or changing pages. The simulator has three editable assumption presets (reduce queue, automate active work, and balanced). Dashboard chart selectors also maintain focus after selecting a metric or week.

## GitHub and independent hosting
This export contains the full source for release 1.5. No build or package installation is required.

1. Extract the ZIP.
2. Create a GitHub repository and upload the contents of the extracted F-Flow-v1.5 folder, including dist/, examples/, tests/, README.md and netlify.toml (not the ZIP itself).
3. For a hosted demo, connect the repository to Netlify (the included netlify.toml sets the publish directory to dist), or drag the dist folder into Netlify's manual deployment interface.
4. For local testing with Node.js, run `node --test tests/analytics.test.cjs tests/import-workflow.test.cjs` from the repository root. To open the website, run `npx serve dist` and open the local URL it displays.

The separately hosted ChatGPT preview is private; public hosting through your own repository/Netlify is independent. Only synthetic examples are bundled; uploaded datasets are not included.
