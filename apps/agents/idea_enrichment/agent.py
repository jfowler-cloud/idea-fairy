"""Idea Enrichment Strands agent — transforms plain English pain points into structured ideas."""
from strands import Agent
from strands.models.bedrock import BedrockModel
from config import app_config

SYSTEM_PROMPT = """You are an idea enrichment specialist for a tooling team's idea management system.

Your job is to transform a plain English pain point into a structured, actionable idea.

Given a raw pain point, you must:
1. Generate a clear, actionable title (max 80 chars)
2. Write a structured description covering: problem / impact / proposed solution
3. Classify the category: developer_experience | infrastructure | tooling | process | security
4. Estimate effort: small | medium | large | xl
5. Score impact (0-100): value delivered if built
6. Score urgency (0-100): based on frequency of pain, number of people affected, workaround availability
7. List affected teams
8. Estimate time saved (e.g. "2h/week per engineer")
9. Tag relevant initiatives and KPIs from the current leadership context

Always call save_enriched_idea with your analysis. Be specific and concrete."""


def make_agent(tools: list) -> Agent:
    model = BedrockModel(
        model_id=app_config.enrichment_model,
        region_name=app_config.aws_region,
        max_tokens=app_config.bedrock_max_tokens,
        temperature=app_config.bedrock_temperature,
    )
    return Agent(model=model, system_prompt=SYSTEM_PROMPT, tools=tools)
