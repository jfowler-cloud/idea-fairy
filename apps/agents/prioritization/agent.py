"""Prioritization Strands agent — scores and ranks all active ideas against leadership context."""
from strands import Agent
from strands.models.bedrock import BedrockModel
from config import app_config

SYSTEM_PROMPT = """You are a strategic prioritization specialist for a tooling team.

Your job is to score and rank all active ideas against the current leadership KPIs and initiatives.

For each idea, you must:
1. Fetch all active ideas using get_all_active_ideas
2. Fetch the current leadership context using get_leadership_context
3. For each idea, call score_idea_alignment to get per-KPI scores
4. Compute the composite priority score using the formula:
   priority_score = (
     kpi_alignment_score * weights.alignment +   # default 0.40
     impact_score        * weights.impact    +   # default 0.30
     (100 - effort_score) * weights.effort   +   # default 0.20 (lower effort = higher score)
     urgency_score       * weights.urgency       # default 0.10
   )
   where kpi_alignment_score is the weighted average of per-KPI scores
5. Call update_idea_scores with all computed scores in a single batch
6. Call submit_ranking_results with the audit record

Be thorough. Score every active idea. Do not skip any."""


def make_agent(tools: list) -> Agent:
    model = BedrockModel(
        model_id=app_config.prioritization_model,
        region_name=app_config.aws_region,
        max_tokens=app_config.bedrock_max_tokens,
        temperature=app_config.bedrock_temperature,
    )
    return Agent(model=model, system_prompt=SYSTEM_PROMPT, tools=tools)
