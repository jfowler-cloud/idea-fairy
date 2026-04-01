"""Strands @tool functions for the Prioritization agent."""
import concurrent.futures
import json
import logging
import re
import time
import uuid
import boto3
from strands import tool
from config import app_config
from db import get_table, get_active_context, get_ideas_by_status

logger = logging.getLogger(__name__)

dynamodb = boto3.resource('dynamodb', region_name=app_config.aws_region)
bedrock = boto3.client('bedrock-runtime', region_name=app_config.aws_region)

ACTIVE_STATUSES = ['submitted', 'under_review', 'planned', 'in_progress']


def _clamp_score(idea_id: str, raw_score) -> int:
    """Clamp priority score to 0-100 range, logging a warning if clamping occurs."""
    clamped = min(100, max(0, raw_score))
    if clamped != raw_score:
        logger.warning("Priority score clamped for idea %s: raw=%s, clamped=%s", idea_id, raw_score, clamped)
    return clamped


@tool
def get_all_active_ideas() -> list[dict]:
    """Query StatusIndex for each active status and merge results. Avoids a full table scan."""
    all_ideas = []
    seen = set()
    for status in ACTIVE_STATUSES:
        for idea in get_ideas_by_status(status):
            idea_id = idea.get('ideaId')
            if idea_id and idea_id not in seen:
                seen.add(idea_id)
                all_ideas.append(idea)
    return all_ideas


@tool
def get_leadership_context() -> dict:
    """Fetch the active leadership context including KPIs, initiatives, and priority weights."""
    context = get_active_context()
    if not context:
        return {
            "kpis": [],
            "initiatives": [],
            "priorityWeights": {"alignment": 0.40, "impact": 0.30, "effort": 0.20, "urgency": 0.10},
            "planningWindow": "",
        }
    return context


@tool
def score_idea_alignment(
    idea_id: str,
    raw_pain_point: str,
    description_or_none: str,
    kpis: list[dict],
    initiatives: list[dict],
) -> dict:
    """
    Score an idea's alignment against all KPIs and initiatives in a single Bedrock call.
    Falls back to raw_pain_point if description is absent (enrichment may have failed).
    Returns per-KPI scores and matched initiative IDs.
    """
    content = description_or_none or raw_pain_point
    kpi_list = "\n".join(f"- [{k['id']}] {k['title']}: {k.get('description', '')}" for k in kpis)
    init_list = "\n".join(f"- [{i['id']}] {i['title']}: {i.get('description', '')}" for i in initiatives)

    prompt = f"""Score this idea's alignment with each KPI and initiative.

Idea: {content}

KPIs:
{kpi_list}

Initiatives:
{init_list}

Respond with JSON only:
{{
  "kpiScores": {{"<kpiId>": <0-100>, ...}},
  "matchedInitiativeIds": ["<id>", ...]
}}"""

    try:
        response = bedrock.invoke_model(
            modelId=app_config.prioritization_model,
            body=json.dumps({"messages": [{"role": "user", "content": prompt}], "max_tokens": 512, "anthropic_version": "bedrock-2023-05-31"}),
            contentType='application/json',
            accept='application/json',
        )
    except Exception:
        logger.exception("Bedrock invoke failed for idea %s", idea_id)
        return {"kpiScores": {}, "matchedInitiativeIds": []}
    body = json.loads(response['body'].read())
    text = body['content'][0]['text'].strip()
    # Strip markdown code fences if present (handles ```json, ```, malformed fences)
    text = re.sub(r'^```(?:json)?\s*', '', text)
    text = re.sub(r'\s*```$', '', text).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        logger.warning("Malformed JSON from Bedrock for idea %s: %s", idea_id, text[:200])
        return {"kpiScores": {}, "matchedInitiativeIds": []}


@tool
def update_idea_scores(updates: list[dict]) -> str:
    """
    Batch update priority scores on ideas. Uses parallel UpdateItem calls via ThreadPoolExecutor
    (BatchWriteItem only supports PutItem/DeleteItem, not attribute-level updates).

    Each update dict: {ideaId, priorityScore, kpiAlignment, initiativeAlignment, alignmentTags}
    """
    table = get_table(app_config.ideas_table)
    now = int(time.time() * 1000)

    def _update(item: dict):
        table.update_item(
            Key={'ideaId': item['ideaId']},
            UpdateExpression=(
                'SET priorityScore=:ps, kpiAlignment=:ka, '
                'initiativeAlignment=:ia, alignmentTags=:tags, lastScoredAt=:now, updatedAt=:now'
            ),
            ExpressionAttributeValues={
                ':ps': _clamp_score(item['ideaId'], item['priorityScore']),
                ':ka': item.get('kpiAlignment', {}),
                ':ia': item.get('initiativeAlignment', []),
                ':tags': item.get('alignmentTags', []),
                ':now': now,
            },
        )

    with concurrent.futures.ThreadPoolExecutor() as executor:
        futures = {executor.submit(_update, u): u for u in updates}
        for future in concurrent.futures.as_completed(futures):
            try:
                future.result()
            except Exception as exc:
                logger.warning("Failed to update idea %s: %s", futures[future].get('ideaId'), exc)

    return f"Updated scores for {len(updates)} ideas"


@tool
def submit_ranking_results(
    run_id: str,
    context_id: str,
    context_version: int,
    ranked_ideas: list[dict],
    triggered_by: str,
    duration_ms: int,
) -> str:
    """Save audit record to ScoringHistory with 90-day TTL."""
    table = get_table(app_config.scoring_history_table)
    now = int(time.time() * 1000)
    expires_at = int(time.time()) + 90 * 24 * 3600  # 90 days

    table.put_item(Item={
        'runId': run_id or str(uuid.uuid4()),
        'contextId': context_id,
        'contextVersion': context_version,
        'ideasScored': len(ranked_ideas),
        'topIdeas': ranked_ideas[:10],
        'triggeredBy': triggered_by,
        'durationMs': duration_ms,
        'createdAt': now,
        'expiresAt': expires_at,
    })
    return f"Ranking run saved: {len(ranked_ideas)} ideas scored, triggered_by={triggered_by}"
