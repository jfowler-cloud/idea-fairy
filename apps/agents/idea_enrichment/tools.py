"""Strands @tool functions for the Idea Enrichment agent."""
import time
import boto3
from strands import tool
from config import app_config
from db import get_table, get_active_context

dynamodb = boto3.resource('dynamodb', region_name=app_config.aws_region)

EFFORT_SCORE_MAP = {"small": 25, "medium": 50, "large": 75, "xl": 100}


@tool
def get_leadership_context() -> dict:
    """Fetch the active leadership context (KPIs, initiatives) to tag alignment at enrichment time."""
    context = get_active_context()
    if not context:
        return {"kpis": [], "initiatives": [], "planningWindow": ""}
    return {
        "kpis": context.get("kpis", []),
        "initiatives": context.get("initiatives", []),
        "planningWindow": context.get("planningWindow", ""),
    }


@tool
def save_enriched_idea(
    idea_id: str,
    title: str,
    description: str,
    category: str,
    effort: str,
    impact_score: int,
    urgency_score: int,
    affected_teams: list[str],
    estimated_time_saved: str,
    initiative_alignment: list[str],
    alignment_tags: list[str],
) -> str:
    """
    Save AI-enriched idea fields to DynamoDB.
    Uses a condition expression to prevent double-enrichment on Step Functions retries.
    """
    table = get_table(app_config.ideas_table)
    effort_score = EFFORT_SCORE_MAP.get(effort, 50)
    now = int(time.time() * 1000)

    try:
        table.update_item(
            Key={'ideaId': idea_id},
            UpdateExpression=(
                'SET title=:t, description=:d, category=:c, effort=:e, effortScore=:es, '
                'impactScore=:is, urgencyScore=:us, affectedTeams=:at, '
                'estimatedTimeSaved=:ets, initiativeAlignment=:ia, alignmentTags=:tags, '
                '#st=:status, enrichedAt=:now, updatedAt=:now'
            ),
            ConditionExpression='attribute_not_exists(enrichedAt)',
            ExpressionAttributeNames={'#st': 'status'},
            ExpressionAttributeValues={
                ':t': title,
                ':d': description,
                ':c': category,
                ':e': effort,
                ':es': effort_score,
                ':is': impact_score,
                ':us': urgency_score,
                ':at': affected_teams,
                ':ets': estimated_time_saved,
                ':ia': initiative_alignment,
                ':tags': alignment_tags,
                ':status': 'submitted',
                ':now': now,
            },
        )
        return f"Enriched idea {idea_id}: '{title}' (category={category}, effort={effort})"
    except dynamodb.meta.client.exceptions.ConditionalCheckFailedException:
        return f"Idea {idea_id} already enriched — skipping (idempotent)"
