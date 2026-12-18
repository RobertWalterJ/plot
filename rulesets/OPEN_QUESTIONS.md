# Open questions on ruleset values

Items a reviewer must settle before generators rely on them. Each names the
rule id, the clause, and what is uncertain. Close an item by recording the
answer here and updating the rule's `status` and `notes`.

## Toronto 569-2013, Chapter 200

Source: office consolidation, "Version Date: July 31, 2024, including
City-wide Amendments up to April 30, 2026".

1. **Accessible space width: 3.9 m or 3.4 m plus a 1.5 m aisle?**
   `parking.accessible.width`, `parking.accessible.barrierFreeAisle.width`.
   The consolidation prints two versions of 200.15.1(1): 3.9 m wide, and the
   By-law 579-2017 version (3.4 m wide plus a 1.5 m barrier free aisle under
   200.15.1(3)), marked "Under Appeal". The ruleset uses 3.9 m. Which version
   applies today, and has the appeal been decided?

2. **Rounding of Table 200.15.10.5 rates.**
   `parking.accessible.count.apartmentResident`, `parking.accessible.count.tier2And4`.
   200.15.10.5(1)(E) rounds up only the percentage tests in (A) to (D).
   200.15.10.5(4) points to 200.5.1.10(7), (8), (11) and 200.5.10.1(8), (9),
   (10), but 200.5.10.1(8) to (10) are housing definitions, not rounding
   rules, and the general round-down rule 200.5.1.10(9) is not listed. How is
   a fractional table rate rounded? The ruleset leaves these values unrounded.

3. **"Each additional 100 square metres" (Tiers 2 and 4).**
   `parking.accessible.count.tier2And4`. Pro rata (0.05 per 100 m2, fractions
   counted) or whole increments only? The ruleset is pro rata.

4. **Parallel spaces: minimum length 6.7 m against a 6.0 m maximum.**
   `parking.space.length`, `parking.space.length.max`. 200.5.1.10(2)(C)(i)
   requires 6.7 m for a parallel space; 200.5.1.10(3)(A) caps any space at
   6.0 m. Does the maximum apply to parallel spaces?

5. **Parallel space off an aisle narrower than 6.0 m.**
   `parking.space.width`. Does (2)(C) (2.6 m) or (2)(B) (2.9 m) govern? The
   ruleset applies (C).

6. **EV outlets for surface parking.**
   `parking.ev.energizedShare`. 200.5.1.10(14)(B) applies to "parking spaces in
   a building". Does it reach surface lots? The ruleset does not limit it.

7. **Rule ids not yet transcribed.** Chapter 200 parking rates (Table
   200.5.10.1), visitor parking (200.10), Chapter 230 bicycle parking, and
   landscaping of surface parking (Chapter 5 / site plan standards) are not in
   the ruleset yet.
