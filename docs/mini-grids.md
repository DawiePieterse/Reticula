# Mini-grids – plan

Date: 2026-12-22 · Status: **proposed, for the engineer to decide**. Nothing here is built.

Two uses, one set of calculations:

- **Screening:** which of many sites deserve a mini-grid, how big and at what cost, against extending the grid.
- **Review:** whether a mini-grid design someone else submitted is sound, complete and fairly costed.

```mermaid
flowchart LR
  subgraph S[Screening]
    S1[Many sites:<br/>outline, buildings, classes]
  end
  subgraph R[Review]
    R1[One submission:<br/>plant, profile, network, BOQ]
  end
  subgraph C[Calc service]
    C1[Hourly demand] --> C3[Energy balance]
    C2[Hourly solar] --> C3
    C3 --> C4[Plant size and reliability]
    C5[LV and MV network<br/>exists today] --> C6[Cost and LCOE]
    C4 --> C6
    C7[Islanded protection]
  end
  S1 --> C1
  S1 --> C5
  R1 --> C1
  R1 --> C5
  R1 --> C7
  C6 --> S2[Ranked sites and map]
  C6 --> R2[Findings report]
  C7 --> R2
```

## 1. What exists and what is missing

| Part | Today | Needed |
| --- | --- | --- |
| Site and buildings | Inspection, type prediction, offline sync | Reuse as is |
| Demand | Peak only: ADMD and Herman-Beta by NRS 034 class | Hourly profile and kWh per day per class, uptake and growth |
| Network | LV and MV layout, sizing, drop, optimisation | Plant as the source instead of the authority's connection point |
| Supply | None. The bulk study stops without the authority's capacity and fault level | PV, battery, inverter, genset |
| Protection | Fuse and end-of-feeder fault checks for a grid supply | Checks for the low fault current of inverters, and earthing |
| Cost | Capital, losses, lifetime cost, ranges, BOQ | Replacements, fuel, O&M, LCOE, grid extension comparison |
| Projects | One at a time | A portfolio of sites |
| Rules | `eskom/*` | A mini-grid rules file |

## 2. Decisions proposed

A. **Project kind.** A project is `grid` (as now, the default) or `mini_grid`. The kind sets which steps, rules and checks apply. Existing projects and their result hashes do not change.
B. **Calculation boundary.** ADR 0001 holds. The energy balance, sizing and economics live in the calc service (`src/calc/src/reticula_calc/minigrid/`) and return `Traced` values.
C. **Hourly, one year, deterministic.** An energy balance of 8 760 hours per case, so a stored run reproduces bit for bit (ADR 0013). The solar series is stored with the run and hashed, never fetched again on reproduction.
D. **Plant architecture first supported:** AC-coupled PV, battery and optional diesel genset feeding one LV or MV busbar. Wind, hydro and DC networks are out of scope.
E. **Solar source.** PVGIS hourly data is the candidate: SARAH-3 covers Africa for 2005 to 2023 at about 5 km ([user manual](https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis/getting-started-pvgis/pvgis-user-manual_en), [release 5.3](https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis/pvgis-releases/pvgis-53_en)). An uploaded series is always accepted. Terms of use to confirm.
F. **Two demand figures, kept apart.** ADMD at the confidence level sizes the network and inverter. The hourly profile sizes the PV and battery. A profile whose peak contradicts the ADMD raises a warning.
G. **Ranges, not single figures.** Demand and cost are the weakest inputs, so results carry low, expected and high cases. Sites whose ranges overlap are marked too close to rank.
H. **A review never overwrites the submission.** Submitted figures are stored as submitted, beside Reticula's own, with the source page of each.

## 3. Phases

Each phase is usable on its own and ends with hand-worked cases in `test-cases/`.

### M1 – Energy core

- [ ] M1.1 `mini_grid` project kind, and the plant site as the network's source.
- [ ] M1.2 Hourly load profiles per class in the rules file, scaled to kWh per day; uptake and growth; daytime loads such as mills, pumps and cold storage.
- [ ] M1.3 Hourly solar series: fetch, upload, store and hash.
- [ ] M1.4 PV output with temperature and system losses.
- [ ] M1.5 Hourly balance: PV, battery (efficiency, depth of discharge, power limit), genset (minimum loading, fuel curve). Results: unserved energy, curtailed energy, fuel, battery throughput.
- [ ] M1.6 Sizing: lowest lifetime cost that meets a stated reliability target.
- [ ] M1.7 Validation against HOMER on two or three known sites, with the tolerance agreed beforehand.

### M2 – Economics

- [ ] M2.1 Plant items in the rate library, dated and with uncertainty.
- [ ] M2.2 Replacements, O&M and fuel over the project life; LCOE and cost per connection.
- [ ] M2.3 Grid extension alternative: line distance, substation capacity and energy cost, giving a break-even distance.
- [ ] M2.4 Tariff and subsidy: the subsidy needed for a stated tariff.

### M3 – Screening

- [ ] M3.1 Portfolio: a set of sites, imported from a file or drawn.
- [ ] M3.2 Quick estimate per site from building count and class, before any inspection. Network length comes from the pre-design placement (ADR 0010).
- [ ] M3.3 Batch run as a background job, with progress per site.
- [ ] M3.4 Portfolio map and ranking by LCOE, cost per connection and distance to the grid, showing ranges.
- [ ] M3.5 Promote a site to a full project.

### M4 – Review

- [ ] M4.1 Submission record: plant sizes, profile, solar source, network, BOQ, economics; each with document and page.
- [ ] M4.2 Network import with the existing GeoJSON, DXF and shapefile importers.
- [ ] M4.3 Comparison: each submitted figure against Reticula's, as **agrees**, **differs**, **missing** or **not assessed**.
- [ ] M4.4 Completeness checklist from the programme's requirements, kept in the rules file.
- [ ] M4.5 Findings with severity, clause and the reviewer's note; a findings report through the documents job (ADR 0012).

### M5 – Islanded protection and power quality

- [ ] M5.1 Inverter fault contribution as a current limit, not a Thevenin source; fault levels with and without the genset.
- [ ] M5.2 Whether fuses and breakers clear at those fault levels, and what to use where they do not.
- [ ] M5.3 Earthing arrangement and neutral forming in island mode.
- [ ] M5.4 Voltage at light load with high PV output.

Until M5 is done, protection in a review reads **not assessed**, and no mini-grid design can be marked fit to submit.

## 4. Order

M1, M2, M3, M4, M5. Screening comes before review because it proves the core on simple inputs, and a review compares a submission against that core. If a real review is needed first, M4.1, M4.4 and M4.5 can be built after M1 as a structured checklist.

## 5. Standards and rules

An OECD report found that South Africa has no accepted definition of mini-grids or microgrids and no established technical or service quality standards for them ([OECD](https://www.oecd.org/en/publications/overcoming-financial-and-capacity-barriers-to-empower-small-scale-enterprises-in-south-africa_acc7ded7-en/full-report/component-15.html)). The rules file must therefore name whichever programme's requirements a project follows.

Candidates, none held or checked yet:

| Document | For |
| --- | --- |
| SATS 62257 series, including 62257-9-2 on microgrids and 62257-100 as the overview ([announcement](https://www.bizcommunity.com/article/new-standards-pave-way-for-renewable-energy-breakthrough-143336a)) | Off-grid and microgrid design |
| NRS 097-2-1 | Embedded generation interface, where a site is or may become grid-tied |
| SANS 10142-1 | Installation wiring and earthing |
| NRS 034-1 | Network demand, already used; its fit for small rural customers is to be tested against measured data |

Each one used gets a row in `docs/standards-index.md` with its edition and status, as for every other rules value.

## 6. Risks

- **Demand is the largest unknown.** Class ADMDs may overstate small rural customers and oversize the plant. Measured data matters more than a finer model.
- **Screening results look more certain than they are.** Hence ranges, and "too close to rank".
- **Independence.** The same person should not design a mini-grid in Reticula and review it there. The audit trail should show who did which.
- **Confidentiality.** Submissions belong to others. They stay out of this public repository, including as test cases.

## 7. Needed from the engineer

- [ ] Agree or change decisions A to H and the order.
- [ ] One or two real submissions, with confidential parts removed, to shape M4.
- [ ] Measured load data from an operating rural mini-grid.
- [ ] The programme requirements or standards a review tests against.
- [ ] The reliability target for sizing, for example the share of energy that may go unserved.
- [ ] HOMER results for the validation sites in M1.7.
