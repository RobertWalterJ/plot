# Open questions on ruleset values

Items a reviewer must settle before generators rely on them. Each names the
rule id, the clause, and what is uncertain. Close an item by recording the
answer under "Decided", and update the rule's `status` and `notes`.

Where a reading is a matter of judgement, the ruleset exposes it as an
**option** with a default, so users can switch readings without editing data.

## Open

1. **Toronto accessible spaces versus provincial Type B.**
   `parking.accessible.width` (Toronto) and `parking.accessible.typeB.width`
   (O. Reg. 191/11). Under the default By-law 579-2017 reading, every accessible
   space in Toronto must be at least 3.4 m wide plus a 1.5 m barrier free aisle.
   The provincial Type B space is 2.4 m. Read together, the zoning minimum would
   make every accessible space in Toronto Type A size, with the A/B split then
   mattering only for "van accessible" signage. Is that how it works in
   practice, or do Toronto examiners accept 2.4 m Type B spaces?

2. **Rule ids not yet transcribed.** Chapter 200 parking rates (Table
   200.5.10.1), visitor parking (200.10), Chapter 230 bicycle parking, and
   landscaping of surface parking.

## Decided (2026-12-18)

1. **Accessible space width: By-law 579-2017 version.** Default is 3.4 m plus a
   1.5 m barrier free aisle, although 579-2017 is marked "Under Appeal". The
   earlier 3.9 m text remains selectable (option `accessibleStandard`).

2. **Rounding of Table 200.15.10.5 rates: round up**, following the accessible
   rounding rule in 200.15.10.5(1)(E). (The general rule in 200.5.1.10(9)
   rounds *down*, with a minimum of one, but applies to required parking
   spaces, not accessible spaces.)

3. **"Each additional 100 square metres": pro rata, then round up.** 1,150 m²
   gives 1 + 0.05 x 6.5 = 1.325, so 2 accessible spaces.

4. **Parallel spaces and the 6.0 m maximum.** The parallel-space clause
   200.5.1.10(2)(C) is the specific provision and governs: the 6.0 m maximum in
   200.5.1.10(3)(A) does not apply to parallel spaces.

5. **Parallel space off an aisle narrower than 6.0 m.** (2)(C), the parallel
   provision, governs: 2.6 m wide. Chapter 200 and the Chapter 800 definitions
   do not vary parallel spaces by curb adjacency; custom rulesets can add that.

6. **EV outlets for surface parking.** 200.5.1.10(14)(B) requires outlets for
   25 percent of spaces "in a building". Default reads this literally (surface
   lots excluded); option `evSurfaceParking` includes them.

7. **Type A / Type B.** Counts and the A/B split come from O. Reg. 191/11,
   80.34 to 80.36. The default is the minimum Type A share (half, rounded down;
   the odd space may be Type B). Projects can provide more Type A or more
   accessible spaces in total, and later phases allow changes space by space.
