# ADR 0016 – Project frame and map-first screens

Date: 2026-12-22 · Status: proposed

## Context

The project screen had grown into one long page (settings, a small map, imports, the LV network), and Field, Loads and Design were reached by different buttons from different places. The design screen printed every check in one table. A 289-customer test design made that page over 100 000 px long, with overlapping tables beside a small map.

## Decision

A. Every project screen sits in one frame (`project-shell`) with the job's steps in order: Layout, Field, Loads, LV network, Design, Documents, Sign-off, and Assistant when it is on. Each step shows what is still open there. A step whose state cannot be read shows no mark, and the screen itself reports the error.
B. The LV network, Documents and Sign-off have their own addresses. `/projects/:id/design` no longer has tabs for them.
C. Screens about the ground use a map that fills the window, with a panel beside it that scrolls on its own, or below it on a narrow screen.
D. The design is one result with four views: map, single-line diagram, voltage profile and schedules. A picked feeder is marked in all of them. A check, transformer or feeder opens on the map.
E. LV lines can be coloured by feeder, voltage drop, loading or phase. Drop and loading are drawn as a share of the limit in five bands. Node rings are drawn only past the voltage limit, which replaces the green and amber rings of ADR 0009 K.
F. The calculation boundary (ADR 0001) stands. The web app picks out, sorts and draws the calc service's figures. The share of a limit is worked out only to order checks and size bars; pass or fail is always the calc service's.
G. The basemap is OpenStreetMap, faded by default, in full colour or off. Glyphs come from the app, so names and contour heights now draw on the online map as well.
H. The interface font (IBM Plex Sans, OFL) is served from `public/fonts` and cached with the app, so it works offline.

## Consequences

- The frame has no online guard, because the field screen works offline. Offline, the other steps are shown but cannot be opened.
- The single-line diagram follows the MV network's branching but is not to scale, and is a reading aid. The submission drawings still come from the calc service (ADR 0012).
