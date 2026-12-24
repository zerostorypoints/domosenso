"""The fictional tariff and solar forecast: lists for today and tomorrow, as such integrations publish them."""
from datetime import datetime, timedelta


def lists(day, spec):
    """`spec` is `energy_day` of states.yaml. {entity id: {attribute: list}} for the two days from `day`,
    a time-zoned midnight."""
    hours = [day + timedelta(hours=h) for h in range(48)]
    cheap = lambda hour: any(start <= hour < end for start, end in spec['cheap_hours'])
    prices = [{'time': t.isoformat(), 'price': spec['cheap'] if cheap(t.hour) else spec['price']} for t in hours]
    rise, peak, height = spec['sunrise'], spec['noon'], spec['peak_kw']
    sun = [{'period_start': t.isoformat(),
            'pv_estimate': round(max(0, height * (1 - ((t.hour + 0.5 - peak) / (peak - rise)) ** 2)), 2)} for t in hours]
    return {
        'sensor.tariff_total_price': {'prices': prices},
        'sensor.solar_forecast_today': {'detailedHourly': sun[:24]},
        'sensor.solar_forecast_tomorrow': {'detailedHourly': sun[24:]},
    }


def midnight(now: datetime) -> datetime:
    return now.replace(hour=0, minute=0, second=0, microsecond=0)
