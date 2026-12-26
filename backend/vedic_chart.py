"""Sidereal Lahiri (Chitrapaksha) Vedic Birth Chart engine for Karnataka / Mysore style Kundali.

Computes Julian Day, Lahiri Ayanamsha, Sun/Moon/Planetary Sidereal longitudes,
Ascendant (Lagna), Rashi Chakra (D1), Navamsha Chakra (D9), Panchanga
(Vara, Tithi, Nakshatra + Pada, Yoga, Karana), Vimshottari Mahadasha at birth,
and traditional Karnataka/Mysore Namakarana Akshara (naming syllables).
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

# 12 Rashis (Zodiac signs) with Sanskrit/English and Kannada names
RASHIS = [
    {"index": 0, "number": 1, "sanskrit": "Mesha", "english": "Aries", "kannada": "ಮೇಷ", "lord": "Mangala (Mars)"},
    {"index": 1, "number": 2, "sanskrit": "Vrishabha", "english": "Taurus", "kannada": "ವೃಷಭ", "lord": "Shukra (Venus)"},
    {"index": 2, "number": 3, "sanskrit": "Mithuna", "english": "Gemini", "kannada": "ಮಿಥುನ", "lord": "Budha (Mercury)"},
    {"index": 3, "number": 4, "sanskrit": "Karkataka", "english": "Cancer", "kannada": "ಕರ್ಕಾಟಕ", "lord": "Chandra (Moon)"},
    {"index": 4, "number": 5, "sanskrit": "Simha", "english": "Leo", "kannada": "ಸಿಂಹ", "lord": "Surya (Sun)"},
    {"index": 5, "number": 6, "sanskrit": "Kanya", "english": "Virgo", "kannada": "ಕನ್ಯಾ", "lord": "Budha (Mercury)"},
    {"index": 6, "number": 7, "sanskrit": "Tula", "english": "Libra", "kannada": "ತುಲಾ", "lord": "Shukra (Venus)"},
    {"index": 7, "number": 8, "sanskrit": "Vrishchika", "english": "Scorpio", "kannada": "ವೃಶ್ಚಿಕ", "lord": "Mangala (Mars)"},
    {"index": 8, "number": 9, "sanskrit": "Dhanu", "english": "Sagittarius", "kannada": "ಧನು", "lord": "Guru (Jupiter)"},
    {"index": 9, "number": 10, "sanskrit": "Makara", "english": "Capricorn", "kannada": "ಮಕರ", "lord": "Shani (Saturn)"},
    {"index": 10, "number": 11, "sanskrit": "Kumbha", "english": "Aquarius", "kannada": "ಕುಂಭ", "lord": "Shani (Saturn)"},
    {"index": 11, "number": 12, "sanskrit": "Meena", "english": "Pisces", "kannada": "ಮೀನ", "lord": "Guru (Jupiter)"},
]

# 27 Nakshatras with Kannada names, Dasha lord, Dasha years, and 4 Pada Namakarana syllables
NAKSHATRAS = [
    ("Ashwini", "ಅಶ್ವಿನಿ", "Ketu", 7, ["Chu", "Che", "Cho", "La"]),
    ("Bharani", "ಭರಣಿ", "Shukra (Venus)", 20, ["Li", "Lu", "Le", "Lo"]),
    ("Krittika", "ಕೃತ್ತಿಕಾ", "Surya (Sun)", 6, ["A", "Ee", "U", "Ea"]),
    ("Rohini", "ರೋಹಿಣಿ", "Chandra (Moon)", 10, ["O", "Va", "Vi", "Vu"]),
    ("Mrigashira", "ಮೃಗಶಿರಾ", "Mangala (Mars)", 7, ["Ve", "Vo", "Ka", "Ki"]),
    ("Ardra", "ಆರ್ದ್ರಾ", "Rahu", 18, ["Ku", "Gha", "Nga", "Chha"]),
    ("Punarvasu", "ಪುನರ್ವಸು", "Guru (Jupiter)", 16, ["Ke", "Ko", "Ha", "Hi"]),
    ("Pushya", "ಪುಷ್ಯ", "Shani (Saturn)", 19, ["Hu", "He", "Ho", "Da"]),
    ("Ashlesha", "ಆಶ್ಲೇಷಾ", "Budha (Mercury)", 17, ["Di", "Du", "De", "Do"]),
    ("Magha", "ಮಘಾ", "Ketu", 7, ["Ma", "Mi", "Mu", "Me"]),
    ("Purva Phalguni", "ಪೂರ್ವ ಫಲ್ಗುಣಿ", "Shukra (Venus)", 20, ["Mo", "Ta", "Ti", "Tu"]),
    ("Uttara Phalguni", "ಉತ್ತರ ಫಲ್ಗುಣಿ", "Surya (Sun)", 6, ["Te", "To", "Pa", "Pi"]),
    ("Hasta", "ಹಸ್ತ", "Chandra (Moon)", 10, ["Pu", "Sha", "Na", "Tha"]),
    ("Chitra", "ಚಿತ್ರಾ", "Mangala (Mars)", 7, ["Pe", "Po", "Ra", "Ri"]),
    ("Swati", "ಸ್ವಾತಿ", "Rahu", 18, ["Ru", "Re", "Ro", "Ta"]),
    ("Vishakha", "ವಿಶಾಖಾ", "Guru (Jupiter)", 16, ["Ti", "Tu", "Te", "To"]),
    ("Anuradha", "ಅನುರಾಧಾ", "Shani (Saturn)", 19, ["Na", "Ni", "Nu", "Ne"]),
    ("Jyeshtha", "ಜ್ಯೇಷ್ಠಾ", "Budha (Mercury)", 17, ["No", "Ya", "Yi", "Yu"]),
    ("Moola", "ಮೂಲ", "Ketu", 7, ["Ye", "Yo", "Bha", "Bhi"]),
    ("Purva Ashadha", "ಪೂರ್ವಾಷಾಢ", "Shukra (Venus)", 20, ["Bhu", "Dha", "Pha", "Dha"]),
    ("Uttara Ashadha", "ಉತ್ತರಾಷಾಢ", "Surya (Sun)", 6, ["Bhe", "Bho", "Ja", "Ji"]),
    ("Shravana", "ಶ್ರವಣ", "Chandra (Moon)", 10, ["Khi", "Khu", "Khe", "Kho"]),
    ("Dhanishta", "ಧನಿಷ್ಠಾ", "Mangala (Mars)", 7, ["Ga", "Gi", "Gu", "Ge"]),
    ("Shatabhisha", "ಶತಭಿಷಾ", "Rahu", 18, ["Go", "Sa", "Si", "Su"]),
    ("Purva Bhadrapada", "ಪೂರ್ವಾಭಾದ್ರ", "Guru (Jupiter)", 16, ["Se", "So", "Da", "Di"]),
    ("Uttara Bhadrapada", "ಉತ್ತರಾಭಾದ್ರ", "Shani (Saturn)", 19, ["Du", "Tha", "Jha", "Da"]),
    ("Revati", "ರೇವತಿ", "Budha (Mercury)", 17, ["De", "Do", "Cha", "Chi"]),
]

TITHI_NAMES = [
    "Pratipada", "Dwitiya", "Tritiya", "Chaturthi", "Panchami",
    "Shashthi", "Saptami", "Ashtami", "Navami", "Dashami",
    "Ekadashi", "Dwadashi", "Trayodashi", "Chaturdashi", "Purnima",
]

YOGA_NAMES = [
    "Vishkambha", "Priti", "Ayushman", "Saubhagya", "Shobhana", "Atiganda",
    "Sukarma", "Dhriti", "Shoola", "Ganda", "Vriddhi", "Dhruva", "Vyaghata",
    "Harshana", "Vajra", "Siddhi", "Vyatipata", "Variyan", "Parigha",
    "Shiva", "Siddha", "Sadhya", "Shubha", "Shukla", "Brahma", "Indra", "Vaidhriti",
]

MOVABLE_KARANAS = ["Bava", "Balava", "Kaulava", "Taitila", "Garaja", "Vanija", "Vishti"]

VARA_MAP = {
    0: ("Somavara", "ಸೋಮವಾರ", "Monday"),
    1: ("Mangalavara", "ಮಂಗಳವಾರ", "Tuesday"),
    2: ("Budhavara", "ಬುಧವಾರ", "Wednesday"),
    3: ("Guruvara", "ಗುರುವಾರ", "Thursday"),
    4: ("Shukravara", "ಶುಕ್ರವಾರ", "Friday"),
    5: ("Shanivara", "ಶನಿವಾರ", "Saturday"),
    6: ("Bhanuvara", "ಭಾನುವಾರ", "Sunday"),
}

# Common delivery cities across Karnataka, India, USA, UK, Europe, Australia & Singapore
CITY_COORDS: dict[str, tuple[float, float]] = {
    "mysuru": (12.2958, 76.6394),
    "mysore": (12.2958, 76.6394),
    "bengaluru": (12.9716, 77.5946),
    "bangalore": (12.9716, 77.5946),
    "mangaluru": (12.9141, 74.8560),
    "mangalore": (12.9141, 74.8560),
    "hubballi": (15.3647, 75.1240),
    "hubli": (15.3647, 75.1240),
    "dharwad": (15.4589, 75.0078),
    "udupi": (13.3409, 74.7421),
    "shivamogga": (13.9299, 75.5681),
    "shimoga": (13.9299, 75.5681),
    "tumakuru": (13.3379, 77.1173),
    "hassan": (13.0033, 76.1004),
    "mandya": (12.5218, 76.8951),
    "belagavi": (15.8497, 74.4977),
    "belgaum": (15.8497, 74.4977),
    "kalaburagi": (17.3297, 76.8343),
    "davangere": (14.4644, 75.9218),
    "chennai": (13.0827, 80.2707),
    "hyderabad": (17.3850, 78.4867),
    "mumbai": (19.0760, 72.8777),
    "pune": (18.5204, 73.8567),
    "delhi": (28.6139, 77.2090),
    "new delhi": (28.6139, 77.2090),
    "kolkata": (22.5726, 88.3639),
    "kochi": (9.9312, 76.2673),
    "ahmedabad": (23.0225, 72.5714),
    "mountain view": (37.3861, -122.0839),
    "san jose": (37.3382, -121.8863),
    "san francisco": (37.7749, -122.4194),
    "sunnyvale": (37.3688, -122.0363),
    "fremont": (37.5485, -121.9886),
    "santa clara": (37.3541, -121.9552),
    "palo alto": (37.4419, -122.1430),
    "seattle": (47.6062, -122.3321),
    "bellevue": (47.6101, -122.2015),
    "redmond": (47.6740, -122.1215),
    "new york": (40.7128, -74.0060),
    "jersey city": (40.7178, -74.0431),
    "edison": (40.5187, -74.4121),
    "austin": (30.2672, -97.7431),
    "dallas": (32.7767, -96.7970),
    "plano": (33.0198, -96.6989),
    "houston": (29.7604, -95.3698),
    "chicago": (41.8781, -87.6298),
    "boston": (42.3601, -71.0589),
    "atlanta": (33.7490, -84.3880),
    "los angeles": (34.0522, -118.2437),
    "san diego": (32.7157, -117.1611),
    "phoenix": (33.4484, -112.0740),
    "denver": (39.7392, -104.9903),
    "washington": (38.9072, -77.0369),
    "london": (51.5072, -0.1276),
    "toronto": (43.6532, -79.3832),
    "vancouver": (49.2827, -123.1207),
    "sydney": (-33.8688, 151.2093),
    "melbourne": (-37.8136, 144.9631),
    "singapore": (1.3521, 103.8198),
    "dubai": (25.2048, 55.2708),
    "berlin": (52.5200, 13.4050),
    "munich": (48.1351, 11.5820),
}


def resolve_coordinates(
    city: str,
    country: str,
    latitude: float | None = None,
    longitude: float | None = None,
) -> tuple[float, float, str]:
    """Return (lat, lon, source_label) using provided coordinates or built-in city lookup."""
    if latitude is not None and longitude is not None:
        return (latitude, longitude, "exact")

    c_norm = city.strip().lower()
    for name, coords in CITY_COORDS.items():
        if name in c_norm:
            return (coords[0], coords[1], "city_lookup")

    # Country fallback coordinates
    country_norm = country.strip().lower()
    if "india" in country_norm:
        return (12.9716, 77.5946, "country_fallback_karnataka")
    if any(k in country_norm for k in ("united states", "usa", "u.s.")):
        return (37.3861, -122.0839, "country_fallback_us")
    if "uk" in country_norm or "united kingdom" in country_norm:
        return (51.5072, -0.1276, "country_fallback_uk")
    if "canada" in country_norm:
        return (43.6532, -79.3832, "country_fallback_ca")
    return (12.2958, 76.6394, "default_mysuru")


def _norm360(deg: float) -> float:
    return deg % 360.0


def _julian_day(dt_utc: datetime) -> float:
    year = dt_utc.year
    month = dt_utc.month
    day = dt_utc.day + (
        dt_utc.hour + dt_utc.minute / 60.0 + dt_utc.second / 3600.0
    ) / 24.0
    if month <= 2:
        year -= 1
        month += 12
    a = year // 100
    b = 2 - a + (a // 4)
    return (
        math.floor(365.25 * (year + 4716))
        + math.floor(30.6001 * (month + 1))
        + day
        + b
        - 1524.5
    )


def _lahiri_ayanamsha(jd: float) -> float:
    """Chitrapaksha (Lahiri) Ayanamsha in degrees."""
    t = (jd - 2451545.0) / 36525.0
    # 23° 51' 11.76" at J2000.0 + precession (~50.290966"/yr)
    return 23.853267 + 1.396971 * t + 0.000308 * (t ** 2)


def _sun_tropical_lon(jd: float) -> float:
    t = (jd - 2451545.0) / 36525.0
    l0 = _norm360(280.46646 + 36000.76983 * t + 0.0003032 * t * t)
    m = math.radians(_norm360(357.52911 + 35999.05029 * t - 0.0001537 * t * t))
    c = (
        (1.914602 - 0.004817 * t - 0.000014 * t * t) * math.sin(m)
        + (0.019993 - 0.000101 * t) * math.sin(2 * m)
        + 0.000289 * math.sin(3 * m)
    )
    omega = math.radians(125.04 - 1934.136 * t)
    return _norm360(l0 + c - 0.00569 - 0.00478 * math.sin(omega))


def _moon_tropical_lon(jd: float) -> float:
    """Meeus Ch. 47 lunar ecliptic longitude (principal periodic terms)."""
    t = (jd - 2451545.0) / 36525.0
    l_prime = _norm360(
        218.3164477 + 481267.88123421 * t - 0.0015786 * t * t + t ** 3 / 538841.0
    )
    d = math.radians(_norm360(297.8501921 + 445267.1114034 * t - 0.0018819 * t * t))
    m = math.radians(_norm360(357.5291092 + 35999.0502909 * t - 0.0001536 * t * t))
    m_prime = math.radians(_norm360(134.9633964 + 477198.8675055 * t + 0.0087414 * t * t))
    f = math.radians(_norm360(93.2720950 + 483202.0175233 * t - 0.0036539 * t * t))
    e = 1.0 - 0.002516 * t - 0.0000074 * t * t

    terms = [
        (0, 0, 1, 0, 6288774),
        (2, 0, -1, 0, 1274027),
        (2, 0, 0, 0, 658314),
        (0, 0, 2, 0, 213618),
        (0, 1, 0, 0, -185116),
        (0, 0, 0, 2, -114332),
        (2, 0, -2, 0, 58793),
        (2, -1, -1, 0, 57066),
        (2, 0, 1, 0, 53322),
        (2, -1, 0, 0, 45758),
        (0, 1, -1, 0, -40923),
        (1, 0, 0, 0, -34720),
        (0, 1, 1, 0, -30383),
        (2, 0, 0, -2, 15327),
        (0, 0, 1, 2, -12528),
        (0, 0, 1, -2, 10980),
        (4, 0, -1, 0, 10675),
        (0, 0, 3, 0, 10034),
        (4, 0, -2, 0, 8548),
        (2, 1, -1, 0, -7888),
        (2, 1, 0, 0, -6766),
        (1, 0, -1, 0, -5163),
        (1, 1, 0, 0, 4987),
        (2, -1, 1, 0, 4036),
    ]
    sigma_l = 0.0
    for cd, cm, cmp, cf, coeff in terms:
        e_factor = (e ** abs(cm)) if cm != 0 else 1.0
        sigma_l += coeff * e_factor * math.sin(cd * d + cm * m + cmp * m_prime + cf * f)

    return _norm360(l_prime + sigma_l / 1_000_000.0)


def _rahu_tropical_lon(jd: float) -> float:
    """Mean ascending lunar node (Rahu) tropical longitude."""
    t = (jd - 2451545.0) / 36525.0
    return _norm360(125.04452 - 1934.136261 * t + 0.0020708 * t * t)


@dataclass(frozen=True)
class OrbitalElements:
    a: float
    e: float
    inc: float
    omega_node: float
    w_bar: float
    l0: float
    da: float
    de: float
    dinc: float
    domega: float
    dw_bar: float
    dl: float


# J2000 mean Keplerian elements (Standish / JPL)
PLANET_ELEMENTS: dict[str, OrbitalElements] = {
    "Earth": OrbitalElements(1.00000261, 0.01671123, -0.00001531, 0.0, 102.93768193, 100.46457166, 0.00000562, -0.00004392, -0.01294668, 0.0, 0.32327364, 35999.37244981),
    "Budha": OrbitalElements(0.38709927, 0.20563593, 7.00497902, 48.33076593, 77.45779628, 252.25032350, 0.00000037, 0.00001906, -0.00594749, -0.12534081, 0.16047689, 149472.67411175),
    "Shukra": OrbitalElements(0.72333566, 0.00677672, 3.39467605, 76.67984255, 131.60246718, 181.97909950, 0.00000390, -0.00004107, -0.00078890, -0.27769418, 0.00268329, 58517.81538729),
    "Mangala": OrbitalElements(1.52371034, 0.09339410, 1.84969142, 49.55953891, -23.94362959, -4.55343205, 0.00001847, 0.00007882, -0.00813131, -0.29257343, 0.44441088, 19140.30268499),
    "Guru": OrbitalElements(5.20288700, 0.04838624, 1.30439695, 100.47390909, 14.72847983, 34.39644051, -0.00011607, -0.00013253, -0.00183714, 0.20469106, 0.21252668, 3034.74612775),
    "Shani": OrbitalElements(9.53667594, 0.05386179, 2.48599187, 113.66242448, 92.59887831, 49.95424423, -0.00125060, -0.00050991, 0.00193609, -0.28867794, -0.41897216, 1222.49362201),
}


def _helio_xyz(el: OrbitalElements, jd: float) -> tuple[float, float, float]:
    t = (jd - 2451545.0) / 36525.0
    a = el.a + el.da * t
    e = el.e + el.de * t
    inc = math.radians(el.inc + el.dinc * t)
    om = math.radians(el.omega_node + el.domega * t)
    w_bar = el.w_bar + el.dw_bar * t
    l_deg = el.l0 + el.dl * t
    w = math.radians(w_bar - (el.omega_node + el.domega * t))
    m_deg = (l_deg - w_bar + 180.0) % 360.0 - 180.0
    m = math.radians(m_deg)

    # Solve Kepler's equation E - e*sin(E) = M
    ecc_anom = m + e * math.sin(m)
    for _ in range(8):
        delta = (ecc_anom - e * math.sin(ecc_anom) - m) / (1.0 - e * math.cos(ecc_anom))
        ecc_anom -= delta

    x_orb = a * (math.cos(ecc_anom) - e)
    y_orb = a * math.sqrt(1.0 - e * e) * math.sin(ecc_anom)

    cos_om, sin_om = math.cos(om), math.sin(om)
    cos_w, sin_w = math.cos(w), math.sin(w)
    cos_i, sin_i = math.cos(inc), math.sin(inc)

    x_ecl = (cos_w * cos_om - sin_w * sin_om * cos_i) * x_orb + (-sin_w * cos_om - cos_w * sin_om * cos_i) * y_orb
    y_ecl = (cos_w * sin_om + sin_w * cos_om * cos_i) * x_orb + (-sin_w * sin_om + cos_w * cos_om * cos_i) * y_orb
    z_ecl = (sin_w * sin_i) * x_orb + (cos_w * sin_i) * y_orb
    return (x_ecl, y_ecl, z_ecl)


def _planet_geocentric_tropical_lon(name: str, jd: float) -> float:
    ex, ey, _ = _helio_xyz(PLANET_ELEMENTS["Earth"], jd)
    px, py, _ = _helio_xyz(PLANET_ELEMENTS[name], jd)
    return _norm360(math.degrees(math.atan2(py - ey, px - ex)))


def _ascendant_tropical_lon(jd: float, lat_deg: float, lon_deg: float) -> float:
    """Compute tropical Ascendant (Lagna) longitude in degrees (east longitude positive)."""
    t = (jd - 2451545.0) / 36525.0
    gmst = _norm360(
        280.46061837
        + 360.98564736629 * (jd - 2451545.0)
        + 0.000387933 * t * t
        - (t ** 3) / 38710000.0
    )
    lst = math.radians(_norm360(gmst + lon_deg))
    eps = math.radians(23.4392911 - 0.0130042 * t)
    lat = math.radians(lat_deg)

    y = math.cos(lst)
    x = -(math.sin(lst) * math.cos(eps) + math.tan(lat) * math.sin(eps))
    return _norm360(math.degrees(math.atan2(y, x)))


def _navamsha_rashi_index(sidereal_lon: float) -> int:
    """Calculate D9 Navamsha sign index (0=Mesha..11=Meena)."""
    rashi_idx = int(sidereal_lon // 30.0) % 12
    pada_in_sign = int((sidereal_lon % 30.0) // (30.0 / 9.0))  # 0..8
    # Movable(0,3,6,9)->start self; Fixed(1,4,7,10)->start 9th; Dual(2,5,8,11)->start 5th
    mod3 = rashi_idx % 3
    if mod3 == 0:
        start = rashi_idx
    elif mod3 == 1:
        start = (rashi_idx + 8) % 12
    else:
        start = (rashi_idx + 4) % 12
    return (start + pada_in_sign) % 12


def _format_deg_in_sign(sidereal_lon: float) -> str:
    deg_in_sign = sidereal_lon % 30.0
    d = int(deg_in_sign)
    m = int((deg_in_sign - d) * 60)
    return f"{d:02d}°{m:02d}'"


def compute_karnataka_mysore_chart(
    birth_datetime_iso: str,
    city: str,
    country: str,
    latitude: float | None = None,
    longitude: float | None = None,
    birth_timezone: str | None = None,
) -> dict:
    """Compute complete Sidereal Lahiri Karnataka/Mysore birth chart data."""
    dt_parsed = datetime.fromisoformat(birth_datetime_iso.replace("Z", "+00:00"))
    if dt_parsed.tzinfo is None:
        dt_parsed = dt_parsed.replace(tzinfo=timezone.utc)
    dt_utc = dt_parsed.astimezone(timezone.utc)
    dt_local = dt_utc
    if birth_timezone:
        try:
            dt_local = dt_utc.astimezone(ZoneInfo(birth_timezone))
        except (ZoneInfoNotFoundError, ValueError):
            dt_local = dt_parsed

    lat, lon, coord_source = resolve_coordinates(city, country, latitude, longitude)
    jd = _julian_day(dt_utc)
    ayanamsha = _lahiri_ayanamsha(jd)

    # Sidereal longitudes
    lagna_lon = _norm360(_ascendant_tropical_lon(jd, lat, lon) - ayanamsha)
    sun_lon = _norm360(_sun_tropical_lon(jd) - ayanamsha)
    moon_lon = _norm360(_moon_tropical_lon(jd) - ayanamsha)
    rahu_lon = _norm360(_rahu_tropical_lon(jd) - ayanamsha)
    ketu_lon = _norm360(rahu_lon + 180.0)

    raw_planets = [
        ("Surya", "Sun", "ಸೂರ್ಯ", "Su", sun_lon, False),
        ("Chandra", "Moon", "ಚಂದ್ರ", "Mo", moon_lon, False),
    ]
    planet_meta = [
        ("Mangala", "Mars", "ಮಂಗಳ", "Ma"),
        ("Budha", "Mercury", "ಬುಧ", "Me"),
        ("Guru", "Jupiter", "ಗುರು", "Ju"),
        ("Shukra", "Venus", "ಶುಕ್ರ", "Ve"),
        ("Shani", "Saturn", "ಶನಿ", "Sa"),
    ]
    for sanskrit, english, kannada, code in planet_meta:
        p_lon = _norm360(_planet_geocentric_tropical_lon(sanskrit, jd) - ayanamsha)
        p_lon_next = _norm360(_planet_geocentric_tropical_lon(sanskrit, jd + 1.0) - ayanamsha)
        diff = (p_lon_next - p_lon + 180.0) % 360.0 - 180.0
        raw_planets.append((sanskrit, english, kannada, code, p_lon, diff < 0))

    raw_planets.append(("Rahu", "North Node", "ರಾಹು", "Ra", rahu_lon, True))
    raw_planets.append(("Ketu", "South Node", "ಕೇತು", "Ke", ketu_lon, True))

    def _nakshatra_info(lon_deg: float) -> tuple[str, str, int, str, int, str]:
        span = 360.0 / 27.0
        idx = int(lon_deg // span) % 27
        rem = lon_deg - idx * span
        pada = min(4, int(rem // (span / 4.0)) + 1)
        name, kn, lord, years, syllables = NAKSHATRAS[idx]
        return (name, kn, pada, lord, years, syllables[pada - 1])

    lagna_rashi_idx = int(lagna_lon // 30.0) % 12
    lagna_navamsha_idx = _navamsha_rashi_index(lagna_lon)
    lagna_nak = _nakshatra_info(lagna_lon)

    planets_out = []
    rashi_houses: dict[int, list[str]] = {i: [] for i in range(12)}
    navamsha_houses: dict[int, list[str]] = {i: [] for i in range(12)}

    rashi_houses[lagna_rashi_idx].append("Lagna")
    navamsha_houses[lagna_navamsha_idx].append("Lagna")

    for sanskrit, english, kannada, code, p_lon, retro in raw_planets:
        r_idx = int(p_lon // 30.0) % 12
        n_idx = _navamsha_rashi_index(p_lon)
        nak_name, nak_kn, pada, _, _, _ = _nakshatra_info(p_lon)
        house_num = ((r_idx - lagna_rashi_idx) % 12) + 1
        label = f"{sanskrit}{' (R)' if retro and sanskrit not in ('Rahu', 'Ketu') else ''}"
        rashi_houses[r_idx].append(label)
        navamsha_houses[n_idx].append(sanskrit)
        planets_out.append(
            {
                "name": sanskrit,
                "english_name": english,
                "kannada_name": kannada,
                "short_code": code,
                "rashi_index": r_idx,
                "rashi_name": RASHIS[r_idx]["sanskrit"],
                "rashi_kannada": RASHIS[r_idx]["kannada"],
                "navamsha_rashi_index": n_idx,
                "navamsha_rashi_name": RASHIS[n_idx]["sanskrit"],
                "degree": _format_deg_in_sign(p_lon),
                "house_from_lagna": house_num,
                "nakshatra": nak_name,
                "nakshatra_kannada": nak_kn,
                "pada": pada,
                "retrograde": retro,
            }
        )

    # Panchanga elements
    moon_rashi = RASHIS[int(moon_lon // 30.0) % 12]
    lagna_rashi = RASHIS[lagna_rashi_idx]
    m_nak_name, m_nak_kn, m_pada, dasha_lord, dasha_total_yrs, pada_syllable = _nakshatra_info(moon_lon)

    # Vimshottari Mahadasha balance at birth
    nak_span = 360.0 / 27.0
    frac_elapsed = (moon_lon % nak_span) / nak_span
    bal_years_float = dasha_total_yrs * (1.0 - frac_elapsed)
    bal_yrs = int(bal_years_float)
    bal_months = int((bal_years_float - bal_yrs) * 12)
    dasha_balance = f"{dasha_lord} Mahadasha — {bal_yrs}y {bal_months}m remaining"

    # Tithi (Moon - Sun) / 12°
    diff_ms = _norm360(moon_lon - sun_lon)
    tithi_idx = int(diff_ms // 12.0)  # 0..29
    paksha = "Shukla Paksha" if tithi_idx < 15 else "Krishna Paksha"
    if tithi_idx == 29:
        tithi_name = "Amavasya"
    else:
        tithi_name = TITHI_NAMES[tithi_idx % 15]
    tithi_full = f"{paksha} {tithi_name}"

    # Yoga (Moon + Sun) / (360/27)
    yoga_idx = int(_norm360(moon_lon + sun_lon) // nak_span) % 27
    yoga_name = YOGA_NAMES[yoga_idx]

    # Karana (half-tithi, 6° each)
    karana_num = int(diff_ms // 6.0)  # 0..59
    if karana_num == 0:
        karana_name = "Kimstughna"
    elif karana_num == 57:
        karana_name = "Shakuni"
    elif karana_num == 58:
        karana_name = "Chatushpada"
    elif karana_num == 59:
        karana_name = "Naga"
    else:
        karana_name = MOVABLE_KARANAS[(karana_num - 1) % 7]

    vara_sa, vara_kn, vara_en = VARA_MAP[dt_local.weekday()]

    # Naming syllables for the birth Nakshatra (highlight birth Pada first)
    nak_idx = int(moon_lon // nak_span) % 27
    all_nak_syllables = NAKSHATRAS[nak_idx][4]

    rashi_chart_boxes = [
        {
            "rashi_index": r["index"],
            "rashi_sanskrit": r["sanskrit"],
            "rashi_english": r["english"],
            "rashi_kannada": r["kannada"],
            "is_lagna": r["index"] == lagna_rashi_idx,
            "is_moon_rashi": r["index"] == moon_rashi["index"],
            "occupants": rashi_houses[r["index"]],
        }
        for r in RASHIS
    ]

    navamsha_chart_boxes = [
        {
            "rashi_index": r["index"],
            "rashi_sanskrit": r["sanskrit"],
            "rashi_english": r["english"],
            "rashi_kannada": r["kannada"],
            "is_lagna": r["index"] == lagna_navamsha_idx,
            "is_moon_rashi": False,
            "occupants": navamsha_houses[r["index"]],
        }
        for r in RASHIS
    ]

    return {
        "style": "Karnataka / Mysore Style (South Indian Sidereal Lahiri)",
        "ayanamsha": f"Lahiri (Chitrapaksha) · {ayanamsha:.2f}°",
        "coordinates": {
            "latitude": round(lat, 4),
            "longitude": round(lon, 4),
            "source": coord_source,
        },
        "panchanga": {
            "vara": f"{vara_sa} ({vara_kn} · {vara_en})",
            "tithi": tithi_full,
            "nakshatra": f"{m_nak_name} ({m_nak_kn})",
            "nakshatra_pada": m_pada,
            "janma_rashi": f"{moon_rashi['sanskrit']} ({moon_rashi['kannada']} · {moon_rashi['english']})",
            "lagna": f"{lagna_rashi['sanskrit']} ({lagna_rashi['kannada']} · {lagna_rashi['english']})",
            "lagna_degree": _format_deg_in_sign(lagna_lon),
            "lagna_nakshatra": f"{lagna_nak[0]} Pada {lagna_nak[2]}",
            "yoga": yoga_name,
            "karana": karana_name,
            "vimshottari_dasha_at_birth": dasha_balance,
            "namakarana_pada_syllable": pada_syllable,
            "namakarana_all_syllables": all_nak_syllables,
        },
        "rashi_chart": rashi_chart_boxes,
        "navamsha_chart": navamsha_chart_boxes,
        "planets": planets_out,
    }
