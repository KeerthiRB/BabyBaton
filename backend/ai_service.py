from __future__ import annotations

import logging
import os
from typing import Any

from datetime import datetime, timezone

from google import genai
from google.genai import types

from .schemas import (
    AskRequest,
    AskResponse,
    AskStructuredSchema,
    BirthChartInsightSchema,
    BirthChartRequest,
    BirthChartResponse,
    DoctorSummaryRequest,
    DoctorSummaryResponse,
    DoctorSummaryStructuredSchema,
    FamilyProfileInput,
    GeneratePlanResponse,
    GeneratedPlanSchema,
    GeneratedStageSchema,
    GeneratedTaskSchema,
)
from .vedic_chart import compute_karnataka_mysore_chart

logger = logging.getLogger("babybaton.ai")

MEDICAL_DISCLAIMER = (
    "Informational guidance only: BabyBaton checklists and care suggestions are not a "
    "substitute for medical advice from your OB-GYN, midwife, or pediatrician, nor formal "
    "legal/immigration counsel. Always confirm urgent medical symptoms with your care team "
    "and verify official filing requirements with local authorities."
)

DEFAULT_GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")


def _get_gemini_client() -> genai.Client | None:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    return genai.Client(api_key=api_key)


def _format_profile_context(profile: FamilyProfileInput) -> str:
    baby_label = profile.baby_name.strip() or "Newborn"
    status_label = "Already born" if profile.is_baby_born else "Expecting (pre-delivery)"
    hospital = profile.delivery_hospital.strip() or "Not specified yet"
    citizenship = (
        profile.citizenship_visa_context.strip()
        or "Standard local birth registration (no cross-border visa context specified)"
    )
    household = (
        profile.household_care_setup.strip()
        or "Parents managing care together at home"
    )
    return (
        f"Family Name: {profile.family_name}\n"
        f"Baby Name: {baby_label}\n"
        f"Status: {status_label} (Due/Birth Date: {profile.due_or_birth_date})\n"
        f"Delivery Location: {profile.delivery_city}, {profile.delivery_country}\n"
        f"Delivery Hospital: {hospital}\n"
        f"Citizenship / Visa / Travel Context: {citizenship}\n"
        f"Household & Caregiver Setup: {household}\n"
        f"Feeding Preference: {profile.feeding_preference}\n"
    )


def generate_phased_plan(profile: FamilyProfileInput) -> GeneratePlanResponse:
    """Generate 4 tailored pre-delivery to newborn care stages via Gemini Structured Outputs."""
    client = _get_gemini_client()
    if client is None:
        logger.info("GEMINI_API_KEY not configured; returning situational template plan.")
        return GeneratePlanResponse(
            ai_source="situational_template",
            model="situational-template-v1",
            stages=_build_situational_fallback_stages(profile),
            disclaimer=MEDICAL_DISCLAIMER,
        )

    system_instruction = (
        "You are BabyBaton, an expert, empathetic perinatal organizer and family care planner. "
        "Generate an actionable, calm, crystal-clear 4-stage plan tailored specifically to the "
        "family's delivery city/country, hospital, citizenship/visa/travel needs, and household "
        "caregivers (such as grandparents or helpers). "
        "Include concrete timelines and exact required document lists for every paperwork step. "
        "Never diagnose medical conditions or prescribe medications; keep newborn care guidance "
        "aligned with safe-sleep and standard pediatric readiness practices."
    )

    prompt = (
        "Create a complete 4-stage BabyBaton checklist for this family:\n\n"
        f"{_format_profile_context(profile)}\n"
        "You MUST return exactly 4 stages in this exact stage_key order:\n"
        "1. stage_key='pre_delivery': 2–4 Weeks Before Delivery (Prep & Readiness) — 5 to 6 tasks covering hospital bags (mom, baby, partner), nursery/home setup, pediatrician selection, hospital pre-registration, car seat/transport readiness, and pre-filling official forms.\n"
        "2. stage_key='delivery_hospital': Delivery Day & Hospital Stay — 4 to 5 tasks covering admission steps, essential documents to carry, immediate newborn procedures, discharge checklist, and obtaining the hospital birth record/proof-of-birth letter.\n"
        "3. stage_key='post_birth_docs': Post-Birth Documentation & Legal — 5 to 6 tasks specifically tailored to their delivery country/city AND citizenship/visa context (e.g., local birth certificate, national ID/SSN, newborn passport, visa/OCI/consular registration, and health insurance enrollment) with realistic timelines and required_documents arrays.\n"
        "4. stage_key='newborn_routine': Newborn Daily Care Routine (Weeks 1–12+) — 4 to 5 tasks tailored to their feeding preference and household caregiver setup (e.g., smooth shift hand-offs with partner/grandparents, safe sleep, diaper/feed tracking, pediatrician checkups, vitamin drops).\n"
    )

    try:
        response = client.models.generate_content(
            model=DEFAULT_GEMINI_MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                response_mime_type="application/json",
                response_schema=GeneratedPlanSchema,
                temperature=0.35,
            ),
        )
        parsed = GeneratedPlanSchema.model_validate_json(response.text)
        return GeneratePlanResponse(
            ai_source="gemini",
            model=DEFAULT_GEMINI_MODEL,
            stages=parsed.stages,
            disclaimer=MEDICAL_DISCLAIMER,
        )
    except Exception as exc:
        logger.exception("Gemini generate_phased_plan failed; falling back gracefully: %s", exc)
        return GeneratePlanResponse(
            ai_source="situational_template",
            model=f"fallback-after-error ({DEFAULT_GEMINI_MODEL})",
            stages=_build_situational_fallback_stages(profile),
            disclaimer=MEDICAL_DISCLAIMER,
        )


def ask_babybaton(req: AskRequest) -> AskResponse:
    """Answer a contextual parent/caregiver question grounded in their family profile."""
    client = _get_gemini_client()
    if client is None:
        return _build_situational_fallback_answer(req)

    system_instruction = (
        "You are Ask BabyBaton, a calm, practical assistant helping expecting and new parents "
        "(and their family caregivers like partners or grandparents). "
        "Ground every answer in the family's saved location, hospital, citizenship/visa context, "
        "and care setup. Be concise, well-organized, and warm—parents are often reading at 3 AM "
        "on a phone. For medical questions, provide evidence-based general guidance and clearly "
        "note when to call their pediatrician or OB-GYN (never diagnose or prescribe)."
    )

    context_block = f"Context Type: {req.context_type}\n"
    if req.context_title:
        context_block += f"Active Item / Phase: {req.context_title}\n"
    if req.context_details:
        context_block += f"Additional Context: {req.context_details}\n"

    prompt = (
        f"Family Profile:\n{_format_profile_context(req.family_profile)}\n"
        f"{context_block}\n"
        f"Parent / Caregiver Question:\n{req.question}"
    )

    try:
        response = client.models.generate_content(
            model=DEFAULT_GEMINI_MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                response_mime_type="application/json",
                response_schema=AskStructuredSchema,
                temperature=0.3,
            ),
        )
        parsed = AskStructuredSchema.model_validate_json(response.text)
        return AskResponse(
            answer=parsed.answer,
            key_takeaways=parsed.key_takeaways,
            suggested_documents=parsed.suggested_documents,
            ai_source="gemini",
            model=DEFAULT_GEMINI_MODEL,
            disclaimer=MEDICAL_DISCLAIMER,
        )
    except Exception as exc:
        logger.exception("Gemini ask_babybaton failed; falling back gracefully: %s", exc)
        return _build_situational_fallback_answer(req)


def _build_situational_fallback_stages(profile: FamilyProfileInput) -> list[GeneratedStageSchema]:
    """Location- and citizenship-aware structured plan used when GEMINI_API_KEY is not set."""
    city = profile.delivery_city.strip()
    country = profile.delivery_country.strip()
    hospital = profile.delivery_hospital.strip() or f"your {city} delivery hospital"
    visa_text = profile.citizenship_visa_context.lower()
    country_lower = country.lower()
    household_text = profile.household_care_setup.strip() or "your family care team"

    is_us = any(tok in country_lower for tok in ["united states", "usa", "u.s.", "us"])
    is_india = "india" in country_lower
    needs_oci_or_nri = any(
        tok in visa_text for tok in ["indian", "india", "oci", "h-1b", "h1b", "nri", "visa", "passport"]
    )

    post_birth_tasks: list[GeneratedTaskSchema] = []
    if is_us:
        post_birth_tasks.extend(
            [
                GeneratedTaskSchema(
                    title=f"Order certified US Birth Certificate copies ({city})",
                    description=(
                        f"Request 3–4 certified copies from the {city} County Clerk/Vital Records office "
                        "as soon as the hospital files the birth record. Extra certified copies avoid delays "
                        "when applying for passports and visas in parallel."
                    ),
                    category="Vital Records",
                    priority="essential",
                    suggested_timeline="Weeks 1–3 after birth",
                    required_documents=["Hospital Proof of Birth Letter", "Parents' Government Photo IDs"],
                ),
                GeneratedTaskSchema(
                    title="Verify newborn Social Security Number (SSN) arrival",
                    description=(
                        "If requested on the hospital birth worksheet, the SSN card mails within 2–4 weeks. "
                        "Keep a secure digital scan for insurance and tax filings."
                    ),
                    category="National ID",
                    priority="essential",
                    suggested_timeline="Weeks 2–4 after birth",
                    required_documents=["Hospital Enumeration Receipt"],
                ),
                GeneratedTaskSchema(
                    title="Add newborn to health insurance (30-day QLE window)",
                    description=(
                        "Submit a Qualifying Life Event with your insurer or HR benefits portal using the "
                        "hospital proof of birth before the 30-day deadline so coverage applies retroactively from birth."
                    ),
                    category="Insurance",
                    priority="essential",
                    suggested_timeline="Within 14–30 days of birth",
                    required_documents=["Hospital Proof of Birth Letter", "Policy Member ID"],
                ),
            ]
        )
    elif is_india:
        post_birth_tasks.extend(
            [
                GeneratedTaskSchema(
                    title=f"Obtain municipal Birth Certificate in {city}",
                    description=(
                        f"Confirm {hospital} uploaded the birth record to the CRS / municipal portal, "
                        "finalize the baby's exact name, and download/collect multiple attested copies."
                    ),
                    category="Vital Records",
                    priority="essential",
                    suggested_timeline="Weeks 1–3 after birth",
                    required_documents=[
                        "Hospital Discharge Summary",
                        "Parents' Aadhaar & Passports",
                        "Marriage Certificate",
                    ],
                ),
                GeneratedTaskSchema(
                    title="Enroll newborn in family health insurance & pediatrician records",
                    description=(
                        "Notify your health insurer within their newborn addition window (often 15–30 days) "
                        "and keep the hospital immunization card organized for upcoming vaccines."
                    ),
                    category="Insurance & Health",
                    priority="essential",
                    suggested_timeline="Within 15–30 days of birth",
                    required_documents=["Hospital Discharge Summary", "Insurance Policy Copy"],
                ),
            ]
        )
    else:
        post_birth_tasks.extend(
            [
                GeneratedTaskSchema(
                    title=f"Register official Birth Certificate in {city}, {country}",
                    description=(
                        f"Submit the hospital birth notification to the local {city} civil registry "
                        "and order 3 certified copies for passport, healthcare, and travel paperwork."
                    ),
                    category="Vital Records",
                    priority="essential",
                    suggested_timeline="Weeks 1–3 after birth",
                    required_documents=[
                        "Hospital Birth Record",
                        "Parents' Passports / National IDs",
                        "Marriage Certificate (if applicable)",
                    ],
                ),
                GeneratedTaskSchema(
                    title="Enroll newborn in local healthcare / medical insurance",
                    description=(
                        "Register the baby with your public health system or private insurer within the "
                        "mandatory newborn enrollment window."
                    ),
                    category="Insurance & Health",
                    priority="essential",
                    suggested_timeline="Within 14–30 days of birth",
                    required_documents=["Hospital Proof of Birth", "Insurance / Health Card"],
                ),
            ]
        )

    if needs_oci_or_nri:
        post_birth_tasks.extend(
            [
                GeneratedTaskSchema(
                    title="Apply for newborn Passport (verify parent name spelling match)",
                    description=(
                        "Book a passport appointment as soon as the certified birth certificate arrives. "
                        "Ensure both parents attend (or bring notarized consent) and double-check that parent "
                        "names on the birth certificate match your passports letter-for-letter."
                    ),
                    category="Passport & Travel",
                    priority="essential",
                    suggested_timeline="Weeks 3–6 after birth",
                    required_documents=[
                        "Certified Birth Certificate",
                        "Newborn Passport Photo (plain white background)",
                        "Both Parents' Passports & Visa/Status Copies",
                        "Completed Passport Application Form",
                    ],
                ),
                GeneratedTaskSchema(
                    title="Prepare cross-border Visa / OCI / Consular travel clearance",
                    description=(
                        "Once the newborn passport is issued, submit the dependent visa, OCI card, or "
                        "consular birth registration package well ahead of international travel (allow 6–8 weeks)."
                    ),
                    category="Cross-Border Visa",
                    priority="recommended",
                    suggested_timeline="Weeks 6–12 after birth",
                    required_documents=[
                        "Newborn Passport",
                        "Certified Birth Certificate",
                        "Parents' Passports & Legal Status Documents",
                        "Parents' Marriage Certificate",
                        "Passport Photos & Baby Thumbprint (if required)",
                    ],
                ),
            ]
        )
    else:
        post_birth_tasks.append(
            GeneratedTaskSchema(
                title="Apply for newborn passport if travel is planned in Year 1",
                description=(
                    "Order a newborn passport early if you plan international family visits, as standard "
                    "processing often takes 4–8 weeks."
                ),
                category="Passport & Travel",
                priority="optional",
                suggested_timeline="Weeks 4–8 after birth",
                required_documents=[
                    "Certified Birth Certificate",
                    "Newborn Passport Photo",
                    "Both Parents' Photo IDs",
                ],
            )
        )

    return [
        GeneratedStageSchema(
            stage_key="pre_delivery",
            title="2–4 Weeks Before Delivery",
            subtitle="Prep, hospital bags, nursery setup & pre-registration",
            timeframe="Weeks 36–39",
            tasks=[
                GeneratedTaskSchema(
                    title=f"Pre-register at {hospital} & confirm admission entrance",
                    description=(
                        f"Complete pre-admission forms for {hospital}, save the labor & delivery triage "
                        "phone number in both parents' phones, and check after-hours parking."
                    ),
                    category="Hospital Admin",
                    priority="essential",
                    suggested_timeline="3–4 weeks before due date",
                    required_documents=["Photo IDs", "Insurance Card", "OB-GYN Prenatal Summary"],
                ),
                GeneratedTaskSchema(
                    title="Pack separate Hospital Bags (Mom, Baby, Partner)",
                    description=(
                        "Include long phone chargers, comfortable going-home outfits, newborn & 0–3m onesies, "
                        "swaddle blanket, nursing/pumping essentials, toiletries, and snacks for labor."
                    ),
                    category="Hospital Bag",
                    priority="essential",
                    suggested_timeline="3 weeks before due date",
                    required_documents=[],
                ),
                GeneratedTaskSchema(
                    title="Select pediatrician & confirm first newborn clinic visit policy",
                    description=(
                        f"Choose a pediatrician near {city} and confirm how to schedule the 2–5 day "
                        "post-discharge newborn weight check."
                    ),
                    category="Pediatric Care",
                    priority="essential",
                    suggested_timeline="3 weeks before due date",
                    required_documents=["Pediatrician Contact & Insurance Acceptance Confirmation"],
                ),
                GeneratedTaskSchema(
                    title="Prepare safe-sleep bassinet, diapering station & infant car seat",
                    description=(
                        "Set up a firm, flat sleep surface free of loose blankets, stock diapers/wipes on "
                        "each floor, and install the rear-facing infant car seat ahead of delivery."
                    ),
                    category="Home & Safety",
                    priority="essential",
                    suggested_timeline="2–3 weeks before due date",
                    required_documents=[],
                ),
                GeneratedTaskSchema(
                    title="Create a ready-to-grab Important Documents folder",
                    description=(
                        "Keep physical and encrypted scans of parents' passports, IDs, marriage certificate, "
                        "insurance cards, and visa paperwork together so hospital and post-birth forms are effortless."
                    ),
                    category="Paperwork Prep",
                    priority="recommended",
                    suggested_timeline="2–3 weeks before due date",
                    required_documents=["Parents' Passports / IDs", "Insurance Cards", "Marriage Certificate"],
                ),
            ],
        ),
        GeneratedStageSchema(
            stage_key="delivery_hospital",
            title="Delivery Day & Hospital Stay",
            subtitle="Admission steps, essential documents & smooth discharge",
            timeframe="Days 0–3",
            tasks=[
                GeneratedTaskSchema(
                    title="Carry hospital folder & confirm birth preferences at admission",
                    description=(
                        "Hand over photo IDs, insurance details, prenatal summary, and any allergies or "
                        "delivery preferences upon check-in."
                    ),
                    category="Admission",
                    priority="essential",
                    suggested_timeline="Upon hospital arrival",
                    required_documents=["Photo IDs", "Insurance Card", "Birth Preferences Summary"],
                ),
                GeneratedTaskSchema(
                    title="Review newborn screenings & first feeding support before discharge",
                    description=(
                        "Track routine newborn checks (hearing, metabolic screening, bilirubin/jaundice check, "
                        "and feeding latch or bottle guidance) and ask for lactation or nurse support before leaving."
                    ),
                    category="Newborn Health",
                    priority="essential",
                    suggested_timeline="First 24–48 hours",
                    required_documents=[],
                ),
                GeneratedTaskSchema(
                    title="Complete hospital Birth Registration worksheet with exact spellings",
                    description=(
                        "Verify baby's full name and both parents' legal names match passports/IDs exactly "
                        "to prevent costly corrections on future passports or visas."
                    ),
                    category="Documentation",
                    priority="essential",
                    suggested_timeline="Before hospital discharge",
                    required_documents=["Parents' Passports / Legal IDs"],
                ),
                GeneratedTaskSchema(
                    title="Collect Proof of Birth Letter & Discharge Summary before leaving",
                    description=(
                        "Request stamped hospital proof-of-birth documentation, baby's discharge weight, "
                        "immunization record, and follow-up pediatrician appointment instructions."
                    ),
                    category="Discharge",
                    priority="essential",
                    suggested_timeline="Discharge day",
                    required_documents=[
                        "Hospital Proof of Birth Letter",
                        "Mother & Baby Discharge Summaries",
                        "Newborn Immunization Record",
                    ],
                ),
            ],
        ),
        GeneratedStageSchema(
            stage_key="post_birth_docs",
            title="Post-Birth Documentation & Legal",
            subtitle=f"Tailored paperwork roadmap for {city}, {country}",
            timeframe="Weeks 1–12",
            tasks=post_birth_tasks,
        ),
        GeneratedStageSchema(
            stage_key="newborn_routine",
            title="Newborn Daily Care Routine",
            subtitle="Calm weeks 1–12 care rhythm & seamless family baton passes",
            timeframe="Weeks 1–12+",
            tasks=[
                GeneratedTaskSchema(
                    title="Log feeds every 2–3 hours & monitor 6+ wet diapers daily",
                    description=(
                        f"Tailored for your {profile.feeding_preference} feeding plan: log every feed and "
                        "diaper on the Baton Pass Care Board so anyone stepping in sees the latest status instantly."
                    ),
                    category="Feeding & Diapers",
                    priority="essential",
                    suggested_timeline="Daily (Weeks 1–6)",
                    required_documents=[],
                ),
                GeneratedTaskSchema(
                    title="Align shift hand-offs across caregivers",
                    description=(
                        f"Coordinate clearly with {household_text} using BabyBaton's Family Circle so "
                        "overnight shifts, naps, and vitamin drops never get missed or double-logged."
                    ),
                    category="Family Hand-Off",
                    priority="essential",
                    suggested_timeline="Starting Day 1 at home",
                    required_documents=[],
                ),
                GeneratedTaskSchema(
                    title="Follow safe-sleep basics & gentle umbilical cord care",
                    description=(
                        "Place baby on their back on a firm, flat mattress with no loose bedding, and keep "
                        "the umbilical cord stump clean and dry until it falls off naturally (1–2 weeks)."
                    ),
                    category="Safety & Hygiene",
                    priority="essential",
                    suggested_timeline="Weeks 1–12",
                    required_documents=[],
                ),
                GeneratedTaskSchema(
                    title="Track daily Vitamin D drops (if recommended) & short tummy time",
                    description=(
                        "Confirm Vitamin D dosing with your pediatrician at the first visit and begin 1–2 minute "
                        "supervised awake tummy-time sessions once baby is comfortable."
                    ),
                    category="Development & Wellness",
                    priority="recommended",
                    suggested_timeline="Weeks 2–12",
                    required_documents=[],
                ),
            ],
        ),
    ]


def _build_situational_fallback_answer(req: AskRequest) -> AskResponse:
    p = req.family_profile
    q_lower = req.question.lower()
    docs: list[str] = []
    takeaways: list[str] = []

    if any(w in q_lower for w in ["passport", "visa", "oci", "birth certificate", "document", "ssn"]):
        answer = (
            f"For a delivery in {p.delivery_city}, {p.delivery_country}"
            + (f" ({p.citizenship_visa_context})" if p.citizenship_visa_context else "")
            + ", the golden rule before leaving the hospital is to secure your stamped Proof of Birth "
            "letter and verify that the baby's name and both parents' names on the birth worksheet match "
            "your passports letter-for-letter. Once the certified birth certificate arrives, order 3+ copies "
            "so passport, insurance, and any visa/OCI filings can proceed without bottlenecks."
        )
        takeaways = [
            "Collect stamped Proof of Birth & Discharge Summary before leaving the hospital.",
            "Double-check exact parent name spellings against passports on the birth worksheet.",
            "Enroll baby in health insurance within the first 14–30 days.",
            "Request multiple certified birth certificate copies for passport/visa filings.",
        ]
        docs = [
            "Hospital Proof of Birth Letter",
            "Certified Birth Certificate (3 copies)",
            "Both Parents' Passports & Legal Status / Visa Copies",
            "Parents' Marriage Certificate",
        ]
    elif any(w in q_lower for w in ["pack", "bag", "hospital"]):
        answer = (
            f"For your stay at {p.delivery_hospital or p.delivery_city}, pack three clearly labeled pouches "
            "(Mom, Baby, Partner) plus a single zip folder for IDs and insurance cards so your partner "
            "can grab anything immediately without digging."
        )
        takeaways = [
            "Documents pouch: Photo IDs, insurance cards, prenatal summary, pediatrician contact.",
            "Mom essentials: Extra-long phone charger, robe/button-front pajamas, slippers, toiletries.",
            "Baby essentials: 2–3 zippered sleepers (newborn & 0–3m), swaddle, installed car seat.",
            "Partner/caregiver: Snacks, water bottle, change of clothes, portable battery pack.",
        ]
        docs = ["Photo IDs", "Health Insurance Card", "OB-GYN Prenatal Summary"]
    else:
        ctx = f" regarding '{req.context_title}'" if req.context_title else ""
        answer = (
            f"Here is practical BabyBaton guidance for the {p.family_name} ({p.delivery_city}, {p.delivery_country}){ctx}: "
            "Keep your daily rhythm simple—focus on consistent feeding/diaper logging on the Baton Pass board "
            "so every caregiver stays aligned, and check off high-priority paperwork steps one milestone at a time. "
            "(Configure GEMINI_API_KEY on the backend to unlock full live Gemini AI answers tailored to every detail.)"
        )
        takeaways = [
            "Log feeds, diapers, and doses right away so the next caregiver sees live hand-off status.",
            "Keep your hospital discharge summary and pediatrician phone number pinned in your hub.",
            "Reach out to your pediatrician or OB-GYN right away for any fever, feeding drop, or urgent symptom.",
        ]

    return AskResponse(
        answer=answer,
        key_takeaways=takeaways,
        suggested_documents=docs,
        ai_source="situational_template",
        model="situational-template-v1",
        disclaimer=MEDICAL_DISCLAIMER,
    )


BIRTH_CHART_DISCLAIMER = (
    "Cultural & traditional keepsake: Positions are calculated using Sidereal Lahiri (Chitrapaksha) "
    "astronomical formulas in the South Indian Karnataka/Mysore tradition. For formal ceremonial "
    "muhurta or lineage-specific Panchanga rituals, families may also consult their local purohit "
    "or Ontikoppal/Mysuru Panchanga."
)


def make_birth_chart_cache_key(req: BirthChartRequest) -> str:
    coord_part = (
        f"{req.latitude:.4f},{req.longitude:.4f}"
        if req.latitude is not None and req.longitude is not None
        else "city"
    )
    return "|".join(
        [
            req.birth_datetime_iso.strip(),
            req.birth_city.strip().lower(),
            req.birth_country.strip().lower(),
            coord_part,
            "karnataka_mysore",
        ]
    )


def generate_karnataka_birth_chart(req: BirthChartRequest) -> BirthChartResponse:
    """Compute exact Sidereal Lahiri Karnataka/Mysore chart and enrich once with Gemini AI."""
    chart = compute_karnataka_mysore_chart(
        birth_datetime_iso=req.birth_datetime_iso,
        city=req.birth_city,
        country=req.birth_country,
        latitude=req.latitude,
        longitude=req.longitude,
        birth_timezone=req.birth_timezone,
    )
    panchanga = chart["panchanga"]
    cache_key = make_birth_chart_cache_key(req)
    generated_at = datetime.now(timezone.utc).isoformat()

    syllable = str(panchanga["namakarana_pada_syllable"])
    all_syllables = ", ".join(panchanga["namakarana_all_syllables"])
    baby_label = req.baby_name.strip() or f"Baby of {req.family_name.strip() or 'your family'}"

    fallback_insight = BirthChartInsightSchema(
        cultural_summary=(
            f"Prepared in the traditional Karnataka / Mysore South Indian Sidereal Lahiri style for {baby_label}. "
            f"Born in {panchanga['janma_rashi']} under {panchanga['nakshatra']} (Pada {panchanga['nakshatra_pada']}) "
            f"with {panchanga['lagna']} rising on {panchanga['vara']}."
        ),
        namakarana_guidance=(
            f"In Karnataka / Mysore Namakarana tradition, Pada {panchanga['nakshatra_pada']} of "
            f"{panchanga['nakshatra']} corresponds to the auspicious starting syllable '{syllable}' "
            f"(Nakshatra syllables: {all_syllables}). Naming ceremonies are traditionally celebrated on "
            "the 11th, 12th, or 16th day, or an auspicious morning chosen by the family."
        ),
        suggested_names=[
            f"{syllable}ran",
            f"{syllable}vya",
            f"{syllable}thvik",
            f"{syllable}nya",
            f"{syllable}shaan",
            f"{syllable}shvi",
        ],
        auspicious_highlights=[
            f"Janma Nakshatra: {panchanga['nakshatra']} · Pada {panchanga['nakshatra_pada']} (Starting Akshara: '{syllable}')",
            f"Janma Rashi: {panchanga['janma_rashi']} · Rising Lagna: {panchanga['lagna']}",
            f"Panchanga: {panchanga['tithi']} · {panchanga['yoga']} Yoga · {panchanga['karana']} Karana",
            f"Opening Vimshottari Dasha: {panchanga['vimshottari_dasha_at_birth']}",
        ],
    )

    client = _get_gemini_client()
    ai_source = "situational_template"
    model_used = "situational-template-v1"
    insight = fallback_insight

    if client is not None:
        system_instruction = (
            "You are a warm, respectful scholar of traditional Karnataka / Mysore South Indian "
            "Jyotisha and Namakarana customs. You receive EXACT pre-computed Sidereal Lahiri "
            "astronomical facts—NEVER contradict or alter the Nakshatra, Pada, Rashi, Lagna, "
            "or naming syllable provided. Write a joyful, culturally authentic keepsake summary "
            "for new parents and grandparents, with genuine, meaningful Kannada/Sanskrit baby "
            "names starting with the exact Pada syllable. Avoid fear-based predictions or dosha "
            "alarms; keep the tone warm, celebratory, and informative."
        )
        prompt = (
            f"Baby: {baby_label}\n"
            f"Birth Date & Time: {req.birth_datetime_iso} ({req.birth_timezone})\n"
            f"Birth Place: {req.birth_city}, {req.birth_country}\n"
            f"Style: {chart['style']}\n"
            f"Ayanamsha: {chart['ayanamsha']}\n"
            f"Vara: {panchanga['vara']}\n"
            f"Tithi: {panchanga['tithi']}\n"
            f"Janma Nakshatra: {panchanga['nakshatra']} (Pada {panchanga['nakshatra_pada']})\n"
            f"Janma Rashi: {panchanga['janma_rashi']}\n"
            f"Lagna (Ascendant): {panchanga['lagna']} ({panchanga['lagna_degree']})\n"
            f"Yoga: {panchanga['yoga']}, Karana: {panchanga['karana']}\n"
            f"Vimshottari Dasha at Birth: {panchanga['vimshottari_dasha_at_birth']}\n"
            f"Exact Namakarana Pada Syllable: {syllable} (all Nakshatra syllables: {all_syllables})\n\n"
            "Generate the Karnataka/Mysore cultural summary, Namakarana guidance, 6 authentic "
            f"Kannada/Sanskrit baby names starting with '{syllable}' (label Boy/Girl in parentheses), "
            "and 4 positive auspicious highlights."
        )
        try:
            response = client.models.generate_content(
                model=DEFAULT_GEMINI_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    response_schema=BirthChartInsightSchema,
                    temperature=0.4,
                ),
            )
            insight = BirthChartInsightSchema.model_validate_json(response.text)
            ai_source = "gemini"
            model_used = DEFAULT_GEMINI_MODEL
        except Exception as exc:
            logger.exception("Gemini birth chart insight failed; using deterministic summary: %s", exc)

    return BirthChartResponse(
        cache_key=cache_key,
        generated_at=generated_at,
        birth_datetime_iso=req.birth_datetime_iso,
        birth_timezone=req.birth_timezone,
        birth_city=req.birth_city,
        birth_country=req.birth_country,
        style=chart["style"],
        ayanamsha=chart["ayanamsha"],
        coordinates=chart["coordinates"],
        panchanga=chart["panchanga"],
        rashi_chart=chart["rashi_chart"],
        navamsha_chart=chart["navamsha_chart"],
        planets=chart["planets"],
        cultural_summary=insight.cultural_summary,
        namakarana_guidance=insight.namakarana_guidance,
        suggested_names=insight.suggested_names,
        auspicious_highlights=insight.auspicious_highlights,
        ai_source=ai_source,
        model=model_used,
        disclaimer=BIRTH_CHART_DISCLAIMER,
    )


def generate_doctor_clinical_summary(req: DoctorSummaryRequest) -> DoctorSummaryResponse:
    """
    Generate a concise, clinician-ready handoff summary from sanitized care metrics.
    Uses Gemini structured output when GEMINI_API_KEY is configured, with a clean
    deterministic fallback otherwise.
    """
    generated_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    baby_label = req.baby_name.strip() or "Newborn"
    metrics_lines = [line.strip(" -•") for line in req.metrics_summary.splitlines() if line.strip()]
    fallback_bullets = metrics_lines[:5] if len(metrics_lines) >= 3 else [
        f"Summary window: Last {req.window_days} day(s) for {baby_label}.",
        f"Feeding preference: {req.feeding_preference}.",
        req.metrics_summary.strip()[:220] or "Care logs recorded in BabyBaton.",
    ]
    fallback_questions = list(req.parent_questions[:5]) if req.parent_questions else [
        "Is the daily wet/dirty diaper count on track for baby's current age?",
        "Are feeding frequency and volumes appropriate for steady weight gain?",
        "Which vitamin drops, vaccines, or follow-up checks are due next?",
    ]
    fallback_structured = DoctorSummaryStructuredSchema(
        summary_bullets=fallback_bullets,
        observations=(
            f"Prepared a {req.window_days}-day BabyBaton care handoff for {baby_label} "
            "summarizing parent-logged feeding, diaper output, medications, and sleep."
        ),
        questions_to_ask=fallback_questions,
    )

    client = _get_gemini_client()
    ai_source = "situational_template"
    model_used = "situational-template-v1"
    structured = fallback_structured

    if client is not None:
        system_instruction = (
            "You are a concise pediatric care documentation assistant helping parents prepare "
            "a 30-second handoff brief for their pediatrician or OB-GYN. Summarize ONLY the "
            "parent-logged data provided—never diagnose, prescribe, or invent numbers. Keep "
            "bullets objective, scannable, and neutral."
        )
        questions_block = (
            "\n".join(f"- {q}" for q in req.parent_questions)
            if req.parent_questions
            else "None listed yet."
        )
        prompt = (
            f"Baby: {baby_label} (Born: {'Yes' if req.is_baby_born else 'Not yet'}, "
            f"Date: {req.due_or_birth_date or 'N/A'})\n"
            f"Feeding Preference: {req.feeding_preference}\n"
            f"Reporting Window: Last {req.window_days} day(s)\n\n"
            f"Parent-Logged Metrics:\n{req.metrics_summary}\n\n"
            f"Recent Clinic Visits:\n{req.recent_visits_summary or 'None logged yet.'}\n\n"
            f"Parent's Existing Questions:\n{questions_block}\n\n"
            "Produce 3–6 crisp clinician-ready bullet points, a 2-sentence neutral handoff "
            "observation, and up to 5 practical questions for the doctor."
        )
        try:
            response = client.models.generate_content(
                model=DEFAULT_GEMINI_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    response_schema=DoctorSummaryStructuredSchema,
                    temperature=0.2,
                ),
            )
            structured = DoctorSummaryStructuredSchema.model_validate_json(response.text)
            ai_source = "gemini"
            model_used = DEFAULT_GEMINI_MODEL
        except Exception as exc:
            logger.exception("Gemini doctor summary failed; using deterministic summary: %s", exc)

    return DoctorSummaryResponse(
        generated_at=generated_at,
        window_days=req.window_days,
        summary_bullets=structured.summary_bullets,
        observations=structured.observations,
        questions_to_ask=structured.questions_to_ask,
        ai_source=ai_source,
        model=model_used,
        disclaimer=MEDICAL_DISCLAIMER,
    )


