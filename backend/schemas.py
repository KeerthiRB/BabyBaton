from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class FamilyProfileInput(BaseModel):
    family_name: str = Field(..., min_length=1, max_length=120)
    baby_name: str = Field(default="", max_length=80)
    due_or_birth_date: str = Field(..., min_length=8, max_length=32)
    is_baby_born: bool = False
    delivery_hospital: str = Field(default="", max_length=160)
    delivery_city: str = Field(..., min_length=1, max_length=100)
    delivery_country: str = Field(..., min_length=1, max_length=100)
    citizenship_visa_context: str = Field(default="", max_length=500)
    household_care_setup: str = Field(default="", max_length=500)
    feeding_preference: Literal["breastfeeding", "formula", "combo", "undecided"] = "undecided"


class GeneratedTaskSchema(BaseModel):
    title: str = Field(..., description="Actionable, clear checklist task title (max 120 chars).")
    description: str = Field(..., description="Specific practical guidance tailored to the family's location and situation.")
    category: str = Field(..., description="Short category label such as Hospital Bag, Paperwork, Passport & Visa, Nursery, or Feeding.")
    priority: Literal["essential", "recommended", "optional"] = Field(
        ...,
        description="Task priority: essential, recommended, or optional.",
    )
    suggested_timeline: str = Field(..., description="Concrete timing window, e.g., '3 weeks before due date' or 'Within 14 days of birth'.")
    required_documents: list[str] = Field(
        ...,
        description="Specific documents needed for this task (empty list if none).",
    )


class GeneratedStageSchema(BaseModel):
    stage_key: Literal["pre_delivery", "delivery_hospital", "post_birth_docs", "newborn_routine"]
    title: str
    subtitle: str
    timeframe: str
    tasks: list[GeneratedTaskSchema]


class GeneratedPlanSchema(BaseModel):
    stages: list[GeneratedStageSchema] = Field(
        ...,
        min_length=4,
        max_length=4,
        description="Exactly 4 phased checklist stages: pre_delivery, delivery_hospital, post_birth_docs, newborn_routine.",
    )


class GeneratePlanResponse(BaseModel):
    ai_source: Literal["gemini", "situational_template"]
    model: str
    stages: list[GeneratedStageSchema]
    disclaimer: str


class AskRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=1000)
    context_type: Literal["checklist_stage", "checklist_task", "care_item", "general"] = "general"
    context_title: str | None = Field(default=None, max_length=200)
    context_details: str | None = Field(default=None, max_length=1000)
    family_profile: FamilyProfileInput


class AskStructuredSchema(BaseModel):
    answer: str = Field(..., description="Clear, empathetic, structured response tailored to the family's exact profile and question.")
    key_takeaways: list[str] = Field(
        ...,
        description="3 to 5 concise bullet-point next actions or reminders.",
    )
    suggested_documents: list[str] = Field(
        ...,
        description="Relevant documents or items to prepare if applicable (empty list otherwise).",
    )


class AskResponse(BaseModel):
    answer: str
    key_takeaways: list[str]
    suggested_documents: list[str]
    ai_source: Literal["gemini", "situational_template"]
    model: str
    disclaimer: str


class BirthChartRequest(BaseModel):
    baby_name: str = Field(default="", max_length=80)
    family_name: str = Field(default="", max_length=120)
    birth_datetime_iso: str = Field(
        ...,
        min_length=16,
        max_length=40,
        description="ISO-8601 birth datetime with explicit UTC offset, e.g. 2026-12-22T20:00:00-08:00.",
    )
    birth_timezone: str = Field(default="UTC", max_length=80)
    birth_city: str = Field(..., min_length=1, max_length=120)
    birth_country: str = Field(..., min_length=1, max_length=100)
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)


class BirthChartInsightSchema(BaseModel):
    cultural_summary: str = Field(
        ...,
        description="Warm 2-3 sentence Karnataka/Mysore tradition overview highlighting the baby's Janma Nakshatra, Rashi, and Lagna.",
    )
    namakarana_guidance: str = Field(
        ...,
        description="Practical note on traditional Karnataka/Mysore Namakarana (naming ceremony) for this Nakshatra and Pada.",
    )
    suggested_names: list[str] = Field(
        ...,
        min_length=4,
        max_length=8,
        description="6 graceful Kannada/Sanskrit baby name ideas (mix of boy & girl names) starting with the baby's exact Pada syllable.",
    )
    auspicious_highlights: list[str] = Field(
        ...,
        min_length=3,
        max_length=5,
        description="3-5 positive traditional highlights from the computed Panchanga and planetary placements.",
    )


class BirthChartResponse(BaseModel):
    cache_key: str
    generated_at: str
    birth_datetime_iso: str
    birth_timezone: str
    birth_city: str
    birth_country: str
    style: str
    ayanamsha: str
    coordinates: dict[str, float | str]
    panchanga: dict[str, object]
    rashi_chart: list[dict[str, object]]
    navamsha_chart: list[dict[str, object]]
    planets: list[dict[str, object]]
    cultural_summary: str
    namakarana_guidance: str
    suggested_names: list[str]
    auspicious_highlights: list[str]
    ai_source: Literal["gemini", "situational_template"]
    model: str
    disclaimer: str


class DoctorSummaryRequest(BaseModel):
    baby_name: str = Field(default="", max_length=80)
    is_baby_born: bool = False
    due_or_birth_date: str = Field(default="", max_length=32)
    feeding_preference: str = Field(default="undecided", max_length=40)
    window_days: int = Field(default=7, ge=1, le=30)
    metrics_summary: str = Field(..., min_length=5, max_length=3000)
    recent_visits_summary: str = Field(default="", max_length=2000)
    parent_questions: list[str] = Field(default_factory=list, max_length=20)


class DoctorSummaryStructuredSchema(BaseModel):
    summary_bullets: list[str] = Field(
        ...,
        min_length=3,
        max_length=6,
        description="3 to 6 crisp, clinician-ready bullet points summarizing feeding, diapers, meds, sleep, and growth.",
    )
    observations: str = Field(
        ...,
        description="Short 2-sentence neutral clinical handoff paragraph based strictly on logged metrics.",
    )
    questions_to_ask: list[str] = Field(
        ...,
        max_length=5,
        description="Up to 5 helpful questions parents may want to discuss with their pediatrician/OB-GYN.",
    )


class DoctorSummaryResponse(BaseModel):
    generated_at: str
    window_days: int
    summary_bullets: list[str]
    observations: str
    questions_to_ask: list[str]
    ai_source: Literal["gemini", "situational_template"]
    model: str
    disclaimer: str


