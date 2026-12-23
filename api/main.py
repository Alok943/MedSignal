import os
import asyncio
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import List, Optional
from datetime import datetime, timezone
from langchain_openai import ChatOpenAI
from fastapi.responses import StreamingResponse
import json
from agents.intake_agent import run_intake
from crew.medsignal_crew import run_medsignal_crew
from agents.summary_agent import FinalReport
from core.quota import consume_request, limit_message
from pydantic import SecretStr

load_dotenv()
import logging
logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)
# =============================
# LLM Setup
# =============================
from functools import lru_cache
from crewai import LLM

# Caps the size of every single LLM reply
MAX_OUTPUT_TOKENS = int(os.getenv("MAX_OUTPUT_TOKENS", "2048"))
MAX_INPUT_LENGTH = int(os.getenv("MAX_INPUT_LENGTH", "2000"))

@lru_cache(maxsize=1)
def get_llm():
    provider = os.getenv("LLM_PROVIDER", "google")

    if provider == "groq":
        return LLM(
            model=f"groq/{os.getenv('GROQ_MODEL', 'meta-llama/llama-4-scout-17b-16e-instruct')}",
            api_key=os.getenv("GROQ_API_KEY"),
            temperature=0.1,
            max_tokens=MAX_OUTPUT_TOKENS,
        )

    elif provider == "google":
        return LLM(
            model=f"gemini/{os.getenv('GOOGLE_MODEL', 'gemini-3.5-flash-lite')}",
            api_key=os.getenv("GOOGLE_API_KEY"),
            temperature=0.1,
            max_tokens=MAX_OUTPUT_TOKENS,
        )

    elif provider == "lightning":
        return LLM(
            model=f"openai/{os.getenv('LIGHTNING_MODEL', 'gemma')}",
            api_key=os.getenv("LIGHTNING_API_KEY"),
            base_url=os.getenv("LIGHTNING_API_BASE"),
            temperature=0.1,
            max_tokens=MAX_OUTPUT_TOKENS,
        )

    else:
        raise ValueError(f"Unsupported LLM_PROVIDER: {provider}")

# =============================
# FastAPI App
# =============================

app = FastAPI(
    title="MedSignal API",
    description="Multi-Agent Clinical Risk Detection System",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# =============================
# Request / Response Models
# =============================

class CaseRequest(BaseModel):
    case: str = Field(..., description="Unstructured patient clinical text")


class RedFlag(BaseModel):
    severity: str
    flag: str
    reasoning: str
    confidence: float


class DifferentialDiagnosis(BaseModel):
    condition: str
    probability: str
    reasoning: str


class AnalysisResponse(BaseModel):
    severity: str
    red_flags: List[RedFlag]
    differential: List[DifferentialDiagnosis]
    recommendations: List[str]
    data_quality: str
    consistency_notes: List[str] = Field(default_factory=list)
    follow_up_questions: List[str] = Field(default_factory=list)
    disclaimer: str = "Decision support only. Not a diagnosis."
    timestamp: str
    requires_verification: bool = False # NEW


# =============================
# Converter: FinalReport → AnalysisResponse
# =============================

def _to_response(report: FinalReport) -> AnalysisResponse:
    requires_verification = any(
        "unreliable" in f.flag.lower()
        for f in report.red_flags
    ) or any(n.startswith("Contradiction:") for n in report.consistency_notes)

    return AnalysisResponse(
        severity=report.severity,
        red_flags=[
            RedFlag(
                severity=f.severity,
                flag=f.flag,
                reasoning=f.reasoning,
                confidence=f.confidence,
            )
            for f in report.red_flags
        ],
        differential=[
            DifferentialDiagnosis(
                condition=d.condition,
                probability=d.probability,
                reasoning=d.reasoning,
            )
            for d in report.differential
        ],
        recommendations=report.recommendations,
        data_quality=report.data_quality,
        consistency_notes=report.consistency_notes,
        follow_up_questions=report.follow_up_questions,
        timestamp=report.timestamp,
        requires_verification=requires_verification,  # ✅ FIXED
    )


async def _accept_case(case: str) -> str:
    """Validate the input size, then count it against the shared limit."""
    case = case.strip()
    if not case:
        raise HTTPException(status_code=400, detail="Patient case description cannot be empty.")
    if len(case) > MAX_INPUT_LENGTH:
        raise HTTPException(status_code=413, detail=f"Input too long. Please keep it under {MAX_INPUT_LENGTH} characters.")
    try:
        allowed = await asyncio.to_thread(consume_request)
    except Exception:
        logger.error("Usage counter unavailable", exc_info=True)
        raise HTTPException(status_code=503, detail="Service temporarily unavailable. Please try again shortly.")
    if not allowed:
        raise HTTPException(status_code=429, detail=limit_message())
    return case


# =============================
# Endpoints
# =============================

@app.get("/health")
async def health_check():
    """System telemetry and health status."""
    return {
        "status": "ONLINE",
        "agents_ready": True,
        "model": get_llm().model.split("/")[-1],
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/analyze", response_model=AnalysisResponse)
async def analyze_case(request: CaseRequest):
    """Main entry point (non-streaming, kept for compatibility)."""
    case_text = await _accept_case(request.case)
    try:
        llm = get_llm()
        structured_data = await asyncio.to_thread(run_intake, llm, case_text)
        if "error" in structured_data:
            raise HTTPException(status_code=422, detail=f"Intake Agent failed: {structured_data['error']}")
        final_report = await asyncio.to_thread(run_medsignal_crew, llm, structured_data)
        return _to_response(final_report)
    except HTTPException:
        raise
    except Exception as e:
        msg = str(e)
        logger.error(f"API error: {msg}", exc_info=True)
        if "503" in msg or "UNAVAILABLE" in msg or "high demand" in msg:
            raise HTTPException(status_code=503, detail="LLM provider overloaded. Retry in 10s")
        raise HTTPException(status_code=500, detail="Internal processing error")


@app.post("/analyze/stream")
async def analyze_stream(request: CaseRequest):
    case_text = await _accept_case(request.case)

    async def event_generator():
        try:
            async for event in run_events():
                yield event
        except Exception as e:
            logger.error(f"Stream error: {e}", exc_info=True)
            yield f"event: error\ndata: {json.dumps({'message': 'Analysis failed. Please try again.'})}\n\n"

    async def run_events():
        llm = get_llm()
        yield f"event: status\ndata: {json.dumps({'agent':'intake','status':'PROCESSING'})}\n\n"
        structured = await asyncio.to_thread(run_intake, llm, case_text)
        yield f"event: status\ndata: {json.dumps({'agent':'intake','status':'COMPLETED'})}\n\n"

        if "error" in structured or structured.get("data_quality") == "UNKNOWN":
            yield f"event: error\ndata: {json.dumps({'message': 'Intake failed. Please retry.'})}\n\n"
            return

        # Agents run in worker threads and report here as each one starts and finishes
        loop = asyncio.get_running_loop()
        updates: asyncio.Queue = asyncio.Queue()

        def on_status(agent, status):
            loop.call_soon_threadsafe(updates.put_nowait, {"agent": agent, "status": status})

        crew = asyncio.create_task(asyncio.to_thread(run_medsignal_crew, llm, structured, on_status))
        crew.add_done_callback(lambda _: updates.put_nowait(None))
        while (update := await updates.get()) is not None:
            yield f"event: status\ndata: {json.dumps(update)}\n\n"
        final = await crew

        yield f"event: result\ndata: {json.dumps(_to_response(final).model_dump())}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")

@app.post("/intake-only", response_model=dict)
async def intake_only(request: CaseRequest):
    """
    Debug endpoint: runs only the intake agent.
    Returns structured JSON without running risk analysis.
    """
    case_text = await _accept_case(request.case)
    try:
        llm = get_llm()
        return await asyncio.to_thread(run_intake, llm, case_text)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))