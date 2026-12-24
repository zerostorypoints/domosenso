# Does utility_meter follow Home Assistant's cost sensor?

For SPEC-100, 2026-12-24. A throwaway Home Assistant 2026.12.2 container with a `total_increasing` kWh
counter, a price entity, both in the Energy preferences, and a daily `utility_meter` with its default
options on the cost sensor Home Assistant makes.

| step | cost sensor | meter of the day | expected |
|---|---|---|---|
| counter 0 to 10 at 1.00 | 10.0 | 10.0 | 10.0 |
| 1 kWh at 1.00 | 11.0 | 11.0 | 11.0 |
| price 0.50, 2 kWh | 12.0 | 12.0 | 12.0 |
| restart | 0.0 | 12.0 | 12.0 |
| 1 kWh at 0.50 | 0.5 | 12.5 | 12.5 |
| counter back to 0, 1 kWh at 0.50 | 0.5 | 13.0 | 13.0 |

Verdict: it does. The cost sensor starts again at 0 after every restart, the meter goes on. The input `cost`
stays a list of cost sensors. From the source, not measured: energy used while Home Assistant is stopped
is not in the meter, and a negative buying price is not subtracted.
