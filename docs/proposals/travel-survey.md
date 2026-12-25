# Using the Transportation Tomorrow Survey (TTS)

Proposed December 2026. Not built. It would add measured Ontario travel to the traffic estimate (`docs/METHODS.md`, section 3) and replace nothing.

## What is public

Summary tables by municipality, ward and planning district for 1986 to 2022, as CSV files. The [licence](https://dmg.utoronto.ca/open-data/) allows use inside an app, commercial or not, with credit to the source. They need no live connection.

Each table gives homes by type, trips by mode, by purpose and in the morning and evening peaks. **None gives vehicle trips by type of home within a municipality.** Household records are not public: that cross-tabulation needs an account on the survey's [data retrieval system](https://dmg.utoronto.ca/drs-access/), under its own terms.

## What it says

**Trips residents make as drivers, whole survey area, 2022.** Worked out as trips a household, times the driver's share of trips a person (report Tables 5 and 7).

| Home | Driver trips a day, survey | Rate Plot uses now |
|---|---|---|
| House | 6.40 x 1.38 / 2.19 = 4.0 | 9.43 |
| Townhouse | 5.34 x 1.25 / 2.13 = 3.1 | 9.43 on a lot, 6.74 in a block |
| Apartment | 3.57 x 0.90 / 2.02 = 1.6 | 6.74 |

**These two columns measure different things.** The survey counts trips residents report, wherever they start. The current rates count every vehicle in and out of the site: visitors, deliveries and services as well. The survey also leaves out short stops and says some trips go unreported. Using it in place of the current rates would cut traffic by more than half and draw streets too small.

**By municipality.**

| | Driver trips a home, 2016 | 2022 | Share of trips made as a driver, 2016 | 2022 |
|---|---|---|---|---|
| Toronto | 2.1 | 1.9 | 46% | 42% |
| Mississauga | 3.7 | 3.3 | 65% | 60% |
| Markham | 3.8 | 3.3 | 66% | 60% |
| Richmond Hill | 3.9 | 3.4 | 69% | 63% |
| Hamilton | 3.5 | 3.4 | 68% | 62% |
| Kitchener | 3.9 | 3.5 | 71% | 62% |
| Brampton | 4.0 | 3.7 | 67% | 61% |
| Oakville | 4.2 | 3.8 | 69% | 62% |
| Vaughan | 4.4 | 3.8 | 70% | 64% |
| Milton | 4.4 | 4.0 | 74% | 61% |
| Clarington | 4.2 | 4.1 | 76% | 69% |

The shares cannot be compared between the two years as they stand: 2022 added children aged 5 to 10 and walks for any purpose. The 2016 evening peak is also three hours, and the 2022 one four.

**Too few homes to use:** Grand Valley, about 1,500 homes in all, goes from 5.0 to 2.9 between surveys. About 4% of homes are surveyed. **Not covered:** Ottawa, where the 2020 TRANS trip manual applies.

## Proposed use

1. **Keep the current rates for sizing streets.** Show the survey's figure beside them, with its source, year and what it leaves out.
2. **Show how people travel in the municipality:** driver, passenger, transit, walking and cycling, and the share in the evening peak. It is measured, so it can support the walking and cycling step of the neighbourhood plan.
3. **Do not scale the rates by municipality.** The difference between places comes partly from their mix of homes. With that mix taken out, most suburban municipalities are within 15% of the survey average and Toronto is about 20% under it.
4. **Do not set a rate for compact or transit-oriented neighbourhoods.** The public tables do not separate them. It needs the retrieval system and a count of homes behind each figure.
5. **Leave out any place with too few homes surveyed**, and say so. The least number is to be decided.
6. A street's class follows its role first. Volume only flags a street that looks wrong for its class.

## Sources

- Data Management Group, University of Toronto, [Transportation Tomorrow Survey tables](https://dmg.utoronto.ca/download-tts-data/), 2016 and 2022, used under the Data Management Group Open Data Licence.
- [Exploration of TTS Trip Generation Rates](https://dmg.utoronto.ca/wp-content/uploads/2025/10/2022-TTS-Trends-in-Trip-Rates-v2.5.pdf), August 2025: section 1.5, Tables 1, 5 and 7.
- [2022 TTS Data Guide](https://dmg.utoronto.ca/wp-content/uploads/2025/10/2022-TTS-Data-Guide-v2.0.pdf).
