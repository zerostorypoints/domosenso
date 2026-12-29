# SPEC-116 Does the electricity tariff pay

Status: design approved 2026-12-28 by the owner of the home it is tried in.
To be released as energy 0.14.1, ramka 0.80.0, appliances 0.11.0, energy-meter 0.6.0. Uses the kept solar forecast of SPEC-114.

## Intent

A home chose a tariff once and does not know whether it still pays. It sees what the month costs and will cost in its tariff and in the others it may
have, and, if the present one is not the cheapest, what to change so that it is. Panels are taken into account where there are some, and are not needed.

## Placement test

1. Home Assistant counts what electricity costs in the tariff the home has. It cannot say what the same use costs in another one, nor how a month will end.
2. Any home with a choice of tariffs needs the same: the component `energy`.
3. The tariffs, their prices and the meter are the home's inputs.

## Goals

- For the running month: what the present tariff and each alternative cost so far and will cost by its end, and which is the cheapest.
- If the present one is not the cheapest: how many kWh to move out of the dear hours, in all and per day. If it is: how much room is left.
- The last 12 months, because the choice of a tariff is a choice for a year.
- Any home with an hourly meter of bought energy: any operator, any number of zones, no selling, net-billing or net-metering.
- A tariff added later is worked out over all history already kept.

## Not goals

- No list of tariffs in the catalog: they differ by operator and change every year. The home holds its own, with source and dates.
- No notices, no switching of devices, no sensor of the verdict. Each can follow later.
- No tariffs whose hours or prices are published day by day (PGE G12e, dynamic prices), and none with limits by quantity (Enea G12as, G11pewna).
- Not the bill to the last cent; no advice to change the seller.

## What must not happen

- **Advice to change the tariff from a few weeks or one season.** Below 12 months the view names the cheaper tariff of the month, not a change.
- **An expired price used in silence.** After a price's last day the last known one is used, the view says of which year it is, and gives no
  advice to change the tariff.
- **A gap filled without a word.** An estimated part is named.
- **Net-metering ignored.** Counting only bought energy would give such a home a wrong answer.
- A verdict that flips over a few złoty.

## Facts it rests on

Read on 28 December 2026 in the documents, except where marked.

- Names are common to the country, hours and prices are not. The operator sets zones and network fees, the seller the price of energy.
  G12w of Enea Operator: dear on working days 6:00-21:00, all else cheap (extract from the tariff, 2.2.5). Energa's also has cheap hours
  13:00-15:00 (Enerad, not read in Energa's tariff).
- **The fixed network fee differs by tariff**, so energy alone does not decide: in one operator's tariff
  the group with free weekends costs more than twice the one with a single price each month. The subscription and the capacity fee are the same in these groups.
- Enea sets meter clocks to winter time all year unless the meter keeps the zones itself (2.2.12): in summer the zones may be an hour later.
- Enea lets a customer change the group once in 12 months, and within 60 days of new prices (sales tariff, 3.1.5).
- PGE, net-metering ("Podstawowe zasady rozliczania prosumentów w modelu net-metering"): bought and sold are first netted within each hour;
  0.8 of what was given back up to 10 kW, 0.7 above; used in the same zone first, the rest 1:1 in the other; oldest first; lost after
  12 months. The renewables and cogeneration fees are paid on all bought energy; energy, network and quality only on what is left.
- Another seller may settle the zones otherwise: Tauron said in 2017 that it balances without zones and splits the rest by use (press).
- *Inference, not read in the law:* with net-billing the value of sold energy does not depend on the tariff group.

## Approaches

| approach | trade-off |
|---|---|
| **A. A card works it out from the meter's hourly statistics (chosen)** | works backwards, also for a tariff added later; compares any number. The result is only on the screen |
| B. Counters in Home Assistant for each tariff | could drive notices; counts from the installation, each new tariff from zero |
| C. A Python integration | most possibilities; a new kind of code in the catalog and the most upkeep |

## What one sees

A view "Taryfa" of the page Energy, beside "Prognoza". Numbers and prices invented:

```
Taryfa G12w                              [ Styczeń | 12 miesięcy ]

W tym miesiącu G11 byłaby tańsza o 14 zł       prognoza na 31 stycznia

G12w (Twoja)  ███████████████████▒▒▒▒▒▒▒▒▒▒   514 zł
G11           ██████████████████▒▒▒▒▒▒▒▒▒▒    500 zł

Drogie godziny  62 %   ███████████████│██░░░░░░░░    próg 57 %

Żeby G12w się opłacała: przenieś 23 kWh na tanie godziny,
1,6 kWh dziennie. W drogich godzinach: zmywarka 14 kWh, suszarka 12 kWh.
```

- Full bar: so far. Pale bar: forecast.
- If the present tariff wins: "G12w tańsza o 61 zł", and "Zapas: 278 kWh w drogich godzinach": how much more
  could be bought in dear hours, on top, before the best alternative costs the same.
- With a one-price tariff there is nothing to move: the view names the cheaper tariff and gives no advice on hours.
- "12 miesięcy": a row per month with the difference, and the sum, **all at today's prices**: the question is what the same use would cost
  from now on, not what it did cost. So an alternative needs no old prices. The running month uses the prices of its own days. Only with 12 full months does it say "Lepsza byłaby G11" as advice for
  a change; before that "Dane od 5 marca, na zmianę taryfy za wcześnie".
- The threshold is shown only where it is one number: the present tariff has two zones and is compared with one price.
- A tap on a tariff opens its zones, prices, fixed fee, dates and source.
- Few words, large figures, the Ramka NG design system. **The final look is settled on mockups with the owner before it is built.**

### Second version (energy 0.14.1)

The owner of the first home found the view dull and hard to read, and missed which hours matter. It replaces the picture above:

- Four times: day, week, month, year. In each the verdict first ("Opłaca się", "Nie opłaca się", "Bez różnicy", with the difference to the cheapest other
  tariff), then every tariff with its cost and the difference to the present one.
- The picture: a day as a clock of 24 hours, a week as days by hours, a month as bars. Colours are the source and the price: cheap, dear, over the limit, battery, sun.
- **A limit instead of kWh to move.** Some use in dear hours is no fault. The limit of a day is the kWh in dear hours, D, at which the present tariff costs as much as the
  cheapest tariff of one price: `D = max(0, (Σ kWh of the other zones × (one − price) + fee(one) − fee(present)) / (dear − one))`.
  An hour's limit is D shared evenly among the dear hours. None without dear hours, with net metering, or where there is no tariff of one price to compare with.
  The share of dear hours stands beside its limit in every view.
- The three devices of the home's list that took most from the grid in dear hours, and what cheap hours would have saved. No sentence about any of them.
- A day or week: a difference below 1 % is none. What is still to come is filled by the forecast. A day of which hours are missing gets no verdict.
- Until the first hour of a day is over and counted, day and week begin with yesterday.

### The home battery

It moves electricity between dear and cheap hours, so it belongs among the devices. The kind `battery` of `appliances` (`charging`, `discharging`, `idle`) stands in the lists with what it takes or
gives, and its picture is as full as it is. What it takes is counted again when it gives it back: it is in no sum of a room or the home, and has no cost and no green energy of its own.

## How it is worked out

One calculation, a pure function of hours and one tariff, used for the past, the forecast and "what if".

1. **Hours.** Bought and sold kWh per hour from Home Assistant's long-term statistics of the grid meter. Where energy is sold, both are
   netted within the hour, as the operators do.
2. **Zone.** The first rule of the tariff that fits the hour, by months, kind of day (working, Saturday, Sunday, holiday) and hours. Times
   follow the clock on the wall, or winter time all year if the home says so.
3. **Cost** = energy per zone × its gross price + the fixed fees that differ between tariffs. Fees equal in all are left out and the view
   says "bez opłat wspólnych".
4. **Selling.** `none` and `net_billing`: bought energy only; the view says once that sold energy is settled apart. `net_metering`: the PGE
   rules above, per billing period, with the energy still in store given from the last bill. Without that figure the store begins empty and
   the view says so. The store is counted in kWh **given back, before the factor**, as PGE's bill does, by month and zone, as of the end of a
   billing period; the periods follow from that date, and nothing before it is compared. In an alternative tariff energy from the bill may be
   used in any zone.
   A month inside a longer billing period costs what the settlement grew by in that month.
5. **Forecast of the month.** Each hour to come is the mean of the same hour on the last 5 days of the same kind (working or free) within
   6 weeks. Panels are already in it, because the meter sees only what they did not cover. For days the solar forecast covers, the 5 days are
   those whose kept forecast (`sensor.energy_solar_forecast_so_far`) was nearest to that day's: forecast against forecast, so an error it
   always makes cancels out. Without panels or a kept forecast: the last 5.
6. **What to do** (first version; no longer shown). The least energy moved from the dearest to the cheapest zone of the present tariff, over the days left, at which it costs
   no more than the best alternative; found by running the calculation again, so it holds for every tariff and for net-metering. More than
   half of the dear energy still to come counts as out of reach: "W tym miesiącu już się nie uda".
7. **Devices** (first version). Those the home named as able to wait (`advice.loads`) and that have a meter, with what they used in dear hours this month,
   largest first, two at most. No measurement, no name.

**Thresholds.** "Bez różnicy" is a difference below 5 in the currency or below 2 % of the present tariff's cost as shown, whichever is
larger; then there is no advice. Advice aims at equal cost. A forecast needs 3 working and 2 free full days; until 28 days
are known it is marked "wstępnie". A month begun before the first reading is compared only from that day, fixed fees by days.

**Gaps.** When the meter was silent, Home Assistant puts the energy of the gap into one hour. It is spread evenly over the missing hours, and
above 2 % of a month the view says how much is estimated.

## Inputs (component `energy`)

```yaml
tariffs:
  meter: {bought: sensor.grid_meter_import, sold: sensor.grid_meter_export}   # lifetime counters, kWh; sold is optional
  clock: wall                       # wall | winter: how the electricity meter keeps the zones
  current: g12w
  selling: {mode: net_billing}      # none | net_billing | net_metering, the last with factor, period_months, store: {as_of, lots: [{month, zone, kwh}]}
  holidays: {dates: ["01-01"], easter_days: [1, 60]}
  list:
    - id: g12w
      name: G12w
      source: "operator's and seller's documents, read 2026-12-28"
      zones:                        # the first that fits; the last has no condition; an id may come again with other months and hours
        - {id: dear, days: [working], hours: [[6, 21]]}
        - {id: cheap}
      rates:                        # a new price is a new row
        - {from: "2026-02-01", until: "2026-12-31", price: {dear: 1.0, cheap: 0.5}, on_all: 0.01, fixed: 30}
```

`price` is gross with everything that depends on use. `on_all` is the part of it that net-metering does not take off. `fixed` is per month.
The values reach the card through one entity, `sensor.energy_tariffs`, not recorded. `energy.price` stays as it is; if the present tariff's
price differs from it, the view says so, so that two lists cannot drift apart unseen.

## The interview (skill `set-up-energy`)

1. **Where is the home?** Town or postcode, the street only if the town has more than one operator. Search with the town, never with the
   address or a name. From it the agent finds the operator of the network and says so.
2. **Fetch the current tariffs by itself:** the operator's extract from the tariff (zones, network fees, fixed fees by phases, meter clock)
   and the seller's price list, from their own sites, for today and for the coming year if published. There is no official source that holds
   them all (looked for on 28 December 2026). The community integration "Taryfy energii PL" covers five operators and is a second look
   only: its PGE and Stoen rates are approximate by its own words, and it knows no phases. Two sources differ: the operator's document wins.
3. Ask what the location cannot tell, a photo of the last bill is enough: seller, tariff group, phases, billing period, net-billing or
   net-metering, factor and what is in store. The bill also confirms the operator. It is not kept in the repository.
4. Ask how the meter keeps its zones in summer; not known: `wall`, and written down as open.
5. Name the groups this home may have. Leave out those under "Not goals", and say so.
6. Show a table of zones, prices, fixed fees, dates and sources. **Stop until the owner confirms it.** A number not found stays out and is
   named; it is never filled in from memory or from another operator.
7. Net-metering: ask the seller's rule for zones. If it is not PGE's, say that the result would be wrong, and leave the view out.
8. Check: energy per zone against the bill of a month that Home Assistant has whole.

When the view says that prices have expired, steps 2 and 6 are done again; nothing else is asked.

## Checks

- Unit tests of the calculation: zones over a weekend, a holiday and both clock changes; winter clock; fixed fees; a price that changes in a
  month; an expired price; a gap; PGE's own example (bought 200 and 300, sold 600 and 100, factor 0.8: 75 left in zone 1 before the factor,
  which is 60 to use, and 0 to pay).
- No panels, net-billing and net-metering in the demo home, at tablet and phone size.
- In the first home: a month's kWh per zone against the bill, within 2 %.

## Left to the builder

Names of files and functions, how statistics are read and cached, layout details after the mockups, and texts in the other languages.

## Later

Notices; months before the first reading typed in from bills (enough to compare with one-price tariffs); tariffs with hours published daily;
the price sensor made from this list, so that zones are written once.
